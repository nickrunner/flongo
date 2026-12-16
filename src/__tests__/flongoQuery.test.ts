import { describe, it, expect, beforeEach } from "vitest";
import { ObjectId } from "mongodb";
import { EARTH_RADIUS_METERS, FlongoQuery, FlongoQueryBuilder } from "../flongoQuery";
import { SortDirection, Logic } from "../types";

describe("FlongoQuery", () => {
  let query: FlongoQuery;

  beforeEach(() => {
    query = new FlongoQuery();
  });

  describe("Basic Query Building", () => {
    it("should create an empty query by default", () => {
      const built = query.build();
      expect(built).toEqual({});
    });

    it("should handle simple where clause", () => {
      const built = query.where("name").eq("John").build();
      expect(built).toEqual({
        name: { $eq: "John" }
      });
    });

    it("should handle multiple where clauses with AND logic", () => {
      const built = query.where("name").eq("John").and("age").gt(25).build();

      expect(built).toEqual({
        name: { $eq: "John" },
        age: { $gt: 25 }
      });
    });
  });

  describe("Comparison Operators", () => {
    it("should handle equality", () => {
      const built = query.where("status").eq("active").build();
      expect(built).toEqual({
        status: { $eq: "active" }
      });
    });

    it("should handle not equal", () => {
      const built = query.where("status").neq("deleted").build();
      expect(built).toEqual({
        status: { $ne: "deleted" }
      });
    });

    it("should handle less than", () => {
      const built = query.where("age").lt(30).build();
      expect(built).toEqual({
        age: { $lt: 30 }
      });
    });

    it("should handle less than or equal", () => {
      const built = query.where("age").ltEq(30).build();
      expect(built).toEqual({
        age: { $lte: 30 }
      });
    });

    it("should handle greater than", () => {
      const built = query.where("age").gt(18).build();
      expect(built).toEqual({
        age: { $gt: 18 }
      });
    });

    it("should handle greater than or equal", () => {
      const built = query.where("age").gtEq(18).build();
      expect(built).toEqual({
        age: { $gte: 18 }
      });
    });

    it("should remove expression when value is falsy", () => {
      const built = query.where("name").eq(null).build();
      expect(built).toEqual({});
    });
  });

  describe("Array Operators", () => {
    it("should handle array contains", () => {
      const built = query.where("tags").arrContains("developer").build();
      expect(built).toEqual({
        tags: "developer"
      });
    });

    it("should handle array contains all", () => {
      const built = query.where("skills").arrContainsAll(["js", "ts"]).build();
      expect(built).toEqual({
        skills: { $all: ["js", "ts"] }
      });
    });

    it("should handle array contains any", () => {
      const built = query.where("tags").arrContainsAny(["developer", "designer"]).build();
      expect(built).toEqual({
        tags: { $in: ["developer", "designer"] }
      });
    });

    it("should remove expression when arrContainsAny gets empty array", () => {
      const built = query.where("tags").arrContainsAny([]).build();
      expect(built).toEqual({});
    });

    it("should handle in operator", () => {
      const built = query.where("id").in(["1", "2", "3"]).build();
      expect(built).toEqual({
        id: { $in: ["1", "2", "3"] }
      });
    });

    it("should handle not in operator", () => {
      const built = query.where("status").notIn(["deleted", "banned"]).build();
      expect(built).toEqual({
        status: { $nin: ["deleted", "banned"] }
      });
    });

    it("should ignore notIn with empty array", () => {
      const built = query.where("status").notIn([]).build();
      expect(built).toEqual({});
    });

    describe("elemMatch", () => {
      it("should handle elemMatch with plain object", () => {
        const built = query.where("contextRoles").elemMatch({ orgId: "org1" }).build();
        expect(built).toEqual({
          contextRoles: { $elemMatch: { orgId: "org1" } }
        });
      });

      it("should handle elemMatch with multiple conditions in object", () => {
        const built = query
          .where("contextRoles")
          .elemMatch({ orgId: "org1", role: "admin" })
          .build();
        expect(built).toEqual({
          contextRoles: { $elemMatch: { orgId: "org1", role: "admin" } }
        });
      });

      it("should handle elemMatch with FlongoQuery", () => {
        const built = query
          .where("contextRoles")
          .elemMatch(new FlongoQuery().where("orgId").eq("org1"))
          .build();
        expect(built).toEqual({
          contextRoles: { $elemMatch: { orgId: { $eq: "org1" } } }
        });
      });

      it("should handle elemMatch with FlongoQuery and multiple conditions", () => {
        const built = query
          .where("contextRoles")
          .elemMatch(new FlongoQuery().where("orgId").eq("org1").and("role").eq("admin"))
          .build();
        expect(built).toEqual({
          contextRoles: { $elemMatch: { orgId: { $eq: "org1" }, role: { $eq: "admin" } } }
        });
      });

      it("should handle elemMatch with comparison operators in FlongoQuery", () => {
        const built = query
          .where("scores")
          .elemMatch(new FlongoQuery().where("value").gtEq(80).and("subject").eq("math"))
          .build();
        expect(built).toEqual({
          scores: { $elemMatch: { value: { $gte: 80 }, subject: { $eq: "math" } } }
        });
      });

      it("should handle elemMatch combined with other query conditions", () => {
        const built = query
          .where("status")
          .eq("active")
          .and("contextRoles")
          .elemMatch({ orgId: "org1" })
          .build();
        expect(built).toEqual({
          status: { $eq: "active" },
          contextRoles: { $elemMatch: { orgId: "org1" } }
        });
      });

      it("should remove expression when elemMatch gets null/undefined", () => {
        const built = query.where("contextRoles").elemMatch(undefined).build();
        expect(built).toEqual({});
      });
    });
  });

  describe("String Operators", () => {
    it("should handle starts with", () => {
      const built = query.where("name").startsWith("John").build();
      expect(built).toEqual({
        name: { $regex: "^John", $options: "i" }
      });
    });

    it("should handle ends with", () => {
      const built = query.where("email").endsWith("@gmail.com").build();
      expect(built).toEqual({
        email: { $regex: "@gmail.com$", $options: "i" }
      });
    });

    it("should handle string contains", () => {
      const built = query.where("description").strContains("developer").build();
      expect(built).toEqual({
        description: { $regex: "developer", $options: "i" }
      });
    });
  });

  describe("Range Queries", () => {
    it("should handle inRange helper", () => {
      const built = query.inRange("age", 18, 65).build();
      expect(built).toEqual({
        age: { $gte: 18, $lte: 65 }
      });
    });
  });

  describe("Geospatial Queries", () => {
    it("should handle geoWithin", () => {
      const bounds = {
        ne: { latitude: 40.7829, longitude: -73.9441 },
        sw: { latitude: 40.7489, longitude: -73.9841 }
      };

      const built = query.where("location").geoWithin(bounds).build();

      expect(built).toEqual({
        location: {
          $geoWithin: {
            $geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [-73.9441, 40.7829],
                  [-73.9441, 40.7489],
                  [-73.9841, 40.7489],
                  [-73.9841, 40.7829],
                  [-73.9441, 40.7829]
                ]
              ]
            }
          }
        }
      });
    });

    it("should remove expression when geoWithin gets no bounds", () => {
      const built = query.where("location").geoWithin().build();
      expect(built).toEqual({});
    });

    describe("geoWithinRadius", () => {
      const center = { latitude: 42.96, longitude: -85.67 };
      const rect = {
        ne: { latitude: 43, longitude: -85.6 },
        sw: { latitude: 42.9, longitude: -85.7 }
      };
      const rectGeoWithin = {
        $geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-85.6, 43],
              [-85.6, 42.9],
              [-85.7, 42.9],
              [-85.7, 43],
              [-85.6, 43]
            ]
          ]
        }
      };

      it("uses MongoDB's earth radius (6378.1 km)", () => {
        expect(EARTH_RADIUS_METERS).toBe(6_378_100);
      });

      it("builds $centerSphere with [lng, lat] and the radius in radians", () => {
        const built = query.where("location").geoWithinRadius(center, 16_093.44).build();
        expect(built).toEqual({
          location: {
            $geoWithin: { $centerSphere: [[-85.67, 42.96], 16_093.44 / EARTH_RADIUS_METERS] }
          }
        });
        const radians = (built as any).location.$geoWithin.$centerSphere[1];
        expect(radians * 6378.1).toBeCloseTo(16.09344, 10); // km
      });

      it("chains with other conditions", () => {
        const built = query
          .where("location").geoWithinRadius(center, 1000)
          .and("status").eq("active")
          .build();
        expect(built).toEqual({
          location: { $geoWithin: { $centerSphere: [[-85.67, 42.96], 1000 / EARTH_RADIUS_METERS] } },
          status: { $eq: "active" }
        });
      });

      it("drops the clause when center or radius is undefined", () => {
        expect(query.where("location").geoWithinRadius().build()).toEqual({});
        expect(new FlongoQuery().where("location").geoWithinRadius(center).build()).toEqual({});
        expect(
          new FlongoQuery().where("location").geoWithinRadius(undefined, 1000).build()
        ).toEqual({});
        expect(
          new FlongoQuery()
            .where("location").geoWithinRadius(undefined, undefined)
            .and("status").eq("active")
            .build()
        ).toEqual({ status: { $eq: "active" } });
      });

      it.each([0, -1, NaN, Infinity, -Infinity])("throws on radius %s", (radius) => {
        expect(() => query.where("location").geoWithinRadius(center, radius)).toThrow(
          /radiusMeters must be a finite number greater than 0/
        );
      });

      it.each([90.01, -90.01, NaN])("throws on latitude %s", (latitude) => {
        expect(() =>
          query.where("location").geoWithinRadius({ latitude, longitude: 0 }, 1000)
        ).toThrow(/latitude must be between -90 and 90/);
      });

      it.each([180.01, -180.01, Infinity])("throws on longitude %s", (longitude) => {
        expect(() =>
          query.where("location").geoWithinRadius({ latitude: 0, longitude }, 1000)
        ).toThrow(/longitude must be between -180 and 180/);
      });

      it("accepts the boundary coordinates", () => {
        expect(() =>
          new FlongoQuery().where("l").geoWithinRadius({ latitude: 90, longitude: -180 }, 1)
        ).not.toThrow();
        expect(() =>
          new FlongoQuery().where("l").geoWithinRadius({ latitude: -90, longitude: 180 }, 1)
        ).not.toThrow();
      });

      it("ANDs a rectangle and a circle on the same field instead of overwriting", () => {
        const built = query
          .where("location").geoWithin(rect)
          .and("location").geoWithinRadius(center, 1000)
          .build();
        expect(built).toEqual({
          location: { $geoWithin: rectGeoWithin },
          $and: [
            {
              location: {
                $geoWithin: { $centerSphere: [[-85.67, 42.96], 1000 / EARTH_RADIUS_METERS] }
              }
            }
          ]
        });
      });

      it("keeps andQuery sub-queries alongside stacked same-field clauses", () => {
        const built = query
          .where("location").geoWithinRadius(center, 1000)
          .and("location").geoWithin(rect)
          .andQuery(new FlongoQuery().where("status").eq("active"))
          .build();
        expect(built).toEqual({
          location: {
            $geoWithin: { $centerSphere: [[-85.67, 42.96], 1000 / EARTH_RADIUS_METERS] }
          },
          $and: [{ location: { $geoWithin: rectGeoWithin } }, { status: { $eq: "active" } }]
        });
      });

      it("still merges different operators on the same field", () => {
        const built = query
          .where("location").geoWithinRadius(center, 1000)
          .and("location").set("$exists", true)
          .build();
        expect(built).toEqual({
          location: {
            $geoWithin: { $centerSphere: [[-85.67, 42.96], 1000 / EARTH_RADIUS_METERS] },
            $exists: true
          }
        });
      });

      it("works inside or() sub-queries", () => {
        const built = query
          .or(new FlongoQuery().where("location").geoWithinRadius(center, 1000))
          .or(new FlongoQuery().where("remote").eq(true))
          .build();
        expect(built).toEqual({
          $or: [
            {
              location: {
                $geoWithin: { $centerSphere: [[-85.67, 42.96], 1000 / EARTH_RADIUS_METERS] }
              }
            },
            { remote: { $eq: true } }
          ]
        });
      });
    });

    it("should handle near query", () => {
      const center = { latitude: 42.96, longitude: -85.67 };
      const built = query.where("location").near(center, 500).build();

      expect(built).toEqual({
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [-85.67, 42.96]
            },
            $maxDistance: 500
          }
        }
      });
    });

    it("should chain near with other conditions", () => {
      const center = { latitude: 40.7589, longitude: -73.9851 };
      const built = query
        .where("location").near(center, 1000)
        .and("status").eq("active")
        .build();

      expect(built).toEqual({
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [-73.9851, 40.7589]
            },
            $maxDistance: 1000
          }
        },
        status: { $eq: "active" }
      });
    });

    it("should handle inRadius with geohash bounds", () => {
      const center = { latitude: 40.7589, longitude: -73.9851 };
      const radius = 1000;

      const builtQuery = query.inRadius("geohash", center, radius);

      // Should have OR queries for geohash bounds
      expect(builtQuery.orQueries.length).toBeGreaterThan(0);
      expect(builtQuery.orderField).toBe("geohash");
      expect(builtQuery.orderDirection).toBe(SortDirection.Ascending);
    });
  });

  describe("ObjectId Handling", () => {
    it("should handle single _id query", () => {
      const built = query.where("_id").eq("507f1f77bcf86cd799439011").build();
      expect(built._id?.toString()).toBe("507f1f77bcf86cd799439011");
    });

    it("should handle multiple _id query", () => {
      const ids = ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"];
      const built = query.where("_id").in(ids).build();

      expect(built._id.$in).toHaveLength(2);
      expect(built._id.$in[0].toString()).toBe(ids[0]);
      expect(built._id.$in[1].toString()).toBe(ids[1]);
    });

    it("should build byte-identical output for an _id-only query", () => {
      const id = "507f1f77bcf86cd799439011";
      const built = query.where("_id").eq(id).build();

      // Exactly {_id: ObjectId(id)} — no extra keys, direct ObjectId value.
      expect(Object.keys(built)).toEqual(["_id"]);
      expect(built._id).toBeInstanceOf(ObjectId);
      expect(built._id.toString()).toBe(id);
    });

    it("should compose a single _id clause with other field clauses", () => {
      const id = "507f1f77bcf86cd799439011";
      const built = query.where("_id").eq(id).and("status").eq("active").build();

      expect(built._id).toBeInstanceOf(ObjectId);
      expect(built._id.toString()).toBe(id);
      expect(built.status).toEqual({ $eq: "active" });
    });

    it("should compose an _id $in clause with other field clauses (semi-join shape)", () => {
      const ids = ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"];
      const built = query
        .where("_id")
        .in(ids)
        .and("status")
        .eq("Accepted")
        .and("enable")
        .eq(true)
        .build();

      expect(built._id.$in.map((o: ObjectId) => o.toString())).toEqual(ids);
      expect(built.status).toEqual({ $eq: "Accepted" });
      expect(built.enable).toEqual({ $eq: true });
    });

    it("should keep clauses added before an _id clause", () => {
      const ids = ["507f1f77bcf86cd799439011"];
      const built = query.where("status").eq("active").and("_id").in(ids).build();

      expect(built.status).toEqual({ $eq: "active" });
      expect(built._id.$in[0].toString()).toBe(ids[0]);
    });

    it("should still support the andQuery sub-query pattern for _id (back-compat)", () => {
      const ids = ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"];
      const built = query
        .where("status")
        .eq("active")
        .andQuery(new FlongoQuery().where("_id").in(ids))
        .build();

      expect(built.status).toEqual({ $eq: "active" });
      expect(built.$and).toHaveLength(1);
      expect(built.$and[0]._id.$in.map((o: ObjectId) => o.toString())).toEqual(ids);
    });
  });

  describe("Logical Operators", () => {
    it("should handle OR queries", () => {
      const built = query
        .where("status")
        .eq("active")
        .or(new FlongoQuery().where("featured").eq(true))
        .build();

      expect(built).toEqual({
        status: { $eq: "active" },
        $or: [{ featured: { $eq: true } }]
      });
    });

    it("should handle multiple OR queries", () => {
      const built = query
        .where("status")
        .eq("active")
        .or(new FlongoQuery().where("featured").eq(true))
        .or(new FlongoQuery().where("priority").eq("high"))
        .build();

      expect(built.$or).toHaveLength(2);
    });

    it("should handle AND queries", () => {
      const subQuery = new FlongoQuery().where("verified").eq(true);
      const built = query.where("status").eq("active").andQuery(subQuery).build();

      expect(built).toEqual({
        status: { $eq: "active" },
        $and: [{ verified: { $eq: true } }]
      });
    });

    it("should add AND query and return this for chaining", () => {
      const emptyQuery = new FlongoQuery();
      const subQuery = new FlongoQuery().where("verified").eq(true);

      const result = emptyQuery.andQuery(subQuery);
      const built = emptyQuery.build();

      expect(result).toBe(emptyQuery); // Returns this query for chaining
      expect(built).toEqual({
        $and: [{ verified: { $eq: true } }]
      }); // AND query is added even to empty query
    });
  });

  describe("Sorting", () => {
    it("should handle orderBy", () => {
      query.orderBy("createdAt", SortDirection.Descending);

      expect(query.orderField).toBe("createdAt");
      expect(query.orderDirection).toBe(SortDirection.Descending);
    });

    it("should build sort options", () => {
      query.orderBy("name", SortDirection.Ascending);
      const options = query.buildOptions();

      expect(options.sort).toEqual({
        name: 1
      });
    });

    it("should build descending sort options", () => {
      query.orderBy("createdAt", SortDirection.Descending);
      const options = query.buildOptions();

      expect(options.sort).toEqual({
        createdAt: -1
      });
    });

    it("should append a tiebreaker with thenBy", () => {
      query
        .orderBy("featured", SortDirection.Descending)
        .thenBy("_id", SortDirection.Ascending);

      const options = query.buildOptions();

      expect(options.sort).toEqual({
        featured: -1,
        _id: 1
      });
      // Key insertion order must be preserved (primary first, then tiebreaker)
      expect(Object.keys(options.sort as object)).toEqual(["featured", "_id"]);
    });

    it("should support three-level sorting in order", () => {
      query
        .orderBy("featured", SortDirection.Descending)
        .thenBy("createdAt", SortDirection.Descending)
        .thenBy("_id", SortDirection.Ascending);

      const options = query.buildOptions();

      expect(Object.keys(options.sort as object)).toEqual([
        "featured",
        "createdAt",
        "_id"
      ]);
      expect(options.sort).toEqual({
        featured: -1,
        createdAt: -1,
        _id: 1
      });
    });

    it("should treat thenBy as primary when no orderBy was called", () => {
      query.thenBy("_id", SortDirection.Ascending);

      expect(query.orderField).toBe("_id");
      expect(query.orderDirection).toBe(SortDirection.Ascending);
      expect(query.buildOptions().sort).toEqual({ _id: 1 });
    });

    it("should reset tiebreakers when orderBy is called again", () => {
      query
        .orderBy("featured", SortDirection.Descending)
        .thenBy("_id", SortDirection.Ascending)
        .orderBy("name", SortDirection.Ascending);

      expect(query.buildOptions().sort).toEqual({ name: 1 });
      expect(query.orderField).toBe("name");
    });

    it("should de-dupe a repeated thenBy field (last direction wins, position kept)", () => {
      query
        .orderBy("featured", SortDirection.Descending)
        .thenBy("_id", SortDirection.Ascending)
        .thenBy("_id", SortDirection.Descending);

      const options = query.buildOptions();

      expect(Object.keys(options.sort as object)).toEqual(["featured", "_id"]);
      expect(options.sort).toEqual({
        featured: -1,
        _id: -1
      });
    });

    it("should keep orderField/orderDirection reflecting the primary sort key", () => {
      query
        .orderBy("featured", SortDirection.Descending)
        .thenBy("_id", SortDirection.Ascending);

      expect(query.orderField).toBe("featured");
      expect(query.orderDirection).toBe(SortDirection.Descending);
    });

    it("should produce the previous single-orderBy sort shape (back-compat)", () => {
      query.orderBy("createdAt", SortDirection.Descending);

      // Byte-identical to the pre-thenBy output: a single-key sort object.
      expect(query.buildOptions().sort).toEqual({ createdAt: -1 });
    });
  });

  describe("Random sort (orderByRandom)", () => {
    const SHUFFLE = FlongoQuery.SHUFFLE_FIELD;

    // Extract the single-key operator stage of the given type from a pipeline.
    const stage = (pipeline: any[], key: string) => pipeline.find((s) => key in s)?.[key];

    it("should not carry a random sort by default", () => {
      expect(query.hasRandomSort()).toBe(false);
    });

    it("should flag a random sort once orderByRandom is called", () => {
      query.orderByRandom(42);
      expect(query.hasRandomSort()).toBe(true);
    });

    it("should normalize number and string seeds to the same hash input", () => {
      const num = new FlongoQuery().orderByRandom(1).buildPipeline();
      const str = new FlongoQuery().orderByRandom("1").buildPipeline();
      expect(stage(num, "$addFields")).toEqual(stage(str, "$addFields"));
    });

    it("should build a pipeline: match, addFields hash, sort, project", () => {
      const pipeline = query.where("enable").eq(true).orderByRandom("seed-1").buildPipeline();

      expect(stage(pipeline, "$match")).toEqual({ enable: { $eq: true } });
      expect(stage(pipeline, "$addFields")).toEqual({
        [SHUFFLE]: {
          $toHashedIndexKey: { $concat: [{ $toString: "$_id" }, ":", "seed-1"] }
        }
      });
      // No pagination supplied -> no skip/limit stages.
      expect(stage(pipeline, "$skip")).toBeUndefined();
      expect(stage(pipeline, "$limit")).toBeUndefined();
      // Internal shuffle field is projected out.
      expect(stage(pipeline, "$project")).toEqual({ [SHUFFLE]: 0 });
    });

    it("should shuffle the whole set with _id as final tiebreaker when alone", () => {
      const pipeline = query.orderByRandom(7).buildPipeline();
      expect(stage(pipeline, "$sort")).toEqual({ [SHUFFLE]: 1, _id: 1 });
      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([SHUFFLE, "_id"]);
    });

    it("should slot the shuffle after explicit sort keys declared before it", () => {
      const pipeline = query
        .orderBy("featured", SortDirection.Descending)
        .orderByRandom(7)
        .buildPipeline();

      // featured pinned on top, shuffle within each tier, _id last.
      expect(Object.keys(stage(pipeline, "$sort"))).toEqual(["featured", SHUFFLE, "_id"]);
      expect(stage(pipeline, "$sort")).toEqual({ featured: -1, [SHUFFLE]: 1, _id: 1 });
    });

    it("should slot the shuffle at its call position amongst mixed sort keys", () => {
      const pipeline = query
        .orderBy("featured", SortDirection.Descending)
        .orderByRandom(7)
        .thenBy("name", SortDirection.Ascending)
        .buildPipeline();

      // Call order: featured, random, name -> then _id tiebreaker.
      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([
        "featured",
        SHUFFLE,
        "name",
        "_id"
      ]);
    });

    it("should not duplicate _id if it is already an explicit sort key", () => {
      const pipeline = query
        .orderByRandom(7)
        .thenBy("_id", SortDirection.Descending)
        .buildPipeline();

      const sort = stage(pipeline, "$sort");
      expect(Object.keys(sort)).toEqual([SHUFFLE, "_id"]);
      // Explicit _id direction is preserved (not overwritten by the tiebreaker).
      expect(sort._id).toBe(-1);
    });

    it("should append skip/limit after the sort when paginated", () => {
      const pipeline = query.orderByRandom(7).buildPipeline({ offset: 20, count: 10 });

      expect(stage(pipeline, "$skip")).toBe(20);
      expect(stage(pipeline, "$limit")).toBe(10);
      // Ordering matters: sort must precede skip/limit for stable paging.
      const idx = (k: string) => pipeline.findIndex((s) => k in s);
      expect(idx("$sort")).toBeLessThan(idx("$skip"));
      expect(idx("$skip")).toBeLessThan(idx("$limit"));
    });

    it("should be deterministic: identical query+seed yields identical pipeline", () => {
      const a = new FlongoQuery().where("enable").eq(true).orderByRandom(99).buildPipeline();
      const b = new FlongoQuery().where("enable").eq(true).orderByRandom(99).buildPipeline();
      expect(a).toEqual(b);
    });

    it("should reshuffle when the seed changes", () => {
      const a = new FlongoQuery().orderByRandom(1).buildPipeline();
      const b = new FlongoQuery().orderByRandom(2).buildPipeline();
      expect(stage(a, "$addFields")).not.toEqual(stage(b, "$addFields"));
    });
  });

  describe("Expression sort (orderByExpr / thenByExpr)", () => {
    const EXPR0 = `${FlongoQuery.EXPR_FIELD_PREFIX}0`;
    const EXPR1 = `${FlongoQuery.EXPR_FIELD_PREFIX}1`;
    const SHUFFLE = FlongoQuery.SHUFFLE_FIELD;
    const FEATURED_EXPR = { $eq: ["$featured", true] };

    // Extract the single-key operator stage of the given type from a pipeline.
    const stage = (pipeline: any[], key: string) => pipeline.find((s) => key in s)?.[key];

    it("should not carry an expression sort by default", () => {
      expect(query.hasExprSort()).toBe(false);
      expect(query.needsPipeline()).toBe(false);
    });

    it("should flag pipeline execution once orderByExpr is called", () => {
      query.orderByExpr(FEATURED_EXPR, SortDirection.Descending);
      expect(query.hasExprSort()).toBe(true);
      expect(query.hasRandomSort()).toBe(false);
      expect(query.needsPipeline()).toBe(true);
    });

    it("should materialize the expression via $addFields and sort on it", () => {
      const pipeline = query
        .where("enable")
        .eq(true)
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .buildPipeline();

      expect(stage(pipeline, "$match")).toEqual({ enable: { $eq: true } });
      expect(stage(pipeline, "$addFields")).toEqual({ [EXPR0]: FEATURED_EXPR });
      expect(stage(pipeline, "$sort")).toEqual({ [EXPR0]: -1, _id: 1 });
      // Internal computed field is projected out.
      expect(stage(pipeline, "$project")).toEqual({ [EXPR0]: 0 });
    });

    it("should compose with thenBy field keys in call order", () => {
      const pipeline = query
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .thenBy("name", SortDirection.Ascending)
        .buildPipeline();

      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([EXPR0, "name", "_id"]);
    });

    it("should compose with orderByRandom: expr pins tiers, shuffle within", () => {
      const pipeline = query
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .orderByRandom(7)
        .buildPipeline();

      expect(stage(pipeline, "$addFields")).toMatchObject({ [EXPR0]: FEATURED_EXPR });
      expect(stage(pipeline, "$addFields")[SHUFFLE]).toBeDefined();
      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([EXPR0, SHUFFLE, "_id"]);
      // Both computed fields are projected out.
      expect(stage(pipeline, "$project")).toEqual({ [EXPR0]: 0, [SHUFFLE]: 0 });
    });

    it("should support multiple expression keys with distinct internal fields", () => {
      const secondExpr = { $ifNull: ["$rank", 0] };
      const pipeline = query
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .thenByExpr(secondExpr, SortDirection.Ascending)
        .buildPipeline();

      expect(stage(pipeline, "$addFields")).toEqual({
        [EXPR0]: FEATURED_EXPR,
        [EXPR1]: secondExpr
      });
      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([EXPR0, EXPR1, "_id"]);
    });

    it("should reset previous sort keys on orderByExpr (parity with orderBy)", () => {
      const pipeline = query
        .orderBy("createdAt", SortDirection.Descending)
        .orderByExpr(FEATURED_EXPR, SortDirection.Ascending)
        .buildPipeline();

      expect(Object.keys(stage(pipeline, "$sort"))).toEqual([EXPR0, "_id"]);
    });

    it("should exclude expression keys from find-path sort options", () => {
      query
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .thenBy("name", SortDirection.Ascending);

      // The computed field doesn't exist on the find path; only real fields sort.
      expect(query.buildOptions().sort).toEqual({ name: 1 });
    });

    it("should append skip/limit after the sort when paginated", () => {
      const pipeline = query
        .orderByExpr(FEATURED_EXPR, SortDirection.Descending)
        .buildPipeline({ offset: 10, count: 5 });

      const idx = (k: string) => pipeline.findIndex((s) => k in s);
      expect(stage(pipeline, "$skip")).toBe(10);
      expect(stage(pipeline, "$limit")).toBe(5);
      expect(idx("$sort")).toBeLessThan(idx("$skip"));
    });
  });

  describe("Pagination", () => {
    it("should build pagination options", () => {
      const pagination = { offset: 10, count: 20 };
      const options = query.buildOptions(pagination);

      expect(options.skip).toBe(10);
      expect(options.limit).toBe(20);
    });

    it("should combine sorting and pagination", () => {
      query.orderBy("name", SortDirection.Ascending);
      const pagination = { offset: 5, count: 15 };
      const options = query.buildOptions(pagination);

      expect(options).toEqual({
        skip: 5,
        limit: 15,
        sort: { name: 1 }
      });
    });
  });

  describe("Complex Queries", () => {
    it("should handle complex multi-field query", () => {
      const built = query
        .where("age")
        .gtEq(18)
        .and("age")
        .lt(65)
        .and("status")
        .eq("active")
        .and("tags")
        .arrContainsAny(["developer", "designer"])
        .and("name")
        .startsWith("J")
        .build();

      expect(built).toEqual({
        age: { $gte: 18, $lt: 65 },
        status: { $eq: "active" },
        tags: { $in: ["developer", "designer"] },
        name: { $regex: "^J", $options: "i" }
      });
    });

    it("should handle query with OR and AND logic", () => {
      const built = query
        .where("status")
        .eq("active")
        .or(new FlongoQuery().where("featured").eq(true).and("priority").eq("high"))
        .andQuery(new FlongoQuery().where("verified").eq(true))
        .build();

      expect(built).toHaveProperty("status");
      expect(built).toHaveProperty("$or");
      expect(built).toHaveProperty("$and");
    });
  });

  describe("Error Handling", () => {
    it("should handle build errors gracefully", () => {
      // Force an error by mocking expressions to throw
      const mockQuery = new FlongoQuery();
      mockQuery.expressions = null as any;

      expect(() => mockQuery.build()).not.toThrow();
    });
  });

  describe("Method Chaining", () => {
    it("should return query instance for chaining", () => {
      const result = query.where("name").eq("John").and("age").gt(18);

      expect(result).toBe(query);
      expect(result.expressions).toHaveLength(2);
    });

    it("should support fluent interface pattern", () => {
      const built = new FlongoQuery()
        .where("status")
        .eq("active")
        .and("verified")
        .eq(true)
        .and("age")
        .gtEq(18)
        .orderBy("createdAt", SortDirection.Descending)
        .build();

      expect(built).toEqual({
        status: { $eq: "active" },
        verified: { $eq: true },
        age: { $gte: 18 }
      });
    });
  });
});

describe("FlongoQueryBuilder", () => {
  it("should create a query builder with query instance", () => {
    const builder = new FlongoQueryBuilder();

    expect(builder.q).toBeInstanceOf(FlongoQuery);
    expect(builder.q.expressions).toEqual([]);
  });

  it("should allow building complex queries through builder", () => {
    const builder = new FlongoQueryBuilder();

    builder.q.where("status").eq("active").and("age").gtEq(21);

    const built = builder.q.build();

    expect(built).toEqual({
      status: { $eq: "active" },
      age: { $gte: 21 }
    });
  });
});
