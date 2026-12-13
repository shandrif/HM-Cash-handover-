// Cash handover reconciliation — the same math as the DSR sheet, per shift.
//   Net sales      = gross − returns (Dine in + Drive thru + Online)
//   Expected cash  = net − delivery apps − app payments − card terminal recon
//   Cash variance  = counted cash − expected cash          (sheet row "Diff")
//   Card variance  = card terminal recon − POS card total  (new: POS Mada/Visa/Master vs machines)

export type Shift = "morning" | "night";
export const CHANNELS = ["dineIn", "driveThru", "online"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABEL: Record<Channel, string> = {
  dineIn: "Dine in",
  driveThru: "Drive thru",
  online: "Online",
};

/** Which POS terminal on the X/Z report each channel comes from. */
export const CHANNEL_TERMINAL: Record<Channel, string> = {
  dineIn: "№1 Main POS",
  driveThru: "№2 Drive Thru",
  online: "№3 Online",
};

export const DELIVERY = [
  ["hungerStation", "Hunger Station"],
  ["jahez", "Jahez"],
  ["chefz", "Chefz"],
] as const;

export const APP_PAYMENTS = [
  ["alRajhi", "Al-Rajhi Bank"],
  ["applePay", "Apple Pay"],
  ["card", "Card"],
  ["giftCard", "Gift Card"],
  ["hmRewards", "Half Million Rewards"],
  ["partial", "Partial Payment"],
  ["wallet", "Wallet"],
] as const;

export const TERMINAL_FIELDS = [
  ["mada", "Mada (Span)"],
  ["visa", "Visa"],
  ["master", "Master"],
  ["gcc", "GCCNET"],
  ["other", "Other (Amex, UnionPay…)"],
] as const;

export type DeliveryKey = (typeof DELIVERY)[number][0];
export type AppKey = (typeof APP_PAYMENTS)[number][0];
export type TerminalKey = (typeof TERMINAL_FIELDS)[number][0];

export interface TerminalRecon extends Record<TerminalKey, number> {
  tid: string;
  channel: Channel;
}

export interface ShiftInput {
  sales: Record<Channel, { gross: number; returns: number }>;
  delivery: Record<DeliveryKey, number>;
  app: Record<AppKey, number>;
  posCard: number; // POS report: Mada/Visa/Master
  terminals: TerminalRecon[];
  cash: number; // counted cash handed over
  cashier: string;
  notes: string;
}

export interface ShiftTotals {
  gross: number;
  returns: number;
  net: number;
  delivery: number;
  app: number;
  posCard: number;
  terminal: number;
  cash: number;
  expectedCash: number;
  cashDiff: number;
  cardDiff: number;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const sum = (vals: number[]) => round(vals.reduce((a, b) => a + n(b), 0));
export const round = (v: number) => Math.round(v * 100) / 100;

export function terminalTotal(t: TerminalRecon) {
  return sum(TERMINAL_FIELDS.map(([k]) => t[k]));
}

export function computeTotals(i: ShiftInput): ShiftTotals {
  const gross = sum(CHANNELS.map((c) => i.sales[c].gross));
  const returns = sum(CHANNELS.map((c) => i.sales[c].returns));
  const net = round(gross - returns);
  const delivery = sum(DELIVERY.map(([k]) => i.delivery[k]));
  const app = sum(APP_PAYMENTS.map(([k]) => i.app[k]));
  const terminal = sum(i.terminals.map(terminalTotal));
  const expectedCash = round(net - delivery - app - terminal);
  const cash = round(n(i.cash));
  const posCard = round(n(i.posCard));
  return {
    gross,
    returns,
    net,
    delivery,
    app,
    posCard,
    terminal,
    cash,
    expectedCash,
    cashDiff: round(cash - expectedCash),
    cardDiff: round(terminal - posCard),
  };
}

const DEFAULT_TERMINALS: { tid: string; channel: Channel }[] = [
  { tid: "", channel: "dineIn" },
  { tid: "", channel: "driveThru" },
];

export function emptyInput(terminals: { tid: string; channel: Channel }[]): ShiftInput {
  const zeros = <K extends string>(keys: readonly (readonly [K, string])[]) =>
    Object.fromEntries(keys.map(([k]) => [k, 0])) as Record<K, number>;
  return {
    sales: {
      dineIn: { gross: 0, returns: 0 },
      driveThru: { gross: 0, returns: 0 },
      online: { gross: 0, returns: 0 },
    },
    delivery: zeros(DELIVERY),
    app: zeros(APP_PAYMENTS),
    posCard: 0,
    terminals: (terminals.length ? terminals : DEFAULT_TERMINALS).map((t) => ({ ...t, ...zeros(TERMINAL_FIELDS) })),
    cash: 0,
    cashier: "",
    notes: "",
  };
}

// ---- Night shift = full day − morning ------------------------------------
// The night form takes full-day figures (POS Z report, machines settled at close,
// the whole day's cash). The night shift's own share is the difference.

const TOTAL_KEYS = [
  "gross", "returns", "net", "delivery", "app", "posCard", "terminal", "cash", "expectedCash", "cashDiff", "cardDiff",
] as const satisfies readonly (keyof ShiftTotals)[];

export function subtractTotals(day: ShiftTotals, morning: ShiftTotals | null): ShiftTotals {
  if (!morning) return { ...day };
  return Object.fromEntries(TOTAL_KEYS.map((k) => [k, round(day[k] - morning[k])])) as unknown as ShiftTotals;
}

// ---- Variance rules (thresholds are set by head office) --------------------

export interface Settings {
  tolerance: number; // SAR: within ± this, a shift counts as balanced
  high: number; // SAR: beyond this, a variance is high severity
  cashShareRatio: number; // flag a day when its cash share is below this fraction of the store's 14-day average
  cashShareMinDrop: number; // ...and at least this many points (0.04 = 4 points) lower
  linkedMatch: number; // cash and card gaps within this fraction of each other count as "together"
}

export const DEFAULT_SETTINGS: Settings = {
  tolerance: 10,
  high: 50,
  cashShareRatio: 0.65,
  cashShareMinDrop: 0.04,
  linkedMatch: 0.15,
};

/** Bounds the admin form and the API both enforce. */
export const SETTINGS_LIMITS: Record<keyof Settings, [number, number]> = {
  tolerance: [0, 1000],
  high: [1, 100000],
  cashShareRatio: [0.1, 0.99],
  cashShareMinDrop: [0, 0.5],
  linkedMatch: [0, 1],
};

export function cleanSettings(raw: unknown): Settings {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(SETTINGS_LIMITS) as (keyof Settings)[]) {
    const v = Number(src[k]);
    const [lo, hi] = SETTINGS_LIMITS[k];
    if (Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  if (out.high < out.tolerance) out.high = out.tolerance;
  return out;
}

export type Severity = "high" | "medium";
export interface Flag {
  kind: "cash_short" | "cash_over" | "card_mismatch" | "linked" | "cash_share" | "late" | "missing";
  severity: Severity;
  label: string;
  detail: string;
}

export function varianceState(diff: number, tolerance: number): "ok" | "short" | "over" {
  if (Math.abs(diff) <= tolerance) return "ok";
  return diff < 0 ? "short" : "over";
}

const sar = (v: number) =>
  `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Flags that can be read from one shift on its own. */
export function shiftFlags(t: ShiftTotals, s: Settings): Flag[] {
  const flags: Flag[] = [];
  const cash = varianceState(t.cashDiff, s.tolerance);
  const cardOff = Math.abs(t.cardDiff) > s.tolerance;

  // Cash and card off by about the same amount, in the same direction:
  // a card sale settled in cash (or the reverse) and the cash did not reach the drawer.
  if (cash !== "ok" && cardOff && Math.sign(t.cashDiff) === Math.sign(t.cardDiff) &&
      Math.abs(t.cashDiff - t.cardDiff) <= Math.max(s.tolerance, Math.abs(t.cardDiff) * s.linkedMatch)) {
    flags.push({
      kind: "linked",
      severity: "high",
      label: "Cash and card off together",
      detail: `Cash ${sar(t.cashDiff)} and card ${sar(t.cardDiff)} SAR move together`,
    });
    return flags;
  }
  if (cash === "short") {
    flags.push({
      kind: "cash_short",
      severity: t.cashDiff < -s.high ? "high" : "medium",
      label: "Cash short",
      detail: `${sar(t.cashDiff)} SAR vs expected`,
    });
  } else if (cash === "over") {
    flags.push({
      kind: "cash_over",
      severity: t.cashDiff > s.high ? "high" : "medium",
      label: "Cash over",
      detail: `${sar(t.cashDiff)} SAR vs expected`,
    });
  }
  if (cardOff) {
    flags.push({
      kind: "card_mismatch",
      severity: Math.abs(t.cardDiff) > s.high ? "high" : "medium",
      label: "Card machines ≠ POS",
      detail: `Machines ${sar(t.cardDiff)} SAR vs POS card`,
    });
  }
  return flags;
}

// ---- Deadlines (Asia/Riyadh, UTC+3, no DST) -------------------------------

const RIYADH_OFFSET_MS = 3 * 3600_000;

/** Morning is due 14:00 on the business date, night is due 02:00 the next day. */
export function deadlineUtc(businessDate: string, shift: Shift): number {
  const [y, m, d] = businessDate.split("-").map(Number);
  const local = shift === "morning" ? Date.UTC(y, m - 1, d, 14) : Date.UTC(y, m - 1, d + 1, 2);
  return local - RIYADH_OFFSET_MS;
}

/** Today's business date in Riyadh. Before 06:00 the night shift still belongs to yesterday. */
export function businessDateNow(now = Date.now()): string {
  const local = new Date(now + RIYADH_OFFSET_MS - 6 * 3600_000);
  return local.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
