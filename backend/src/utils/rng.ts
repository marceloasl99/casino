import crypto from 'crypto';

/**
 * xCyber MatriX Casino - Cryptographically Secure RNG Engine
 * CRITICAL ARCHITECTURAL RULE: NEVER use Math.random()
 * All randomness derives strictly from node:crypto (crypto.randomBytes, crypto.randomInt).
 */

export interface ProvablyFairResult {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

/**
 * Returns a cryptographically secure random integer in [min, max] (inclusive).
 */
export function secureRandomInt(min: number, max: number): number {
  if (min > max) {
    throw new Error(`min (${min}) cannot be greater than max (${max})`);
  }
  if (min === max) return min;
  return crypto.randomInt(min, max + 1);
}

/**
 * Returns a cryptographically secure random float in [0, 1).
 */
export function secureRandomFloat(): number {
  const buffer = crypto.randomBytes(4);
  const uint = buffer.readUInt32BE(0);
  return uint / 0x100000000;
}

/**
 * Performs a cryptographically secure Fisher-Yates array shuffle.
 */
export function secureShuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = secureRandomInt(0, i);
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

/**
 * Selects a weighted random index based on positive integer weights.
 */
export function secureWeightedIndex(weights: number[]): number {
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) throw new Error('Total weight must be positive');
  
  const target = secureRandomInt(1, totalWeight);
  let cumulative = 0;
  for (let i = 0; i < weights.length; i++) {
    cumulative += weights[i];
    if (target <= cumulative) {
      return i;
    }
  }
  return weights.length - 1;
}

/**
 * Generates a high-entropy hex server seed (256-bit).
 */
export function generateServerSeed(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Produces the SHA256 commitment hash of a server seed.
 */
export function hashSeed(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex');
}

/**
 * Computes HMAC-SHA256 outcome for provably fair verification.
 */
export function verifyProvablyFair(serverSeed: string, clientSeed: string, nonce: number): string {
  const message = `${clientSeed}:${nonce}`;
  return crypto.createHmac('sha256', serverSeed).update(message).digest('hex');
}
