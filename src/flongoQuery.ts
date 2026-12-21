/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Bounds,
  Coordinates,
  Pagination,
  ColExpression,
  ColRange,
  ICollectionQuery,
  Logic,
  Sort,
  SortDirection
} from "./types";
import { geohashQueryBounds } from "geofire-common";
import { Document, Filter, FindOptions, ObjectId } from "mongodb";

/**
 * Earth's equatorial radius in meters, the value MongoDB's docs use to convert
 * distances to radians for `$centerSphere` (6378.1 km). Used by
 * {@link FlongoQuery.geoWithinRadius}; exported so callers convert other units
 * (e.g. miles → meters) against the same model of the earth.
 */
export const EARTH_RADIUS_METERS = 6_378_100;

/**
 * Operators whose repeats on the same field must all hold. A second clause with
 * one of these on a field that already has it is ANDed in rather than merged,
 * because merging the operator maps would let the second overwrite the first.
 */
const STACKABLE_FIELD_OPERATORS = new Set(["$geoWithin"]);

/**
 * FlongoQuery provides a fluent, chainable interface for building MongoDB queries
 * similar to Firestore's query API. It allows developers to construct complex queries
 * using method chaining rather than building MongoDB filter objects manually.
 *
 * Example usage:
 * ```typescript
 * const query = new FlongoQuery()
 *   .where('age').gtEq(18)
 *   .and('status').eq('active')
 *   .and('tags').arrContainsAny(['developer', 'designer'])
 *   .orderBy('createdAt', SortDirection.Descending);
 * ```
 */
export class FlongoQuery implements ICollectionQuery {
  /** Array of field expressions (where conditions) */
  public expressions: ColExpression[] = [];

  /** Array of range queries (currently unused but reserved for future features) */
  public ranges: ColRange[] = [];

  /**
   * Ordered list of sort keys. The first entry is the primary sort, subsequent
   * entries act as tiebreakers (in order). Populated by `orderBy()`/`thenBy()`.
   */
  public sorts: Sort[] = [];

  /**
   * Normalized seed for a deterministic random sort, set by `orderByRandom()`.
   * `undefined` means the query has no random sort and executes via the normal
   * `find` path. When present, the query must execute via an aggregation
   * pipeline (see `buildPipeline`). Requires MongoDB server >= 8.0.
   */
  public randomSeed?: string;

  /**
   * The position of the random sort within the sort-key order, captured as
   * `sorts.length` at the time `orderByRandom()` was called. Explicit sort keys
   * added before this index sort ahead of the shuffle; those added at/after it
   * sort behind it. `undefined` when there is no random sort.
   */
  public randomSortPosition?: number;

  /** Internal computed field used to carry the per-document shuffle hash. */
  public static readonly SHUFFLE_FIELD = "__flongoShuffle";

  /** Prefix of internal computed fields backing expression sort keys. */
  public static readonly EXPR_FIELD_PREFIX = "__flongoSortExpr";

  /**
   * Primary sort field, derived from `sorts[0]`.
   * @deprecated Retained for backward compatibility; use `sorts`.
   */
  public get orderField(): string | undefined {
    return this.sorts[0]?.field;
  }

  /**
   * Primary sort direction, derived from `sorts[0]`.
   * @deprecated Retained for backward compatibility; use `sorts`.
   */
  public get orderDirection(): SortDirection | undefined {
    return this.sorts[0]?.direction;
  }

  /** Array of queries to be combined with OR logic */
  public orQueries: FlongoQuery[] = [];

  /** Array of queries to be combined with AND logic */
  public andQueries: FlongoQuery[] = [];

  /**
   * Gets the most recently added expression for method chaining
   * @private
   * @returns The last expression in the expressions array
   */
  private exp(): ColExpression {
    return this.expressions[this.expressions.length - 1];
  }

  /**
   * Sets the operator and value for the most recent expression
   * If value is null or undefined, removes the last expression (allows for conditional chaining)
   * @private
   * @param op - MongoDB operator (e.g., '$eq', '$gt', '$in')
   * @param val - Value to compare against
   * @returns This query instance for chaining
   */
  public set(op?: string, val?: any): FlongoQuery {
    if (val === null || val === undefined) {
      // Remove the expression if no value is provided
      // This allows conditional chaining like .where('field').eq(maybeUndefinedValue)
      this.expressions.pop();
      return this;
    }
    this.exp().op = op;
    this.exp().val = val;

    return this;
  }

  /**
   * Helper method to handle empty/invalid values by removing the last expression
   * @private
   * @returns This query instance for chaining
   */
  private handleEmptyValue(): FlongoQuery {
    this.expressions.pop();
    return this;
  }

  /**
   * Sets a range query on a field (currently unused but reserved for future features)
   * @param key - Field name to query
   * @param start - Start value of the range
   * @param end - End value of the range
   * @param orderField - Field to order by for range queries
   */
  public setRange(key: string, start: any, end: any, orderField: string) {
    this.orderBy(orderField);
    this.ranges.push({ key: key, start: start, end: end });
  }

  /**
   * Starts a new where clause for the specified field
   * @param key - Field name to query
   * @returns This query instance for chaining
   */
  public where(key: string): FlongoQuery {
    this.expressions.push(new ColExpression(key));
    return this;
  }

  /**
   * Alias for where() - adds another field constraint with AND logic
   * @param key - Field name to query
   * @returns This query instance for chaining
   */
  public and(key: string): FlongoQuery {
    this.where(key);
    return this;
  }

  // ===========================================
  // COMPARISON OPERATORS
  // ===========================================

  /**
   * Adds equality constraint to the current field
   * @param val - Value to match exactly
   * @returns This query instance for chaining
   */
  public eq(val?: any): FlongoQuery {
    return this.set("$eq", val);
  }

  /**
   * Adds not-equal constraint to the current field
   * @param val - Value to exclude
   * @returns This query instance for chaining
   */
  public neq(val?: any): FlongoQuery {
    return this.set("$ne", val);
  }

  /**
   * Adds less-than constraint to the current field
   * @param val - Upper bound (exclusive)
   * @returns This query instance for chaining
   */
  public lt(val?: any): FlongoQuery {
    return this.set("$lt", val);
  }

  /**
   * Adds less-than-or-equal constraint to the current field
   * @param val - Upper bound (inclusive)
   * @returns This query instance for chaining
   */
  public ltEq(val?: any): FlongoQuery {
    return this.set("$lte", val);
  }

  /**
   * Adds greater-than constraint to the current field
   * @param val - Lower bound (exclusive)
   * @returns This query instance for chaining
   */
  public gt(val?: any): FlongoQuery {
    return this.set("$gt", val);
  }

  /**
   * Adds greater-than-or-equal constraint to the current field
   * @param val - Lower bound (inclusive)
   * @returns This query instance for chaining
   */
  public gtEq(val?: any): FlongoQuery {
    return this.set("$gte", val);
  }

  // ===========================================
  // ARRAY OPERATORS
  // ===========================================

  /**
   * Checks if array field contains the specified value
   * @param val - Value that must be present in the array
   * @returns This query instance for chaining
   */
  public arrContains(val?: any): FlongoQuery {
    return this.set(undefined, val);
  }

  /**
   * Checks if array field contains all of the specified values
   * @param val - Array of values that must all be present
   * @returns This query instance for chaining
   */
  public arrContainsAll(val?: any): FlongoQuery {
    return this.set("$all", val);
  }

  /**
   * Checks if array field contains any of the specified values
   * If empty array is provided, removes the expression
   * @param val - Array of values, any of which may be present
   * @returns This query instance for chaining
   */
  public arrContainsAny(val?: any[]): FlongoQuery {
    return val?.length ? this.set("$in", val) : this.handleEmptyValue();
  }

  /**
   * Matches array elements that satisfy all specified conditions.
   * Use this to query objects within arrays by their properties.
   *
   * @example
   * // Find users with a contextRole where orgId is 'org1'
   * query.where('contextRoles').elemMatch({ orgId: 'org1' })
   *
   * @example
   * // Find users with a contextRole where orgId is 'org1' AND role is 'admin'
   * query.where('contextRoles').elemMatch({ orgId: 'org1', role: 'admin' })
   *
   * @example
   * // Using fluent API for conditions (supports all FlongoQuery operators)
   * query.where('contextRoles').elemMatch(
   *   new FlongoQuery().where('orgId').eq('org1').and('role').eq('admin')
   * )
   *
   * @example
   * // Using comparison operators
   * query.where('scores').elemMatch(
   *   new FlongoQuery().where('value').gtEq(80).and('subject').eq('math')
   * )
   *
   * @param conditions - Object with field/value pairs or a FlongoQuery instance
   * @returns This query instance for chaining
   */
  public elemMatch(conditions?: Record<string, any> | FlongoQuery): FlongoQuery {
    return this.set("$elemMatch", conditions);
  }

  // ===========================================
  // STRING OPERATORS
  // ===========================================

  /**
   * Adds case-insensitive string starts-with constraint
   * @param val - String prefix to match
   * @returns This query instance for chaining
   */
  public startsWith(val: string): FlongoQuery {
    return this.set("$regex", "^" + val);
  }

  /**
   * Adds case-insensitive string ends-with constraint
   * @param val - String suffix to match
   * @returns This query instance for chaining
   */
  public endsWith(val: string): FlongoQuery {
    return this.set("$regex", val + "$");
  }

  /**
   * Adds case-insensitive string contains constraint
   * @param val - Substring to search for
   * @returns This query instance for chaining
   */
  public strContains(val: string): FlongoQuery {
    return this.set("$regex", val);
  }

  /**
   * Helper method to apply comparison operators with null/empty checks
   * @private
   * @param op - MongoDB operator
   * @param val - Array of values
   * @returns This query instance for chaining
   */
  private applyComparisonOperator(op: string, val?: any[]): FlongoQuery {
    if (val) {
      this.set(op, val);
    } else {
      // Remove expression if no values provided
      this.expressions.pop();
    }
    return this;
  }

  /**
   * Checks if field value is in the provided array
   * @param val - Array of possible values
   * @returns This query instance for chaining
   */
  public in(val?: any[]): FlongoQuery {
    return val?.length ? this.applyComparisonOperator("$in", val) : this.handleEmptyValue();
  }

  /**
   * Checks if field value is NOT in the provided array
   * @param val - Array of values to exclude
   * @returns This query instance for chaining
   */
  public notIn(val?: any[]): FlongoQuery {
    return val?.length ? this.applyComparisonOperator("$nin", val) : this.handleEmptyValue();
  }

  /**
   * Convenience method for range queries (field >= min AND field <= max)
   * @param key - Field name
   * @param min - Minimum value (inclusive)
   * @param max - Maximum value (inclusive)
   * @returns This query instance for chaining
   */
  public inRange(key: string, min: any, max: any): FlongoQuery {
    return this.where(key).gtEq(min).and(key).ltEq(max);
  }

  // ===========================================
  // GEOSPATIAL OPERATORS
  // ===========================================

  /**
   * Firestore-era radius search over a **geohash string field**.
   *
   * Uses geofire-common to compute geohash prefix ranges covering the circle and
   * ORs one range query per prefix. Caveats:
   * - **Approximate**: the ranges cover a superset of the circle, so points
   *   outside the radius (near its edge) can match.
   * - **Overrides the sort**: calls `orderBy(key)`, wiping any sort set earlier.
   * - Needs a geohash field (with an ordinary index), not a GeoJSON field with a
   *   2dsphere index, and occupies the query's `$or`.
   *
   * To filter by distance on a GeoJSON field, use
   * {@link FlongoQuery.geoWithinRadius} instead.
   *
   * @param key - Field containing geohash data
   * @param center - Center point coordinates
   * @param radius - Search radius in meters
   * @returns This query instance for chaining
   */
  public inRadius(key: string, center: Coordinates, radius: number): FlongoQuery {
    // Generate geohash bounds for the given center and radius
    const geoBounds = geohashQueryBounds([center.latitude, center.longitude], radius);

    // Order by geohash field for optimal query performance
    this.orderBy(key, SortDirection.Ascending);

    // Create OR queries for each geohash bound range
    for (const b of geoBounds) {
      this.or(new FlongoQuery().inRange(key, b[0], b[1]));
    }
    return this;
  }

  /**
   * Performs geospatial query within rectangular bounds
   * Creates a GeoJSON polygon from the provided bounds.
   *
   * Can be combined with {@link FlongoQuery.geoWithinRadius} (or another
   * `geoWithin`) on the same field: the clauses are ANDed, so documents must
   * satisfy all of them.
   *
   * @param bounds - Rectangular bounds with northeast and southwest corners
   * @returns This query instance for chaining
   */
  public geoWithin(bounds?: Bounds): FlongoQuery {
    if (bounds) {
      // Create GeoJSON polygon from bounds
      // MongoDB requires coordinates in [longitude, latitude] format
      // Polygon must be closed (first and last coordinates identical)
      this.set("$geoWithin", {
        $geometry: {
          type: "Polygon",
          coordinates: [
            [
              [bounds.ne.longitude, bounds.ne.latitude], // Top-right
              [bounds.ne.longitude, bounds.sw.latitude], // Bottom-right
              [bounds.sw.longitude, bounds.sw.latitude], // Bottom-left
              [bounds.sw.longitude, bounds.ne.latitude], // Top-left
              [bounds.ne.longitude, bounds.ne.latitude] // Close polygon
            ]
          ]
        }
      });
    } else {
      // Remove expression if no bounds provided
      this.expressions.pop();
    }

    return this;
  }

  /**
   * Performs a proximity query using MongoDB's `$near` operator.
   * Requires a 2dsphere index on the target field.
   *
   * Caveats:
   * - **Sorts by distance** (nearest first); MongoDB ignores any other sort you set.
   * - **Can't be counted**: `countDocuments` (and so `count()`) rejects `$near`.
   * - **Can't be used inside `$or`** (`or()` sub-queries).
   *
   * To filter by distance without those restrictions, use
   * {@link FlongoQuery.geoWithinRadius}.
   *
   * @param center - Center point coordinates
   * @param maxDistanceMeters - Maximum distance in meters
   * @returns This query instance for chaining
   */
  public near(center: Coordinates, maxDistanceMeters: number): FlongoQuery {
    this.set("$near", {
      $geometry: {
        type: "Point",
        coordinates: [center.longitude, center.latitude]
      },
      $maxDistance: maxDistanceMeters
    });
    return this;
  }

  /**
   * Filters to documents whose GeoJSON field lies within `radiusMeters` of
   * `center`, using `$geoWithin` with `$centerSphere` (spherical geometry).
   *
   * Unlike {@link FlongoQuery.near} it is a pure filter: it keeps the caller's
   * sort, works in `count()`, and can be used inside `or()`. Unlike
   * {@link FlongoQuery.inRadius} it is exact and uses a 2dsphere index
   * (recommended, though `$geoWithin` works without one).
   *
   * If `center` or `radiusMeters` is undefined the clause is dropped, like
   * `geoWithin()` with no bounds, so optional filters chain cleanly. Combined
   * with `geoWithin(bounds)` on the same field, both must hold.
   *
   * @example
   * ```typescript
   * query.where("location").geoWithinRadius({ latitude: 42.96, longitude: -85.67 }, 25 * 1609.344);
   * // { location: { $geoWithin: { $centerSphere: [[-85.67, 42.96], 40233.6 / EARTH_RADIUS_METERS] } } }
   * ```
   *
   * @param center - Center point coordinates
   * @param radiusMeters - Radius in meters (finite, > 0)
   * @returns This query instance for chaining
   * @throws Error if the radius is not a finite positive number or the center is
   *   out of range (latitude outside ±90, longitude outside ±180)
   */
  public geoWithinRadius(center?: Coordinates, radiusMeters?: number): FlongoQuery {
    if (center === undefined || center === null || radiusMeters === undefined || radiusMeters === null) {
      this.expressions.pop();
      return this;
    }
    if (typeof radiusMeters !== "number" || !Number.isFinite(radiusMeters) || radiusMeters <= 0) {
      throw new Error(
        `geoWithinRadius: radiusMeters must be a finite number greater than 0 (got ${radiusMeters})`
      );
    }
    const { latitude, longitude } = center;
    if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      throw new Error(`geoWithinRadius: latitude must be between -90 and 90 (got ${latitude})`);
    }
    if (
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error(`geoWithinRadius: longitude must be between -180 and 180 (got ${longitude})`);
    }
    return this.set("$geoWithin", {
      // MongoDB requires [longitude, latitude]; the radius is in radians
      $centerSphere: [[longitude, latitude], radiusMeters / EARTH_RADIUS_METERS]
    });
  }

  // ===========================================
  // SORTING
  // ===========================================

  /**
   * Sets the primary sort field and direction, resetting any previously
   * configured sort keys (including tiebreakers added via `thenBy`).
   * @param field - Field name to sort by
   * @param direction - Sort direction (ascending or descending)
   * @returns This query instance for chaining
   */
  public orderBy(field?: string, direction?: SortDirection): FlongoQuery {
    this.sorts = field ? [{ field, direction }] : [];
    return this;
  }

  /**
   * Appends a secondary (tertiary, …) sort key used as a tiebreaker after the
   * primary `orderBy` field. Sort keys are applied in the order they are added,
   * which is what makes deterministic pagination possible (e.g. appending a
   * unique `_id` tiebreaker so `skip`/`limit` pages don't overlap).
   *
   * If called before any `orderBy`, the field becomes the primary sort.
   * If the same field is added more than once, the latest direction wins
   * (the field keeps its original position in the sort order).
   *
   * @example
   * new FlongoQuery()
   *   .orderBy('featured', SortDirection.Descending)
   *   .thenBy('_id', SortDirection.Ascending);
   * // => sort: { featured: -1, _id: 1 }
   *
   * @param field - Field name to sort by
   * @param direction - Sort direction (ascending or descending)
   * @returns This query instance for chaining
   */
  public thenBy(field?: string, direction?: SortDirection): FlongoQuery {
    if (!field) {
      return this;
    }
    const existing = this.sorts.find((s) => s.field === field);
    if (existing) {
      existing.direction = direction;
    } else {
      this.sorts.push({ field, direction });
    }
    return this;
  }

  /**
   * Sets the primary sort to a computed aggregation expression, resetting any
   * previously configured sort keys (the expression analog of `orderBy`).
   *
   * The expression is materialized into an internal field via `$addFields`, so a
   * query carrying an expression sort executes via an aggregation pipeline
   * instead of `find` (same execution path as `orderByRandom`, but with no
   * server-version requirement). The internal field never leaks to callers.
   *
   * The canonical use is normalizing a field before sorting on it. MongoDB's
   * BSON type order ranks Boolean above Null/missing, so
   * `orderBy('featured', Descending)` puts an explicit `featured: false` *above*
   * documents missing the field entirely. Normalizing fixes that:
   *
   * @example
   * // Pin featured docs on top; explicit false and missing tie.
   * new FlongoQuery()
   *   .orderByExpr({ $eq: ['$featured', true] }, SortDirection.Descending)
   *   .thenBy('_id', SortDirection.Ascending);
   *
   * Composes with `thenBy`/`orderByRandom` exactly like a field sort key: keys
   * apply in call order.
   *
   * @param expr - MongoDB aggregation expression to sort by
   * @param direction - Sort direction (ascending or descending)
   * @returns This query instance for chaining
   */
  public orderByExpr(expr: Document, direction: SortDirection): FlongoQuery {
    this.sorts = [];
    return this.thenByExpr(expr, direction);
  }

  /**
   * Appends a computed aggregation expression as a tiebreaker sort key (the
   * expression analog of `thenBy`). See `orderByExpr` for semantics.
   *
   * @param expr - MongoDB aggregation expression to sort by
   * @param direction - Sort direction (ascending or descending)
   * @returns This query instance for chaining
   */
  public thenByExpr(expr: Document, direction: SortDirection): FlongoQuery {
    const index = this.sorts.filter((s) => s.expr !== undefined).length;
    this.sorts.push({ field: `${FlongoQuery.EXPR_FIELD_PREFIX}${index}`, direction, expr });
    return this;
  }

  /**
   * Whether this query carries any expression sort keys (`orderByExpr`/
   * `thenByExpr`) and must therefore execute via an aggregation pipeline.
   */
  public hasExprSort(): boolean {
    return this.sorts.some((s) => s.expr !== undefined);
  }

  /**
   * Adds a deterministic, seeded random sort. Given the same seed the produced
   * order is identical on every call, so `$skip`/`$limit` pagination stays
   * gapless and non-overlapping across pages; change the seed and the whole set
   * reshuffles. This is what enables fair, rotating list/browse orderings.
   *
   * Composes with `orderBy`/`thenBy`: sort keys apply in call order and the
   * shuffle slots in at the position of *this* call, so
   * `orderBy('featured', Descending).orderByRandom(seed)` pins featured docs to
   * the top and shuffles within each tier. `_id` is always appended as a final
   * tiebreaker so a total order (and therefore stable paging) is guaranteed even
   * under hash collisions. Calling this alone shuffles the whole result set.
   *
   * The seed is caller-owned — Flongo does not decide rotation policy. Pass e.g.
   * `Math.floor(Date.now() / DAY_MS)` for daily rotation, optionally mixed with a
   * session/user id. Number and string seeds are normalized to a string, so `1`
   * and `'1'` produce the same order.
   *
   * Implemented natively via the `$toHashedIndexKey` aggregation operator, so a
   * query carrying a random sort executes via an aggregation pipeline instead of
   * `find`. **Requires MongoDB server >= 8.0.**
   *
   * @example
   * new FlongoQuery()
   *   .where('enable').eq(true)
   *   .orderBy('featured', SortDirection.Descending)
   *   .orderByRandom(seed);
   *
   * @param seed - Seed controlling the shuffle (number or string)
   * @returns This query instance for chaining
   */
  public orderByRandom(seed: number | string): FlongoQuery {
    this.randomSeed = String(seed);
    this.randomSortPosition = this.sorts.length;
    return this;
  }

  /**
   * Whether this query carries a random sort and must execute via an aggregation
   * pipeline (`buildPipeline`) rather than the normal `find` path.
   */
  public hasRandomSort(): boolean {
    return this.randomSeed !== undefined;
  }

  /**
   * Whether this query must execute via an aggregation pipeline
   * (`buildPipeline`) rather than the normal `find` path — true when it carries
   * a random sort and/or any expression sort keys.
   */
  public needsPipeline(): boolean {
    return this.hasRandomSort() || this.hasExprSort();
  }

  // ===========================================
  // LOGICAL OPERATORS
  // ===========================================

  /**
   * Adds a sub-query with AND logic
   * @param query - Sub-query to combine with AND logic
   * @returns This query instance for chaining
   */
  public andQuery(query: FlongoQuery): FlongoQuery {
    this.andQueries.push(query);
    return this;
  }

  /**
   * Adds a sub-query with OR logic
   * @param query - Sub-query to combine with OR logic
   * @returns This query instance for chaining
   */
  public or(query: FlongoQuery): FlongoQuery {
    this.orQueries.push(query);
    return this;
  }

  // ===========================================
  // QUERY BUILDING
  // ===========================================

  /**
   * Builds the final MongoDB filter object from all expressions and sub-queries
   * This method converts the fluent query structure into a MongoDB-compatible filter
   * @returns MongoDB filter object
   */
  public build<T>(): Filter<T> {
    let mongodbQuery: any = {};
    // Same-field clauses that can't be merged into the field's operator map
    // (see STACKABLE_FIELD_OPERATORS); emitted as extra `$and` entries.
    const stackedClauses: any[] = [];

    try {
      // Process main expressions
      if (this.expressions) {
        for (const expression of this.expressions) {
          // Build query object for this clause
          let fieldValue: any;
          if (expression.key === "_id") {
            // _id keeps its string -> ObjectId conversion but composes with the
            // other clauses like any field (it used to short-circuit the build,
            // silently discarding every co-existing clause).
            if (Array.isArray(expression.val)) {
              // Multiple IDs: {_id: {$in: [ObjectId(...), ObjectId(...)]}}
              fieldValue = {
                [expression.op ?? "$in"]: expression.val.map((element) => new ObjectId(element))
              };
            } else if (!expression.op || expression.op === "$eq") {
              // Single ID equality: {_id: ObjectId(...)}
              fieldValue = new ObjectId(expression.val);
            } else {
              // Single ID with a non-equality operator keeps the operator:
              // {_id: {$ne: ObjectId(...)}}, {_id: {$gt: ObjectId(...)}}, ...
              // (it used to collapse to a bare ObjectId, i.e. equality).
              fieldValue = { [expression.op]: new ObjectId(expression.val) };
            }
          } else if (!expression.op) {
            // Direct value assignment for simple equality (arrContains)
            fieldValue = expression.val;
          } else if (expression.op === "$regex") {
            // Case-insensitive regex
            fieldValue = { [expression.op]: expression.val, ["$options"]: "i" };
          } else if (expression.op === "$elemMatch") {
            // Handle FlongoQuery or raw object for $elemMatch
            fieldValue = {
              [expression.op]:
                expression.val instanceof FlongoQuery ? expression.val.build() : expression.val
            };
          } else {
            // Standard operator
            fieldValue = { [expression.op]: expression.val };
          }

          // Merge operators for the same field (e.g., range queries).
          // ObjectId instances are direct values, not operator maps — spreading
          // one would destroy it, so they always assign.
          if (
            mongodbQuery[expression.key] &&
            typeof mongodbQuery[expression.key] === "object" &&
            !(mongodbQuery[expression.key] instanceof ObjectId) &&
            typeof fieldValue === "object" &&
            !(fieldValue instanceof ObjectId)
          ) {
            if (
              expression.op &&
              STACKABLE_FIELD_OPERATORS.has(expression.op) &&
              expression.op in mongodbQuery[expression.key]
            ) {
              // e.g. a rectangle and a circle $geoWithin on one field: both must hold
              stackedClauses.push({ [expression.key]: fieldValue });
              continue;
            }
            mongodbQuery[expression.key] = { ...mongodbQuery[expression.key], ...fieldValue };
          } else {
            mongodbQuery[expression.key] = fieldValue;
          }
        }
      }

      // Add OR sub-queries
      if (this.orQueries.length > 0) {
        mongodbQuery["$or"] = [];
        for (const query of this.orQueries) {
          mongodbQuery["$or"].push(query.build());
        }
      }

      // Add AND sub-queries (after any stacked same-field clauses)
      if (stackedClauses.length > 0 || this.andQueries.length > 0) {
        mongodbQuery["$and"] = [...stackedClauses];
        for (const query of this.andQueries) {
          mongodbQuery["$and"].push(query.build());
        }
      }
    } catch (err: any) {
      console.log("Failed building query: ", err);
      throw err;
    }

    // Note: Range queries are currently commented out but reserved for future use
    // if (query.ranges) {
    //   query.ranges.forEach((range) => {
    //     mongodbQuery[range.key as keyof Filter<T>] = {
    //       $gte: range.start,
    //       $lt: range.end
    //     };
    //   });
    // }

    return mongodbQuery;
  }

  /**
   * Builds MongoDB FindOptions for pagination and sorting
   * @param pagination - Optional pagination settings
   * @returns MongoDB FindOptions object
   */
  public buildOptions<T extends Document>(pagination?: Pagination): FindOptions<T> {
    const mongodbOptions: FindOptions<T> = {};

    // Add pagination if provided
    if (pagination) {
      mongodbOptions.skip = pagination.offset;
      mongodbOptions.limit = pagination.count;
    }

    // Add sorting if specified. Iterate sort keys in order so MongoDB honors the
    // insertion order of the resulting `sort` object's keys (primary first, then
    // tiebreakers). Entries without a direction are skipped, preserving the prior
    // behavior where a field set with no direction produced no sort. Expression
    // keys are computed fields that only exist on the pipeline path, so they are
    // excluded here rather than sorting on a field no document has.
    const sortKeys = this.sorts.filter((s) => s.field && s.direction && s.expr === undefined);
    if (sortKeys.length) {
      const sort: Record<string, 1 | -1> = {};
      for (const s of sortKeys) {
        sort[s.field] = s.direction === SortDirection.Ascending ? 1 : -1;
      }
      mongodbOptions.sort = sort as FindOptions<T>["sort"];
    }

    return mongodbOptions;
  }

  /**
   * Builds the ordered `$sort` specification for the aggregation path, weaving
   * the internal shuffle field in at its call position amongst the explicit
   * sort keys (expression keys sort by their computed internal field) and always
   * appending `_id` as a final tiebreaker. Only used on the pipeline path.
   * @private
   */
  private buildAggregationSort(): Record<string, 1 | -1> {
    const sort: Record<string, 1 | -1> = {};
    const addShuffle = () => {
      sort[FlongoQuery.SHUFFLE_FIELD] = 1;
    };

    // Iterate the raw sort keys so the random slot lands at the exact index it
    // was declared at (positions are captured against the unfiltered array).
    this.sorts.forEach((s, i) => {
      if (i === this.randomSortPosition) {
        addShuffle();
      }
      if (s.field && s.direction) {
        sort[s.field] = s.direction === SortDirection.Ascending ? 1 : -1;
      }
    });

    // Random sort declared at or after the last explicit key.
    if (this.randomSortPosition !== undefined && this.randomSortPosition >= this.sorts.length) {
      addShuffle();
    }

    // Final tiebreaker guarantees a total order (gapless pages under collisions).
    if (!("_id" in sort)) {
      sort["_id"] = 1;
    }

    return sort;
  }

  /**
   * Compiles this query into an aggregation pipeline that materializes the same
   * results as `find` would, but ordered by computed sort values — the
   * deterministic per-document shuffle (`orderByRandom`) and/or expression sort
   * keys (`orderByExpr`/`thenByExpr`). The `$match` stage is exactly what `find`
   * receives today (`build()`), so all filter logic and indexes carry over
   * unchanged; `$skip`/`$limit` are applied *after* the deterministic sort,
   * which is what makes paging stable.
   *
   * **A random sort requires MongoDB server >= 8.0** (uses `$toHashedIndexKey`);
   * expression sorts have no version requirement.
   *
   * @param pagination - Optional pagination settings
   * @returns MongoDB aggregation pipeline stages
   */
  public buildPipeline<T>(pagination?: Pagination): Document[] {
    const pipeline: Document[] = [{ $match: this.build<T>() }];

    // Materialize every computed sort value in one $addFields stage.
    const computed: Document = {};
    for (const s of this.sorts) {
      if (s.expr !== undefined) {
        computed[s.field] = s.expr;
      }
    }
    if (this.randomSeed !== undefined) {
      // Hash the full `_id` string mixed with the seed. Hashing the whole _id
      // decorrelates the order from the ObjectId timestamp prefix, so newer docs
      // aren't biased toward one end of the shuffle.
      computed[FlongoQuery.SHUFFLE_FIELD] = {
        $toHashedIndexKey: { $concat: [{ $toString: "$_id" }, ":", this.randomSeed] }
      };
    }
    if (Object.keys(computed).length > 0) {
      pipeline.push({ $addFields: computed });
    }

    pipeline.push({ $sort: this.buildAggregationSort() });

    if (pagination) {
      pipeline.push({ $skip: pagination.offset });
      pipeline.push({ $limit: pagination.count });
    }

    // Don't leak the internal computed fields to callers.
    if (Object.keys(computed).length > 0) {
      const exclusions: Document = {};
      for (const field of Object.keys(computed)) {
        exclusions[field] = 0;
      }
      pipeline.push({ $project: exclusions });
    }

    return pipeline;
  }
}

/**
 * FlongoQueryBuilder provides a builder pattern wrapper around FlongoQuery
 * This can be useful for more complex query construction scenarios
 */
export class FlongoQueryBuilder {
  /** The underlying query instance */
  public q: FlongoQuery = new FlongoQuery();
}

export { Logic };
