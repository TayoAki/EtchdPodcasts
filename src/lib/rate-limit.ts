type Window = { requests: number; reset: number };
const hits = new Map<string, Window>();

export function limited(key: string, max: number, windowMs: number) {
  const now = Date.now();
  if (hits.size > 10000) for (const [name, window] of hits) if (window.reset < now) hits.delete(name);
  const window = hits.get(key);
  if (!window || window.reset < now) {
    hits.set(key, { requests: 1, reset: now + windowMs });
    return false;
  }
  return ++window.requests > max;
}

export function clientIp(request: Request) {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "local";
}
