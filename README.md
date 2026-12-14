# Half Million · Cash handover

Shift cash handover for stores and a variance dashboard for head office. It replaces the
DSR workbook (one sheet per day plus `Main`) with two forms per store per day:

- **Morning shift**, due 14:00 (Riyadh): enters only the morning's own figures.
- **Night shift**, due 02:00 the next day: enters the **full day**. That means the POS Z report,
  each machine's end-of-day settlement, and all the cash for the day. The night shift's own share
  is the full day minus the morning.

Live prototype: https://hm-cash-handover.magictales64.workers.dev

## The math

Morning figures come from the **X report** (the till isn't closed). Night figures come from the
**Z report** printed at closing, which covers the full day.

```
Sales          = Dine in + Drive thru − their returns   (Total Sale / Total Return per terminal)
Card machines  = mada machine reconciliation slips, by card type (SPAN/mada, Visa, Mastercard, GCCNET, other)
Expected cash  = Sales − Card machines
Cash variance  = counted cash − expected cash
Night share    = full day − morning, for every figure above
```

Online, the delivery apps and the app payments are recorded with each handover but change no figure.
Night rows store the full-day figures, and the night share is worked out when the data is read.
A full day lower than the morning is refused, both in the form and by the API.
`shared/recon.test.ts` checks the rule against the DSR sheet (1 and 12 Nov 2026) and the 15 Jun X report sample.

## What gets flagged

Admins set every threshold on the **Thresholds** page, and they are stored in D1.

| Flag | Rule |
| --- | --- |
| Cash short / over | Cash variance beyond the tolerance; high beyond the high level |
| Cash share dropped | A day's cash share is below a set fraction of the store's 14-day average, and at least a set number of points lower |
| Submitted late / Not submitted | Against the 14:00 and 02:00 deadlines |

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
