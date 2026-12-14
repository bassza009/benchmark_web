import Redis from "ioredis";

export const CACHE_PREFIX = "bench:v1:";

const globalForRedis = globalThis as unknown as {
  redisClient?: Redis;
  redisEventsAttached?: boolean;
};

function getRedisClient(): Redis | null {
  if (process.env.REDIS_DISABLED === "1") {
    return null;
  }
  const url = process.env.REDIS_URL || "redis://127.0.0.1:6379/0";
  if (!globalForRedis.redisClient) {
    const client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 500,
      commandTimeout: 500,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 1000, 30000),
    });
    client.on("error", () => {
      // Graceful fallback: ignore Redis errors when Redis is offline/unavailable
    });
    globalForRedis.redisClient = client;
  }
  return globalForRedis.redisClient;
}

export async function cachedJson<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  const client = getRedisClient();
  const fullKey = `${CACHE_PREFIX}${key}`;

  if (client) {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      if (client.status === "ready") {
        const raw = await client.get(fullKey);
        if (raw !== null) {
          return JSON.parse(raw) as T;
        }
      }
    } catch {
      // Fallback transparently to PostgreSQL loader on Redis miss/error
    }
  }

  const value = await loader();

  if (client && client.status === "ready") {
    client.set(fullKey, JSON.stringify(value), "EX", ttlSeconds).catch(() => {});
  }

  return value;
}
