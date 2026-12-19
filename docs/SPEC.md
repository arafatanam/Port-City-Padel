# Port City Padel Club — web app spec (draft v1, 2026-12-18)

Mobile-first web app (installable PWA) for booking **O2 Padel** at **Oxygen Sports Zone, Chattogram** — the only padel court in the city.

## Look
- Headings: **Barlow Condensed** 800 italic, uppercase
- Body: **Manrope**
- Palette: **Night Session** (dark)
  - bg `#070F1E` · surface `#111D33` · hero `#0F2747` · ink `#EAF0FA` · muted `#9AA7BD`
  - primary (lime) `#D4F53C` on `#0B1F3A` text · accent blue `#3FA2FF` · line `#22314E` · tint `#1A2A46`
- Logo: `logo.jpg` as is.

## Roles
| Role | Can do |
|---|---|
| Player | profile, self-chosen level, book, join open spots, pay share, use promo codes and credit |
| **Club Admin** | players and levels, rankings (set after tournament matches), tournaments, promo codes, everything else |
| **Court Manager** | court price, racket/ball prices, extras on bookings, mark payments received, day view, walk-ins, block slots |

Staff access: Club Admin and Court Manager buttons on the opening screen → 6-digit PIN (one per role). No email. One profile per role: its name and photo are asked for once, then the PIN alone logs in on any phone. 5 wrong PINs lock that network out for an hour (40 an hour from everywhere).

Each role has its own app, with no player screens:
- **Club Admin:** Events (tournaments), Rankings, Players, Promos, Court (see the day, block it, clear a game).
- **Court Manager:** Court (same, plus extras and payments), Deposits, Prices (court, racket, balls, bKash number, tutorial links), Promos. Gets a notification for every deposit to check.

Levels: **Beginner → Intermediate → Advanced → Pro**. Player picks their own; Club Admin can change it.

## Court hours and slots
- Open 12:00 PM – 1:00 AM (next day). Start times every 30 min.
- Minimum 1h, then +30 min steps (1h, 1.5h, 2h …).
- Last start = 1:00 AM − duration (1h → 12:00 AM, 1.5h → 11:30 PM, 2h → 11:00 PM).
- A slot after midnight belongs to the previous day's schedule ("Friday" runs 12 PM Fri → 1 AM Sat).

## Pricing
- Court: **৳3,000 per hour**, charged per 30 min (৳1,500). 1h ৳3,000 · 1.5h ৳4,500 · 2h ৳6,000 · 3h ৳9,000. Court Manager can change the hourly rate.
- Racket rent: **৳250 per racket per booking**, whatever the duration (Court Manager can change it).
- Balls: price set by the Court Manager, added per booking.
- Promo codes (Club Admin): % or fixed amount off, expiry date, total-use limit, per-player limit.

## Booking and payment
1. Host picks date, start time and duration, then adds players: existing members from search, or guests by name + level.
2. Host pays a **deposit of 25% of the court price** (bKash Send Money + transaction ID for now; merchant gateway later). With 4 players the deposit equals the host's own share.
   Until the bKash merchant account exists, the slot is held **20 min** while the Court Manager checks the transaction ID; unconfirmed holds are released.
3. If the host cancels **at least 1 hour before start**, the deposit becomes **credit** in their account and is used automatically on their next booking. Cancelling later forfeits the deposit. Every player in the booking gets an email when the host cancels.
4. Remaining amount is split. Each player picks **bKash or Cash**. Court Manager marks each share paid.
5. Racket rent split modes: everyone · only the players who used rackets · one named player.
6. Extras (balls, rackets) can be added by the Court Manager before or after the game; shares are recalculated.

## Open spots ("find a 2nd/3rd/4th")
- Host opens 1–3 spots, each with a minimum level (e.g. "Intermediate or higher").
- Email goes to every player at that level or higher. First to accept gets the spot.
- A player who joined can drop out free **until 45 min before start**. The host (and others) get an email at once: "X dropped out — look for someone else or cancel?"
- **Late drop-out (less than 45 min before):** the player can still tap "Can't make it". Their spot reopens straight away to everyone at their level, and the host gets an email. The late player **still owes their share unless someone takes the spot**; once a replacement joins, the late player owes nothing. Late drop-outs are counted on the player's record (Club Admin sees it).
- An open spot request closes automatically **30 min before start**. If players are still missing, the host gets an email and can play with fewer, **reschedule** to another free slot (deposit carries over), or cancel.

## Waitlist and reminders
- Waitlist on a full slot; email when it frees up (cancel, released hold, reschedule, removed block).
- Reminder email 2h before the game, with each player's share.

## Court Manager day view
- Timeline of the day, walk-in bookings, block slots (maintenance/events), who has paid, extras.

- Both admins can block the court on any date (tournament, maintenance), from 1 hour to all day. If a confirmed game is in the way, staff cancel it first: the host gets the full deposit back as credit and everyone is notified.

## Tournaments (Club Admin)
- Create (date and time, levels allowed, entry fee, pairs or singles, max entries, details). The court is blocked for that time automatically, and players at those levels get an email.
- Players sign up (pairs: partner from members or by name) and can withdraw while sign-up is open.
- Club Admin closes sign-up, marks fees paid, and after the event sets each entry's place and ranking points.
- Rankings: total points per player, grouped by level.

## Opening screen
- Padel animation on every launch. It can't be skipped and also plays with reduced motion on (club's decision). Then Log in (main), with Club Admin and Court Manager below. People already logged in go straight to the app.

## Login
- Email + **6-digit one-time code** (no password). Phone number and photo saved on the profile.
- Test mode until the domain can send email (`PLAYER_LOGIN`): any email with code `000000`, player accounts only. Those logins end when real login opens.
- Nobody is logged out automatically: the login renews each time the app opens (browsers cap it at 400 days without opening).
- Later, if SMS is approved: phone number + SMS code.

## Install (the normal way in)
- On phones, the website shows an install screen until it's opened from the home screen: iPhone steps (Safari → Share → Add to Home Screen), Android "Install app" button or ⋮ steps, links to the club's tutorial videos (set in Desk → Prices), and help for in-app browsers (Messenger, Instagram…). There is no way past it in a phone browser.
- Login happens inside the installed app (on iPhone the home-screen app doesn't share the browser's login).
- Computers skip the install screen (staff).

## Notifications
- Push notifications to the installed app. Asked once after the first login; a card on Home and Profile when they're off; "Send a test notification" in Profile.
- Every game message goes by push. People without notifications on get it by email instead. Login codes are always email.
- Updates: no offline cache, so the app always loads the latest version; an open app shows a "New version ready" popup that can only be answered with Restart (held back during deposit payment).

## Hosting — all on Cloudflare
- One Worker: API (Hono) + the React app as static assets.
- D1 (SQLite) database. Cron Trigger every few minutes: close open spots, send reminders, expire unpaid holds.
- Cloudflare Email Service for email (needs Workers Paid, $5/month).
- Domain bought on Cloudflare.

## Court Manager extras
- Block the court for maintenance or events.

## Not in scope
- Change logs, player-entered match results, "book again next week", tournament brackets, online payment gateway (until the merchant account exists), SMS.
