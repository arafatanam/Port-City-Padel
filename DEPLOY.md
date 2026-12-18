# Deploy Port City Padel on Cloudflare (from GitHub)

After this setup, every push to `main` on GitHub rebuilds and redeploys the site automatically.

## 1. Domain
Cloudflare dashboard → **Domain Registration → Register Domains** → buy the domain (e.g. `portcitypadel.com`).

## 2. Database (D1)
1. Dashboard → **Storage & Databases → D1 SQL Database → Create**.
2. Name: `port-city-padel`. Location: **Asia-Pacific** (closest to Bangladesh).
3. Copy the **Database ID**.
4. On GitHub, open `wrangler.jsonc` → ✏️ edit:
   - `database_id`: paste the ID
   - `MAIL_FROM`: `noreply@<your domain>`
   - `APP_URL`: `https://<your domain>`
5. Commit to `main`.

## 3. Connect GitHub → Cloudflare Workers
1. Dashboard → **Workers & Pages → Create → Import a repository**.
2. Connect GitHub and allow access to `Port-City-Padel`. Select the repo.
3. Settings:
   - **Project name:** `port-city-padel` (must match `name` in `wrangler.jsonc`)
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler d1 migrations apply port-city-padel --remote && npx wrangler deploy`
   - Root directory: `/` (default)
4. **Create and deploy.** The first build takes 1–2 minutes.

The deploy command creates and updates the database tables on every deploy (safe to repeat).
If the build log says the token lacks D1 permission: Worker → **Settings → Build → API token** → edit it to add *D1: Edit*, then retry the build.

## 4. Who is staff (secrets)
Worker → **Settings → Variables and Secrets → Add** (type **Secret**):

| Name | Value |
|---|---|
| `CLUB_ADMINS` | Club Admin emails, comma-separated |
| `COURT_MANAGERS` | Court Manager emails, comma-separated |

People get the role the next time they log in. After that, a Club Admin can also change roles in **Desk → Players**.

## 5. Email (login codes and notifications)
1. Switch to the **Workers Paid** plan ($5/month). On the free plan, email only reaches verified addresses.
2. Dashboard → **Compute → Email Service → Email Sending → Onboard Domain** → pick your domain. Cloudflare adds the DNS records itself (takes 5–15 minutes).

Until this is done, nobody can log in, because login codes are sent by email.

## 6. Custom domain
Worker → **Settings → Domains & Routes → Add → Custom domain** → `portcitypadel.com` (and `www.` if you want).

## 7. First run
1. Open your domain on a phone, log in with a Club Admin email.
2. **Desk → Prices:** set the club's bKash number and ball price, and check the court price (৳3,000/hour) and racket price (৳250).
3. Add the app to your home screen to check it installs.

## Logs
Worker → **Observability / Logs** shows errors, including failed emails.

## Local development
See `README.md`.
