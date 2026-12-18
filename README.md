# Port City Padel

Booking web app (installable PWA) for O2 Padel, Oxygen Sports Zone, Chattogram.
Spec: `docs/SPEC.md` · Deploy: `DEPLOY.md`

Stack: React + Vite front end, Hono API on one Cloudflare Worker, D1 database, Cloudflare Email Service, cron every 5 minutes.

## Run locally
```
npm install
npm run db:local        # create/update the local database
npm run dev             # http://localhost:5173
npm test                # booking, price, split and timing rules
```
Create `.dev.vars` (not committed):
```
CLUB_ADMINS=admin@test.local
COURT_MANAGERS=desk@test.local
DEV_LOG_CODES=1
APP_URL=http://localhost:5173
```
With `DEV_LOG_CODES=1`, login codes and emails are printed in the terminal instead of sent.

## Where things are
- `src/shared/rules.ts` — slot times, prices, deposit, bill split, drop-out and reschedule windows (tested)
- `worker/index.ts` — API, emails, cron (holds, open spots, reminders)
- `migrations/` — database tables
- `src/screens/` — Home, Book, Booking, Events, Desk (Court Manager), Admin (Club Admin)
