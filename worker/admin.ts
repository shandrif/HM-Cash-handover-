import { Hono } from "hono";
import { addDays, businessDateNow, cleanSettings, deadlineUtc, round } from "../shared/recon";
import type {
  DayPoint, FlagRow, ImportResult, IssuedLogin, Overview, StoreDetail, StoreRow, SubmissionDetail, SubmissionSummary, UserRow,
} from "../shared/api";
import { generatePassword, hashPassword } from "./auth";
import { STORE_COLS, SUM_COLS, saveSettings, summarize, toStore, type StoreRowDb, type SubRowDb } from "./data";
import type { AppEnv } from "./env";
import { SHIFTS, isDate } from "./store";

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use("*", async (c, next) => {
  if (c.get("me").role !== "admin") return c.json({ error: "Admins only" }, 403);
  return next();
});

function range(q: (k: string) => string | undefined) {
  const today = businessDateNow();
  const to = isDate(q("to")) ? q("to")! : today;
  const from = isDate(q("from")) ? q("from")! : addDays(to, -6);
  return from <= to ? { from, to } : { from: to, to: from };
}

function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---- overview -------------------------------------------------------------------

adminRoutes.get("/overview", async (c) => {
  const { from, to } = range((k) => c.req.query(k));
  const settings = c.get("me").settings;
  const now = Date.now();
  const today = businessDateNow(now);
  const days = daysBetween(from, to);
  const prevFrom = addDays(from, -days.length);
  const lookback = addDays(from, -Math.max(14, days.length));

  const [storesRes, subsRes, demoRow, firstRow] = await Promise.all([
    c.env.DB.prepare(`SELECT ${STORE_COLS} FROM stores WHERE active = 1 ORDER BY name`).all<StoreRowDb>(),
    c.env.DB.prepare(`SELECT ${SUM_COLS} FROM submissions s WHERE s.current = 1 AND s.business_date BETWEEN ? AND ?`).bind(lookback, to).all<SubRowDb>(),
    c.env.DB.prepare("SELECT value FROM settings WHERE key = 'demo'").first<{ value: string }>(),
    c.env.DB.prepare("SELECT MIN(business_date) AS d FROM submissions").first<{ d: string | null }>(),
  ]);
  // shifts count as missing only from the first day any store handed over: days before go-live are not gaps
  const since = firstRow?.d ?? null;
  const tracked = (date: string) => since !== null && date >= since;
  const allStores = storesRes.results.map(toStore);

  // filters by ops structure: region, regional ops manager, area manager, city
  const f = { region: c.req.query("region"), rom: c.req.query("rom"), areaManager: c.req.query("am"), city: c.req.query("city") };
  const stores = allStores.filter((s) =>
    (!f.region || s.region === f.region) && (!f.rom || s.rom === f.rom) &&
    (!f.areaManager || s.areaManager === f.areaManager) && (!f.city || s.city === f.city));
  const ids = new Set(stores.map((s) => s.id));

  const all = summarize(subsRes.results.filter((r) => ids.has(r.store_id)), settings);
  const inRange = all.filter((s) => s.businessDate >= from);
  const byStore = new Map<number, SubmissionSummary[]>();
  for (const s of all) byStore.set(s.storeId, [...(byStore.get(s.storeId) ?? []), s]);

  // previous period, like for like: a previous shift counts only if its counterpart in this period is due
  const prev = all.filter((s) => s.businessDate >= prevFrom && s.businessDate < from &&
    deadlineUtc(addDays(s.businessDate, days.length), s.shift) < now);
  const previous = { net: round(prev.reduce((a, s) => a + s.net, 0)), cashDiff: round(prev.reduce((a, s) => a + s.cashDiff, 0)) };

  const zero = () => ({ net: 0, cash: 0, card: 0, online: 0, cashDiff: 0 });
  const add = (acc: ReturnType<typeof zero>, s: SubmissionSummary) => {
    acc.net += s.net; acc.cash += s.cash; acc.card += s.terminal; acc.online += s.online;
    acc.cashDiff += s.cashDiff;
    return acc;
  };
  const rounded = <T extends Record<string, number>>(o: T) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)])) as T;

  const dayAgg = new Map<string, ReturnType<typeof zero>>();
  for (const s of inRange) dayAgg.set(s.businessDate, add(dayAgg.get(s.businessDate) ?? zero(), s));
  const dayPoints: DayPoint[] = days.map((date) => ({ date, ...rounded(dayAgg.get(date) ?? zero()) }));

  const flags: FlagRow[] = [];
  const storeRows: StoreRow[] = stores.map((st) => {
    const subs = byStore.get(st.id) ?? [];
    const mine = subs.filter((s) => s.businessDate >= from);
    const agg = rounded(mine.reduce(add, zero()));
    const before = flags.length;
    const row = (date: string, shift: FlagRow["shift"], submissionId: number | null, flag: FlagRow["flag"]): FlagRow =>
      ({ storeId: st.id, storeName: st.name, storeCode: st.code, date, shift, submissionId, flag });

    for (const s of mine) for (const flag of s.flags) flags.push(row(s.businessDate, s.shift, s.id, flag));

    const done = new Set(mine.map((s) => `${s.businessDate}|${s.shift}`));
    for (const date of days) for (const shift of SHIFTS) {
      if (tracked(date) && deadlineUtc(date, shift) < now && !done.has(`${date}|${shift}`)) {
        flags.push(row(date, shift, null, { kind: "missing", severity: "high", label: "Not submitted", detail: shift === "night" ? "Due 02:00" : "Not handed over by closing" }));
      }
    }

    // a day's cash share far below this store's own recent average
    const daily = new Map<string, { cash: number; net: number }>();
    for (const s of subs) {
      const d = daily.get(s.businessDate) ?? { cash: 0, net: 0 };
      d.cash += s.cash; d.net += s.net; daily.set(s.businessDate, d);
    }
    for (const date of days) {
      const d = daily.get(date);
      if (!d || d.net <= 0) continue;
      const base: number[] = [];
      for (let i = 1; i <= 14; i++) {
        const b = daily.get(addDays(date, -i));
        if (b && b.net > 0) base.push(b.cash / b.net);
      }
      if (base.length < 5) continue;
      const avg = base.reduce((a, x) => a + x, 0) / base.length;
      const share = d.cash / d.net;
      if (share < avg * settings.cashShareRatio && avg - share > settings.cashShareMinDrop) {
        flags.push(row(date, "day", null, {
          kind: "cash_share", severity: "medium", label: "Cash share dropped",
          detail: `${(share * 100).toFixed(1)}% of sales in cash vs ${(avg * 100).toFixed(1)}% usual`,
        }));
      }
    }

    const own = flags.slice(before);
    const today_ = Object.fromEntries(SHIFTS.map((shift) => {
      const s = subs.find((x) => x.businessDate === today && x.shift === shift);
      return [shift, s ? (s.late ? "late" : "done") : tracked(today) && deadlineUtc(today, shift) < now ? "missing" : "pending"];
    })) as StoreRow["today"];

    return {
      id: st.id, code: st.code, name: st.name, city: st.city, region: st.region, areaManager: st.areaManager, rom: st.rom,
      ...agg,
      cashShare: agg.net > 0 ? round(agg.cash / agg.net * 10000) / 10000 : 0,
      shifts: mine.length, flags: own.length, highFlags: own.filter((x) => x.flag.severity === "high").length,
      today: today_,
    };
  });

  const sev = { high: 0, medium: 1 };
  flags.sort((a, b) => sev[a.flag.severity] - sev[b.flag.severity] || b.date.localeCompare(a.date));

  return c.json<Overview>({
    from, to, businessDate: today, demo: demoRow?.value === "true",
    totals: { ...rounded(inRange.reduce(add, zero())), shifts: inRange.length },
    previous, days: dayPoints, stores: storeRows, flags,
    structure: allStores.map((s) => ({ code: s.code, region: s.region, city: s.city, areaManager: s.areaManager, rom: s.rom })),
  });
});

adminRoutes.get("/store/:id", async (c) => {
  const { from, to } = range((k) => c.req.query(k));
  const row = await c.env.DB.prepare(`SELECT ${STORE_COLS} FROM stores WHERE id = ?`).bind(Number(c.req.param("id"))).first<StoreRowDb>();
  if (!row) return c.json({ error: "Not found" }, 404);
  const { results } = await c.env.DB.prepare(
    `SELECT ${SUM_COLS} FROM submissions s WHERE s.current = 1 AND s.store_id = ? AND s.business_date BETWEEN ? AND ? ORDER BY s.business_date DESC, s.shift ASC`,
  ).bind(row.id, from, to).all<SubRowDb>();
  return c.json<StoreDetail>({ store: toStore(row), from, to, submissions: summarize(results, c.get("me").settings) });
});

adminRoutes.get("/submission/:id", async (c) => {
  const target = await c.env.DB.prepare("SELECT store_id, business_date, shift FROM submissions WHERE id = ?")
    .bind(Number(c.req.param("id"))).first<{ store_id: number; business_date: string; shift: string }>();
  if (!target) return c.json({ error: "Not found" }, 404);
  const { results } = await c.env.DB.prepare(
    `SELECT ${SUM_COLS}, s.data, st.name AS store_name FROM submissions s JOIN stores st ON st.id = s.store_id
     WHERE s.store_id = ? AND s.business_date = ? AND (s.current = 1 OR s.id = ?)`,
  ).bind(target.store_id, target.business_date, Number(c.req.param("id"))).all<SubRowDb & { data: string; store_name: string }>();
  const sums = summarize(results, c.get("me").settings);
  const id = Number(c.req.param("id"));
  // every handover made for this shift, newest first; earlier ones stay on record unchanged
  const { results: all } = await c.env.DB.prepare(
    `SELECT ${SUM_COLS} FROM submissions s WHERE s.store_id = ? AND s.business_date = ? AND (s.current = 1 OR s.shift = ?)`,
  ).bind(target.store_id, target.business_date, target.shift).all<SubRowDb>();
  const versions = summarize(all, c.get("me").settings).filter((s) => s.shift === target.shift).sort((a, b) => b.version - a.version);
  const row = results.find((r) => r.id === id)!;
  const morning = row.shift === "night" ? results.find((r) => r.shift === "morning" && r.current === 1) : undefined;
  return c.json<SubmissionDetail>({
    ...sums.find((s) => s.id === id)!,
    input: JSON.parse(row.data),
    morningInput: morning ? JSON.parse(morning.data) : null,
    versions,
    storeName: row.store_name,
  });
});

// Reopens a shift: removes every handover made for it (all versions), so the store can enter it again.
// Each removed record is kept whole in removed_submissions.
adminRoutes.delete("/submission/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const target = await c.env.DB.prepare("SELECT store_id, business_date, shift FROM submissions WHERE id = ?")
    .bind(id).first<{ store_id: number; business_date: string; shift: string }>();
  if (!target) return c.json({ error: "Not found" }, 404);
  const { results } = await c.env.DB.prepare("SELECT * FROM submissions WHERE store_id = ? AND business_date = ? AND shift = ?")
    .bind(target.store_id, target.business_date, target.shift).all<Record<string, unknown> & { id: number; version: number }>();
  const me = c.get("me"), now = Date.now();
  await c.env.DB.batch([
    ...results.map((r) => c.env.DB.prepare(
      `INSERT INTO removed_submissions (submission_id, store_id, business_date, shift, version, record, removed_by, removed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(r.id, target.store_id, target.business_date, target.shift, r.version, JSON.stringify(r), me.id, now)),
    c.env.DB.prepare("DELETE FROM submissions WHERE store_id = ? AND business_date = ? AND shift = ?")
      .bind(target.store_id, target.business_date, target.shift),
  ]);
  return c.json({ ok: true, removed: results.length });
});

// ---- thresholds -------------------------------------------------------------------

adminRoutes.get("/settings", (c) => c.json(c.get("me").settings));

adminRoutes.put("/settings", async (c) => {
  const s = cleanSettings(await c.req.json().catch(() => ({})));
  await saveSettings(c.env.DB, s);
  return c.json(s);
});

// ---- logins -------------------------------------------------------------------------

adminRoutes.get("/users", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.name, u.role, u.active, u.must_change, u.last_login_at, s.code, s.name AS store_name, s.city
     FROM users u LEFT JOIN stores s ON s.id = u.store_id ORDER BY u.role, s.code, u.username`,
  ).all<any>();
  return c.json<UserRow[]>(results.map((r) => ({
    id: r.id, username: r.username, name: r.name, role: r.role, active: !!r.active, mustChange: !!r.must_change,
    lastLoginAt: r.last_login_at, storeCode: r.code, storeName: r.store_name, city: r.city,
  })));
});

/** New admin account. The generated password is shown once and must be changed at first sign-in. */
adminRoutes.post("/users", async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return c.json({ error: "Username: 3–40 letters, digits, dots or dashes" }, 400);
  if (!name) return c.json({ error: "Add the person's name" }, 400);
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
  if (exists) return c.json({ error: "That username is taken" }, 409);
  const password = generatePassword();
  await c.env.DB.prepare("INSERT INTO users (username, name, role, password_hash, must_change, created_at) VALUES (?, ?, 'admin', ?, 1, ?)")
    .bind(username, name, await hashPassword(password), Date.now()).run();
  return c.json<IssuedLogin>({ username, name, password });
});

adminRoutes.post("/users/:id/reset", async (c) => {
  const id = Number(c.req.param("id"));
  const u = await c.env.DB.prepare("SELECT username, name FROM users WHERE id = ?").bind(id).first<{ username: string; name: string }>();
  if (!u) return c.json({ error: "Not found" }, 404);
  const password = generatePassword();
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?").bind(await hashPassword(password), id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM login_failures WHERE username = ?").bind(u.username),
  ]);
  return c.json<IssuedLogin>({ ...u, password });
});

adminRoutes.patch("/users/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (id === c.get("me").id) return c.json({ error: "You can't switch off your own account" }, 400);
  const body: any = await c.req.json().catch(() => ({}));
  if (typeof body.active !== "boolean") return c.json({ error: "Bad request" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET active = ? WHERE id = ?").bind(body.active ? 1 : 0, id),
    ...(body.active ? [] : [c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id)]),
  ]);
  return c.json({ ok: true });
});

// ---- store list import -----------------------------------------------------------------
// Rows pasted from the Ops Structure sheet: Store ID, Store Name, Region, City, Area Manager, Regional Ops Manager.
// Stores are matched by Store ID; new stores get a login (username = Store ID) with a one-time password.

adminRoutes.post("/stores/import", async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  // the page sends the list in small batches: each new login costs a password hash
  const rows: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 25) : [];
  const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
  const stores = rows
    .map((r) => ({
      code: clean(r.code).toUpperCase(), name: clean(r.name), region: clean(r.region),
      city: clean(r.city), areaManager: clean(r.areaManager), rom: clean(r.rom),
    }))
    .filter((r) => /^[A-Z0-9-]{1,12}$/.test(r.code) && r.name);
  if (!stores.length) return c.json({ error: "No store rows found. Each row needs a Store ID and a Store Name" }, 400);

  const existing = new Map(
    (await c.env.DB.prepare("SELECT id, code FROM stores").all<{ id: number; code: string }>()).results.map((r) => [r.code, r.id]),
  );
  const withLogin = new Set(
    (await c.env.DB.prepare("SELECT store_id FROM users WHERE store_id IS NOT NULL").all<{ store_id: number }>()).results.map((r) => r.store_id),
  );

  const db = c.env.DB;
  await db.batch(stores.map((s) =>
    db.prepare(
      `INSERT INTO stores (code, name, city, region, area_manager, rom) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (code) DO UPDATE SET name = excluded.name, city = excluded.city, region = excluded.region,
         area_manager = excluded.area_manager, rom = excluded.rom, active = 1`,
    ).bind(s.code, s.name, s.city, s.region, s.areaManager, s.rom)));

  const ids = new Map(
    (await db.prepare("SELECT id, code FROM stores").all<{ id: number; code: string }>()).results.map((r) => [r.code, r.id]),
  );
  const logins: IssuedLogin[] = [];
  const inserts: D1PreparedStatement[] = [];
  for (const s of stores) {
    const id = ids.get(s.code)!;
    if (withLogin.has(id)) continue;
    const password = generatePassword();
    const login = { username: s.code.toLowerCase(), name: `${s.name}, ${s.city}`, password };
    logins.push(login);
    inserts.push(db.prepare(
      "INSERT INTO users (username, name, role, store_id, password_hash, must_change, created_at) VALUES (?, ?, 'store', ?, ?, 1, ?)",
    ).bind(login.username, login.name, id, await hashPassword(password), Date.now()));
  }
  for (let i = 0; i < inserts.length; i += 50) await db.batch(inserts.slice(i, i + 50));

  const created = stores.filter((s) => !existing.has(s.code)).length;
  return c.json<ImportResult>({ created, updated: stores.length - created, logins });
});

