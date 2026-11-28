/** Sliding-window limiter, in memory. On serverless it is per instance (best effort) - see README limitations. */
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max = Number(process.env.AI_RATE_LIMIT_PER_MIN) || 12, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) { hits.set(key, recent); return false; }
  recent.push(now); hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}
