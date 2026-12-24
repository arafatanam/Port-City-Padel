# Port City Padel Club — web app spec (draft v1, 2026-12-18)

Mobile-first web app (installable PWA) for booking **O2 Padel** at **Oxygen Sports Zone, Chattogram** — the only padel court in the city.

## Look
- Headings: **Barlow Condensed** 800 italic, uppercase
- Body: **Manrope**
- Palette: **Night Session** (dark)
  - bg `#070F1E` · surface `#111D33` · hero `#0F2747` · ink `#EAF0FA` · muted `#9AA7BD`
  - primary (lime) `#D4F53C` on `#0B1F3A` text · accent blue `#3FA2FF` · line `#22314E` · tint `#1A2A46`
- Logo: `logo.png` (redrawn, sharp; source in `design/logo.html`). The original is kept as `logo_old.jpg` and is not used anywhere.

## Roles
| Role | Can do |
|---|---|
| Player | profile, self-chosen level, book, join open spots, pay share, use promo codes and credit |
| **Club Admin** | tournaments, match scores, points and rankings, players and levels, promo codes |
| **Court Manager** | runs each slot: call, extend, rackets and balls, finish, payment done; prices, blocking the court, promo codes |

Staff access: Club Admin and Court Manager buttons on the opening screen → 6-digit PIN (one per role). No email. One profile per role: its name and photo are asked for once, then the PIN alone logs in on any phone. 5 wrong PINs lock that network out for an hour (40 an hour from everywhere).

Each role has its own app, with no player screens:
- **Club Admin:** Events (tournaments), Rankings, Players, Promos. No court screen: tournaments block the court by themselves.
- **Court Manager:** Court (day view, blocking, every game), Payments (games to finish or collect, from any day), Prices (court price for any length of time, club phone), Promos, Report (by month: income, unpaid, busiest hours, most active players; entry fees not included).

Levels: **Beginner → Intermediate → Advanced → Pro**. Player picks their own; Club Admin can change it.

## Court hours and slots
- Open 12:00 PM – 1:00 AM (next day). Start times every 30 min.
- Minimum 1h, then +30 min steps (1h, 1.5h, 2h …).
- Last start = 1:00 AM − duration (1h → 12:00 AM, 1.5h → 11:30 PM, 2h → 11:00 PM).
- A slot after midnight belongs to the previous day's schedule ("Friday" runs 12 PM Fri → 1 AM Sat).

## Pricing
- Court: **৳3,000 per hour**, charged per 30 min (৳1,500). 1h ৳3,000 · 1.5h ৳4,500 · 2h ৳6,000 · 3h ৳9,000. Court Manager can change the hourly rate.
- Racket rent: **৳250 per racket per booking**, whatever the duration (Court Manager can change it).
- Balls: 1 or 2 per addition, same price each.
- Racket and ball prices are typed when adding them to a bill; the last price used stays the default.
- The court price is an amount for any length (৳4,000 for 1.5h); every other length is worked out from it.
- Promo codes (both admins): % or fixed amount off, expiry date, total-use limit, per-player limit.

## Booking and payment
1. Host picks the date, then From and To, each by hand in the app's own time sheet (never the phone's wheel; only times that fit are offered; changing From clears To); below, the day's booked times are listed, each with a Waitlist button. Then adds players: existing members from search, or guests by name + level.
   Guests: when booking, a popup asks for their emails (optional). They get the game details and how to join the app. If they sign up with that email, the game and bill are already in their account. Someone who already has the app is added as a member.
2. **No deposit for now** (`DEPOSITS_ON` in `src/shared/rules.ts`; the whole bKash deposit flow comes back when it's `true`). The booking is confirmed at once. Hosts can cancel until the game starts.
3. **30 minutes before**, the Court Manager is notified to call or text the host: *Coming*, or *Not coming* (cancels the slot, tells the players and the waitlist). It also works after the start time if nobody shows up.
4. The Court Manager can **change the time played** in half hours, longer (if the court is free) or shorter, and the court price follows. They can also give an **on-the-spot discount**, % or ৳ off the court price, on top of any promo code. Both until someone has paid.
5. Rackets, balls or anything else are added to the bill: for everyone, or only for chosen players.
6. **Finish slot** sends every player their share (guests by email; the host is told what guests without email owe). Players pay at the centre: bKash QR code or cash. Nothing is paid in the app.
7. **Payment done** closes it; players can also be marked paid one by one. If the bill goes up afterwards, whoever owes more is unpaid again.

8. **Booking limit:** a player can host 2 upcoming bookings. One frees up when its game is finished or over (or cancelled). For a third, the app asks them to call the Court Manager, who can book for any member from the Court screen without the limit. Games joined as a player don't count.

## Open spots ("find a 2nd/3rd/4th")
- Host opens 1–3 spots, each with a minimum level (e.g. "Intermediate or higher").
- Email goes to every player at that level or higher. First to accept gets the spot.
- A player who joined can drop out free **until 45 min before start**. The host (and others) get an email at once: "X dropped out — look for someone else or cancel?"
- **Late drop-out (less than 45 min before):** the player can still tap "Can't make it". Their spot reopens straight away to everyone at their level, and the host gets an email. The late player **still owes their share unless someone takes the spot**; once a replacement joins, the late player owes nothing. Late drop-outs are counted on the player's record (Club Admin sees it).
- An open spot request closes automatically **30 min before start**. If players are still missing, the host gets an email and can play with fewer, **reschedule** to another free slot (deposit carries over), or cancel.

## Waitlist and reminders
- Waitlist on a full slot; email when it frees up (cancel, released hold, reschedule, removed block).
- Reminder 2h before the game, with each player's share.

## Blocking the court
- The Court Manager can block any date (maintenance, events), from 1 hour to all day. A game in the way must be cancelled first; its players are notified.

## Tournaments (Club Admin)
- Create in four short steps: type; details (name, pairs or singles, levels, entry fee, size); points; days and time. The court is blocked on every day and players at those levels are notified.
- Types: Americano, Mixed Americano, King of the Court, King & Queen of the Court (King of the Court with mixed pairs), Knockout, Round Robin, Groups + Knockout, and "Your own format" (matches added by hand). Rules live in `src/shared/tournament.ts`.
- The Club Admin decides the points:
  - A match: 1 set, 2 sets or best of 3, with 1 to 9 games a set; or a number of points shared by both sides (e.g. 24). With 2 sets at one set each, more games wins; level games is a draw, or a tiebreak where somebody has to win (knockouts, King of the Court).
  - Table points: per result (e.g. win 5, draw 0, loss 0), or every point or game won.
  - Ranking points for 1st, 2nd, 3rd, 4th and everyone else.
- Players sign up (pairs: partner from members or by name; Mixed Americano: man or woman) and can withdraw while sign-up is open. The Club Admin can also add entries.
- **Start** closes sign-up and makes the draw (by level or random) and shows how long it takes on one court. From then on every saved score fills in the next matches, tables and bracket. Walkovers are possible. Undo start deletes the scores.
- Changing an old score that changes who plays next asks first, then clears the later scores it affects.
- **Finish** gives final places and the tournament's ranking points. Places and points can still be changed by hand, and the tournament can be opened again.
- Players see matches, table, bracket, when they play next and results; it refreshes every 20 seconds while playing.

## Rankings and players (Club Admin)
- Rankings by level, or overall. Points = tournament points + any change the Club Admin types in (to match the club's other software); later tournaments still add on top.
- Players tab: players only (no staff), A to Z, filter by level, search by name, email or phone. Tap a player to change their level or ranking points.

## Opening screen
- Padel animation on every launch. It can't be skipped and also plays with reduced motion on (club's decision). Then Log in (main), with Club Admin and Court Manager below. People already logged in go straight to the app.

## Login
- Email + **6-digit one-time code** (no password). Phone number and photo saved on the profile.
- Test mode until the domain can send email (`PLAYER_LOGIN`): any email with code `000000`, player accounts only. Those logins end when real login opens.
- Nobody is logged out automatically: the login renews each time the app opens (browsers cap it at 400 days without opening).
- Later, if SMS is approved: phone number + SMS code.

## Install (the normal way in)
- On phones, the website shows an install screen until it's opened from the home screen: iPhone steps (Safari → Share → Add to Home Screen), Android "Install app" button or ⋮ steps, and help for in-app browsers (Messenger, Instagram…). There is no way past it in a phone browser.
- Login happens inside the installed app (on iPhone the home-screen app doesn't share the browser's login).
- Computers skip the install screen (staff).

## Notifications
- Emails: one designed template (`worker/email.ts`), dates written like "Fri 25 Dec". Every player screen links a short privacy note (login screen and Profile).
- Push notifications to the installed app. Asked once after the first login; a card on Home and Profile when they're off; "Send a test notification" in Profile.
- Every game message goes by push. People without notifications on get it by email instead. Login codes are always email.
- Updates: no offline cache, so the app always loads the latest version; an open app shows a "New version ready" popup that can only be answered with Restart (held back on the last booking step).

## Hosting — all on Cloudflare
- One Worker: API (Hono) + the React app as static assets.
- D1 (SQLite) database. Cron Trigger every few minutes: close open spots, send reminders, expire unpaid holds.
- Cloudflare Email Service for email (needs Workers Paid, $5/month).
- Domain portcitypadel.com on Cloudflare; www redirects to it. Real email login is on (`PLAYER_LOGIN=on` in wrangler.jsonc).

## Demo data
- Test mode only: staff Profile → **Add demo data** (10 players, games around the current time, bills, promo codes, six tournaments: two running, three ready to start, one finished). Removed in one tap, and automatically when real player login opens.

## Not in scope
- Change logs, player-entered match results, "book again next week", paying inside the app, SMS from the app.

## Errors and backups
- Sentry (project port-city-padel) gets error reports from the live app and server only. Phones send them through `/api/st`, which forwards only to our project, so ad blockers don't drop them. Request bodies, cookies, headers, user info and log lines are never sent.
- The live database can be restored to any minute in the last 30 days with Cloudflare D1 Time Travel.
