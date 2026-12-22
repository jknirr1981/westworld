/**
 * Seeded PRNG (mulberry32) for deterministic tests and replays.
 */
export type Rng = () => number; // returns [0, 1)

export function createSeededRng(seed: number, skip = 0): Rng {
  const steps = Math.max(0, Math.floor(skip)) >>> 0;
  let t = ((seed >>> 0) + Math.imul(steps, 0x6d2b79f5)) >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Non-seeded fallback using Math.random (non-deterministic). */
export function createDefaultRng(): Rng {
  return () => Math.random();
}
