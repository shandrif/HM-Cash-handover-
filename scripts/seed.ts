// Demo seed: stores, logins and ~5 weeks of shift submissions with a few planted problems.
// Usage: node --experimental-strip-types scripts/seed.ts > migrations/seed.sql
// Logins are written to credentials.local.txt (git-ignored).
import { writeFileSync } from "node:fs";
import { hashPassword } from "../worker/auth.ts";
import {
  addDays, businessDateNow, computeTotals, deadlineUtc, emptyInput, type Channel, type Shift,
} from "../shared/recon.ts";

let seed = 20261213;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const money = (v: number) => Math.round(v * 2) / 2; // POS figures end in .00 or .50 mostly
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

const STORES = [
  { code: "olaya", name: "Olaya", city: "Riyadh", scale: 1.15, delivery: 0.05 },
  { code: "malqa", name: "Al Malqa", city: "Riyadh", scale: 1.0, delivery: 0.03 },
  { code: "hittin", name: "Hittin", city: "Riyadh", scale: 0.9, delivery: 0 },
  { code: "qurtubah", name: "Qurtubah", city: "Riyadh", scale: 0.8, delivery: 0.04 },
  { code: "yasmin", name: "Al Yasmin", city: "Riyadh", scale: 0.95, delivery: 0 },
  { code: "nakheel", name: "Al Nakheel", city: "Riyadh", scale: 0.7, delivery: 0.06 },
  { code: "corniche", name: "Corniche", city: "Jeddah", scale: 1.05, delivery: 0.04 },
  { code: "khobar", name: "Al Khobar", city: "Khobar", scale: 0.85, delivery: 0.02 },
];
const CASHIERS = ["Faisal", "Omar", "Rana", "Jomar", "Abdullah", "Nouf", "Mark", "Sara", "Khalid", "Aileen"];

const words = "amber bean brew crema drip latte mocha roast steam cedar".split(" ");
const password = () => `${pick(words)}-${pick(words)}-${Math.floor(between(100, 999))}`;

const out: string[] = ["PRAGMA defer_foreign_keys = true;", "DELETE FROM sessions;", "DELETE FROM submissions;", "DELETE FROM users;", "DELETE FROM stores;"];
const creds: string[] = ["role\tusername\tpassword"];

const adminPw = password();
out.push(`INSERT INTO users (id, username, name, role, store_id, password_hash) VALUES (1, 'admin', 'Head office', 'admin', NULL, ${q(await hashPassword(adminPw))});`);
creds.push(`admin\tadmin\t${adminPw}`);

const now = Date.now();
const today = businessDateNow(now);
const DAYS = 35;

for (const [i, st] of STORES.entries()) {
  const id = i + 1;
  const terminals: { tid: string; channel: Channel }[] = [
    { tid: String(Math.floor(between(10000, 99999))), channel: "dineIn" },
    { tid: String(Math.floor(between(10000, 99999))), channel: "driveThru" },
  ];
  out.push(`INSERT INTO stores (id, code, name, city, terminals) VALUES (${id}, ${q(st.code)}, ${q(st.name)}, ${q(st.city)}, ${q(JSON.stringify(terminals))});`);
  const pw = password();
  const userId = 100 + id;
  out.push(`INSERT INTO users (id, username, name, role, store_id, password_hash) VALUES (${userId}, ${q(st.code)}, ${q(st.name + " store")}, 'store', ${id}, ${q(await hashPassword(pw))});`);
  creds.push(`store\t${st.code}\t${pw}`);

  const baseCashShare = between(0.14, 0.19);

  for (let back = DAYS; back >= 0; back--) {
    const date = addDays(today, -back);
    const weekday = new Date(date + "T00:00:00Z").getUTCDay();
    const weekend = weekday === 4 || weekday === 5 ? 1.12 : 1; // Thu/Fri busier
    for (const shift of ["morning", "night"] as Shift[]) {
      const deadline = deadlineUtc(date, shift);
      if (back === 0 && deadline > now && shift === "night") continue; // tonight not done yet

      // Planted problems -----------------------------------------------------
      const hittinLate = st.code === "hittin" && rnd() < 0.3;
      const hittinMissing = st.code === "hittin" && ((back === 3 && shift === "night") || (back === 0 && shift === "morning"));
      if (hittinMissing) continue;
      const malqaLinked = st.code === "malqa" && back <= 10 && [2, 5, 7, 9].includes(back) && shift === "night";
      const qurtubahSkim = st.code === "qurtubah" && back <= 4;
      const olayaOver = st.code === "olaya" && back === 6 && shift === "morning";
      // ----------------------------------------------------------------------

      const share = shift === "morning" ? between(0.38, 0.44) : between(0.56, 0.62);
      const net = 17500 * st.scale * weekend * share * between(0.88, 1.12);
      const input = emptyInput(terminals);
      input.sales.dineIn.gross = money(net * between(0.24, 0.3));
      input.sales.online.gross = money(net * between(0.02, 0.04));
      input.sales.driveThru.gross = money(net - input.sales.dineIn.gross - input.sales.online.gross);
      if (rnd() < 0.15) input.sales.driveThru.returns = money(between(12, 60));
      const netSales = computeTotals(input).net;

      if (st.delivery) {
        input.delivery.hungerStation = money(netSales * st.delivery * between(0.4, 0.7));
        input.delivery.jahez = money(netSales * st.delivery * between(0.2, 0.5));
      }
      input.app.applePay = rnd() < 0.85 ? money(netSales * between(0.012, 0.035)) : 0;
      input.app.wallet = rnd() < 0.8 ? Math.round(between(10, 90)) : 0;
      if (rnd() < 0.1) input.app.hmRewards = Math.round(between(10, 30));
      if (rnd() < 0.15) input.app.card = money(between(300, 550));

      const cashShare = qurtubahSkim ? between(0.05, 0.07) : baseCashShare * between(0.85, 1.15);
      const cash = money(netSales * cashShare);
      const t0 = computeTotals(input);
      const cardTotal = netSales - t0.delivery - t0.app - cash;

      // split card total over the two machines and card schemes
      const dineShare = between(0.22, 0.3);
      const split = (total: number, idx: number) => {
        const mada = money(total * between(0.74, 0.82));
        const visa = money(total * between(0.1, 0.15));
        const master = money(total * between(0.02, 0.05));
        const gcc = rnd() < 0.3 ? money(total * between(0.005, 0.015)) : 0;
        Object.assign(input.terminals[idx], { mada, visa, master, gcc, other: money(total - mada - visa - master - gcc) });
      };
      split(cardTotal * dineShare, 0);
      split(cardTotal * (1 - dineShare), 1);

      // counted cash: usually within a few riyals of expected
      const noise = rnd() < 0.9 ? Math.round(between(-6, 6) * 2) / 2 : Math.round(between(-16, 16));
      input.cash = money(cash + noise);
      input.posCard = money(computeTotals(input).terminal + (rnd() < 0.85 ? 0 : between(-8, 8)));

      if (malqaLinked) {
        // a card sale was keyed in the POS but settled in cash, and that cash is missing
        const gap = money(between(80, 160));
        input.posCard = money(input.posCard + gap);
        input.cash = money(input.cash - gap);
        // POS card says more than the machines: machines − POS = −gap, cash short by −gap
      }
      if (olayaOver) input.cash = money(input.cash + 120);

      input.cashier = pick(CASHIERS);
      const t = computeTotals(input);
      const lateBy = hittinLate ? between(25, 140) * 60000 : 0;
      const submittedAt = Math.round(deadline - between(5, 50) * 60000 + lateBy);
      if (submittedAt > now) continue;

      out.push(`INSERT INTO submissions (store_id, business_date, shift, data, net, delivery, app, pos_card, terminal, cash, expected_cash, cash_diff, card_diff, submitted_at, submitted_by, late) VALUES (${id}, ${q(date)}, ${q(shift)}, ${q(JSON.stringify(input))}, ${t.net}, ${t.delivery}, ${t.app}, ${t.posCard}, ${t.terminal}, ${t.cash}, ${t.expectedCash}, ${t.cashDiff}, ${t.cardDiff}, ${submittedAt}, ${userId}, ${lateBy ? 1 : 0});`);
    }
  }
}

writeFileSync(new URL("../credentials.local.txt", import.meta.url), creds.join("\n") + "\n");
console.log(out.join("\n"));
