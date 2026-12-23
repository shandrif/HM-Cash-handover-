import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTotals, defaultMachines, emptyInput, deadlineUtc, businessDateNow, shiftFlags, nightShare, addTotals, cleanSettings, DEFAULT_SETTINGS, entryProblem } from "./recon.ts";

function day(gross: [number, number, number], applePay: number, wallet: number, cash: number,
             dine: Partial<Record<string, number>>, drive: Partial<Record<string, number>>) {
  const i = emptyInput([{ tid: "93831", channel: "dineIn" }, { tid: "57425", channel: "driveThru" }]);
  i.sales.dineIn.gross = gross[0]; i.sales.driveThru.gross = gross[1]; i.sales.online.gross = gross[2];
  i.app.applePay = applePay; i.app.wallet = wallet; i.cash = cash;
  Object.assign(i.terminals[0], dine); Object.assign(i.terminals[1], drive);
  return computeTotals(i);
}

test("matches DSR sheet, 1 Nov 2026", () => {
  const t = day([4568, 12420, 331], 297, 34, 2540, { mada: 3100, visa: 671 },
                { gcc: 45, master: 172, mada: 9064, visa: 1396.5 });
  assert.equal(t.net, 16988); // dine in + drive thru; the online POS wasn't used for dine in
  assert.equal(t.online, 0);
  assert.equal(t.terminal, 14448.5); // sheet "Grand Total recon"
  assert.equal(t.expectedCash, 2539.5);
  assert.equal(t.cashDiff, 0.5);
});

test("matches DSR sheet, 12 Nov 2026", () => {
  const t = day([5239, 14705, 517.65], 507.65, 10, 3475, { mada: 3788, visa: 495 },
                { master: 160, mada: 10247, visa: 1781 });
  assert.equal(t.net, 19944);
  assert.equal(t.expectedCash, 3473);
  assert.equal(t.cashDiff, 2);
});

test("online, delivery apps and app payments change nothing", () => {
  const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
  i.sales.dineIn.gross = 1000; i.sales.dineIn.returns = 20; i.terminals[0].mada = 600; i.cash = 380;
  const before = computeTotals(i);
  i.sales.online.gross = 500; i.sales.online.returns = 50; i.delivery.jahez = 200; i.app.applePay = 90;
  const after = computeTotals(i);
  assert.equal(before.expectedCash, 380); // 1000 − 20 − 600
  assert.equal(after.expectedCash, before.expectedCash);
  assert.equal(after.cashDiff, 0);
  i.onlinePos.used = true; // the online total alone still changes nothing
  assert.equal(computeTotals(i).expectedCash, 380);
  assert.equal(computeTotals(i).online, 500);
});

test("online POS used for dine in: only its manual card payments count", () => {
  const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
  i.sales.dineIn.gross = 1000; i.terminals[0].mada = 600; i.cash = 400;
  i.sales.online.gross = 520; // online total on the X report: app payments 370 + manual cards 150
  i.onlinePos = { used: true, card: 150 }; // the 150 went through one more mada machine
  i.terminals.push({ tid: "2", channel: "dineIn", onlinePos: true, mada: 150, visa: 0, master: 0, gcc: 0, other: 0 });
  const t = computeTotals(i);
  assert.equal(t.onlineCard, 150);
  assert.equal(t.net, 1150);
  assert.equal(t.terminal, 750); // 600 dine in + 150 online POS machine
  assert.equal(t.expectedCash, 400); // 1000 + 150 − 750: the slips tally
  assert.equal(t.cashDiff, 0);
  i.onlinePos.used = false; // answered "No": the card figure is ignored
  assert.equal(computeTotals(i).net, 1000);
});

test("night: online POS manual cards are full day on the Z report, less the morning's", () => {
  const m = emptyInput([]); m.sales.dineIn.gross = 1000; m.onlinePos = { used: true, card: 100 }; m.cash = 1100;
  const n = emptyInput([]); n.sales.dineIn.gross = 3000; n.onlinePos = { used: true, card: 250 }; n.cash = 2150;
  const night = nightShare(computeTotals(n), computeTotals(m));
  assert.equal(night.onlineCard, 150);
  assert.equal(night.net, 2150); // (3000 + 250) − (1000 + 100)
  assert.equal(night.cashDiff, 0);
});

test("night didn't use the online POS: the morning's manual cards are carried, the night has none of its own", () => {
  // morning: 1,000 dine in + 150 online manual cards; its machines show 600 + 150; cash 400
  const m = emptyInput([]); m.sales.dineIn.gross = 1000; m.onlinePos = { used: true, card: 150 }; m.cash = 400;
  m.terminals = [{ tid: "1", channel: "dineIn", mada: 600, visa: 0, master: 0, gcc: 0, other: 0 },
    { tid: "2", channel: "dineIn", onlinePos: true, mada: 150, visa: 0, master: 0, gcc: 0, other: 0 }];
  // night: Z full day dine in 3,000; no online POS at night, so the full-day figure is still the morning's 150
  const n = emptyInput([]); n.sales.dineIn.gross = 3000; n.onlinePos = { used: true, card: 150 }; n.cash = 700;
  n.terminals = [{ tid: "1", channel: "dineIn", mada: 1300, visa: 0, master: 0, gcc: 0, other: 0 }];
  const mt = computeTotals(m), night = nightShare(computeTotals(n), mt);
  assert.equal(mt.cashDiff, 0);
  assert.equal(night.onlineCard, 0);
  assert.equal(night.net, 2000); // (3000 + 150) − (1000 + 150)
  assert.equal(night.cashDiff, 0); // 2,000 − 1,300 = 700 counted
});

test("employee drinks come off sales on their own line, not as returns", () => {
  const i = emptyInput([]);
  // X report 21 Dec 2026: total sale 3,376.00 includes 720.00 employee drinks; the real return is 14.00
  i.sales.dineIn = { gross: 3376, returns: 14, employeeDrinks: 720 };
  i.sales.driveThru.gross = 5610;
  i.terminals[0].mada = 2155.5; i.terminals[1].mada = 5018; i.cash = 1075;
  const m = computeTotals(i);
  assert.deepEqual([m.gross, m.returns, m.employeeDrinks, m.net], [8986, 14, 720, 8252]);
  assert.equal(m.cashDiff, -3.5);
  assert.equal(entryProblem(i, "morning", null, { high: 50 }), null);
  // typed under returns as well
  i.sales.dineIn.returns = 734;
  assert.equal(entryProblem(i, "morning", null, { high: 50 })!.field, "ret-dineIn");

  // night: the Z report has the full day's 900, of which 180 are the night's
  const z = emptyInput([]);
  z.sales.dineIn = { gross: 5000, returns: 14, employeeDrinks: 900 };
  z.sales.driveThru.gross = 10000;
  z.terminals[0].mada = 5000; z.cash = 834;
  const n = nightShare(computeTotals(z), m);
  assert.deepEqual([n.returns, n.employeeDrinks, n.net, n.cashDiff], [0, 180, 5834, 0]);
  assert.equal(addTotals(m, n).employeeDrinks, 900);
  assert.equal(entryProblem(z, "night", m, { high: 50 }), null);
  z.sales.dineIn.employeeDrinks = 180; // only the night's
  assert.equal(entryProblem(z, "night", m, { high: 50 })!.field, "drinks-dineIn");
});

test("deadlines in Riyadh time: night 02:00; the morning has none and closes with the day", () => {
  assert.equal(new Date(deadlineUtc("2026-12-13", "morning")).toISOString(), "2026-12-13T23:00:00.000Z");
  assert.equal(new Date(deadlineUtc("2026-12-13", "night")).toISOString(), "2026-12-13T23:00:00.000Z");
  assert.equal(businessDateNow(Date.parse("2026-12-13T22:30:00Z")), "2026-12-13"); // 01:30 Riyadh
  assert.equal(businessDateNow(Date.parse("2026-12-14T04:00:00Z")), "2026-12-14"); // 07:00 Riyadh
});

test("night: Z report less the morning, with the night's own slips and cash; day adds both", () => {
  const shift = (dine: number, drive: number, ret: number, slips: number, cash: number) => {
    const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
    i.sales.dineIn.gross = dine; i.sales.driveThru.gross = drive; i.sales.driveThru.returns = ret;
    i.terminals[0].mada = slips; i.cash = cash;
    return computeTotals(i);
  };
  const morning = shift(1499, 8464.4, 14, 7985.4, 1966); // X report; expected 1,964, counted +2
  const entered = shift(9000, 16000, 0, 11000, 4040.6); // Z report 25,000; night slips and night cash
  const night = nightShare(entered, morning);
  assert.equal(night.net, 15050.6); // 25,000 − 9,949.40
  assert.equal(night.terminal, 11000);
  assert.equal(night.expectedCash, 4050.6);
  assert.equal(night.cashDiff, -10);
  const whole = addTotals(morning, night);
  assert.equal(whole.net, 25000);
  assert.equal(whole.terminal, 18985.4);
  assert.equal(whole.cashDiff, -8); // morning +2, night −10
  assert.equal(nightShare(entered, null).net, 25000); // no morning yet: the night carries the day
});

test("thresholds come from settings", () => {
  const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
  i.sales.dineIn.gross = 1000; i.terminals[0].mada = 900; i.cash = 80; // expected 100, short 20
  assert.equal(shiftFlags(computeTotals(i), DEFAULT_SETTINGS)[0].kind, "cash_short");
  assert.equal(shiftFlags(computeTotals(i), { ...DEFAULT_SETTINGS, tolerance: 25 }).length, 0);
  assert.equal(cleanSettings({ tolerance: -5, high: "x" }).tolerance, 0);
  assert.equal(cleanSettings({ tolerance: 80, high: 20 }).high, 80);
});

const round2 = (v: number) => Math.round(v * 100) / 100;

test("sample X report, 15 Jun 2026 14:54 (Aqiq)", () => {
  // X reports: №1 Main POS sale 1,499; №2 Drive Thru sale 8,464.40, return 14; №3 Online 272 (not used for dine in)
  // Machine slips: 2 + 1,126 + 98 and 337 + 5,370.40 + 1,052
  const i = emptyInput([{ tid: "107262502155", channel: "dineIn" }, { tid: "107262502252", channel: "driveThru" }]);
  i.sales.dineIn.gross = 1499;
  i.sales.driveThru.gross = 8464.4; i.sales.driveThru.returns = 14;
  i.sales.online.gross = 272;
  Object.assign(i.terminals[0], { master: 2, mada: 1126, visa: 98 });
  Object.assign(i.terminals[1], { master: 337, mada: 5370.4, visa: 1052 });
  i.cash = 1958; // the X report's cash lines, 282 + 1,676
  const t = computeTotals(i);
  assert.equal(t.net, 9949.4);
  assert.equal(t.terminal, 7985.4);
  assert.equal(t.expectedCash, 1964);
  assert.equal(t.cashDiff, -6);
  assert.equal(shiftFlags(t, DEFAULT_SETTINGS).length, 0); // inside ±10
});

test("every form starts with a dine-in and a drive-thru machine", () => {
  const chan = (l: { channel: string }[]) => l.map((t) => t.channel).join();
  assert.equal(chan(defaultMachines([])), "dineIn,driveThru");
  assert.equal(chan(defaultMachines([{ tid: "9", channel: "driveThru" }])), "dineIn,driveThru");
  assert.equal(chan(defaultMachines([{ tid: "1", channel: "driveThru" }, { tid: "2", channel: "dineIn" }, { tid: "3", channel: "driveThru" }])), "dineIn,driveThru,driveThru");
  assert.equal(chan(emptyInput([]).terminals), "dineIn,driveThru");
});

// ---- entry checks, from real handovers (store codes left out) ----
function shift(dine: number, drive: number, dineM: number, driveM: number, cash: number, online?: { card: number; machine: number }) {
  const i = emptyInput([{ tid: "", channel: "dineIn" }, { tid: "", channel: "driveThru" }]);
  i.sales.dineIn.gross = dine; i.sales.driveThru.gross = drive;
  i.terminals[0].mada = dineM; i.terminals[1].mada = driveM; i.cash = cash; i.cashier = "x";
  if (online) {
    i.onlinePos = { used: true, card: online.card }; i.sales.online.gross = online.card + 500;
    i.terminals.push({ tid: "", channel: "dineIn", onlinePos: true, mada: online.machine, visa: 0, master: 0, gcc: 0, other: 0 });
  }
  return i;
}
const S = { high: 50 };

test("entry check: the night types the whole day's reconciliation and cash", () => {
  const m = computeTotals(shift(1240, 3504, 1040, 2588, 1125));
  const p = entryProblem(shift(6107, 13340.6, 4719, 10307.6, 4421), "night", m, S);
  assert.match(p!.message, /whole day's figures/);
});

test("entry check: the night types the whole day's reconciliation, cash left at 0", () => {
  const m = computeTotals(shift(2114, 3247, 2000, 2860, 501));
  const p = entryProblem(shift(6841, 10734, 5902, 9545, 0), "night", m, S);
  assert.match(p!.message, /more than the night's own sales/);
});

test("entry check: the morning's reconciliation is more than its sales", () => {
  const p = entryProblem(shift(895, 2022, 1700, 3518, 352), "morning", null, S);
  assert.match(p!.message, /more than the morning's sales/);
});

test("entry check: online machine filled with no manual card payments", () => {
  const p = entryProblem(shift(6841, 14853, 5271, 8158, 1550, { card: 0, machine: 5271 }), "night", null, S);
  assert.match(p!.message, /online POS machine has 5,271.00/);
});

test("entry check: cash left at 0", () => {
  const p = entryProblem(shift(1227, 3482, 1037, 3333, 0), "morning", null, S);
  assert.equal(p!.field, "cash");
});

test("entry check: the night's cash includes the morning's, its reconciliation doesn't", () => {
  const m = computeTotals(shift(1086, 4237, 800, 3290, 1233));
  const night = (cash: number) => entryProblem(shift(2996, 12369.6, 1571, 6384.6, cash), "night", m, S);
  assert.equal(night(3320)!.field, "cash"); // 2,087 of its own + the morning's 1,233
  assert.match(night(3326)!.message, /only the night's own cash/); // counted, a few riyals over
  assert.equal(night(2087), null);
  assert.equal(night(2093), null);
  assert.equal(night(2687), null); // over by something else is still allowed
  const small = computeTotals(shift(1000, 0, 940, 0, 60)); // small morning cash: ordinary overs pass
  assert.equal(entryProblem(shift(3000, 0, 1500, 0, 560), "night", small, S), null);
});

test("entry check: the night's cash includes the morning's, and the night is short on its own", () => {
  const m = computeTotals(shift(1269, 4510, 1183, 3941, 805));
  assert.equal(entryProblem(shift(3521, 10399, 5086, 1784, 2010), "night", m, S)!.field, "cash"); // 739 over: 805 − 66
  assert.equal(entryProblem(shift(3521, 10399, 5086, 1784, 1205), "night", m, S), null);
});

test("entry check: card slips entered twice", () => {
  const slips = { visa: 1590, master: 367, gcc: 0, other: 0 };
  const i = shift(6841, 14958, 0, 8158, 8370);
  Object.assign(i.terminals[0], { mada: 3314, ...slips });
  assert.equal(entryProblem(i, "night", null, S), null);
  i.terminals.push({ tid: "9", channel: "dineIn", mada: 3314, ...slips });
  assert.match(entryProblem(i, "night", null, S)!.message, /exactly the same figures/);
  const o = shift(895, 2022, 850, 1609, 352);
  Object.assign(o.terminals[0], { visa: 91, other: 759 }); // 759 + 91 = 850
  assert.equal(entryProblem(o, "morning", null, S)!.field, "t0-other");
  Object.assign(o.terminals[0], { mada: 759, other: 0 });
  assert.equal(entryProblem(o, "morning", null, S), null);
});

test("entry check: correct handovers pass, short or over", () => {
  const m = computeTotals(shift(1240, 3504, 1040, 2588, 1125));
  assert.equal(entryProblem(shift(1240, 3504, 1040, 2588, 1125), "morning", null, S), null);
  assert.equal(entryProblem(shift(6107, 13340.6, 3679, 7719.6, 3296), "night", m, S), null);
  assert.equal(entryProblem(shift(6107, 13340.6, 3679, 7719.6, 2000), "night", m, S), null); // short is still allowed
  assert.equal(entryProblem(shift(2000, 3000, 1000, 2000, 1500, { card: 500, machine: 500 }), "morning", null, S), null);
  assert.equal(entryProblem(shift(2000, 3000, 1000, 2000, 1500, { card: 500, machine: 498 }), "morning", null, S), null);
});
