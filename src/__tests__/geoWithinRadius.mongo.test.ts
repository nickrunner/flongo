/**
 * Real-MongoDB tests for `geoWithinRadius` (2dsphere index, sort, count, and
 * composition with a rectangle `geoWithin` on the same field).
 *
 * The rest of the suite mocks MongoDB, which can't evaluate geo operators, so
 * this file needs a live server and is skipped unless one is configured:
 *
 *   docker run -d --rm -p 27017:27017 --name flongo-test-mongo mongo:7
 *   FLONGO_TEST_MONGO_URL=mongodb://localhost:27017 npx vitest --run geoWithinRadius
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// setup.ts replaces ObjectId with a test double; this file talks to a real server.
vi.unmock("mongodb");

import { connectFlongo, flongoClient, flongoDb } from "../flongo";
import { FlongoCollection } from "../flongoCollection";
import { EARTH_RADIUS_METERS, FlongoQuery } from "../flongoQuery";
import { SortDirection } from "../types";

const MONGO_URL = process.env.FLONGO_TEST_MONGO_URL;
const DB_NAME = `flongo_geo_test_${process.pid}`;
const COLLECTION = "places";
const FIELD = "location";

interface Place {
  name: string;
  rank: number;
  location: { type: "Point"; coordinates: [number, number] };
}

const center = { latitude: 42.96, longitude: -85.67 };
const radiusMeters = 10_000;

/** Point `meters` from `center` along a meridian (north if positive), on Mongo's sphere. */
function northOf(meters: number, eastDegrees = 0): Place["location"] {
  const dLat = (meters / EARTH_RADIUS_METERS) * (180 / Math.PI);
  return { type: "Point", coordinates: [center.longitude + eastDegrees, center.latitude + dLat] };
}

/** Point `meters` east of `center` along its parallel, on Mongo's sphere. */
function eastOf(meters: number): Place["location"] {
  const dLng =
    (meters / (EARTH_RADIUS_METERS * Math.cos((center.latitude * Math.PI) / 180))) * (180 / Math.PI);
  return { type: "Point", coordinates: [center.longitude + dLng, center.latitude] };
}

const places: Place[] = [
  { name: "center", rank: 3, location: northOf(0) },
  { name: "inside-north", rank: 1, location: northOf(radiusMeters - 100) },
  { name: "inside-east", rank: 2, location: eastOf(radiusMeters - 100) },
  { name: "outside-north", rank: 4, location: northOf(radiusMeters + 100) },
  { name: "outside-south", rank: 5, location: northOf(-(radiusMeters + 100)) },
  { name: "far-away", rank: 6, location: northOf(500_000) }
];

describe.skipIf(!MONGO_URL)("geoWithinRadius against a real MongoDB", () => {
  let collection: FlongoCollection<Place>;

  beforeAll(async () => {
    await connectFlongo({ connectionString: MONGO_URL!, dbName: DB_NAME });
    await flongoDb.collection(COLLECTION).createIndex({ [FIELD]: "2dsphere" });
    await flongoDb.collection(COLLECTION).insertMany(places.map((p) => ({ ...p })));
    collection = new FlongoCollection<Place>(COLLECTION);
  });

  afterAll(async () => {
    if (flongoDb) await flongoDb.dropDatabase();
    if (flongoClient) await flongoClient.close();
  });

  const names = (docs: Place[]) => docs.map((d) => d.name);

  it("matches only points inside the radius, honoring a custom sort", async () => {
    const query = new FlongoQuery()
      .where(FIELD)
      .geoWithinRadius(center, radiusMeters)
      .orderBy("rank", SortDirection.Descending);

    const docs = await collection.getAll(query);
    expect(names(docs)).toEqual(["center", "inside-east", "inside-north"]);

    const ascending = await collection.getAll(
      new FlongoQuery()
        .where(FIELD)
        .geoWithinRadius(center, radiusMeters)
        .orderBy("name", SortDirection.Ascending)
    );
    expect(names(ascending)).toEqual(["center", "inside-east", "inside-north"].sort());
  });

  it("works in count() and agrees with getAll", async () => {
    const query = new FlongoQuery().where(FIELD).geoWithinRadius(center, radiusMeters);
    const [docs, count] = await Promise.all([collection.getAll(query), collection.count(query)]);
    expect(count).toBe(3);
    expect(count).toBe(docs.length);
  });

  it("uses the 2dsphere index", async () => {
    const filter = new FlongoQuery().where(FIELD).geoWithinRadius(center, radiusMeters).build();
    const plan = await flongoDb.collection(COLLECTION).find(filter).explain("queryPlanner");
    expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain("IXSCAN");
  });

  it("ANDs with a rectangle geoWithin on the same field", async () => {
    // Rectangle covers the center and the northern half of the circle, excluding inside-east.
    const bounds = {
      ne: { latitude: center.latitude + 1, longitude: center.longitude + 0.01 },
      sw: { latitude: center.latitude - 0.01, longitude: center.longitude - 0.01 }
    };
    const build = () =>
      new FlongoQuery()
        .where(FIELD)
        .geoWithin(bounds)
        .and(FIELD)
        .geoWithinRadius(center, radiusMeters)
        .orderBy("rank", SortDirection.Ascending);

    const docs = await collection.getAll(build());
    const count = await collection.count(build());
    // The rectangle alone would also match outside-north; the circle alone would match inside-east.
    expect(names(docs)).toEqual(["inside-north", "center"]);
    expect(count).toBe(2);

    const rectOnly = await collection.count(new FlongoQuery().where(FIELD).geoWithin(bounds));
    expect(rectOnly).toBe(3);
  });

  it("drops the clause when the radius is undefined", async () => {
    const count = await collection.count(new FlongoQuery().where(FIELD).geoWithinRadius(center));
    expect(count).toBe(places.length);
  });
});
