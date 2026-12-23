// Cash handover reconciliation, per shift.
//   Sales          = Dine in + Drive thru − their returns   (morning: X report; night: Z report − morning)
//                    − employee drinks, at stores that ring them up on the till (nobody pays for them)
//                    + manual card payments taken on the online POS, when it was used for dine-in orders
//   Card recon     = what the mada machines settled, by card type
//   Expected cash  = sales − card recon
//   Cash variance  = counted cash − expected cash
// The online POS total is kept for reference only: of it, just the manual card payments count,
// because those are on the card machine slips. Online app payments never reach the drawer or the slips.

export type Shift = "morning" | "night";
export const CHANNELS = ["dineIn", "driveThru", "online"] as const;
export type Channel = (typeof CHANNELS)[number];
/** The channels that count: the store's own tills, where cash and cards are taken. */
export const COUNTED = ["dineIn", "driveThru"] as const;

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
  ["mada", "Mada (SPAN)"],
  ["visa", "Visa"],
  ["master", "Mastercard"],
  ["gcc", "GCCNET"],
  ["other", "Other cards"],
] as const;

export type DeliveryKey = (typeof DELIVERY)[number][0];
export type AppKey = (typeof APP_PAYMENTS)[number][0];
export type TerminalKey = (typeof TERMINAL_FIELDS)[number][0];

export interface TerminalRecon extends Record<TerminalKey, number> {
  tid: string;
  channel: Channel;
  /** the mada machine that took the online POS's manual card payments; counts as dine in */
  onlinePos?: boolean;
}

export interface ShiftInput {
  /** employeeDrinks: inside gross on the report, but never paid for; missing on handovers made before it was asked */
  sales: Record<Channel, { gross: number; returns: number; employeeDrinks?: number }>;
  delivery: Record<DeliveryKey, number>;
  app: Record<AppKey, number>;
  terminals: TerminalRecon[];
  /** the online POS (№3) used for dine-in orders: its manual card payments count as sales */
  onlinePos: { used: boolean; card: number };
  cash: number; // counted cash handed over
  cashier: string;
  notes: string;
}

export interface ShiftTotals {
  gross: number; // dine in + drive thru
  returns: number; // dine in + drive thru
  employeeDrinks: number; // dine in + drive thru; 0 at stores without the option
  onlineCard: number; // manual card payments on the online POS
  net: number; // gross − returns − employeeDrinks + onlineCard: the sales cash and cards have to add up to
  online: number; // online POS total, reference only
  delivery: number; // record only
  app: number; // record only
  terminal: number; // card machines
  cash: number; // counted
  expectedCash: number;
  cashDiff: number;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const sum = (vals: number[]) => round(vals.reduce((a, b) => a + n(b), 0));
export const round = (v: number) => Math.round(v * 100) / 100;

export function terminalTotal(t: TerminalRecon) {
  return sum(TERMINAL_FIELDS.map(([k]) => t[k]));
}

export function computeTotals(i: ShiftInput): ShiftTotals {
  const gross = sum(COUNTED.map((c) => i.sales[c].gross));
  const returns = sum(COUNTED.map((c) => i.sales[c].returns));
  const employeeDrinks = sum(COUNTED.map((c) => n(i.sales[c].employeeDrinks)));
  const used = !!i.onlinePos?.used;
  const onlineCard = used ? round(n(i.onlinePos.card)) : 0;
  const net = round(gross - returns - employeeDrinks + onlineCard);
  const terminal = sum(i.terminals.map(terminalTotal));
  const expectedCash = round(net - terminal);
  const cash = round(n(i.cash));
  return {
    gross,
    returns,
    employeeDrinks,
    onlineCard,
    net,
    online: used ? round(n(i.sales.online.gross)) : 0,
    delivery: sum(DELIVERY.map(([k]) => i.delivery[k])),
    app: sum(APP_PAYMENTS.map(([k]) => i.app[k])),
    terminal,
    cash,
    expectedCash,
    cashDiff: round(cash - expectedCash),
  };
}

/** Every form starts with a dine-in and a drive-thru machine, plus any others the store has used. */
export function defaultMachines(remembered: { tid: string; channel: Channel; onlinePos?: boolean }[]): { tid: string; channel: Channel }[] {
  const list = remembered.filter((t) => !t.onlinePos && (COUNTED as readonly string[]).includes(t.channel)).map((t) => ({ tid: t.tid, channel: t.channel }));
  for (const channel of COUNTED) if (!list.some((t) => t.channel === channel)) list.push({ tid: "", channel });
  return list.sort((a, b) => COUNTED.indexOf(a.channel as never) - COUNTED.indexOf(b.channel as never));
}

export function emptyInput(terminals: { tid: string; channel: Channel }[]): ShiftInput {
  const zeros = <K extends string>(keys: readonly (readonly [K, string])[]) =>
    Object.fromEntries(keys.map(([k]) => [k, 0])) as Record<K, number>;
  return {
    sales: {
      dineIn: { gross: 0, returns: 0, employeeDrinks: 0 },
      driveThru: { gross: 0, returns: 0, employeeDrinks: 0 },
      online: { gross: 0, returns: 0 },
    },
    delivery: zeros(DELIVERY),
    app: zeros(APP_PAYMENTS),
    terminals: defaultMachines(terminals).map((t) => ({ ...t, ...zeros(TERMINAL_FIELDS) })),
    onlinePos: { used: false, card: 0 },
    cash: 0,
    cashier: "",
    notes: "",
  };
}

// ---- Night shift --------------------------------------------------------------
// The night form takes the Z report (full-day sales), but the machine slips and the cash
// are the night's own: the morning reconciliation closed the card batch and the morning
// cash was handed over. So only the sales lines have the morning taken off.

const TOTAL_KEYS = [
  "gross", "returns", "employeeDrinks", "onlineCard", "net", "online", "delivery", "app", "terminal", "cash", "expectedCash", "cashDiff",
] as const satisfies readonly (keyof ShiftTotals)[];
const SALES_KEYS = ["gross", "returns", "employeeDrinks", "onlineCard", "net", "online", "delivery", "app"] as const;

/** The night shift's own figures, from what the night form holds and the morning's handover. */
export function nightShare(entered: ShiftTotals, morning: ShiftTotals | null): ShiftTotals {
  const out = { ...entered };
  if (morning) for (const k of SALES_KEYS) out[k] = round(entered[k] - morning[k]);
  out.expectedCash = round(out.net - out.terminal);
  out.cashDiff = round(out.cash - out.expectedCash);
  return out;
}

/** The whole day: morning and night shares added up. Its cash variance is the sum of both shifts'. */
export function addTotals(a: ShiftTotals | null, b: ShiftTotals): ShiftTotals {
  if (!a) return { ...b };
  return Object.fromEntries(TOTAL_KEYS.map((k) => [k, round(a[k] + b[k])])) as unknown as ShiftTotals;
}

// ---- Variance rules (thresholds are set by head office) --------------------

export interface Settings {
  tolerance: number; // SAR: within ± this, a shift counts as balanced
  high: number; // SAR: beyond this, a variance is high severity
  cashShareRatio: number; // flag a day when its cash share is below this fraction of the store's 14-day average
  cashShareMinDrop: number; // ...and at least this many points (0.04 = 4 points) lower
}

export const DEFAULT_SETTINGS: Settings = {
  tolerance: 10,
  high: 50,
  cashShareRatio: 0.65,
  cashShareMinDrop: 0.04,
};

/** Bounds the admin form and the API both enforce. */
export const SETTINGS_LIMITS: Record<keyof Settings, [number, number]> = {
  tolerance: [0, 1000],
  high: [1, 100000],
  cashShareRatio: [0.1, 0.99],
  cashShareMinDrop: [0, 0.5],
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
  kind: "cash_short" | "cash_over" | "cash_share" | "late" | "missing" | "resubmitted";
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
  const state = varianceState(t.cashDiff, s.tolerance);
  if (state === "ok") return [];
  return [{
    kind: state === "short" ? "cash_short" : "cash_over",
    severity: Math.abs(t.cashDiff) > s.high ? "high" : "medium",
    label: state === "short" ? "Cash short" : "Cash over",
    detail: `${sar(t.cashDiff)} SAR vs expected`,
  }];
}

// ---- Entry checks: the mistakes stores have made, stopped before they are saved ----

const amt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface EntryProblem { message: string; field: string }

/**
 * Figures that can't be right for one shift. Run by the form and again by the server.
 * The margin is head office's high-variance threshold, so small slip differences never block.
 */
export function entryProblem(input: ShiftInput, shift: Shift, morning: ShiftTotals | null, s: Pick<Settings, "high">): EntryProblem | null {
  const full = computeTotals(input);
  const own = shift === "night" ? nightShare(full, morning) : full;
  const margin = Math.max(s.high, 1);
  const withMorning = shift === "night" && !!morning;
  const whose = shift === "morning" ? "the morning's" : withMorning ? "the night's own" : "the whole day's";

  if (full.gross <= 0) {
    return { message: `Enter the sales from the ${shift === "night" ? "Z" : "X"} report`, field: "gross-dineIn" };
  }
  // the Z report's employee drinks cover the full day, so they can't be below the morning's
  if (withMorning && full.employeeDrinks + 0.005 < morning!.employeeDrinks) {
    return {
      message: `Employee drinks (${amt(full.employeeDrinks)}) are lower than the morning's (${amt(morning!.employeeDrinks)}). Enter the full-day figure from the Z report`,
      field: "drinks-dineIn",
    };
  }
  // employee drinks typed under returns as well: taken off twice, so the shift is over by exactly that much
  if (full.employeeDrinks > margin && full.returns + 0.005 >= full.employeeDrinks && Math.abs(own.cashDiff - full.employeeDrinks) <= margin) {
    return {
      message: `The employee drinks (${amt(full.employeeDrinks)}) seem to be in Total return as well. Enter only real returns there`,
      field: "ret-dineIn",
    };
  }
  // the mada amount typed again under Other cards
  for (const [i, t] of input.terminals.entries()) {
    const otherSchemes = round(n(t.visa) + n(t.master) + n(t.gcc));
    if (n(t.other) > margin && (n(t.other) === n(t.mada) || round(n(t.other) + otherSchemes) === n(t.mada))) {
      return {
        message: `Other cards (${amt(t.other)}) repeats the mada amount on card machine ${i + 1}. Enter mada, Visa and Mastercard separately, and use Other cards only for cards not listed`,
        field: `t${i}-other`,
      };
    }
  }
  // the night typed the whole day's slips and cash: together they come to the full day's sales
  if (withMorning && morning!.net > margin && Math.abs(own.terminal + own.cash - full.net) <= margin) {
    return {
      message: "These are the whole day's figures: your machine reconciliation and cash add up to the full day's sales. "
        + "Enter only the night's own reconciliation and cash. The morning's are already counted",
      field: "t0-mada",
    };
  }
  // cards can't take more than was sold
  if (own.terminal > own.net + margin) {
    return {
      message: `The machine reconciliation (${amt(own.terminal)}) is more than ${whose} sales (${amt(own.net)}). `
        + (withMorning ? "Enter only the night's reconciliation, not the whole day's"
          : shift === "morning" ? "Enter only this morning's reconciliation. Check the machine slips are for this morning only"
          : "Check the machine slips and the Z report"),
      field: "t0-mada",
    };
  }
  // the online POS machine only takes the online POS's manual card payments
  const onlineIdx = input.terminals.findIndex((t) => t.onlinePos);
  const onlineMachine = onlineIdx < 0 ? 0 : terminalTotal(input.terminals[onlineIdx]);
  const ownOnlineCard = Math.max(0, round(full.onlineCard - (withMorning ? morning!.onlineCard : 0)));
  if (onlineMachine > ownOnlineCard + margin) {
    return {
      message: `The online POS machine has ${amt(onlineMachine)}, but this shift's online manual card payments are ${amt(ownOnlineCard)}. `
        + "Enter the manual card payments from the report, or remove the online machine if it wasn't used",
      field: `t${onlineIdx}-mada`,
    };
  }
  // one machine's slips entered again as another machine
  for (const [i, t] of input.terminals.entries()) {
    if (terminalTotal(t) <= margin) continue;
    const twin = input.terminals.findIndex((o, j) => j < i && TERMINAL_FIELDS.every(([k]) => n(o[k]) === n(t[k])));
    if (twin >= 0) {
      return {
        message: `Card machines ${twin + 1} and ${i + 1} have exactly the same figures. Enter each machine's own reconciliation once, and leave a machine that wasn't used at 0`,
        field: `t${i}-mada`,
      };
    }
  }
  // an empty drawer after cash sales is almost always a count that wasn't entered
  if (own.cash <= 0 && own.expectedCash > margin) {
    return { message: "Cash is 0. Count the drawer and enter this shift's cash sales", field: "cash" };
  }
  // the night counted the morning's cash in with its own: it is over by the morning's cash.
  // The night can have a difference of its own on top, so allow up to a tenth of the morning's cash.
  // Skipped for a small morning count, where an ordinary difference could look the same
  if (withMorning && morning!.cash > 2 * margin && Math.abs(own.cashDiff - morning!.cash) <= Math.max(margin, morning!.cash * 0.1)) {
    return {
      message: "The cash looks like the whole day's: it seems to include the morning's, which is already handed over. "
        + "Count and enter only the night's own cash",
      field: "cash",
    };
  }
  return null;
}

// ---- Deadlines (Asia/Riyadh, UTC+3, no DST) -------------------------------

const RIYADH_OFFSET_MS = 3 * 3600_000;

/** Night is due 02:00 the next day. The morning has no due time of its own: the store submits
 *  when it suits them and the time is recorded; it closes with the day, at the same 02:00. */
export function deadlineUtc(businessDate: string, _shift: Shift): number {
  const [y, m, d] = businessDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d + 1, 2) - RIYADH_OFFSET_MS;
}

/** Only the night can be late. */
export const hasDueTime = (shift: Shift) => shift === "night";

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
