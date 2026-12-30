import crypto from 'crypto';
import Redis from 'ioredis';
import {
  clearDbCache,
  countDbCache,
  deleteDbCacheByPrefix,
  getDbCache,
  setDbCache,
} from './db.js';

const DEFAULT_MAX_MEMORY = 250;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const REDIS_PREFIX = 'briefai:';

class LruTtlCache {
  constructor({ maxEntries = DEFAULT_MAX_MEMORY } = {}) {
    this.maxEntries = maxEntries;
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = DEFAULT_TTL_MS) {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  deleteByPrefix(prefix) {
    for (const key of this.map.keys()) {
      if (key.startsWith(prefix)) {
        this.map.delete(key);
      }
    }
  }

  clear() {
    this.map.clear();
  }
}

const memoryCache = new LruTtlCache({ maxEntries: DEFAULT_MAX_MEMORY });

// Optional Redis client when REDIS_URL is configured
let redisClient = null;
let redisReady = false;

if (process.env.REDIS_URL) {
  try {
    redisClient = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 3) return null; // Stop retrying and fall back to LRU + SQLite
        return Math.min(times * 250, 1500);
      },
    });
    redisClient.on('ready', () => {
      redisReady = true;
    });
    redisClient.on('error', (err) => {
      redisReady = false;
      console.warn('Redis unavailable, using LRU + SQLite cache:', err?.message);
    });
    redisClient.on('end', () => {
      redisReady = false;
    });
    redisClient.connect().catch(() => {
      redisReady = false;
    });
  } catch {
    redisClient = null;
    redisReady = false;
  }
}

export function hashKey(parts) {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    hash.update(String(part ?? ''));
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

export async function getCached(namespace, rawKey) {
  const fullKey = `${namespace}:${rawKey}`;

  const memHit = memoryCache.get(fullKey);
  if (memHit !== null) {
    memoryCache.hits += 1;
    return memHit;
  }

  if (redisClient && redisReady) {
    try {
      const raw = await redisClient.get(`${REDIS_PREFIX}${fullKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        memoryCache.hits += 1;
        memoryCache.set(fullKey, parsed, DEFAULT_TTL_MS);
        return parsed;
      }
    } catch {
      // Fall back to SQLite
    }
  }

  const dbHit = getDbCache(fullKey);
  if (dbHit !== null) {
    memoryCache.hits += 1;
    memoryCache.set(fullKey, dbHit, DEFAULT_TTL_MS);
    return dbHit;
  }

  memoryCache.misses += 1;
  return null;
}

export async function setCached(namespace, rawKey, value, ttlMs = DEFAULT_TTL_MS) {
  const fullKey = `${namespace}:${rawKey}`;
  memoryCache.set(fullKey, value, ttlMs);

  if (redisClient && redisReady) {
    try {
      await redisClient.set(
        `${REDIS_PREFIX}${fullKey}`,
        JSON.stringify(value),
        'PX',
        Math.max(1000, Math.round(ttlMs))
      );
    } catch (err) {
      console.warn('Redis cache write warning:', err?.message);
    }
  }

  try {
    setDbCache(fullKey, namespace, value, ttlMs);
  } catch (err) {
    console.warn('Cache DB write warning:', err.message);
  }
}

export async function invalidateCachePrefix(namespace, keyPrefix = '') {
  const fullPrefix = `${namespace}:${keyPrefix}`;
  memoryCache.deleteByPrefix(fullPrefix);

  if (redisClient && redisReady) {
    try {
      const pattern = `${REDIS_PREFIX}${fullPrefix}*`;
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redisClient.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await redisClient.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // Ignore Redis scan errors
    }
  }

  try {
    deleteDbCacheByPrefix(fullPrefix);
  } catch {
    // Ignore
  }
}

export async function clearAllCache() {
  memoryCache.clear();
  if (redisClient && redisReady) {
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redisClient.scan(
          cursor,
          'MATCH',
          `${REDIS_PREFIX}*`,
          'COUNT',
          200
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await redisClient.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // Ignore
    }
  }
  clearDbCache();
}

export async function getCacheStats() {
  const total = memoryCache.hits + memoryCache.misses;
  return {
    backend: redisReady ? 'redis+lru+sqlite' : 'lru+sqlite',
    redisConnected: redisReady,
    hits: memoryCache.hits,
    misses: memoryCache.misses,
    hitRatePercent: total > 0 ? Math.round((memoryCache.hits / total) * 100) : 0,
    memoryEntries: memoryCache.map.size,
    persistentEntries: countDbCache(),
  };
}
