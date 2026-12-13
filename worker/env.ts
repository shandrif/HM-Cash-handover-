import type { Me } from "../shared/api";

export interface Env {
  DB: D1Database;
  LOGIN_LIMITER?: RateLimit; // Cloudflare rate limiting binding (per IP, per minute)
}

export type AppEnv = { Bindings: Env; Variables: { me: Me } };
