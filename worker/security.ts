// Request hardening: security headers, same-origin check for writes, and sign-in throttling.
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./env";

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
    "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cache-Control": "no-store",
};

export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
};

/** Writes must come from this site's own pages (on top of SameSite=Strict cookies). */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD") return next();
  const origin = c.req.header("origin");
  const site = c.req.header("sec-fetch-site");
  const ok = origin ? origin === new URL(c.req.url).origin : site === "same-origin";
  if (!ok) return c.json({ error: "Request blocked" }, 403);
  return next();
};

export const clientIp = (c: { req: { header: (k: string) => string | undefined } }) =>
  c.req.header("cf-connecting-ip") ?? "local";

// ---- sign-in throttling ------------------------------------------------------
// Two layers: Cloudflare's rate limiter caps raw attempts per IP per minute, and D1 keeps
// failures so an account locks after repeated wrong passwords, whichever IP they come from.

const WINDOW_MS = 15 * 60_000;
const MAX_PER_USER = 5;
const MAX_PER_IP = 30;

/** Seconds until sign-in is allowed again, or 0. */
export async function lockedFor(db: D1Database, username: string, ip: string): Promise<number> {
  const since = Date.now() - WINDOW_MS;
  const [user, byIp] = await db.batch<{ n: number; first: number | null }>([
    db.prepare(
      "SELECT COUNT(*) AS n, MIN(at) AS first FROM (SELECT at FROM login_failures WHERE username = ? AND at > ? ORDER BY at DESC LIMIT ?)",
    ).bind(username, since, MAX_PER_USER),
    db.prepare(
      "SELECT COUNT(*) AS n, MIN(at) AS first FROM (SELECT at FROM login_failures WHERE ip = ? AND at > ? ORDER BY at DESC LIMIT ?)",
    ).bind(ip, since, MAX_PER_IP),
  ]);
  const wait = (r: { n: number; first: number | null } | undefined, max: number) =>
    r && r.n >= max && r.first ? Math.ceil((r.first + WINDOW_MS - Date.now()) / 1000) : 0;
  return Math.max(wait(user.results[0], MAX_PER_USER), wait(byIp.results[0], MAX_PER_IP));
}

export async function recordFailure(db: D1Database, username: string, ip: string) {
  await db.batch([
    db.prepare("INSERT INTO login_failures (username, ip, at) VALUES (?, ?, ?)").bind(username, ip, Date.now()),
    db.prepare("DELETE FROM login_failures WHERE at < ?").bind(Date.now() - 24 * 3600_000),
  ]);
}

export async function clearFailures(db: D1Database, username: string) {
  await db.prepare("DELETE FROM login_failures WHERE username = ?").bind(username).run();
}
