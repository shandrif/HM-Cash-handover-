# Half Million · Cash handover

Shift cash handover for stores and a variance dashboard for head office. It replaces the
DSR workbook (one sheet per day plus `Main`) with two forms per store per day:

- **Morning shift**, submitted at a time that suits the store (the time is recorded; it closes with the day at 02:00): enters only the morning's own figures.
- **Night shift**, due 02:00 the next day: enters the **full day**. That means the POS Z report,
  each machine's end-of-day settlement, and all the cash for the day. The night shift's own share
  is the full day minus the morning.

Live prototype: https://hm-cash-handover.magictales64.workers.dev

## The math

Morning figures come from the **X report** (the till isn't closed). At closing the night enters the
**Z report**, which covers the full day's sales. The morning reconciles its card machines (which closes
the batch) and hands its cash over, so the night's slips and cash count are the night's own.

```
Morning sales         = Dine in + Drive thru − their returns          (X report)
                        + online POS manual card payments, when the online POS was used for dine in
Night sales           = Z report (same lines, full day) − morning sales
Expected cash         = that shift's sales − that shift's machine slips (SPAN/mada, Visa, Mastercard, GCCNET, other)
Cash variance         = that shift's counted cash − its expected cash
Whole day variance    = morning variance + night variance, shown at closing with the split by shift
```

Some stores ring employee drinks up on the till. They are inside Total Sale but nobody pays for them, so
those stores get an **Employee drinks** box, which is taken off sales and kept apart from returns. Turn it on with
`UPDATE stores SET employee_drinks = 1 WHERE code = '...'`.

Only the online POS's manual card payments count: they are on the card machine slips, so the
reconciliation still tallies. The online POS total is kept for reference; online app payments never count.

Staff enter the figures blind: no totals, expected cash or variance are shown until the handover is
submitted. A count outside the tolerance is only told "doesn't match, add a note", never the amount.

Handovers are final. Before sending, staff confirm they have checked everything. A mistake found later
is fixed by submitting the shift again as a new handover (until 02:00): the earlier one stays on record
unchanged, marked as replaced, and the newest one counts. Admins see every handover for a shift in the store drawer.

The night row stores what was entered, and the night's share is worked out on every read, so a late
or corrected morning handover still gives the right night figures.
A Z report lower than the morning's sales is refused, both in the form and by the API.
`shared/recon.test.ts` checks the rule against the DSR sheet, the 15 Jun X report sample and a full day.

## What gets flagged

Admins set every threshold on the **Thresholds** page, and they are stored in D1.

| Flag | Rule |
| --- | --- |
| Cash short / over | Cash variance beyond the tolerance; high beyond the high level |
| Cash share dropped | A day's cash share is below a set fraction of the store's 14-day average, and at least a set number of points lower |
| Submitted late / Not submitted | Night against 02:00; a morning is only missing if not handed over by closing |

The overview opens on the last 7 days. The calendar picks any single day or a date range, and the arrows
beside it step one day (or one range) at a time.

The dashboard can be filtered by region, ROM, area manager and city. Rows can be grouped by store,
area manager, ROM, city or region, and every column sorts.

## Sign-in and security

Nothing is hardcoded. Every login starts with a generated one-time password, which has to be
replaced at first sign-in.

- Passwords use PBKDF2-SHA256 with 100k iterations. Sessions are random tokens, stored only as
  hashes, in an `HttpOnly; Secure; SameSite=Strict` `__Host-` cookie.
- Rate limiting: the Workers rate limiter allows 10 sign-in attempts a minute per IP.
- Lockout: 5 wrong passwords lock that username for 15 minutes. 30 failures from one IP lock that IP.
- Every write needs a same-origin request. CSP, HSTS and the frame/sniff headers are set on the
  API and on static files.
- A store login can only read and write its own store. Admin routes check the role.
- Changing or resetting a password signs out every session for that account.

## Stores and logins

The repo is public, so it holds no store list, staff names or credentials. Store data lives only in D1.

1. Create the first admin. This prints SQL to run, and the one-time password to the terminal:
   ```bash
   node --experimental-strip-types scripts/create-admin.ts first.last "Full Name" > .admin.sql
   npx wrangler d1 execute hm-cash-handover --remote --file .admin.sql && rm .admin.sql
   ```
2. Sign in, set a password, and open **Stores and logins** → **Import store list**.
3. Copy the Store List tab of the Ops Structure workbook, header row included, and paste it in.
   Stores are matched by Store ID. New stores get a login named after the ID, such as `b01`.
   The one-time passwords appear once, with a CSV download.

## Demo data

`scripts/demo-history.ts` **wipes all submissions** and writes generated shifts with some planted
problems. While it is loaded, the dashboard shows a "Demo data" badge. Before go-live, run:

```bash
npx wrangler d1 execute hm-cash-handover --remote --command "DELETE FROM submissions; DELETE FROM settings WHERE key = 'demo';"
```

## Stack

Vue 3, Tailwind CSS v4 and motion-v on the front end, with two components adapted from Inspira UI
(NumberTicker, and the shared-layout pill from AnimatedTabs). The API is a Cloudflare Worker (Hono)
with D1, served from the same Worker as the static assets.

```
src/        Vue app: login, password, store home, shift form, admin overview, logins, thresholds
worker/     API: auth and throttling, store submissions, admin aggregates, flags and imports
shared/     reconciliation math and API types, used by both sides
migrations/ D1 schema
scripts/    first-admin bootstrap, demo history
```

## Run locally

```bash
npm install
npm run db:migrate:local
node --experimental-strip-types scripts/create-admin.ts admin "Admin" > .admin.sql
npx wrangler d1 execute hm-cash-handover --local --file .admin.sql && rm .admin.sql
npm run preview        # builds and serves on http://localhost:8787
npm test
```

## Deploy

```bash
npx wrangler d1 migrations apply hm-cash-handover --remote   # when the schema changes
CLOUDFLARE_API_TOKEN=... npm run deploy
```
