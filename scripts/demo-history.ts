// DEMO ONLY: plausible history so the dashboard can be tried before real handovers arrive.
// Wipes all submissions, then writes N days for every store, with a few planted problems.
//   npx wrangler d1 execute hm-cash-handover --remote --json --command "SELECT code FROM stores" > codes.json
//   node --experimental-strip-types scripts/demo-history.ts codes.json 21 > .demo.sql
//   npx wrangler d1 execute hm-cash-handover --remote --file .demo.sql
// Clear before go-live:  DELETE FROM submissions; DELETE FROM settings WHERE key = 'demo';
import { readFileSync } from "node:fs";
import {
  addDays, businessDateNow, computeTotals, deadlineUtc, emptyInput, round,
  type ShiftInput, type Shift, DELIVERY, APP_PAYMENTS,
} from "../shared/recon.ts";

const [file, daysArg] = process.argv.slice(2);
if (!file) {
  console.error("Usage: demo-history.ts <codes.json from wrangler --json> [days=21]");
  process.exit(1);
}
const parsed = JSON.parse(readFileSync(file, "utf8"));
const codes: string[] = (Array.isArray(parsed) ? parsed[0].results : parsed.results).map((r: { code: string }) => r.code).sort();
const days = Math.max(1, Math.min(60, Number(daysArg) || 21));

function rng(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One shift's own share of sales, balanced to within a riyal or two. */
function shiftInput(r: () => number, size: number, cashier: string, opts: { skim?: boolean } = {}): ShiftInput {
  const i = emptyInput([]);
  const gross = round(size * (0.8 + r() * 0.4));
  i.sales.dineIn.gross = round(gross * 0.38);
  i.sales.driveThru.gross = round(gross * 0.47);
  i.sales.online.gross = round(gross - i.sales.dineIn.gross - i.sales.driveThru.gross);
  i.sales.dineIn.returns = r() < 0.3 ? round(10 + r() * 40) : 0;
  i.sales.driveThru.returns = r() < 0.2 ? round(10 + r() * 30) : 0;
  // what cash and cards have to cover: dine in + drive thru, less returns (online is a record)
  const net = round(i.sales.dineIn.gross + i.sales.driveThru.gross - i.sales.dineIn.returns - i.sales.driveThru.returns);
  i.delivery[DELIVERY[0][0]] = round(i.sales.online.gross * 0.55);
  i.delivery[DELIVERY[1][0]] = round(i.sales.online.gross * 0.35);
  i.delivery[DELIVERY[2][0]] = round(i.sales.online.gross - i.delivery.hungerStation - i.delivery.jahez);
  i.app[APP_PAYMENTS[1][0]] = round(i.sales.online.gross * 0.06);
  i.app[APP_PAYMENTS[4][0]] = round(i.sales.online.gross * 0.04);
  const cashShare = opts.skim ? 0.07 : 0.17 + r() * 0.06;
  const cash = round(net * cashShare);
  const card = round(net - cash);
  i.terminals[0].tid = `${cashier.slice(0, 2).toUpperCase()}01`;
  i.terminals[1].tid = `${cashier.slice(0, 2).toUpperCase()}02`;
  i.terminals[0].mada = round(card * 0.45 * 0.75);
  i.terminals[0].visa = round(card * 0.45 * 0.25);
  i.terminals[1].mada = round(card * 0.55 * 0.75);
  i.terminals[1].visa = round(card - i.terminals[0].mada - i.terminals[0].visa - i.terminals[1].mada);
  i.cash = round(cash + Math.round((r() - 0.5) * 4));
  i.cashier = cashier;
  return i;
}

/** Night form: Z report sales (morning + night), with the night's own slips and cash. */
function addInputs(a: ShiftInput, b: ShiftInput, cashier: string): ShiftInput {
  const out = structuredClone(a);
  for (const ch of ["dineIn", "driveThru", "online"] as const) {
    out.sales[ch].gross = round(a.sales[ch].gross + b.sales[ch].gross);
    out.sales[ch].returns = round(a.sales[ch].returns + b.sales[ch].returns);
  }
  for (const k of Object.keys(a.delivery) as (keyof ShiftInput["delivery"])[]) out.delivery[k] = round(a.delivery[k] + b.delivery[k]);
  for (const k of Object.keys(a.app) as (keyof ShiftInput["app"])[]) out.app[k] = round(a.app[k] + b.app[k]);
  // the night's slips and cash are its own: the morning reconciled and handed over
  out.terminals = structuredClone(b.terminals);
  out.cash = b.cash;
  out.cashier = cashier;
  return out;
}

const NAMES = ["Ahmed", "Omar", "Yousef", "Khalid", "Sara", "Noura", "Faisal", "Hassan", "Rami", "Majed"];
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const now = Date.now();
const today = businessDateNow(now);
const out: string[] = ["DELETE FROM submissions;", `INSERT INTO settings (key, value) VALUES ('demo', 'true') ON CONFLICT (key) DO UPDATE SET value = 'true';`];

function row(code: string, date: string, shift: Shift, input: ShiftInput, at: number) {
  const t = computeTotals(input);
  const late = at > deadlineUtc(date, shift) ? 1 : 0;
  out.push(
    `INSERT INTO submissions (store_id, business_date, shift, data, gross, returns, net, online, delivery, app, pos_card, terminal, cash, expected_cash, cash_diff, card_diff, cashier, submitted_at, submitted_by, late) ` +
    `SELECT s.id, ${q(date)}, ${q(shift)}, ${q(JSON.stringify(input))}, ${t.gross}, ${t.returns}, ${t.net}, ${t.online}, ${t.delivery}, ${t.app}, 0, ${t.terminal}, ${t.cash}, ${t.expectedCash}, ${t.cashDiff}, 0, ${q(input.cashier)}, ${at}, u.id, ${late} ` +
    `FROM stores s JOIN users u ON u.store_id = s.id WHERE s.code = ${q(code)} LIMIT 1;`,
  );
}

codes.forEach((code, idx) => {
  const r = rng(code);
  const size = 3500 + r() * 6000; // a shift's sales, varies by store
  for (let back = days; back >= 0; back--) {
    const date = addDays(today, -back);
    const morningDue = deadlineUtc(date, "morning");
    const nightDue = deadlineUtc(date, "night");
    const isLate = idx % 17 === 3 && back % 3 === 0;
    const mAt = isLate ? morningDue + (20 + r() * 90) * 60_000 : morningDue - (30 + r() * 150) * 60_000;
    if (mAt > now) continue;
    const a = NAMES[Math.floor(r() * NAMES.length)];
    const b = NAMES[Math.floor(r() * NAMES.length)];
    const morning = shiftInput(r, size, a);
    row(code, date, "morning", morning, mAt);

    const nAt = isLate ? nightDue + (15 + r() * 60) * 60_000 : nightDue - (20 + r() * 120) * 60_000;
    if (nAt > now) continue;
    const nightOnly = shiftInput(r, size * 1.3, b, { skim: idx % 31 === 11 && back <= 4 });
    if (idx % 23 === 5 && back % 4 === 1) {
      // planted: cash missing from the drawer
      nightOnly.cash = round(nightOnly.cash - round(120 + r() * 200));
    }
    row(code, date, "night", addInputs(morning, nightOnly, b), nAt);
  }
});

console.log(out.join("\n"));
console.error(`demo history: ${codes.length} stores × ${days + 1} days, ${out.length - 2} rows`);
