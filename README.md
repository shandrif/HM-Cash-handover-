# Half Million · Cash handover

Shift cash handover for stores and a variance dashboard for head office. It replaces the
DSR workbook (one sheet per day plus `Main`) with two forms per store per day:

- Morning shift: due 14:00 (Riyadh)
- Night shift: due 02:00 the next day

Live prototype: https://hm-cash-handover.magictales64.workers.dev

## The math (same as the DSR sheet)

```
Net sales      = gross − returns              (Dine in + Drive thru + Online)
Expected cash  = net − delivery apps − app payments − card machine settlements
Cash variance  = counted cash − expected cash  (sheet row "Diff")
Card variance  = card machines − POS card total (new: Mada/Visa/Master in POS vs the machines)
```

`shared/recon.test.ts` checks this against 1 and 12 Nov 2026 from the sheet.

## What gets flagged

| Flag | Rule |
| --- | --- |
| Cash short / over | Cash variance beyond ±10 SAR; high above 50 |
| Card machines ≠ POS | Card variance beyond ±10 SAR |
| Cash and card off together | Both off by about the same amount in the same direction: a card sale settled in cash, and that cash is missing |
| Cash share dropped | A day's cash share of sales is under 65% of the store's own 14-day average |
| Submitted late / Not submitted | Against the 14:00 and 02:00 deadlines |

The thresholds are constants at the top of `shared/recon.ts` and `worker/index.ts`.

## Stack

Vue 3, Tailwind CSS v4 and motion-v on the front end, with two components adapted from Inspira UI
(NumberTicker, and the shared-layout pill from AnimatedTabs). The API is a Cloudflare Worker (Hono)
with D1, served from the same Worker as the static assets.

```
src/        Vue app: login, store home, shift form, admin dashboard
worker/     API: sessions, submissions, dashboard aggregates and flags
shared/     reconciliation math and API types, used by both sides
migrations/ D1 schema
scripts/    demo seed (stores, logins, ~5 weeks of shifts with planted problems)
```

## Run locally

```bash
npm install
npm run db:migrate:local
npm run seed && npm run db:seed:local   # logins land in credentials.local.txt
npm run preview                         # builds and serves on http://localhost:8787
```

## Deploy

```bash
CLOUDFLARE_API_TOKEN=... npm run deploy
```

Run `npx wrangler d1 migrations apply hm-cash-handover --remote` first when the schema changes.
The seed **wipes all data**, so it's for the demo only.
