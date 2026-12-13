import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTotals, emptyInput, deadlineUtc, businessDateNow, shiftFlags, subtractTotals, cleanSettings, DEFAULT_SETTINGS } from "./recon.ts";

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
  assert.equal(t.net, 17319);
  assert.equal(t.terminal, 14448.5); // sheet "Grand Total recon"
  assert.equal(t.expectedCash, 2539.5);
  assert.equal(t.cashDiff, 0.5);
});

test("matches DSR sheet, 12 Nov 2026", () => {
  const t = day([5239, 14705, 517.65], 507.65, 10, 3475, { mada: 3788, visa: 495 },
                { master: 160, mada: 10247, visa: 1781 });
  assert.equal(t.net, 20461.65);
  assert.equal(t.expectedCash, 3473);
  assert.equal(t.cashDiff, 2);
});

test("cash and card off together is flagged high", () => {
  const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
  i.sales.dineIn.gross = 1000; i.posCard = 700; i.terminals[0].mada = 600; i.cash = 300;
  // expected cash = 1000 − 600 = 400, counted 300 → −100; machines − POS = −100
  const f = shiftFlags(computeTotals(i), DEFAULT_SETTINGS);
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, "linked");
});

test("deadlines in Riyadh time", () => {
  assert.equal(new Date(deadlineUtc("2026-12-13", "morning")).toISOString(), "2026-12-13T11:00:00.000Z");
  assert.equal(new Date(deadlineUtc("2026-12-13", "night")).toISOString(), "2026-12-13T23:00:00.000Z");
  assert.equal(businessDateNow(Date.parse("2026-12-13T22:30:00Z")), "2026-12-13"); // 01:30 Riyadh
  assert.equal(businessDateNow(Date.parse("2026-12-14T04:00:00Z")), "2026-12-14"); // 07:00 Riyadh
});

test("night = full day − morning", () => {
  const morning = day([1800, 5000, 120], 100, 10, 1000, { mada: 1500 }, { mada: 3500 });
  const full = day([4568, 12420, 331], 297, 34, 2540, { mada: 3100, visa: 671 }, { gcc: 45, master: 172, mada: 9064, visa: 1396.5 });
  const night = subtractTotals(full, morning);
  assert.equal(night.net, round2(full.net - morning.net));
  assert.equal(night.cashDiff, round2(full.cashDiff - morning.cashDiff));
  assert.equal(night.expectedCash, round2(full.expectedCash - morning.expectedCash));
  assert.deepEqual(subtractTotals(full, null), full);
});

test("thresholds come from settings", () => {
  const i = emptyInput([{ tid: "1", channel: "dineIn" }]);
  i.sales.dineIn.gross = 1000; i.terminals[0].mada = 900; i.posCard = 900; i.cash = 80; // short 20
  assert.equal(shiftFlags(computeTotals(i), DEFAULT_SETTINGS)[0].kind, "cash_short");
  assert.equal(shiftFlags(computeTotals(i), { ...DEFAULT_SETTINGS, tolerance: 25 }).length, 0);
  assert.equal(cleanSettings({ tolerance: -5, high: "x" }).tolerance, 0);
  assert.equal(cleanSettings({ tolerance: 80, high: 20 }).high, 80);
});

const round2 = (v: number) => Math.round(v * 100) / 100;
