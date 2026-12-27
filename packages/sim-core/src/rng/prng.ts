/**
 * Pure deterministic PRNG (mulberry32).
 * Zero module-level mutable state; never calls Math.random() or Date.now().
 */

export function normalizeSeed(seed: number): number {
  return (seed >>> 0) || 1;
}

export function nextFloat(rngState: number): [number, number] {
  let t = (rngState + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, nextState];
}

export function nextInt(rngState: number, min: number, max: number): [number, number] {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (lo === hi) return [lo, rngState];
  const [u, next] = nextFloat(rngState);
  return [lo + Math.floor(u * (hi - lo + 1)), next];
}

export function chance(rngState: number, probability: number): [boolean, number] {
  const p = Math.max(0, Math.min(1, probability));
  const [u, next] = nextFloat(rngState);
  return [u < p, next];
}

export function pickOne<T>(rngState: number, items: readonly T[]): [T, number] {
  if (items.length === 0) {
    throw new Error('pickOne called on empty array');
  }
  const [idx, next] = nextInt(rngState, 0, items.length - 1);
  const picked = items[idx];
  if (picked === undefined) {
    throw new Error(`pickOne index out of range: ${idx}`);
  }
  return [picked, next];
}

export function forkRng(rngState: number, salt: number): number {
  const mixed = (rngState ^ Math.imul((salt >>> 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  const [, forked] = nextFloat(mixed);
  return forked || 1;
}

export function pickWeighted<T>(
  rngState: number,
  entries: readonly { item: T; weight: number }[]
): [T, number] {
  const valid = entries.filter((e) => e.weight > 0);
  if (valid.length === 0) {
    throw new Error('pickWeighted called with no positive-weight entries');
  }
  const total = valid.reduce((sum, e) => sum + e.weight, 0);
  const [u, next] = nextFloat(rngState);
  let cursor = u * total;
  for (const entry of valid) {
    cursor -= entry.weight;
    if (cursor < 0) {
      return [entry.item, next];
    }
  }
  return [valid[valid.length - 1]!.item, next];
}
