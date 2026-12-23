// Database rows → summaries. Night rows store full-day figures; a night summary is that
// minus the same day's morning, so every row in an aggregate is one shift's own share.
import {
  DEFAULT_SETTINGS, cleanSettings, deadlineUtc, addTotals, nightShare, round, shiftFlags,
  type Channel, type Flag, type Settings, type Shift, type ShiftTotals,
} from "../shared/recon";
import type { StoreInfo, SubmissionSummary } from "../shared/api";

export interface StoreRowDb {
  id: number; code: string; name: string; city: string; region: string; area_manager: string; rom: string; terminals: string; test?: number; employee_drinks?: number;
}

export const STORE_COLS = "id, code, name, city, region, area_manager, rom, terminals, test, employee_drinks";

export const toStore = (r: StoreRowDb): StoreInfo => ({
  id: r.id, code: r.code, name: r.name, city: r.city, region: r.region, areaManager: r.area_manager, rom: r.rom,
  terminals: JSON.parse(r.terminals) as { tid: string; channel: Channel; onlinePos?: boolean }[],
  test: !!r.test,
  employeeDrinks: !!r.employee_drinks,
});

export interface SubRowDb {
  id: number; store_id: number; business_date: string; shift: Shift;
  gross: number; returns: number; employee_drinks: number; online_card: number; net: number; online: number; delivery: number; app: number; terminal: number;
  cash: number; expected_cash: number; cash_diff: number;
  submitted_at: number; late: number; cashier: string; version: number; current: number; replaced_at: number | null;
}

/** Columns needed for summaries: no JSON payload, so large ranges stay cheap. */
export const SUM_COLS = `s.id, s.store_id, s.business_date, s.shift, s.gross, s.returns, s.employee_drinks, s.online_card, s.net, s.online, s.delivery, s.app,
  s.terminal, s.cash, s.expected_cash, s.cash_diff, s.submitted_at, s.late, s.cashier, s.version, s.current, s.replaced_at`;

export const totalsOf = (r: SubRowDb): ShiftTotals => ({
  gross: r.gross, returns: r.returns, employeeDrinks: r.employee_drinks ?? 0, onlineCard: r.online_card ?? 0, net: r.net, online: r.online, delivery: r.delivery, app: r.app,
  terminal: r.terminal, cash: r.cash, expectedCash: r.expected_cash, cashDiff: r.cash_diff,
});

export function lateFlag(at: number, date: string, shift: Shift): Flag {
  const mins = Math.round((at - deadlineUtc(date, shift)) / 60000);
  const span = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  return { kind: "late", severity: "medium", label: "Submitted late", detail: `${span} after the deadline` };
}

export const resubmittedFlag = (times: number): Flag => ({
  kind: "resubmitted", severity: "medium", label: `Entered ${times} times`,
  detail: "This store entered this day and shift more than once. The newest counts; the earlier ones are kept unchanged",
});

/** Rows must include the mornings of any nights they contain (query by store and date range). */
export function summarize(rows: SubRowDb[], settings: Settings): SubmissionSummary[] {
  const key = (r: SubRowDb) => `${r.store_id}|${r.business_date}`;
  // the current morning wins over any it replaced
  const mornings = new Map(rows.filter((r) => r.shift === "morning").sort((a, b) => a.current - b.current).map((r) => [key(r), r]));
  return rows.map((r) => {
    const own = totalsOf(r);
    const morning = r.shift === "night" ? mornings.get(key(r)) : undefined;
    const before = morning ? totalsOf(morning) : null;
    const totals = r.shift === "night" ? nightShare(own, before) : own;
    return {
      ...totals,
      id: r.id,
      storeId: r.store_id,
      businessDate: r.business_date,
      shift: r.shift,
      submittedAt: r.submitted_at,
      submittedBy: r.cashier,
      version: r.version ?? 1,
      replacedAt: r.current === 0 ? r.replaced_at : null,
      late: !!r.late && r.shift === "night",
      flags: shiftFlags(totals, settings)
        .concat(r.late && r.shift === "night" ? [lateFlag(r.submitted_at, r.business_date, r.shift)] : [])
        .concat((r.version ?? 1) > 1 ? [resubmittedFlag(r.version)] : []),
      day: r.shift === "night" ? addTotals(before, totals) : null,
    };
  });
}

// ---- settings, cached briefly per isolate -------------------------------------

let cache: { at: number; value: Settings } | null = null;

export async function loadSettings(db: D1Database): Promise<Settings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'thresholds'").first<{ value: string }>();
  const value = row ? cleanSettings(JSON.parse(row.value)) : DEFAULT_SETTINGS;
  cache = { at: Date.now(), value };
  return value;
}

export async function saveSettings(db: D1Database, s: Settings) {
  await db.prepare("INSERT INTO settings (key, value) VALUES ('thresholds', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(s)).run();
  cache = { at: Date.now(), value: s };
}

export const sumBy = <T>(xs: T[], f: (x: T) => number) => round(xs.reduce((a, x) => a + f(x), 0));
