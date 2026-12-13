import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { dummyHash, hashPassword, newToken, passwordProblem, tokenHash, verifyPassword } from "./auth";
import { STORE_COLS, loadSettings, toStore, type StoreRowDb } from "./data";
import type { AppEnv } from "./env";
import { clearFailures, clientIp, lockedFor, recordFailure, sameOrigin, securityHeaders } from "./security";
import { storeRoutes } from "./store";
import { adminRoutes } from "./admin";
import type { Me } from "../shared/api";

const app = new Hono<AppEnv>().basePath("/api");

// __Host- cookies: Secure, path=/, no Domain — can't be set or overridden by a subdomain
const COOKIE = "__Host-hm_session";
const TTL = { admin: 12 * 3600, store: 16 * 3600 }; // seconds

app.use("*", securityHeaders);
app.use("*", sameOrigin);

async function loadMe(db: D1Database, userId: number): Promise<Me> {
  const [u, store, settings] = await Promise.all([
    db.prepare("SELECT id, name, username, role, must_change, store_id FROM users WHERE id = ?").bind(userId)
      .first<{ id: number; name: string; username: string; role: "admin" | "store"; must_change: number; store_id: number | null }>(),
    db.prepare(`SELECT ${STORE_COLS} FROM stores WHERE id = (SELECT store_id FROM users WHERE id = ?)`).bind(userId).first<StoreRowDb>(),
    loadSettings(db),
  ]);
  return {
    id: u!.id,
    name: u!.name,
    username: u!.username,
    role: u!.role,
    mustChange: !!u!.must_change,
    store: store ? toStore(store) : null,
    settings,
  };
}

async function startSession(c: Context<AppEnv>, userId: number, role: "admin" | "store") {
  const token = newToken();
  const ttl = TTL[role];
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(await tokenHash(token), userId, Date.now() + ttl * 1000),
    c.env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(Date.now(), userId),
  ]);
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: "Strict", path: "/", maxAge: ttl });
}

// ---- sign in / out ------------------------------------------------------------

app.post("/login", async (c) => {
  const ip = clientIp(c);
  if (c.env.LOGIN_LIMITER && !(await c.env.LOGIN_LIMITER.limit({ key: `login:${ip}` })).success) {
    return c.json({ error: "Too many attempts. Wait a minute and try again" }, 429);
  }
  const body: any = await c.req.json().catch(() => ({}));
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase().slice(0, 60) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  if (!username || !password) return c.json({ error: "Enter your username and password" }, 400);

  const wait = await lockedFor(c.env.DB, username, ip);
  if (wait > 0) {
    c.header("Retry-After", String(wait));
    return c.json({ error: `Too many wrong attempts. Try again in ${Math.ceil(wait / 60)} min` }, 429);
  }

  const user = await c.env.DB.prepare("SELECT id, password_hash, role FROM users WHERE username = ? AND active = 1")
    .bind(username).first<{ id: number; password_hash: string; role: "admin" | "store" }>();
  // always run one hash so unknown usernames take as long as wrong passwords
  const valid = await verifyPassword(password, user?.password_hash ?? (await dummyHash()));
  if (!user || !valid) {
    await recordFailure(c.env.DB, username, ip);
    return c.json({ error: "Username or password is wrong" }, 401);
  }
  await clearFailures(c.env.DB, username);
  await startSession(c, user.id, user.role);
  return c.json(await loadMe(c.env.DB, user.id));
});

app.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await tokenHash(token)).run();
  deleteCookie(c, COOKIE, { path: "/", secure: true });
  return c.json({ ok: true });
});

// ---- everything below needs a session -----------------------------------------

app.use("*", async (c, next) => {
  const token = getCookie(c, COOKIE);
  if (!token) return c.json({ error: "Signed out" }, 401);
  const s = await c.env.DB.prepare(
    "SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1",
  ).bind(await tokenHash(token), Date.now()).first<{ user_id: number }>();
  if (!s) return c.json({ error: "Signed out" }, 401);
  const me = await loadMe(c.env.DB, s.user_id);
  c.set("me", me);
  // a generated password has to be replaced before anything else
  if (me.mustChange && !["/api/me", "/api/password"].includes(c.req.path)) {
    return c.json({ error: "Set a new password first" }, 403);
  }
  return next();
});

app.get("/me", (c) => c.json(c.get("me")));

app.post("/password", async (c) => {
  const me = c.get("me");
  const body: any = await c.req.json().catch(() => ({}));
  const current = typeof body.current === "string" ? body.current : "";
  const next = typeof body.next === "string" ? body.next : "";
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(me.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    await recordFailure(c.env.DB, me.username, clientIp(c));
    return c.json({ error: "The current password is wrong" }, 400);
  }
  const problem = passwordProblem(next, me.username);
  if (problem) return c.json({ error: problem }, 400);
  if (next === current) return c.json({ error: "Choose a password you haven't used here" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?").bind(await hashPassword(next), me.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(me.id), // sign out everywhere else
  ]);
  await startSession(c, me.id, me.role);
  return c.json(await loadMe(c.env.DB, me.id));
});

app.route("/store", storeRoutes);
app.route("/admin", adminRoutes);

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Something went wrong on the server" }, 500);
});

export default app;
