# Deploy Port City Padel on Cloudflare (from GitHub)

Every push to `main` rebuilds and redeploys automatically. Installed apps on phones pick up the new version the next time they're opened (see "Updates" below).

## 1. Database (D1) — needed before the first deploy works
1. Dashboard → **Storage & Databases → D1 SQL Database → Create**.
2. Name: `port-city-padel`. Location: **Asia-Pacific**.
3. Copy the **Database ID**.
4. On GitHub, open `wrangler.jsonc` → ✏️ edit → replace `00000000-0000-0000-0000-000000000000` with the ID → **Commit to main**.

## 2. Build settings
Worker `port-city-padel` → **Settings → Build**:
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler d1 migrations apply port-city-padel --remote && npx wrangler deploy`

The deploy command creates/updates the database tables on every deploy (safe to repeat). If the log says the API token lacks D1 permission: **Settings → Build → API token** → edit it to add *D1: Edit*, then retry.

## 3. Variables and secrets
Worker → **Settings → Variables and Secrets → Add**:

| Name | Type | Value |
|---|---|---|
| `CLUB_ADMIN_PIN` | Secret | 6 digits: opens the Club Admin portal |
| `COURT_MANAGER_PIN` | Secret | a different 6 digits: opens the Court Manager portal |
| `VAPID_PUBLIC_KEY` | Text | from `npm run vapid` (run once on your computer) |
| `VAPID_PRIVATE_KEY` | Secret | from the same `npm run vapid` run |

Generate the push keys once and never change them: changing them switches off notifications for everyone until they reopen the app.

Your app address until the domain is bought: Worker → **Settings → Domains & Routes** shows the `…workers.dev` URL.

## 4. Test login until the domain exists
Login codes and guest invites are sent by email, and Cloudflare can only send email from a domain you own. Until then the app is in test mode: **Log in** → any email → code `000000`. It opens player accounts only; staff always need their PIN.

Anyone with the link can use this code, with any email. Don't share the link or take real bookings yet.

## 5. When the domain is bought
1. Dashboard → **Domain Registration → Register Domains** → buy it.
2. **Compute → Email Service → Email Sending → Onboard Domain** → pick it (DNS records are added for you, 5–15 min).
3. Switch to **Workers Paid** ($5/month) so email reaches everyone, not just verified addresses.
4. In `wrangler.jsonc` set `MAIL_FROM` to `noreply@<your domain>`, commit.
5. Worker → **Settings → Domains & Routes → Add → Custom domain** → your domain.
6. Add the Text variable `PLAYER_LOGIN` = `on` (and remove `DEV_LOG_CODES` if you added it). Real codes now go out by email, `000000` stops working, and everyone who used it is logged out.

People who installed the app from the `workers.dev` address must reinstall it from the new domain (it counts as a different app). Best to buy the domain before inviting players.

## 6. First run
1. Open the address on your phone → follow the install steps → open the app from the home screen → tap **Club Admin**, enter the PIN, then add your name and photo.
2. Allow notifications, then **Profile → Send a test notification**.
3. As Court Manager, open **Prices:** set the court price and the phone number players call.
4. To try everything with pretend players: tap your photo (top right) → **Add demo data**. It is removed automatically when you turn on `PLAYER_LOGIN`.

## Updates
- No app store: the app on each phone is the website.
- When you push to GitHub, Cloudflare deploys in 1–2 minutes.
- An app that's closed loads the new version next time it's opened. An app that's open shows a "New version ready" popup with a Restart button. It can't be closed. It waits only while someone is on the last booking step.
- Home-screen icon and app name changes can take a few days to show on Android and need a reinstall on iPhone. Everything else updates right away.

## Logs
Worker → **Observability / Logs**: errors, failed notifications and emails.
