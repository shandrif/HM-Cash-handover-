import { Hono } from "hono";
import {
  APP_PAYMENTS, CHANNELS, COUNTED, DELIVERY, TERMINAL_FIELDS, addDays, businessDateNow, computeTotals, deadlineUtc, entryProblem, terminalTotal,
  nightShare, round, type Channel, type Shift, type ShiftInput,
} from "../shared/recon";
import type { ShiftFormData, ShiftSlot, StoreToday } from "../shared/api";
import { SUM_COLS, summarize, totalsOf, type SubRowDb } from "./data";
import type { AppEnv } from "./env";

export const SHIFTS: Shift[] = ["morning", "night"];
export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

const num = (v: unknown) => {
  const x = typeof v === "string" ? Number(v) : v;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 10_000_000 ? round(x) : 0;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keep only known fields, coerce numbers; never trust the client's shape. */
function cleanInput(raw: any, employeeDrinks: boolean): ShiftInput {
  const pick = (src: any, keys: readonly (readonly [string, string])[]) =>
    Object.fromEntries(keys.map(([k]) => [k, num(src?.[k])])) as any;
  const terminals = Array.isArray(raw?.terminals) ? raw.terminals.slice(0, 8) : [];
  return {
    sales: Object.fromEntries(
      CHANNELS.map((c) => [c, { gross: num(raw?.sales?.[c]?.gross), returns: c === "online" ? 0 : num(raw?.sales?.[c]?.returns),
        ...(employeeDrinks && c !== "online" ? { employeeDrinks: num(raw?.sales?.[c]?.employeeDrinks) } : {}) }]),
    ) as ShiftInput["sales"],
    delivery: pick(raw?.delivery, DELIVERY),
    app: pick(raw?.app, APP_PAYMENTS),
    terminals: terminals.map((t: any) => ({
      tid: text(t?.tid, 20).replace(/[^\w-]/g, ""),
      channel: t?.onlinePos === true ? "dineIn" : (COUNTED as readonly string[]).includes(t?.channel) ? (t.channel as Channel) : "dineIn",
      ...(t?.onlinePos === true && raw?.onlinePos?.used === true ? { onlinePos: true } : {}),
      ...pick(t, TERMINAL_FIELDS),
    })),
    onlinePos: { used: raw?.onlinePos?.used === true, card: raw?.onlinePos?.used === true ? num(raw?.onlinePos?.card) : 0 },
    cash: num(raw?.cash),
    cashier: text(raw?.cashier, 60),
    notes: text(raw?.notes, 500),
  };
}

/** A shift can be submitted for today's or yesterday's business date. A submitted handover is final;
 *  until its deadline the shift can be submitted again as a new handover, after that it is locked. */
// No lock by time: a night after 02:00 is only marked late, and a submitted handover is never changed
// (a correction is a new handover). The morning is entered for today only, so a morning can't land on
// a past day whose night already carried the full day. A night can still be entered for yesterday.
function canEdit(date: string, shift: Shift, _submitted: boolean, now: number) {
  const today = businessDateNow(now);
  return shift === "morning" ? date === today : date === today || date === addDays(today, -1);
}

export const storeRoutes = new Hono<AppEnv>();

storeRoutes.use("*", async (c, next) => {
  if (!c.get("me").store) return c.json({ error: "Not a store account" }, 403);
  return next();
});

storeRoutes.get("/today", async (c) => {
  const store = c.get("me").store!;
  const now = Date.now();
  const date = businessDateNow(now);
  const { results } = await c.env.DB.prepare(
    `SELECT ${SUM_COLS} FROM submissions s WHERE s.current = 1 AND s.store_id = ? AND s.business_date >= ? ORDER BY s.business_date DESC, s.shift DESC`,
  ).bind(store.id, addDays(date, -13)).all<SubRowDb>();
  const subs = summarize(results, c.get("me").settings);
  const slots: ShiftSlot[] = SHIFTS.map((shift) => {
    const submission = subs.find((s) => s.businessDate === date && s.shift === shift) ?? null;
    return { shift, deadline: deadlineUtc(date, shift), submission, editable: canEdit(date, shift, !!submission, now) };
  });
  return c.json<StoreToday>({ businessDate: date, now, slots, history: subs });
});

async function dayRows(db: D1Database, storeId: number, date: string) {
  const { results } = await db.prepare(`SELECT ${SUM_COLS}, s.data FROM submissions s WHERE s.current = 1 AND s.store_id = ? AND s.business_date = ?`)
    .bind(storeId, date).all<SubRowDb & { data: string }>();
  return { morning: results.find((r) => r.shift === "morning") ?? null, night: results.find((r) => r.shift === "night") ?? null, all: results };
}

storeRoutes.get("/submission", async (c) => {
  const me = c.get("me");
  const date = c.req.query("date");
  const shift = c.req.query("shift") as Shift;
  if (!isDate(date) || !SHIFTS.includes(shift)) return c.json({ error: "Bad request" }, 400);
  const rows = await dayRows(c.env.DB, me.store!.id, date);
  const row = rows[shift];
  return c.json<ShiftFormData>({
    input: row ? JSON.parse(row.data) : null,
    summary: row ? summarize(rows.all, me.settings).find((s) => s.shift === shift)! : null,
    morning: shift === "night" && rows.morning ? totalsOf(rows.morning) : null,
    deadline: deadlineUtc(date, shift),
    editable: canEdit(date, shift, !!row, Date.now()),
  });
});

storeRoutes.put("/submission", async (c) => {
  const me = c.get("me");
  const store = me.store!;
  const body: any = await c.req.json().catch(() => null);
  const date = body?.date;
  const shift = body?.shift as Shift;
  if (!isDate(date) || !SHIFTS.includes(shift)) return c.json({ error: "Bad request" }, 400);
  const input = cleanInput(body.input, !!store.employeeDrinks);
  if (!input.cashier) return c.json({ error: "Add the name of the person handing over" }, 400);

  const now = Date.now();
  const rows = await dayRows(c.env.DB, store.id, date);
  const existing = rows[shift];
  if (!canEdit(date, shift, !!existing, now)) {
    return c.json({ error: shift === "morning"
      ? "The morning can only be handed over for today. Open today's morning from today's page"
      : "The night can only be handed over for today or yesterday" }, 409);
  }
  // a night submitted with no morning carried the full day: its slips and cash cover the morning too,
  // so a morning added afterwards would be counted twice
  if (shift === "morning" && !existing && rows.night) {
    return c.json({ error: "The night for this day is already handed over with the whole day's figures, so a morning can't be added to it" }, 409);
  }
  // a handover is never changed in place: a second one has to be asked for as a new handover
  if (existing && body.resubmit !== true) {
    return c.json({ error: "This shift is already submitted. Submit it again as a new handover to fix a mistake" }, 409);
  }

  // the night form holds the Z report's full-day sales with the night's own slips and cash;
  // the row keeps those as entered, and the night's share is worked out again on every read
  const t = computeTotals(input);
  const morning = shift === "night" && rows.morning ? totalsOf(rows.morning) : null;
  if (morning && t.net + 0.005 < morning.net) {
    return c.json({ error: "Full-day sales are lower than the morning's. Enter the full-day figures from the Z report" }, 400);
  }
  if (t.onlineCard > 0 && t.online > 0 && t.onlineCard > t.online + 0.005) {
    return c.json({ error: "Manual card payments can't be more than the online POS total" }, 400);
  }
  // a machine reconciliation is needed only for manual card payments this shift took itself:
  // a night that didn't use the online POS carries the morning's figure and has nothing to reconcile
  if (t.onlineCard - (morning?.onlineCard ?? 0) > 0.005 && !input.terminals.some((x) => x.onlinePos && terminalTotal(x) > 0)) {
    return c.json({ error: "Enter the reconciliation of the mada machine used for the online POS orders" }, 400);
  }
  if (morning && t.onlineCard + 0.005 < morning.onlineCard) {
    return c.json({ error: "The online POS manual card payments are lower than the morning's. Enter the full-day figure from the Z report" }, 400);
  }
  const own = shift === "night" ? nightShare(t, morning) : t;
  const s = me.settings;
  const problem = entryProblem(input, shift, morning, s);
  if (problem) return c.json({ error: problem.message }, 400);
  if (Math.abs(own.cashDiff) > s.tolerance && !input.notes) {
    return c.json({ error: "Explain the difference in the notes before submitting" }, 400);
  }

  // only the night has a due time; the morning's submission time is just recorded
  const late = shift === "night" && now > deadlineUtc(date, shift) ? 1 : 0;
  const machines = input.terminals.filter((x) => x.tid).map((x) => ({ tid: x.tid, channel: x.channel, ...(x.onlinePos ? { onlinePos: true } : {}) }));
  await c.env.DB.batch([
    // the earlier handover stays exactly as it was, only marked as replaced
    ...(existing ? [c.env.DB.prepare("UPDATE submissions SET current = 0, replaced_at = ? WHERE id = ? AND current = 1").bind(now, existing.id)] : []),
    c.env.DB.prepare(
      `INSERT INTO submissions (store_id, business_date, shift, data, gross, returns, employee_drinks, online_card, net, online, delivery, app, pos_card, terminal, cash,
         expected_cash, cash_diff, card_diff, cashier, submitted_at, submitted_by, late, version, current)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1)`,
    ).bind(store.id, date, shift, JSON.stringify(input), t.gross, t.returns, t.employeeDrinks, t.onlineCard, t.net, t.online, t.delivery, t.app, t.terminal,
      t.cash, own.expectedCash, own.cashDiff, input.cashier, now, me.id, late, (existing?.version ?? 0) + 1),
    // remember the store's card machines for next time
    c.env.DB.prepare("UPDATE stores SET terminals = ? WHERE id = ?").bind(JSON.stringify(machines), store.id),
  ]);
  return c.json({ ok: true, totals: own });
});
