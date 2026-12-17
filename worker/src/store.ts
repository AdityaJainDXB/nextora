import type { Env } from './env';

/**
 * Small key/value cache for dead models. Uses the KV binding `RATE` when bound; otherwise an
 * in-memory Map per isolate, which is not shared across isolates or regions.
 */
const mem = new Map<string, { v: string; exp: number }>();

export function resetMemoryStore(): void {
  mem.clear();
}

export async function sget(env: Env, key: string): Promise<string | null> {
  // Memory holds what KV refused to store, so it wins when present.
  const e = mem.get(key);
  if (e && e.exp >= Date.now()) return e.v;
  mem.delete(key);
  return env.RATE ? env.RATE.get(key) : null;
}

export async function sput(env: Env, key: string, v: string, ttlSec: number): Promise<void> {
  if (env.RATE) {
    try {
      await env.RATE.put(key, v, { expirationTtl: Math.max(60, ttlSec) });
      return;
    } catch {
      // Out of KV writes for the day. Requests keep working, counted in this isolate instead.
    }
  }
  mem.set(key, { v, exp: Date.now() + ttlSec * 1000 });
}

export const RATE_LIMIT = 20;

/** One per user. An object takes requests one at a time, so parallel calls can't read the same count. */
export class RateLimiter {
  constructor(private state: DurableObjectState) {}

  async fetch(): Promise<Response> {
    const hour = Math.floor(Date.now() / 3_600_000);
    const saved = await this.state.storage.get<{ hour: number; calls: number }>('count');
    const calls = saved?.hour === hour ? saved.calls : 0;
    if (calls >= RATE_LIMIT) return new Response(null, { status: 429 });
    await this.state.storage.put('count', { hour, calls: calls + 1 });
    return new Response(null);
  }
}

/** Returns true if allowed (and counts the call), false if over the hourly limit. */
export async function takeRate(env: Env, uid: string): Promise<boolean> {
  return (await env.LIMITER.get(env.LIMITER.idFromName(uid)).fetch('https://limiter/')).ok;
}
