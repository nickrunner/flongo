// Main exports for flongo package

export { FlongoCollection, FlongoCollectionOptions } from "./flongoCollection";
export { FlongoQuery, FlongoQueryBuilder, EARTH_RADIUS_METERS } from "./flongoQuery";
export { initializeFlongo, connectFlongo, FlongoConfig, flongoClient, flongoDb } from "./flongo";
export { Error404, Error400 } from "./errors";

// Declarative index management
export {
  syncFlongoIndexes,
  getFlongoIndexRegistry,
  defaultIndexName,
  FlongoIndexSpec,
  FlongoIndexOptions,
  FlongoIndexKeyType,
  FlongoIndexRegistry,
  FlongoIndexReport,
  FlongoIndexStatus,
  IndexSyncOptions,
  IndexSyncMode,
  IndexSyncOnError,
  SyncFlongoIndexesOptions
} from "./indexes";
export {
  Entity,
  DbRecord,
  Pagination,
  Coordinates,
  Bounds,
  Event,
  EventName,
  EventRecord,
  Logic,
  SortDirection,
  Sort,
  ColRange,
  ColExpression,
  ICollectionQuery,
  ICollection,
  Repository,
  CacheOptions,
  CachedCollectionOptions
} from "./types";

// Cache exports
export {
  CacheStore,
  CacheEntry,
  CacheStats,
  CacheStoreOptions,
  BaseCacheStore,
  MemoryCache,
  MemoryCacheOptions,
  CacheKeyGenerator,
  CacheKeyOptions,
  InvalidationStrategy,
  InvalidationRule,
  InvalidationOptions,
  CacheInvalidator,
  TTLStrategy,
  LRUStrategy,
  CacheConfig,
  CacheProviderConfig,
  CacheConfiguration,
  createDefaultConfig,
  createProductionConfig,
  createDevelopmentConfig,
  DetailedCacheStats,
  CacheMetrics,
  CacheStatsCollector,
  CacheMonitor,
  getGlobalCacheMonitor,
  resetGlobalCacheMonitor
} from "./cache";