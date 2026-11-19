import Redis from 'ioredis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: 3,
  retryStrategy(times) {
    if (times > 5) return null; // stop retrying after 5 attempts
    return Math.min(times * 100, 2000);
  },
  lazyConnect: true,
});

let isRedisConnected = false;

redis.connect().then(() => {
  isRedisConnected = true;
  console.log('[REDIS] Connected successfully to Redis server');
}).catch((err) => {
  console.warn('[REDIS] Redis connection failed, falling back to in-memory rate limiting:', err.message);
});

// In-memory fallback for rate limiting
const memoryLimiter = new Map<string, { count: number; resetAt: number }>();

export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number }> {
  if (isRedisConnected && redis.status === 'ready') {
    try {
      const current = await redis.incr(key);
      if (current === 1) {
        await redis.expire(key, windowSeconds);
      }
      return {
        allowed: current <= limit,
        remaining: Math.max(0, limit - current),
      };
    } catch {
      // Fallback below
    }
  }

  // Fallback in-memory
  const now = Date.now();
  const entry = memoryLimiter.get(key);
  if (!entry || entry.resetAt < now) {
    memoryLimiter.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: limit - 1 };
  }

  entry.count += 1;
  return {
    allowed: entry.count <= limit,
    remaining: Math.max(0, limit - entry.count),
  };
}

export default redis;
