import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { newToken, tokenHash, verifyPassword } from "./auth";
import {
  APP_PAYMENTS, CHANNELS, DELIVERY, TERMINAL_FIELDS, addDays, businessDateNow, computeTotals,
  deadlineUtc, round, shiftFlags, TOLERANCE, type Channel, type Flag, type Shift, type ShiftInput,
} from "../shared/recon";
import type {
  DayPoint, FlagRow, Me, Overview, ShiftSlot, StoreDetail, StoreInfo, StoreRow, StoreToday,
  SubmissionDetail, SubmissionSummary,
} from "../shared/api";

type Env = { DB: D1Database };
type Vars = { me: Me };
const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath("/api");

const COOKIE = "hm_session";
const SHIFTS: Shift[] = ["morning", "night"];

// ---- helpers ---------------------------------------------------------------

interface StoreRowDb { id: number; code: string; name: string; city: string; terminals: string }
const toStore = (r: StoreRowDb): StoreInfo => ({ ...r, terminals: JSON.parse(r.terminals) });

interface SubRowDb {
  id: number; store_id: number; business_date: string; shift: Shift; data: string;
  net: number; delivery: number; app: number; pos_card: number; terminal: number; cash: number;
  expected_cash: number; cash_diff: number; card_diff: number; submitted_at: number; late: number;
  submitted_by_name: string;
}

function toSummary(r: SubRowDb): SubmissionSummary {
  const input = JSON.parse(r.data) as ShiftInput;
  const totals = computeTotals(input);
  return {
    ...totals,
    id: r.id,
    storeId: r.store_id,
    businessDate: r.business_date,
    shift: r.shift,
    submittedAt: r.submitted_at,
    submittedBy: input.cashier || r.submitted_by_name,
    late: !!r.late,
    flags: shiftFlags(totals).concat(r.late ? [lateFlag(r.submitted_at, r.business_date, r.shift)] : []),
  };
}

function lateFlag(at: number, date: string, shift: Shift): Flag {
  const mins = Math.round((at - deadlineUtc(date, shift)) / 60000);
  const span = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  return { kind: "late", severity: "medium", label: "Submitted late", detail: `${span} after the deadline` };
}

const SUB_SELECT = `SELECT s.*, u.name AS submitted_by_name FROM submissions s JOIN users u ON u.id = s.submitted_by`;

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v: unknown) => {
  const x = typeof v === "string" ? Number(v) : v;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 10_000_000 ? round(x) : 0;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keep only known fields, coerce numbers; never trust the client's shape. */
function cleanInput(raw: any): ShiftInput {
  const pick = (src: any, keys: readonly (readonly [string, string])[]) =>
    Object.fromEntries(keys.map(([k]) => [k, num(src?.[k])])) as any;
  const terminals = Array.isArray(raw?.terminals) ? raw.terminals.slice(0, 8) : [];
  return {
    sales: Object.fromEntries(
      CHANNELS.map((c) => [c, { gross: num(raw?.sales?.[c]?.gross), returns: num(raw?.sales?.[c]?.returns) }]),
    ) as ShiftInput["sales"],
    delivery: pick(raw?.delivery, DELIVERY),
    app: pick(raw?.app, APP_PAYMENTS),
    posCard: num(raw?.posCard),
    terminals: terminals.map((t: any) => ({
      tid: text(t?.tid, 20),
      channel: (CHANNELS as readonly string[]).includes(t?.channel) ? (t.channel as Channel) : "dineIn",
      ...pick(t, TERMINAL_FIELDS),
    })),
    cash: num(raw?.cash),
    cashier: text(raw?.cashier, 60),
    notes: text(raw?.notes, 500),
  };
}

// ---- auth ------------------------------------------------------------------

app.post("/login", async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const username = text(body.username, 60).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const user = await c.env.DB.prepare(
    "SELECT id, password_hash, role FROM users WHERE username = ? AND active = 1",
  ).bind(username).first<{ id: number; password_hash: string; role: string }>();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return c.json({ error: "Username or password is wrong" }, 401);
  }
  const token = newToken();
  const ttl = user.role === "admin" ? 7 * 86400 : 16 * 3600;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(await tokenHash(token), user.id, Date.now() + ttl * 1000),
  ]);
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: ttl });
  return c.json(await loadMe(c.env.DB, user.id));
});

app.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await tokenHash(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

async function loadMe(db: D1Database, userId: number): Promise<Me> {
  const u = await db.prepare(
    `SELECT u.id, u.name, u.username, u.role, s.id AS sid, s.code, s.name AS sname, s.city, s.terminals
     FROM users u LEFT JOIN stores s ON s.id = u.store_id WHERE u.id = ?`,
  ).bind(userId).first<any>();
  return {
    id: u.id, name: u.name, username: u.username, role: u.role,
    store: u.sid ? toStore({ id: u.sid, code: u.code, name: u.sname, city: u.city, terminals: u.terminals }) : null,
  };
}

app.use("*", async (c, next) => {
  if (c.req.path === "/api/login" || c.req.path === "/api/logout") return next();
  const token = getCookie(c, COOKIE);
  if (!token) return c.json({ error: "Signed out" }, 401);
  const s = await c.env.DB.prepare(
    "SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1",
  ).bind(await tokenHash(token), Date.now()).first<{ user_id: number }>();
  if (!s) return c.json({ error: "Signed out" }, 401);
  c.set("me", await loadMe(c.env.DB, s.user_id));
  return next();
});

app.get("/me", (c) => c.json(c.get("me")));

// ---- store -----------------------------------------------------------------

app.use("/store/*", async (c, next) => {
  if (!c.get("me").store) return c.json({ error: "Not a store account" }, 403);
  return next();
});

/** A shift can be submitted for today's or yesterday's business date. Once submitted,
 *  it can be corrected until its deadline; after that it is locked. */
function canEdit(date: string, shift: Shift, submitted: boolean, now: number) {
  const today = businessDateNow(now);
  if (date !== today && date !== addDays(today, -1)) return false;
  return submitted ? now <= deadlineUtc(date, shift) : true;
}

app.get("/store/today", async (c) => {
  const store = c.get("me").store!;
  const now = Date.now();
  const date = businessDateNow(now);
  const { results } = await c.env.DB.prepare(
    `${SUB_SELECT} WHERE s.store_id = ? AND s.business_date >= ? ORDER BY s.business_date DESC, s.shift DESC`,
  ).bind(store.id, addDays(date, -13)).all<SubRowDb>();
  const subs = results.map(toSummary);
  const slots: ShiftSlot[] = SHIFTS.map((shift) => {
    const submission = subs.find((s) => s.businessDate === date && s.shift === shift) ?? null;
    return { shift, deadline: deadlineUtc(date, shift), submission, editable: canEdit(date, shift, !!submission, now) };
  });
  return c.json<StoreToday>({ businessDate: date, now, slots, history: subs });
});

app.get("/store/submission", async (c) => {
  const store = c.get("me").store!;
  const date = c.req.query("date");
  const shift = c.req.query("shift") as Shift;
  if (!isDate(date) || !SHIFTS.includes(shift)) return c.json({ error: "Bad request" }, 400);
  const row = await c.env.DB.prepare(`${SUB_SELECT} WHERE s.store_id = ? AND s.business_date = ? AND s.shift = ?`)
    .bind(store.id, date, shift).first<SubRowDb>();
  return c.json({
    input: row ? JSON.parse(row.data) : null,
    summary: row ? toSummary(row) : null,
    deadline: deadlineUtc(date, shift),
    editable: canEdit(date, shift, !!row, Date.now()),
  });
});

app.put("/store/submission", async (c) => {
  const me = c.get("me");
  const store = me.store!;
  const body: any = await c.req.json().catch(() => null);
  const date = body?.date;
  const shift = body?.shift as Shift;
  if (!isDate(date) || !SHIFTS.includes(shift)) return c.json({ error: "Bad request" }, 400);
  const input = cleanInput(body.input);
  if (!input.cashier) return c.json({ error: "Add the name of the person handing over" }, 400);

  const now = Date.now();
  const existing = await c.env.DB.prepare(
    "SELECT id, late, submitted_at FROM submissions WHERE store_id = ? AND business_date = ? AND shift = ?",
  ).bind(store.id, date, shift).first<{ id: number; late: number; submitted_at: number }>();
  if (!canEdit(date, shift, !!existing, now)) {
    return c.json({ error: "This shift is locked. Ask the area manager to correct it" }, 409);
  }
  const t = computeTotals(input);
  if ((Math.abs(t.cashDiff) > TOLERANCE || Math.abs(t.cardDiff) > TOLERANCE) && !input.notes) {
    return c.json({ error: "Explain the difference in the notes before submitting" }, 400);
  }
  const late = existing ? existing.late : now > deadlineUtc(date, shift) ? 1 : 0;
  await c.env.DB.prepare(
    `INSERT INTO submissions (store_id, business_date, shift, data, net, delivery, app, pos_card, terminal, cash,
       expected_cash, cash_diff, card_diff, submitted_at, submitted_by, late)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (store_id, business_date, shift) DO UPDATE SET
       data = excluded.data, net = excluded.net, delivery = excluded.delivery, app = excluded.app,
       pos_card = excluded.pos_card, terminal = excluded.terminal, cash = excluded.cash,
       expected_cash = excluded.expected_cash, cash_diff = excluded.cash_diff, card_diff = excluded.card_diff,
       submitted_by = excluded.submitted_by`,
  ).bind(store.id, date, shift, JSON.stringify(input), t.net, t.delivery, t.app, t.posCard, t.terminal, t.cash,
    t.expectedCash, t.cashDiff, t.cardDiff, existing?.submitted_at ?? now, me.id, late).run();
  return c.json({ ok: true, totals: t });
});

// ---- admin -----------------------------------------------------------------

app.use("/admin/*", async (c, next) => {
  if (c.get("me").role !== "admin") return c.json({ error: "Admins only" }, 403);
  return next();
});

function range(c: { req: { query: (k: string) => string | undefined } }) {
  const today = businessDateNow();
  const to = isDate(c.req.query("to")) ? c.req.query("to")! : today;
  const from = isDate(c.req.query("from")) ? c.req.query("from")! : addDays(to, -6);
  return from <= to ? { from, to } : { from: to, to: from };
}

function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

// cash share of sales under 65% of the store's own 14-day average (and at least 4 points lower)
const CASH_SHARE_RATIO = 0.65;
const CASH_SHARE_MIN_DROP = 0.04;

app.get("/admin/overview", async (c) => {
  const { from, to } = range(c);
  const now = Date.now();
  const today = businessDateNow(now);
  const days = daysBetween(from, to);
  const prevFrom = addDays(from, -days.length);
  const lookback = addDays(from, -14) < prevFrom ? addDays(from, -14) : prevFrom;

  const [storesRes, subsRes] = await Promise.all([
    c.env.DB.prepare("SELECT id, code, name, city, terminals FROM stores WHERE active = 1 ORDER BY name").all<StoreRowDb>(),
    c.env.DB.prepare(`${SUB_SELECT} WHERE s.business_date BETWEEN ? AND ?`).bind(lookback, to).all<SubRowDb>(),
  ]);
  const stores = storesRes.results.map(toStore);
  const all = subsRes.results.map(toSummary);
  const inRange = all.filter((s) => s.businessDate >= from);

  // previous period for "vs last period"
  // Compare like for like: a previous shift counts only if the matching shift in this period is due,
  // so this morning is compared with yesterday morning, not with all of yesterday.
  const prev = all.filter((s) => s.businessDate >= prevFrom && s.businessDate < from &&
    deadlineUtc(addDays(s.businessDate, days.length), s.shift) < now);
  const previous = { net: round(prev.reduce((a, s) => a + s.net, 0)), cashDiff: round(prev.reduce((a, s) => a + s.cashDiff, 0)) };

  const zero = () => ({ net: 0, cash: 0, card: 0, other: 0, cashDiff: 0, cardDiff: 0 });
  const add = (acc: ReturnType<typeof zero>, s: SubmissionSummary) => {
    acc.net += s.net; acc.cash += s.cash; acc.card += s.terminal; acc.other += s.delivery + s.app;
    acc.cashDiff += s.cashDiff; acc.cardDiff += s.cardDiff;
    return acc;
  };
  const rounded = <T extends Record<string, number>>(o: T) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)])) as T;

  const dayPoints: DayPoint[] = days.map((date) => ({
    date, ...rounded(inRange.filter((s) => s.businessDate === date).reduce(add, zero())),
  }));

  const flags: FlagRow[] = [];
  const storeRows: StoreRow[] = stores.map((st) => {
    const mine = inRange.filter((s) => s.storeId === st.id);
    const agg = rounded(mine.reduce(add, zero()));
    const before = flags.length;

    for (const s of mine) for (const flag of s.flags) {
      flags.push({ storeId: st.id, storeName: st.name, date: s.businessDate, shift: s.shift, submissionId: s.id, flag });
    }

    // missing shifts whose deadline has passed
    for (const date of days) for (const shift of SHIFTS) {
      if (deadlineUtc(date, shift) < now && !mine.some((s) => s.businessDate === date && s.shift === shift)) {
        flags.push({
          storeId: st.id, storeName: st.name, date, shift, submissionId: null,
          flag: { kind: "missing", severity: "high", label: "Not submitted", detail: `Due ${shift === "morning" ? "14:00" : "02:00"}` },
        });
      }
    }

    // cash share of net sales dropped well below this store's own recent average
    const daily = (from2: string, to2: string) => {
      const map = new Map<string, { cash: number; net: number }>();
      for (const s of all) if (s.storeId === st.id && s.businessDate >= from2 && s.businessDate <= to2) {
        const d = map.get(s.businessDate) ?? { cash: 0, net: 0 };
        d.cash += s.cash; d.net += s.net; map.set(s.businessDate, d);
      }
      return map;
    };
    for (const date of days) {
      const d = daily(date, date).get(date);
      const base = [...daily(addDays(date, -14), addDays(date, -1)).values()].filter((x) => x.net > 0);
      if (!d || d.net <= 0 || base.length < 5) continue;
      const avg = base.reduce((a, x) => a + x.cash / x.net, 0) / base.length;
      const share = d.cash / d.net;
      if (share < avg * CASH_SHARE_RATIO && avg - share > CASH_SHARE_MIN_DROP) {
        flags.push({
          storeId: st.id, storeName: st.name, date, shift: "day", submissionId: null,
          flag: {
            kind: "cash_share", severity: "medium", label: "Cash share dropped",
            detail: `${(share * 100).toFixed(1)}% of sales in cash vs ${(avg * 100).toFixed(1)}% usual`,
          },
        });
      }
    }

    const own = flags.slice(before);
    const todayStatus = Object.fromEntries(SHIFTS.map((shift) => {
      const s = all.find((x) => x.storeId === st.id && x.businessDate === today && x.shift === shift);
      const status = s ? (s.late ? "late" : "done") : deadlineUtc(today, shift) < now ? "missing" : "pending";
      return [shift, status];
    })) as StoreRow["today"];

    return {
      id: st.id, code: st.code, name: st.name, city: st.city, ...agg,
      cashShare: agg.net > 0 ? round(agg.cash / agg.net * 10000) / 10000 : 0,
      shifts: mine.length, flags: own.length, highFlags: own.filter((f) => f.flag.severity === "high").length,
      today: todayStatus,
    };
  });

  const sev = { high: 0, medium: 1 };
  flags.sort((a, b) => sev[a.flag.severity] - sev[b.flag.severity] || b.date.localeCompare(a.date));

  return c.json<Overview>({
    from, to, businessDate: today,
    totals: { ...rounded(inRange.reduce(add, zero())), shifts: inRange.length },
    previous, days: dayPoints, stores: storeRows, flags,
  });
});

app.get("/admin/store/:id", async (c) => {
  const { from, to } = range(c);
  const row = await c.env.DB.prepare("SELECT id, code, name, city, terminals FROM stores WHERE id = ?")
    .bind(Number(c.req.param("id"))).first<StoreRowDb>();
  if (!row) return c.json({ error: "Not found" }, 404);
  const { results } = await c.env.DB.prepare(
    `${SUB_SELECT} WHERE s.store_id = ? AND s.business_date BETWEEN ? AND ? ORDER BY s.business_date DESC, s.shift ASC`,
  ).bind(row.id, from, to).all<SubRowDb>();
  return c.json<StoreDetail>({ store: toStore(row), from, to, submissions: results.map(toSummary) });
});

app.get("/admin/submission/:id", async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT s.*, u.name AS submitted_by_name, st.name AS store_name FROM submissions s
     JOIN users u ON u.id = s.submitted_by JOIN stores st ON st.id = s.store_id WHERE s.id = ?`,
  ).bind(Number(c.req.param("id"))).first<SubRowDb & { store_name: string }>();
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json<SubmissionDetail>({ ...toSummary(row), input: JSON.parse(row.data), storeName: row.store_name });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Something went wrong on the server" }, 500);
});

export default app;
