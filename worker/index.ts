import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import * as Sentry from '@sentry/cloudflare';
import {
  LEVELS, MAX_PLAYERS, HOLD_MINUTES, SPOT_CLOSE_MINUTES, REMINDER_MINUTES, CALL_MINUTES, OPEN_MINUTES, STEP, BOOK_AHEAD_DAYS, MAX_UPCOMING,
  startAt, validSlot, courtPrice, courtDiscount, repriced, deposit, discountFor, shares, cancelGivesCredit, canDropFree, spotsOpen,
  canReschedule, freeStarts, clock, hours, taka, todayPlayDate,
} from '../src/shared/rules.ts';
import { DEMO_EMAIL, addDemo, drawStatements, removeDemo } from './demo.ts';
import { TYPES, canFinish, cantStart, drawAllowed, finalTable, gamesOptions, groupOptions, plan, pointsForPlace, readScore, readScoring, sameSides, type Cup, type CupType, type Entrant, type Match, type Scoring } from '../src/shared/tournament.ts';
import { sendPush, pushHostAllowed } from './push.ts';
import { emailHtml } from './email.ts';

type Env = {
  SENTRY_DSN?: string;
  DB: D1Database;
  ASSETS: Fetcher;
  EMAIL?: { send(msg: { to: string; from: { name: string; email: string }; subject: string; text: string; html: string }): Promise<unknown> };
  CLUB_ADMIN_PIN?: string;
  COURT_MANAGER_PIN?: string;
  PLAYER_LOGIN?: string;
  MAIL_FROM: string;
  APP_URL?: string;
  DEV_LOG_CODES?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
};
type User = { id: number; email: string; name: string; phone: string; level: number; role: string; credit: number };
type Row = Record<string, any>;
type App = { Bindings: Env; Variables: { user: User } };
type C = Context<App>;

const app = new Hono<App>().basePath('/api');
const SESSION_DAYS = 400; // the longest a browser keeps a cookie; renewed every time the app opens, so nobody is logged out
const STAFF_EMAIL = '@staff.invalid'; // staff accounts made with a PIN have no real email
const MIN = 60_000;
const now = () => Date.now();
const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const levelOk = (n: unknown) => [1, 2, 3, 4].includes(n as number);

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fail(c: C, status: 400 | 401 | 403 | 404 | 409 | 429, error: string) {
  return c.json({ error }, status);
}

// ---------- email ----------

async function sendEmail(env: Env, to: string[], subject: string, text: string, code?: string) {
  const body = env.APP_URL ? `${text}\n\nOpen the app: ${env.APP_URL}` : text;
  const html = emailHtml(subject, text, env.APP_URL, code);
  for (const addr of [...new Set(to.filter((e) => e && !e.endsWith(STAFF_EMAIL) && !e.endsWith(DEMO_EMAIL)))]) {
    if (env.EMAIL && env.DEV_LOG_CODES !== '1') {
      const t = Date.now();
      await env.EMAIL.send({ to: addr, from: { name: 'Port City Padel', email: env.MAIL_FROM }, subject, text: body, html })
        .then(() => console.log(`email handed off in ${Date.now() - t} ms`), (e) => console.error('email failed', addr, e));
    } else console.log(`[email to ${addr}] ${subject} — ${text}`);
  }
}
/** Push notification to each person's installed app; email only for those with notifications off. */
async function notify(env: Env, to: string[], title: string, text: string, url = '/') {
  const emails = [...new Set(to.filter(Boolean))];
  const reached = new Set<string>();
  const canPush = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY;
  for (let i = 0; canPush && i < emails.length; i += 90) { // D1 allows ~100 bound values per query
    const chunk = emails.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `SELECT s.*, u.email FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE u.email IN (${chunk.map(() => '?').join(',')})`,
    ).bind(...chunk).all<Row>();
    for (let j = 0; j < results.length; j += 10) {
      await Promise.all(results.slice(j, j + 10).map(async (s) => {
        const status = await sendPush(s as never, { title, body: text, url },
          { publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY!, subject: `mailto:${env.MAIL_FROM}` }).catch(() => 0);
        if (status >= 200 && status < 300) reached.add(s.email);
        else if (status === 404 || status === 410) await q(env, 'DELETE FROM push_subscriptions WHERE endpoint = ?', s.endpoint).run();
        else console.error('push failed', status, s.endpoint.slice(0, 40));
      }));
    }
  }
  const rest = emails.filter((e) => !reached.has(e));
  if (rest.length) await sendEmail(env, rest, title, text);
}
const later = (c: C, p: Promise<unknown>) => c.executionCtx.waitUntil(p.catch((e) => console.error(e)));
const PAY_HOW = 'Pay at the centre: scan the bKash QR code or pay cash.';
const managers = async (env: Env) =>
  (await env.DB.prepare(`SELECT email FROM users WHERE role = 'court_manager'`).all<Row>()).results.map((u) => u.email as string);
/** "Fri 25 Dec" for messages. */
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (b: Row) => `${day(b.play_date)} at ${clock(b.start_min)} (${hours(b.duration_min)})`;

async function setting(env: Env, key: string): Promise<string> {
  return (await q(env, 'SELECT value FROM settings WHERE key = ?', key).first<{ value: string }>())?.value ?? '';
}

// ---------- auth ----------

const emailOk = (e: unknown): e is string => typeof e === 'string' && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function startSession(c: C, userId: number, test = false) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await q(c.env, 'INSERT INTO sessions (token_hash, user_id, expires_at, test) VALUES (?, ?, ?, ?)', await sha256(token), userId, now() + SESSION_DAYS * 86400_000, test ? 1 : 0).run();
  keepCookie(c, token);
}
const keepCookie = (c: C, token: string) =>
  setCookie(c, 'sid', token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86400 });

/** Off until the domain can send email. While off, any email logs in with TEST_CODE so the club can try the app. */
const loginOpen = (env: Env) => env.PLAYER_LOGIN === 'on';
const TEST_CODE = '000000';

app.post('/auth/request', async (c) => {
  const { email: raw } = await c.req.json<{ email: string }>();
  if (!emailOk(raw) || raw.trim().toLowerCase().endsWith(STAFF_EMAIL)) return fail(c, 400, 'Enter a valid email.');
  const email = raw.trim().toLowerCase();
  if (!loginOpen(c.env)) return c.json({ ok: true, test: true });
  const prev = await q(c.env, 'SELECT sent_at FROM login_codes WHERE email = ?', email).first<{ sent_at: number }>();
  if (prev && now() - prev.sent_at < MIN) return fail(c, 429, 'Wait a minute before asking for a new code.');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  await q(c.env, 'INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)',
    email, await sha256(email + code), now() + 10 * MIN, now()).run();
  if (c.env.DEV_LOG_CODES === '1') console.log(`[dev] login code for ${email}: ${code}`);
  else later(c, sendEmail(c.env, [email], `${code} is your Port City Padel code`, `Your login code is ${code}. It works for 10 minutes.`, code));
  return c.json({ ok: true });
});

const userFor = async (env: Env, email: string) => (await q(env,
  `INSERT INTO users (email, created_at) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET email = email RETURNING id, role`,
  email, now()).first<{ id: number; role: string }>())!;

app.post('/auth/verify', async (c) => {
  const { email: raw, code } = await c.req.json<{ email: string; code: string }>();
  if (!emailOk(raw) || !/^\d{6}$/.test(String(code))) return fail(c, 400, 'Enter the 6-digit code.');
  const email = raw.trim().toLowerCase();
  if (email.endsWith(STAFF_EMAIL)) return fail(c, 400, 'Enter a valid email.');
  if (!loginOpen(c.env)) {
    if (code !== TEST_CODE) return fail(c, 400, 'Wrong code.');
    const u = await userFor(c.env, email);
    if (u.role !== 'player') return fail(c, 403, 'Use your PIN to log in.'); // the test code must never open a staff portal
    await startSession(c, u.id, true);
    return c.json({ ok: true });
  }
  const row = await q(c.env, 'SELECT * FROM login_codes WHERE email = ?', email).first<Row>();
  if (!row || row.expires_at < now() || row.attempts >= 5) return fail(c, 400, 'Code expired. Ask for a new one.');
  if (row.code_hash !== (await sha256(email + code))) {
    await q(c.env, 'UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?', email).run();
    return fail(c, 400, 'Wrong code.');
  }
  const user = await userFor(c.env, email);
  await q(c.env, 'DELETE FROM login_codes WHERE email = ?', email).run();
  await startSession(c, user.id);
  return c.json({ ok: true });
});

const PIN_TRIES = 5; // wrong PINs per network per hour
const PIN_TRIES_ALL = 40; // and from everywhere together, so many networks can't share the guessing

/** Counts one guess and returns how many this hour. Counting first means parallel guesses can't beat the limit. */
async function countGuess(env: Env, who: string): Promise<number> {
  const t = now();
  return (await q(env,
    `INSERT INTO pin_guesses (who, tries, resets_at) VALUES (?, 1, ?) ON CONFLICT(who) DO UPDATE SET
       tries = CASE WHEN resets_at <= ? THEN 1 ELSE tries + 1 END,
       resets_at = CASE WHEN resets_at <= ? THEN excluded.resets_at ELSE resets_at END
     RETURNING tries`, who, t + 60 * MIN, t, t).first<{ tries: number }>())!.tries;
}

// Staff log in with their role's PIN. Each role has one profile: its name is asked for once, the very first time,
// and after that the PIN alone logs in, on any phone.
app.post('/staff/login', async (c) => {
  const { role, pin, name } = await c.req.json<{ role: string; pin: string; name?: string }>();
  if (role !== 'club_admin' && role !== 'court_manager') return fail(c, 400, 'Pick a portal.');
  if (!/^\d{6}$/.test(String(pin))) return fail(c, 400, 'Enter the 6-digit PIN.');
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const who = await sha256(ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip); // one IPv6 home = one /64
  if ((await countGuess(c.env, who)) > PIN_TRIES || (await countGuess(c.env, 'all')) > PIN_TRIES_ALL) {
    return fail(c, 429, 'Too many wrong PINs. Try again in an hour.');
  }
  const real = role === 'club_admin' ? c.env.CLUB_ADMIN_PIN : c.env.COURT_MANAGER_PIN;
  if (!real || !/^\d{6}$/.test(real.trim())) return fail(c, 403, "This portal's PIN isn't set up yet.");
  if ((await sha256(real.trim())) !== (await sha256(String(pin)))) return fail(c, 403, 'Wrong PIN.');
  await c.env.DB.batch([
    q(c.env, 'DELETE FROM pin_guesses WHERE who = ?', who),
    q(c.env, `UPDATE pin_guesses SET tries = tries - 1 WHERE who = 'all'`),
  ]);
  let user = await q(c.env, 'SELECT id FROM users WHERE role = ? AND email LIKE ? ORDER BY id DESC', role, `%${STAFF_EMAIL}`).first<{ id: number }>();
  if (!user) {
    if (name === undefined) return c.json({ needs_name: true });
    const n = String(name).trim();
    if (n.length < 2 || n.length > 40) return fail(c, 400, 'Enter your name (2–40 letters).');
    user = (await q(c.env, 'INSERT INTO users (email, name, role, created_at) VALUES (?, ?, ?, ?) RETURNING id',
      crypto.randomUUID() + STAFF_EMAIL, n, role, now()).first<{ id: number }>())!;
  }
  await startSession(c, user.id);
  return c.json({ ok: true });
});

// Prices and the club's number are public.
app.get('/settings', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  return c.json({ ...Object.fromEntries(results.map((r) => [r.key, r.value])), test_mode: loginOpen(c.env) ? '' : '1' });
});

// Everything below needs a session.
app.use('*', async (c, next) => {
  const token = getCookie(c, 'sid');
  if (!token) return fail(c, 401, 'Log in first.');
  const user = await q(c.env, 'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND (s.test = 0 OR ?)',
    await sha256(token), now(), loginOpen(c.env) ? 0 : 1).first<User>();
  if (!user) return fail(c, 401, 'Log in first.');
  c.set('user', user);
  await next();
});

const isStaff = (u: User) => u.role === 'club_admin' || u.role === 'court_manager';

app.post('/auth/logout', async (c) => {
  const { endpoint } = await c.req.json<{ endpoint?: string }>();
  await c.env.DB.batch([
    q(c.env, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(getCookie(c, 'sid')!)),
    q(c.env, 'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', endpoint ?? '', c.get('user').id), // no alerts after logging out
  ]);
  deleteCookie(c, 'sid', { path: '/' });
  return c.json({ ok: true });
});

// ---------- demo data (test mode only) ----------

app.use('/demo', async (c, next) => {
  if (!isStaff(c.get('user'))) return fail(c, 403, 'Staff only.');
  await next();
});
app.get('/demo', async (c) => c.json((await q(c.env, 'SELECT name, email FROM users WHERE email LIKE ? ORDER BY id', `%${DEMO_EMAIL}`).all()).results));
app.post('/demo', async (c) => {
  if (loginOpen(c.env)) return fail(c, 403, 'Demo data is only for testing, before the app opens to players.');
  await addDemo(c.env.DB, c.get('user').id);
  return c.json({ ok: true });
});
app.delete('/demo', async (c) => {
  await removeDemo(c.env.DB);
  return c.json({ ok: true });
});

// ---------- profile ----------

app.get('/me', async (c) => {
  const token = getCookie(c, 'sid')!;
  await q(c.env, 'UPDATE sessions SET expires_at = ? WHERE token_hash = ?', now() + SESSION_DAYS * 86400_000, await sha256(token)).run();
  keepCookie(c, token);
  const u = c.get('user');
  return c.json({ ...u, email: u.email.endsWith(STAFF_EMAIL) ? '' : u.email });
});

app.put('/me', async (c) => {
  const { name, phone, level } = await c.req.json<{ name: string; phone: string; level: number }>();
  const n = String(name ?? '').trim();
  const p = String(phone ?? '').replace(/[\s-]/g, '');
  if (n.length < 2 || n.length > 40) return fail(c, 400, 'Enter your name (2–40 letters).');
  if (!(isStaff(c.get('user')) && p === '') && !/^(\+?880)?01[3-9]\d{8}$/.test(p)) return fail(c, 400, 'Enter a Bangladeshi mobile number, like 017XXXXXXXX.');
  if (!levelOk(level)) return fail(c, 400, 'Pick your level.');
  const me = c.get('user');
  await c.env.DB.batch([
    q(c.env, 'UPDATE users SET name = ?, phone = ?, level = ? WHERE id = ?', n, p, level, me.id),
    // First sign-up: games they were invited to as a guest become theirs, bill included.
    ...(me.name ? [] : [q(c.env, 'UPDATE booking_players SET user_id = ?, guest_name = NULL, guest_email = NULL WHERE guest_email = ? AND user_id IS NULL', me.id, me.email)]),
  ]);
  return c.json({ ok: true });
});

app.put('/me/photo', async (c) => {
  if (Number(c.req.header('content-length') ?? 0) > 200_000) return fail(c, 400, 'That photo is too large.');
  const data = await c.req.arrayBuffer();
  const head = new Uint8Array(data.slice(0, 3));
  if (data.byteLength > 200_000 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return fail(c, 400, "That photo can't be used.");
  const id = c.get('user').id;
  await c.env.DB.batch([
    q(c.env, 'INSERT OR REPLACE INTO photos (user_id, data) VALUES (?, ?)', id, data),
    q(c.env, 'UPDATE users SET photo_at = ? WHERE id = ?', now(), id),
  ]);
  return c.json({ ok: true });
});

// The address carries ?v=photo_at, so each picture can be kept by the phone until it changes.
app.get('/photo/:id', async (c) => {
  const r = await q(c.env, 'SELECT data FROM photos WHERE user_id = ?', Number(c.req.param('id'))).first<{ data: number[] }>();
  if (!r) return fail(c, 404, 'No photo.');
  return c.body(new Uint8Array(r.data), 200, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable' });
});

// ---------- push notifications ----------

app.get('/push/key', (c) => c.json({ key: c.env.VAPID_PUBLIC_KEY ?? null }));

app.post('/push/subscribe', async (c) => {
  const { endpoint, keys } = await c.req.json<{ endpoint: string; keys: { p256dh: string; auth: string } }>();
  const b64 = /^[A-Za-z0-9_-]+$/;
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !pushHostAllowed(endpoint)
    || !b64.test(keys?.p256dh ?? '') || !b64.test(keys?.auth ?? '') || keys.p256dh.length > 200 || keys.auth.length > 50) {
    return fail(c, 400, 'This browser\'s notifications are not supported.');
  }
  await q(c.env, `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    endpoint, c.get('user').id, keys.p256dh, keys.auth, now()).run();
  return c.json({ ok: true });
});

app.post('/push/unsubscribe', async (c) => {
  const { endpoint } = await c.req.json<{ endpoint: string }>();
  await q(c.env, 'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', String(endpoint), c.get('user').id).run();
  return c.json({ ok: true });
});

app.post('/push/test', async (c) => {
  const me = c.get('user');
  await notify(c.env, [me.email], 'Notifications are on', `Hi ${me.name.split(' ')[0]}! You'll get game updates here.`);
  return c.json({ ok: true });
});

app.get('/players', async (c) => {
  const term = (c.req.query('q') ?? '').trim().replace(/[%_]/g, '');
  if (term.length < 2) return c.json([]);
  const { results } = await q(c.env, `SELECT id, name, level, photo_at FROM users WHERE role = 'player' AND name LIKE ? AND name != '' AND id != ? AND email NOT LIKE '%@staff.invalid' ORDER BY name LIMIT 10`,
    `%${term}%`, c.get('user').id).all();
  return c.json(results);
});

// ---------- settings, availability, waitlist ----------


const ACTIVE = `(status = 'confirmed' OR (status = 'held' AND held_until > ?))`;
const busyOn = async (env: Env, date: string) =>
  (await q(env, `SELECT id, start_min, duration_min FROM bookings WHERE play_date = ? AND ${ACTIVE}`, date, now()).all<Row>()).results;

app.get('/availability', async (c) => {
  const date = c.req.query('date');
  if (!isDate(date)) return fail(c, 400, 'Bad date.');
  return c.json((await busyOn(c.env, date)).map(({ start_min, duration_min }) => ({ start_min, duration_min })));
});

/** Email people waiting for a time on this date that is now free. */
async function notifyWaitlist(env: Env, date: string) {
  const busy = (await busyOn(env, date)) as { start_min: number; duration_min: number }[];
  const { results } = await q(env,
    `SELECT w.*, u.email FROM waitlist w JOIN users u ON u.id = w.user_id WHERE w.play_date = ? AND w.notified = 0`, date).all<Row>();
  const hits = results.filter((w) => freeStarts(date, w.duration_min, busy).includes(w.start_min));
  for (const w of hits) {
    await notify(env, [w.email], `A padel slot opened: ${day(date)} at ${clock(w.start_min)}`,
      `The time you were waiting for (${day(date)}, ${clock(w.start_min)}, ${hours(w.duration_min)}) is free now. First to book gets it.`, '/#/book');
  }
  if (hits.length) await env.DB.batch(hits.map((w) => q(env, 'UPDATE waitlist SET notified = 1 WHERE id = ?', w.id)));
}

app.post('/waitlist', async (c) => {
  const { date, start_min, duration_min } = await c.req.json<Row>();
  if (!isDate(date) || !validSlot(start_min, duration_min) || startAt(date, start_min) <= now()) return fail(c, 400, 'Pick a valid time.');
  const busy = (await busyOn(c.env, date)) as { start_min: number; duration_min: number }[];
  if (freeStarts(date, duration_min, busy).includes(start_min)) return fail(c, 400, 'That time is free. Book it now!');
  await q(c.env, 'INSERT OR IGNORE INTO waitlist (user_id, play_date, start_min, duration_min, created_at) VALUES (?, ?, ?, ?, ?)',
    c.get('user').id, date, start_min, duration_min, now()).run();
  return c.json({ ok: true });
});

app.get('/waitlist', async (c) => {
  const { results } = await q(c.env, 'SELECT * FROM waitlist WHERE user_id = ? AND play_date >= ? ORDER BY play_date, start_min',
    c.get('user').id, todayPlayDate()).all();
  return c.json(results);
});

app.delete('/waitlist/:id', async (c) => {
  await q(c.env, 'DELETE FROM waitlist WHERE id = ? AND user_id = ?', Number(c.req.param('id')), c.get('user').id).run();
  return c.json({ ok: true });
});

// ---------- promo codes ----------

async function checkPromo(env: Env, raw: unknown, userId: number, playDate: string): Promise<Row | string> {
  const code = String(raw ?? '').trim().toUpperCase();
  const p = await q(env, 'SELECT * FROM promo_codes WHERE code = ?', code).first<Row>();
  if (!p || !p.active) return 'This promo code is not valid.';
  if (p.expires_on && playDate > p.expires_on) return `This code only works for games until ${p.expires_on}.`;
  if (p.max_uses !== null && p.uses >= p.max_uses) return 'This code has been used up.';
  const mine = await q(env, 'SELECT COUNT(*) AS n FROM promo_uses WHERE code = ? AND user_id = ?', code, userId).first<{ n: number }>();
  if (mine!.n >= p.per_player) return 'You have already used this code.';
  return p;
}

app.get('/promo/:code', async (c) => {
  const p = await checkPromo(c.env, c.req.param('code'), c.get('user').id, c.req.query('date') ?? todayPlayDate());
  if (typeof p === 'string') return fail(c, 400, p);
  return c.json({ code: p.code, kind: p.kind, value: p.value });
});

async function releasePromo(env: Env, bookingId: number) {
  const used = await q(env, 'DELETE FROM promo_uses WHERE booking_id = ? RETURNING code', bookingId).first<{ code: string }>();
  if (used) await q(env, 'UPDATE promo_codes SET uses = uses - 1 WHERE code = ?', used.code).run();
}

// ---------- bookings ----------

async function loadBooking(env: Env, id: number): Promise<Row | null> {
  return (await loadBookings(env, [id]))[0] ?? null;
}

/** Any number of bookings in 4 queries, in the order of `ids` (Cloudflare limits queries per request). */
async function loadBookings(env: Env, ids: number[]): Promise<Row[]> {
  if (!ids.length) return [];
  const list = JSON.stringify(ids), IN = 'IN (SELECT value FROM json_each(?))';
  const [bs, ps, es, ss] = (await env.DB.batch<Row>([
    q(env, `SELECT * FROM bookings WHERE id ${IN}`, list),
    q(env, `SELECT p.*, COALESCE(u.name, p.guest_name) AS name, COALESCE(u.email, p.guest_email) AS email, u.phone, u.photo_at FROM booking_players p
      LEFT JOIN users u ON u.id = p.user_id WHERE p.booking_id ${IN} ORDER BY p.is_host DESC, p.id`, list),
    q(env, `SELECT * FROM extras WHERE booking_id ${IN} ORDER BY id`, list),
    q(env, `SELECT * FROM open_spots WHERE booking_id ${IN} AND status = 'open' ORDER BY id`, list),
  ])).map((r) => r.results);
  const group = (rows: Row[]) => {
    const m = new Map<number, Row[]>();
    for (const r of rows) m.set(r.booking_id, [...(m.get(r.booking_id) ?? []), r]);
    return (id: number) => m.get(id) ?? [];
  };
  const playersOf = group(ps), extrasOf = group(es), spotsOf = group(ss), byId = new Map(bs.map((b) => [b.id as number, b]));
  return ids.flatMap((id) => {
    const b = byId.get(id);
    if (!b) return [];
    const players = playersOf(id);
    const extras = extrasOf(id).map((e) => ({ ...e, payer_ids: JSON.parse(e.payer_ids) as number[] })) as Row[];
    // Players who dropped out in time pay nothing; late drop-outs pay until replaced.
    const paying = players.filter((p) => p.status !== 'left');
    const s = shares(b.court_price - b.discount, paying.map((p) => p.id), extras as { amount: number; payer_ids: number[] }[]);
    for (const p of players) {
      p.share = s.get(p.id) ?? 0;
      p.due = p.is_host ? Math.max(0, p.share - b.deposit) : p.share;
    }
    if (b.status === 'held' && b.held_until < now()) b.status = 'expired';
    return [{ ...b, players, extras, spots: spotsOf(id), plays: players.filter((p) => p.status === 'in').length }];
  });
}

/** Members, and guests who gave an email. */
const memberEmails = (b: Row, exceptUser?: number) =>
  b.players.filter((p: Row) => p.email && p.status === 'in' && p.user_id !== exceptUser).map((p: Row) => p.email as string);

/** Email everyone at the right level about this booking's open spots. */
async function announceSpots(env: Env, b: Row) {
  if (b.status !== 'confirmed' || !b.spots.length || !spotsOpen(b.start_at)) return;
  const minLevel = Math.min(...b.spots.map((s: Row) => s.min_level));
  const inIds = b.players.filter((p: Row) => p.user_id && p.status !== 'left').map((p: Row) => p.user_id);
  const { results } = await q(env, `SELECT id, email FROM users WHERE role = 'player' AND level >= ? AND name != ''`, minLevel).all<Row>();
  const host = b.players[0];
  await notify(env, results.filter((u) => !inIds.includes(u.id)).map((u) => u.email),
    `Spot open: padel ${day(b.play_date)} at ${clock(b.start_min)}`,
    `${host.name} needs ${b.spots.length === 1 ? 'one more player' : `${b.spots.length} more players`} (${LEVELS[minLevel - 1]} or higher) for ${when(b)} at O2 Padel. Your share is about ${taka(Math.round((b.court_price - b.discount) / MAX_PLAYERS))}. Tap Join. First come, first served.`, `/#/b/${b.id}`);
}

const canSee = (u: User, b: Row) => isStaff(u) || b.players.some((p: Row) => p.user_id === u.id)
  || (b.spots.length > 0 && b.status === 'confirmed');

type PlayerIn = { user_id?: number; guest_name?: string; guest_email?: string; level?: number };

/** A host's bookings still to be played. One stops counting when it's finished or its time is over. */
const UPCOMING = `SELECT COUNT(*) AS n FROM bookings WHERE host_id = ? AND kind = 'game' AND finished_at IS NULL AND end_at > ? AND ${ACTIVE}`;

app.post('/bookings', async (c) => {
  const body = await c.req.json<{
    host_id?: number;
    date: string; start_min: number; duration_min: number; players: PlayerIn[]; trx?: string;
    promo?: string; spots?: { count: number; min_level: number };
  }>();
  // The Court Manager books for a player who called, without the limit. `me` is the host either way.
  const byClub = c.get('user').role === 'court_manager';
  const me = byClub ? await q(c.env, `SELECT * FROM users WHERE id = ? AND role = 'player'`, Number(body.host_id) || 0).first<User>() : c.get('user');
  if (!me || me.role !== 'player') return fail(c, 400, byClub ? 'Pick the player.' : 'Only players can book.');
  if (!me.name) return fail(c, 400, 'Finish your profile first.');
  const { date, start_min, duration_min } = body;
  if (!isDate(date) || !validSlot(start_min, duration_min)) return fail(c, 400, 'Pick a valid time.');
  const start = startAt(date, start_min);
  if (start <= now() || date > todayPlayDate(now() + BOOK_AHEAD_DAYS * 86400_000)) return fail(c, 400, `Pick a time in the next ${BOOK_AHEAD_DAYS} days.`);

  const others = (Array.isArray(body.players) ? body.players : []).slice(0, MAX_PLAYERS);
  for (const p of others) {
    if (p.user_id || !p.guest_email) continue;
    const email = String(p.guest_email).trim().toLowerCase();
    if (!emailOk(email) || email.endsWith(STAFF_EMAIL)) return fail(c, 400, `Check the email for ${String(p.guest_name).slice(0, 40)}.`);
    if (email === me.email || others.some((x) => x !== p && x.guest_email === email)) return fail(c, 400, 'Each guest needs their own email.');
    p.guest_email = email;
    const known = await q(c.env, `SELECT id FROM users WHERE email = ? AND role = 'player' AND name != ''`, email).first<{ id: number }>();
    if (known) p.user_id = known.id; // already has the app: add them as a member
  }
  const spotCount = Number(body.spots?.count ?? 0);
  const spotLevel = Number(body.spots?.min_level ?? 1);
  if (!Number.isInteger(spotCount) || spotCount < 0 || !levelOk(spotLevel)) return fail(c, 400, 'Check the open spots.');
  if (1 + others.length + spotCount > MAX_PLAYERS) return fail(c, 400, `Up to ${MAX_PLAYERS} players, open spots included.`);
  if (spotCount && !spotsOpen(start)) return fail(c, 400, `Open spots need more than ${SPOT_CLOSE_MINUTES} minutes before the game.`);
  const memberIds = others.flatMap((p) => (p.user_id ? [p.user_id] : []));
  if (new Set(memberIds).size !== memberIds.length || memberIds.includes(me.id)) return fail(c, 400, 'A player is listed twice.');
  const members = memberIds.length
    ? (await c.env.DB.prepare(`SELECT id, email, level FROM users WHERE id IN (${memberIds.map(() => '?').join(',')})`)
        .bind(...memberIds).all<Row>()).results
    : [];
  if (members.length !== memberIds.length) return fail(c, 400, 'A player was not found.');
  for (const p of others) {
    if (p.user_id) continue;
    const name = String(p.guest_name ?? '').trim();
    if (name.length < 2 || name.length > 40 || !levelOk(p.level)) return fail(c, 400, 'Each guest needs a name and level.');
  }

  if (!byClub) {
    const n = await q(c.env, UPCOMING, me.id, now(), now()).first<{ n: number }>();
    if (n!.n >= MAX_UPCOMING) return fail(c, 403, `You already have ${MAX_UPCOMING} bookings. Call the Court Manager to book another.`);
  }

  const price = courtPrice(duration_min, Number(await setting(c.env, 'hourly_rate')));
  let promo: Row | null = null;
  if (body.promo) {
    const p = await checkPromo(c.env, body.promo, me.id, date);
    if (typeof p === 'string') return fail(c, 400, p);
    promo = p;
  }
  const discount = discountFor(price, promo as { kind: 'percent' | 'fixed'; value: number } | null);
  const dep = deposit(price - discount);
  const creditUsed = Math.min(me.credit, dep);
  const needTrx = creditUsed < dep;
  const trx = String(body.trx ?? '').trim().toUpperCase();
  if (needTrx && !/^[A-Z0-9]{8,12}$/.test(trx)) return fail(c, 400, 'Enter the bKash transaction ID for the deposit.');

  if (promo) {
    const took = await q(c.env, 'UPDATE promo_codes SET uses = uses + 1 WHERE code = ? AND active = 1 AND (max_uses IS NULL OR uses < max_uses) RETURNING code', promo.code).first();
    if (!took) return fail(c, 409, 'This code has just been used up.');
  }
  const t = now();
  const booking = await q(c.env,
    `INSERT INTO bookings (host_id, play_date, start_min, duration_min, start_at, end_at, status, court_price, discount, promo_code, deposit, credit_used, deposit_trx, held_until, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE play_date = ? AND ${ACTIVE} AND start_min < ? AND start_min + duration_min > ?)
       AND (? OR (${UPCOMING}) < ?) -- again here, so two taps at once can't pass the limit
     RETURNING id`,
    me.id, date, start_min, duration_min, start, start + duration_min * MIN, needTrx ? 'held' : 'confirmed', price, discount,
    promo?.code ?? null, dep, creditUsed, needTrx ? trx : null, needTrx ? t + HOLD_MINUTES * MIN : null, t,
    date, t, start_min + duration_min, start_min, byClub ? 1 : 0, me.id, t, t, MAX_UPCOMING).first<{ id: number }>();
  if (!booking) {
    if (promo) await q(c.env, 'UPDATE promo_codes SET uses = uses - 1 WHERE code = ?', promo.code).run();
    return fail(c, 409, 'Someone just took that time. Pick another.');
  }

  const add = c.env.DB.prepare('INSERT INTO booking_players (booking_id, user_id, guest_name, level, is_host, guest_email) VALUES (?, ?, ?, ?, ?, ?)');
  await c.env.DB.batch([
    add.bind(booking.id, me.id, null, me.level, 1, null),
    ...others.map((p) => p.user_id
      ? add.bind(booking.id, p.user_id, null, members.find((m) => m.id === p.user_id)!.level, 0, null)
      : add.bind(booking.id, null, String(p.guest_name).trim(), p.level!, 0, p.guest_email || null)),
    ...Array.from({ length: spotCount }, () =>
      q(c.env, 'INSERT INTO open_spots (booking_id, min_level, created_at) VALUES (?, ?, ?)', booking.id, spotLevel, t)),
    ...(promo ? [q(c.env, 'INSERT INTO promo_uses (code, user_id, booking_id) VALUES (?, ?, ?)', promo.code, me.id, booking.id)] : []),
    q(c.env, 'UPDATE users SET credit = credit - ? WHERE id = ?', creditUsed, me.id),
    q(c.env, 'DELETE FROM waitlist WHERE user_id = ? AND play_date = ? AND start_min = ?', me.id, date, start_min),
  ]);

  const b = (await loadBooking(c.env, booking.id))!;
  later(c, (async () => {
    if (byClub) await notify(c.env, [me.email], 'The club booked a game for you', `O2 Padel on ${when(b)} is booked in your name. Can't make it? Cancel it in the app.`, `/#/b/${b.id}`);
    if (needTrx) {
      await notify(c.env, await managers(c.env), `Check a deposit: ${taka(dep - creditUsed)}`,
        `${me.name} booked ${when(b)}. TrxID ${trx}. Confirm within ${HOLD_MINUTES} minutes or the slot is released.`, '/#/deposits');
    }
    await notify(c.env, members.map((m) => m.email), `${me.name} added you to a padel game`,
      `${me.name} booked O2 Padel for ${when(b)} and added you. Everyone pays their share at the centre.`, `/#/b/${b.id}`);
    await inviteGuests(c.env, b, me.name);
    await announceSpots(c.env, b);
  })());
  return c.json({ id: booking.id });
});

/** Guests with an email get the game details and how to join the app. */
async function inviteGuests(env: Env, b: Row, host: string) {
  for (const p of b.players.filter((x: Row) => !x.user_id && x.guest_email)) {
    // At most 3 invites a day to one address, so nobody can use this to flood a mailbox.
    const n = await q(env, 'SELECT COUNT(*) AS n FROM booking_players p JOIN bookings b ON b.id = p.booking_id WHERE p.guest_email = ? AND b.created_at > ?',
      p.guest_email, now() - 86400_000).first<{ n: number }>();
    if (n!.n > 3) continue;
    await sendEmail(env, [p.guest_email], `${host} invited you to play padel`,
      `Hi ${p.name}, ${host} booked O2 Padel at Oxygen Sports Zone, Chattogram, for ${when(b)} and added you as a player.\n\nYou don't need the app for this game. ${PAY_HOW}\n\nTo book and join games yourself, get the Port City Padel app: open the link below on your phone, add it to your home screen, then log in with this email address (${p.guest_email}). This game will already be in your account.`);
  }
}

app.get('/bookings/mine', async (c) => {
  const { results } = await q(c.env,
    `SELECT DISTINCT b.id, b.play_date, b.start_min, b.duration_min, b.status, b.finished_at, b.held_until, b.start_at, b.host_id,
       (SELECT COUNT(*) FROM open_spots s WHERE s.booking_id = b.id AND s.status = 'open') AS open_spots
     FROM bookings b JOIN booking_players p ON p.booking_id = b.id
     WHERE p.user_id = ? AND p.status IN ('in', 'late') AND b.status IN ('held', 'confirmed')
       AND ((b.end_at > ? AND b.finished_at IS NULL) OR (b.finished_at IS NOT NULL AND p.paid = 0)) ORDER BY b.start_at`,
    c.get('user').id, now()).all();
  return c.json(results);
});

app.get('/bookings/:id', async (c) => {
  const b = await loadBooking(c.env, Number(c.req.param('id')));
  if (!b || !canSee(c.get('user'), b)) return fail(c, 404, 'Booking not found.');
  if (!isStaff(c.get('user'))) for (const p of b.players) { delete p.email; delete p.guest_email; if (p.user_id !== c.get('user').id) delete p.phone; }
  return c.json(b);
});

async function hostBooking(c: C): Promise<Row | Response> {
  const b = await loadBooking(c.env, Number(c.req.param('id')));
  if (!b || b.host_id !== c.get('user').id) return fail(c, 404, 'Booking not found.');
  if (b.status !== 'held' && b.status !== 'confirmed') return fail(c, 400, 'This booking is no longer active.');
  if (b.start_at <= now()) return fail(c, 400, 'This game has already started.');
  return b;
}

app.post('/bookings/:id/cancel', async (c) => {
  const me = c.get('user');
  const b = await hostBooking(c);
  if (b instanceof Response) return b;
  // Confirmed: the whole deposit comes back as credit if cancelled 1h+ before. Unconfirmed: only credit that was used.
  const refund = b.status === 'confirmed' ? (cancelGivesCredit(b.start_at) ? b.deposit : 0) : b.credit_used;
  const done = await q(c.env, `UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status IN ('held', 'confirmed')`, now(), b.id).run();
  if (!done.meta.changes) return fail(c, 409, 'Already cancelled.');
  await c.env.DB.batch([
    q(c.env, 'UPDATE users SET credit = credit + ? WHERE id = ?', refund, me.id),
    q(c.env, `UPDATE open_spots SET status = 'closed' WHERE booking_id = ? AND status = 'open'`, b.id),
  ]);
  later(c, (async () => {
    await notify(c.env, memberEmails(b, me.id), `${me.name} cancelled the game on ${day(b.play_date)}`,
      `${me.name} cancelled the O2 Padel booking for ${when(b)}. You don't owe anything for it.`, '/');
    await notifyWaitlist(c.env, b.play_date);
  })());
  return c.json({ ok: true, credit: refund });
});

// Host opens one more spot.
app.post('/bookings/:id/spots', async (c) => {
  const b = await hostBooking(c);
  if (b instanceof Response) return b;
  const { min_level } = await c.req.json<{ min_level: number }>();
  if (!levelOk(min_level)) return fail(c, 400, 'Pick a level.');
  if (!spotsOpen(b.start_at)) return fail(c, 400, `Too late: open spots close ${SPOT_CLOSE_MINUTES} minutes before the game.`);
  if (b.plays + b.spots.length >= MAX_PLAYERS) return fail(c, 400, 'The game is already full.');
  await q(c.env, 'INSERT INTO open_spots (booking_id, min_level, created_at) VALUES (?, ?, ?)', b.id, min_level, now()).run();
  const fresh = (await loadBooking(c.env, b.id))!;
  later(c, announceSpots(c.env, fresh));
  return c.json({ ok: true });
});

app.delete('/bookings/:id/spots/:sid', async (c) => {
  const b = await hostBooking(c);
  if (b instanceof Response) return b;
  await q(c.env, `UPDATE open_spots SET status = 'closed' WHERE id = ? AND booking_id = ? AND status = 'open'`, Number(c.req.param('sid')), b.id).run();
  return c.json({ ok: true });
});

// Host moves the game when open spots closed with players missing.
app.post('/bookings/:id/reschedule', async (c) => {
  const b = await hostBooking(c);
  if (b instanceof Response) return b;
  if (b.status !== 'confirmed' || !canReschedule(b.start_at, b.plays)) return fail(c, 400, 'You can reschedule once open spots close with players still missing.');
  const { date, start_min } = await c.req.json<{ date: string; start_min: number }>();
  if (!isDate(date) || !validSlot(start_min, b.duration_min)) return fail(c, 400, 'Pick a valid time.');
  const start = startAt(date, start_min);
  if (start <= now() || date > todayPlayDate(now() + BOOK_AHEAD_DAYS * 86400_000)) return fail(c, 400, 'Pick a future time.');
  const r = await q(c.env,
    `UPDATE bookings SET play_date = ?, start_min = ?, start_at = ?, end_at = ?, reminder_sent = 0, call_sent = 0, coming = 0 WHERE id = ?
     AND NOT EXISTS (SELECT 1 FROM bookings WHERE id != ? AND play_date = ? AND ${ACTIVE} AND start_min < ? AND start_min + duration_min > ?)`,
    date, start_min, start, start + b.duration_min * MIN, b.id, b.id, date, now(), start_min + b.duration_min, start_min).run();
  if (!r.meta.changes) return fail(c, 409, 'That time was just taken. Pick another.');
  later(c, (async () => {
    await notify(c.env, memberEmails(b, b.host_id), `Your padel game moved to ${day(date)} at ${clock(start_min)}`,
      `${b.players[0].name} moved the game from ${when(b)} to ${day(date)} at ${clock(start_min)}. Can't make it? Tap "Can't make it".`, `/#/b/${b.id}`);
    await notifyWaitlist(c.env, b.play_date);
  })());
  return c.json({ ok: true });
});

// A non-host member drops out.
app.post('/bookings/:id/leave', async (c) => {
  const me = c.get('user');
  const b = await loadBooking(c.env, Number(c.req.param('id')));
  const p = b?.players.find((x: Row) => x.user_id === me.id && x.status === 'in');
  if (!b || !p) return fail(c, 404, 'You are not in this game.');
  if (p.is_host) return fail(c, 400, 'You are the host: cancel the booking instead.');
  if (b.status !== 'confirmed' && b.status !== 'held') return fail(c, 400, 'This booking is no longer active.');
  if (b.start_at <= now()) return fail(c, 400, 'The game has already started.');
  const free = canDropFree(b.start_at);
  const r = await q(c.env, `UPDATE booking_players SET status = ? WHERE id = ? AND status = 'in'`, free ? 'left' : 'late', p.id).run();
  if (!r.meta.changes) return fail(c, 409, 'Already done.');
  const reopen = !free && spotsOpen(b.start_at);
  if (!free) {
    await c.env.DB.batch([
      q(c.env, 'UPDATE users SET late_drops = late_drops + 1 WHERE id = ?', me.id),
      // Late drop-out: open their spot at once so someone can take it (and their share) over.
      ...(reopen ? [q(c.env, 'INSERT INTO open_spots (booking_id, min_level, replaces_player_id, created_at) VALUES (?, ?, ?, ?)', b.id, p.level, p.id, now())] : []),
    ]);
  }
  const fresh = (await loadBooking(c.env, b.id))!;
  later(c, (async () => {
    await notify(c.env, memberEmails(fresh, me.id), `${me.name} dropped out of ${day(b.play_date)} ${clock(b.start_min)}`,
      free
        ? `${me.name} can't make it to ${when(b)}. The host can open a spot to find someone else, or cancel the booking.`
        : `${me.name} dropped out late (less than 45 minutes before). ${reopen ? 'Their spot is open to everyone at their level right now. ' : ''}${me.name} still owes their share unless someone takes the spot. Host: you can wait for a replacement, play with fewer, reschedule once spots close, or cancel.`, `/#/b/${b.id}`);
    if (reopen) await announceSpots(c.env, fresh);
  })());
  return c.json({ ok: true, late: !free });
});

// ---------- open spots (players looking for a game) ----------

app.get('/spots', async (c) => {
  const me = c.get('user');
  const { results } = await q(c.env,
    `SELECT s.id, s.min_level, b.id AS booking_id, b.play_date, b.start_min, b.duration_min, b.court_price, b.discount,
       u.name AS host_name,
       (SELECT COUNT(*) FROM booking_players p WHERE p.booking_id = b.id AND p.status = 'in') AS players
     FROM open_spots s JOIN bookings b ON b.id = s.booking_id JOIN users u ON u.id = b.host_id
     WHERE s.status = 'open' AND b.status = 'confirmed' AND b.start_at > ? AND s.min_level <= ?
       AND NOT EXISTS (SELECT 1 FROM booking_players p WHERE p.booking_id = b.id AND p.user_id = ? AND p.status != 'left')
     ORDER BY b.start_at`, now() + SPOT_CLOSE_MINUTES * MIN, me.level, me.id).all();
  // One row per game, the easiest spot first.
  const seen = new Set<number>();
  return c.json(results.filter((r: Row) => !seen.has(r.booking_id) && seen.add(r.booking_id)));
});

app.post('/spots/:sid/join', async (c) => {
  const me = c.get('user');
  if (!me.name) return fail(c, 400, 'Finish your profile first.');
  const spot = await q(c.env, 'SELECT * FROM open_spots WHERE id = ?', Number(c.req.param('sid'))).first<Row>();
  const b = spot && (await loadBooking(c.env, spot.booking_id));
  if (!spot || !b || spot.status !== 'open' || b.status !== 'confirmed') return fail(c, 409, 'Sorry, this spot is taken.');
  if (!spotsOpen(b.start_at)) return fail(c, 400, 'This spot has closed.');
  if (me.level < spot.min_level) return fail(c, 403, `This spot is for ${LEVELS[spot.min_level - 1]} or higher.`);
  if (b.players.some((p: Row) => p.user_id === me.id && p.status !== 'left')) return fail(c, 400, 'You are already in this game.');
  const took = await q(c.env, `UPDATE open_spots SET status = 'filled' WHERE id = ? AND status = 'open' RETURNING id`, spot.id).first();
  if (!took) return fail(c, 409, 'Sorry, someone just took this spot.');
  await c.env.DB.batch([
    q(c.env, 'INSERT INTO booking_players (booking_id, user_id, level, joined_via_spot) VALUES (?, ?, ?, ?)', b.id, me.id, me.level, spot.id),
    // The late drop-out they replace no longer owes a share.
    ...(spot.replaces_player_id ? [q(c.env, `UPDATE booking_players SET status = 'left' WHERE id = ?`, spot.replaces_player_id)] : []),
  ]);
  later(c, notify(c.env, memberEmails(b), `${me.name} joined your game on ${day(b.play_date)}`,
    `${me.name} (${LEVELS[me.level - 1]}) took the open spot for ${when(b)}.`, `/#/b/${b.id}`));
  return c.json({ ok: true, booking_id: b.id });
});

// ---------- tournaments & rankings (players) ----------

const datesOf = (t: Row): string[] => (t.dates ? String(t.dates).split(',').sort() : [t.play_date]);

app.get('/tournaments', async (c) => {
  const me = c.get('user');
  const { results } = await q(c.env,
    `SELECT t.*, (SELECT group_concat(play_date) FROM tournament_days d WHERE d.tournament_id = t.id) AS dates,
       (SELECT COUNT(*) FROM tournament_entries e WHERE e.tournament_id = t.id) AS entries,
       (SELECT e.id FROM tournament_entries e WHERE e.tournament_id = t.id AND (e.user_id = ? OR e.partner_id = ?)) AS my_entry
     FROM tournaments t WHERE t.status != 'cancelled' AND t.play_date >= ? ORDER BY t.status = 'finished', t.play_date`,
    me.id, me.id, todayPlayDate(now() - 60 * 86400_000)).all<Row>();
  return c.json(results.map((t) => ({ ...t, dates: datesOf(t) })));
});

const cupOf = (t: Row): Cup => ({ type: t.type, scoring: t.scoring, games: t.games, groups: t.groups, third: t.third, table_mode: t.table_mode, win_pts: t.win_pts, draw_pts: t.draw_pts, loss_pts: t.loss_pts });
const cupMatches = async (env: Env, tid: number) =>
  (await q(env, 'SELECT id, key, label, round, grp, a1, a2, b1, b2, score, winner FROM tournament_matches WHERE tournament_id = ? ORDER BY pos', tid).all<Match & { id: number }>()).results;
const cupEntrants = async (env: Env, tid: number) =>
  (await q(env, 'SELECT id, sex FROM tournament_entries WHERE tournament_id = ? ORDER BY COALESCE(seed, 1000), id', tid).all<Entrant>()).results;

app.get('/tournaments/:id', async (c) => {
  const t = await q(c.env, 'SELECT *, (SELECT group_concat(play_date) FROM tournament_days WHERE tournament_id = tournaments.id) AS dates FROM tournaments WHERE id = ?', Number(c.req.param('id'))).first<Row>();
  if (!t) return fail(c, 404, 'Not found.');
  const { results } = await q(c.env,
    `SELECT e.id, e.user_id, e.partner_id, e.paid, e.place, e.points, e.sex, u.name, u.level, u.photo_at, COALESCE(pu.name, e.partner_name) AS partner
     FROM tournament_entries e JOIN users u ON u.id = e.user_id LEFT JOIN users pu ON pu.id = e.partner_id
     WHERE e.tournament_id = ? ORDER BY COALESCE(e.seed, 1000), e.id`, t.id).all();
  return c.json({ ...t, dates: datesOf(t), entries: results, matches: await cupMatches(c.env, t.id) });
});

// Players enter themselves; the Club Admin can enter any player, also after sign-up closes.
app.post('/tournaments/:id/enter', async (c) => {
  const { partner_id, partner_name, user_id, sex } = await c.req.json<{ partner_id?: number; partner_name?: string; user_id?: number; sex?: string }>();
  const admin = c.get('user').role === 'club_admin';
  const me = admin ? await q(c.env, `SELECT * FROM users WHERE id = ? AND role = 'player'`, user_id ?? 0).first<User>() : c.get('user');
  if (!me || !me.name || me.role !== 'player') return fail(c, 400, admin ? 'Pick a player.' : 'Finish your profile first.');
  const t = await q(c.env, 'SELECT * FROM tournaments WHERE id = ?', Number(c.req.param('id'))).first<Row>();
  if (!t || !(t.status === 'open' || (admin && t.status === 'closed'))) return fail(c, 400, 'Sign-up is closed.');
  if (t.started_at) return fail(c, 400, 'The tournament has started.');
  const mixed = TYPES[t.type as CupType].mixed;
  if (mixed && sex !== 'm' && sex !== 'w') return fail(c, 400, 'Choose man or woman.');
  if (me.level < t.min_level || me.level > t.max_level) return fail(c, 403, admin ? `${me.name} is not at this tournament's level.` : 'This tournament is not for your level.');
  let pid: number | null = null, pname: string | null = null;
  if (t.format === 'pairs') {
    if (partner_id) {
      const p = await q(c.env, `SELECT id, level FROM users WHERE id = ? AND role = 'player'`, partner_id).first<Row>();
      if (!p || p.id === me.id) return fail(c, 400, 'Partner not found.');
      if (p.level < t.min_level || p.level > t.max_level) return fail(c, 400, 'Your partner is not in the allowed levels.');
      pid = p.id;
    } else {
      pname = String(partner_name ?? '').trim();
      if (pname.length < 2 || pname.length > 40) return fail(c, 400, 'Add your partner.');
    }
  }
  const taken = await q(c.env,
    `SELECT 1 FROM tournament_entries WHERE tournament_id = ? AND (user_id IN (?, ?) OR partner_id IN (?, ?))`,
    t.id, me.id, pid ?? -1, me.id, pid ?? -1).first();
  if (taken) return fail(c, 400, admin ? 'One of them is already signed up.' : 'You or your partner are already signed up.');
  const r = await q(c.env,
    `INSERT INTO tournament_entries (tournament_id, user_id, partner_id, partner_name, sex, created_at)
     SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM tournament_entries WHERE tournament_id = ?) < ? RETURNING id`,
    t.id, me.id, pid, pname, mixed ? sex : null, now(), t.id, t.max_entries).first();
  if (!r) return fail(c, 409, 'Sorry, the tournament is full.');
  return c.json({ ok: true });
});

const removeEntry = (env: Env, id: number) => env.DB.batch([
  q(env, 'DELETE FROM tournament_matches WHERE ? IN (a1, a2, b1, b2)', id),
  q(env, 'DELETE FROM tournament_entries WHERE id = ?', id),
]);

app.delete('/tournaments/:id/enter', async (c) => {
  const t = await q(c.env, 'SELECT status FROM tournaments WHERE id = ?', Number(c.req.param('id'))).first<Row>();
  if (!t || t.status !== 'open') return fail(c, 400, 'Sign-up is closed. Contact the Club Admin.');
  const e = await q(c.env, 'SELECT id FROM tournament_entries WHERE tournament_id = ? AND user_id = ?', Number(c.req.param('id')), c.get('user').id).first<{ id: number }>();
  if (e) await removeEntry(c.env, e.id);
  return c.json({ ok: true });
});

// Tournament points plus what the Club Admin typed in. The app groups them by level, or shows everyone together.
const RANK_POINTS = `SELECT uid, SUM(points) AS points, SUM(place = 1) AS wins, COUNT(*) AS played
  FROM (SELECT user_id AS uid, points, place FROM tournament_entries UNION ALL SELECT partner_id, points, place FROM tournament_entries WHERE partner_id IS NOT NULL) GROUP BY uid`;
app.get('/rankings', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.level, COALESCE(x.points, 0) + u.rank_adjust AS points, COALESCE(x.wins, 0) AS wins, COALESCE(x.played, 0) AS played
     FROM users u LEFT JOIN (${RANK_POINTS}) x ON x.uid = u.id
     WHERE u.role = 'player' AND u.name != '' AND COALESCE(x.points, 0) + u.rank_adjust > 0 ORDER BY points DESC, u.name`).all();
  return c.json(results);
});

// ---------- Court Manager (promo codes: Club Admin too) ----------

app.use('/manage/*', async (c, next) => {
  const { role } = c.get('user');
  if (role !== 'court_manager' && !(role === 'club_admin' && c.req.path.startsWith('/api/manage/promos'))) return fail(c, 403, 'Court Manager only.');
  await next();
});

app.get('/manage/day', async (c) => {
  const date = c.req.query('date') ?? todayPlayDate();
  const { results } = await q(c.env, `SELECT id FROM bookings WHERE play_date = ? AND status IN ('held', 'confirmed') ORDER BY start_min`, date).all<Row>();
  return c.json((await loadBookings(c.env, results.map((r) => r.id))).filter((b) => b.status !== 'expired'));
});

// Games that started and still need finishing or paying, whatever the day.
app.get('/manage/open', async (c) => {
  const { results } = await q(c.env,
    `SELECT id FROM bookings b WHERE status = 'confirmed' AND kind = 'game' AND start_at <= ?
       AND (finished_at IS NULL OR EXISTS (SELECT 1 FROM booking_players p WHERE p.booking_id = b.id AND p.status != 'left' AND p.paid = 0))
     ORDER BY start_at LIMIT 50`, now()).all<Row>();
  return c.json(await loadBookings(c.env, results.map((r) => r.id)));
});

// One month of games that have started: money, busiest hours, most active players.
app.get('/manage/report', async (c) => {
  const month = c.req.query('month') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return fail(c, 400, 'Bad month.');
  const { results } = await q(c.env, `SELECT id, status FROM bookings WHERE kind = 'game' AND status IN ('confirmed', 'cancelled') AND play_date >= ? AND play_date <= ? AND (status = 'cancelled' OR start_at <= ?)`,
    `${month}-01`, `${month}-31`, now()).all<Row>();
  const games = await loadBookings(c.env, results.filter((r) => r.status === 'confirmed').map((r) => r.id));
  const sum = (f: (b: Row) => number) => games.reduce((a, b) => a + f(b), 0);
  const hourly = new Map<number, number>(), active = new Map<number, { name: string; games: number }>();
  for (const b of games) {
    for (let m = b.start_min; m < b.start_min + b.duration_min; m += STEP) hourly.set(Math.floor(m / 60), (hourly.get(Math.floor(m / 60)) ?? 0) + STEP / 60);
    for (const p of b.players) if (p.user_id && p.status === 'in') active.set(p.user_id, { name: p.name, games: (active.get(p.user_id)?.games ?? 0) + 1 });
  }
  return c.json({
    games: games.length,
    hours: sum((b) => b.duration_min) / 60,
    cancelled: results.length - games.length,
    court: sum((b) => b.court_price - b.discount),
    extras: sum((b) => b.extras.reduce((a: number, e: Row) => a + e.amount, 0)),
    unpaid: sum((b) => b.players.reduce((a: number, p: Row) => a + (p.paid || p.status === 'left' ? 0 : p.due), 0)),
    busiest: [...hourly].map(([h, hrs]) => ({ start_min: h * 60, hours: hrs })).sort((a, b) => b.hours - a.hours).slice(0, 5),
    players: [...active].map(([id, p]) => ({ id, ...p })).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)).slice(0, 5),
  });
});

app.get('/manage/pending', async (c) => {
  const { results } = await q(c.env, `SELECT id FROM bookings WHERE status = 'held' AND held_until > ? ORDER BY held_until`, now()).all<Row>();
  return c.json(await loadBookings(c.env, results.map((r) => r.id)));
});

app.post('/manage/bookings/:id/confirm', async (c) => {
  const id = Number(c.req.param('id'));
  const r = await q(c.env, `UPDATE bookings SET status = 'confirmed', held_until = NULL WHERE id = ? AND status = 'held' AND held_until > ?`, id, now()).run();
  if (!r.meta.changes) return fail(c, 409, 'This hold already ran out.');
  const b = (await loadBooking(c.env, id))!;
  later(c, (async () => {
    await notify(c.env, [b.players[0].email], 'Your booking is confirmed', `Deposit received. O2 Padel on ${when(b)} is yours.`, `/#/b/${b.id}`);
    await announceSpots(c.env, b);
  })());
  return c.json({ ok: true });
});

async function releaseHold(env: Env, b: Row) {
  if (b.credit_used) await q(env, 'UPDATE users SET credit = credit + ? WHERE id = ?', b.credit_used, b.host_id).run();
  await releasePromo(env, b.id);
  await q(env, `UPDATE open_spots SET status = 'closed' WHERE booking_id = ? AND status = 'open'`, b.id).run();
  await notifyWaitlist(env, b.play_date);
}

app.post('/manage/bookings/:id/reject', async (c) => {
  const b = await q(c.env, `UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'held' RETURNING *`, Number(c.req.param('id'))).first<Row>();
  if (!b) return fail(c, 409, 'Not waiting for a deposit.');
  const host = await q(c.env, 'SELECT email FROM users WHERE id = ?', b.host_id).first<{ email: string }>();
  later(c, (async () => {
    await notify(c.env, [host!.email], 'We could not confirm your deposit',
      `We couldn't find your bKash deposit for ${when(b)}, so the slot was released. Contact the club if you paid.`, '/#/book');
    await releaseHold(c.env, b);
  })());
  return c.json({ ok: true });
});

// Two reasons: the club needs the court, or the host isn't coming (said so on the phone, or never showed up).
app.post('/manage/bookings/:id/cancel', async (c) => {
  const { reason } = await c.req.json<{ reason?: string }>();
  const notComing = reason === 'not_coming';
  const b = await loadBooking(c.env, Number(c.req.param('id')));
  if (!b || b.kind !== 'game') return fail(c, 404, 'Booking not found.');
  if (b.start_at <= now() && !notComing) return fail(c, 400, 'This game has already started.');
  const done = await q(c.env, `UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'confirmed' AND finished_at IS NULL`, now(), b.id).run();
  if (!done.meta.changes) return fail(c, 409, 'Only a confirmed booking can be cancelled here.');
  await c.env.DB.batch([
    q(c.env, 'UPDATE users SET credit = credit + ? WHERE id = ?', b.deposit, b.host_id),
    q(c.env, `UPDATE open_spots SET status = 'closed' WHERE booking_id = ? AND status = 'open'`, b.id),
  ]);
  await releasePromo(c.env, b.id);
  later(c, (async () => {
    await notify(c.env, memberEmails(b), `Your game on ${day(b.play_date)} is cancelled`,
      `${notComing ? `The O2 Padel booking for ${when(b)} is cancelled because the club was told you're not coming, or couldn't confirm it.` : `The club needs the court, so the O2 Padel booking for ${when(b)} is cancelled.`} Nobody owes anything.${b.deposit ? " The host's deposit is back as credit." : ''}`, '/#/book');
    if (notComing) await notifyWaitlist(c.env, b.play_date); // not when the club itself needs the court
  })());
  return c.json({ ok: true });
});

app.put('/manage/bookings/:id/coming', async (c) => {
  const { coming } = await c.req.json<{ coming: boolean }>();
  await q(c.env, 'UPDATE bookings SET coming = ? WHERE id = ?', coming ? 1 : 0, Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

/** After the bill goes up, anyone who now owes more than they paid is unpaid again. */
async function reopenPayments(env: Env, before: Row) {
  const after = (await loadBooking(env, before.id))!;
  const more = after.players.filter((p: Row) => p.paid && p.due > before.players.find((x: Row) => x.id === p.id).due);
  if (more.length) await env.DB.batch(more.map((p: Row) => q(env, 'UPDATE booking_players SET paid = 0 WHERE id = ?', p.id)));
}

/** Once a slot is finished, anyone whose share is ৳0 has nothing to pay. */
const settleZero = async (env: Env, id: number) => {
  const b = (await loadBooking(env, id))!;
  const zero = b.finished_at ? b.players.filter((p: Row) => p.status !== 'left' && p.due === 0 && !p.paid) : [];
  if (zero.length) await env.DB.batch(zero.map((p: Row) => q(env, 'UPDATE booking_players SET paid = 1 WHERE id = ?', p.id)));
};

// Change how long they played and the club's own discount, any time until someone has paid.
// `from` is the length the manager saw, so a double tap can't change it twice.
app.put('/manage/bookings/:id/bill', async (c) => {
  const id = Number(c.req.param('id'));
  const { from, to, off } = await c.req.json<{ from: number; to: number; off: { kind: 'percent' | 'fixed'; value: number } | null }>();
  const b = await loadBooking(c.env, id);
  if (!b || b.kind !== 'game' || b.status !== 'confirmed') return fail(c, 404, 'Booking not found.');
  if (b.players.some((p: Row) => p.paid && p.due > 0)) return fail(c, 400, 'Someone has already paid. Undo their payment first.');
  if (!Number.isInteger(to) || to < STEP || to % STEP) return fail(c, 400, 'Pick a length in half hours.');
  if (b.start_min + to > OPEN_MINUTES) return fail(c, 400, 'The court closes then.');
  if (off && (!['percent', 'fixed'].includes(off.kind) || !Number.isInteger(off.value) || off.value < 1 || off.value > (off.kind === 'percent' ? 100 : 100_000))) return fail(c, 400, 'Check the discount.');
  if (from !== b.duration_min) return fail(c, 409, 'This slot just changed. Try again.');
  const promo = b.promo_code ? await q(c.env, 'SELECT kind, value FROM promo_codes WHERE code = ?', b.promo_code).first<{ kind: 'percent' | 'fixed'; value: number }>() : null;
  const price = to === from ? b.court_price : repriced(b.court_price, from, to, Number(await setting(c.env, 'hourly_rate')));
  const d = courtDiscount(price, promo, off);
  const r = await q(c.env,
    `UPDATE bookings SET duration_min = ?, end_at = start_at + ?, court_price = ?, discount = ?, club_discount = ?, off_kind = ?, off_value = ?
     WHERE id = ? AND duration_min = ? AND status = 'confirmed'
       AND NOT EXISTS (SELECT 1 FROM bookings x WHERE x.id != ? AND x.play_date = ? AND ${ACTIVE} AND x.start_min < ? AND x.start_min + x.duration_min > ?)`,
    to, to * MIN, price, d.discount, d.club, off?.kind ?? null, off?.value ?? null, id, from,
    id, b.play_date, now(), b.start_min + to, b.start_min + from).run();
  if (!r.meta.changes) return fail(c, 409, 'The court is booked right after this game.');
  await reopenPayments(c.env, b);
  await settleZero(c.env, id);
  if (to < from) later(c, notifyWaitlist(c.env, b.play_date));
  return c.json({ ok: true });
});

// Finish the slot: everyone gets their bill. Calling it again re-sends it to whoever hasn't paid.
app.post('/manage/bookings/:id/finish', async (c) => {
  const b = await loadBooking(c.env, Number(c.req.param('id')));
  if (!b || b.kind !== 'game' || b.status !== 'confirmed') return fail(c, 404, 'Booking not found.');
  if (b.start_at > now()) return fail(c, 400, 'This game has not started yet.');
  const paying = b.players.filter((p: Row) => p.status !== 'left');
  await c.env.DB.batch([
    q(c.env, 'UPDATE bookings SET finished_at = COALESCE(finished_at, ?) WHERE id = ?', now(), b.id),
    q(c.env, `UPDATE open_spots SET status = 'closed' WHERE booking_id = ? AND status = 'open'`, b.id),
    ...paying.filter((p: Row) => p.due === 0).map((p: Row) => q(c.env, 'UPDATE booking_players SET paid = 1 WHERE id = ?', p.id)),
  ]);
  const unpaid = paying.filter((p: Row) => p.due > 0 && !p.paid);
  const items = [`court ${hours(b.duration_min)} ${taka(b.court_price - b.discount)}`, ...b.extras.map((e: Row) => `${e.label} ${taka(e.amount)}`)].join(', ');
  const guests = unpaid.filter((p: Row) => !p.email).map((p: Row) => `${p.name} ${taka(p.due)}`).join(', ');
  later(c, (async () => {
    for (const p of unpaid.filter((x: Row) => x.email)) {
      await notify(c.env, [p.email], `Game finished: your share is ${taka(p.due)}`,
        `Bill for ${when(b)}: ${items}. Your share is ${taka(p.due)}.${p.is_host && guests ? ` Your guests: ${guests}.` : ''} ${PAY_HOW}`, `/#/b/${b.id}`);
    }
  })());
  return c.json({ ok: true });
});

// Payment done: everyone has paid.
app.post('/manage/bookings/:id/paid', async (c) => {
  const r = await q(c.env, `UPDATE booking_players SET paid = 1 WHERE status != 'left' AND booking_id = (SELECT id FROM bookings WHERE id = ? AND finished_at IS NOT NULL)`, Number(c.req.param('id'))).run();
  if (!r.meta.changes) return fail(c, 400, 'Finish the slot first.');
  return c.json({ ok: true });
});

// Rackets and balls: the price typed here becomes the new usual price.
const EXTRAS: Record<string, { label: string; max: number }> = { racket: { label: 'Racket', max: 4 }, ball: { label: 'Ball', max: 2 } };

app.post('/manage/bookings/:id/extras', async (c) => {
  const id = Number(c.req.param('id'));
  const { kind, label, price, qty, payer_ids } = await c.req.json<{ kind: string; label?: string; price: number; qty: number; payer_ids: number[] }>();
  const b = await loadBooking(c.env, id);
  if (!b || b.kind !== 'game' || b.status !== 'confirmed') return fail(c, 404, 'Booking not found.');
  const known = Object.hasOwn(EXTRAS, kind) ? EXTRAS[kind] : null;
  const l = known ? `${known.label} ×${qty}` : String(label ?? '').trim();
  if (!l || l.length > 40 || !Number.isInteger(price) || price < 1 || price > 100_000 || !Number.isInteger(qty) || qty < 1 || qty > (known?.max ?? 1)) return fail(c, 400, 'Check the item and amount.');
  const ids = (Array.isArray(payer_ids) ? payer_ids : []).filter((x) => b.players.some((p: Row) => p.id === x && p.status !== 'left'));
  if (payer_ids?.length && !ids.length) return fail(c, 400, 'Pick who pays.');
  await c.env.DB.batch([
    q(c.env, 'INSERT INTO extras (booking_id, label, amount, payer_ids) VALUES (?, ?, ?, ?)', id, l, price * qty, JSON.stringify(ids)),
    ...(known ? [q(c.env, 'UPDATE settings SET value = ? WHERE key = ?', String(price), `${kind}_price`)] : []),
  ]);
  await reopenPayments(c.env, b);
  return c.json({ ok: true });
});

app.delete('/manage/extras/:id', async (c) => {
  await q(c.env, 'DELETE FROM extras WHERE id = ?', Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

app.put('/manage/players/:pid/paid', async (c) => {
  const { paid } = await c.req.json<{ paid: boolean }>();
  await q(c.env, 'UPDATE booking_players SET paid = ? WHERE id = ?', paid ? 1 : 0, Number(c.req.param('pid'))).run();
  return c.json({ ok: true });
});

app.put('/manage/settings', async (c) => {
  const { court_price, court_minutes, club_phone, bkash_number } = await c.req.json<Record<string, string | undefined>>();
  const set: [string, string][] = [];
  if (court_price !== undefined || court_minutes !== undefined) {
    const price = Number(court_price), minutes = Number(court_minutes);
    if (!Number.isInteger(price) || price < 1 || price > 1_000_000) return fail(c, 400, 'Enter the court price.');
    if (!Number.isInteger(minutes) || minutes < STEP || minutes > OPEN_MINUTES || minutes % STEP) return fail(c, 400, 'Pick the time this price is for.');
    set.push(['court_price', String(price)], ['court_minutes', String(minutes)], ['hourly_rate', String((price * 60) / minutes)]);
  }
  for (const [k, v] of [['club_phone', club_phone], ['bkash_number', bkash_number]] as const) {
    if (v === undefined) continue;
    if (v !== '' && !/^01[3-9]\d{8}$/.test(v)) return fail(c, 400, 'Enter a mobile number like 017XXXXXXXX.');
    set.push([k, v]);
  }
  if (set.length) await c.env.DB.batch(set.map(([k, v]) => q(c.env, 'UPDATE settings SET value = ? WHERE key = ?', v, k)));
  return c.json({ ok: true });
});

/** Block the court (maintenance, events, tournaments). Returns the booking id or null if the time is taken. */
async function addBlock(env: Env, by: number, date: string, startMin: number, durationMin: number, label: string) {
  const start = startAt(date, startMin);
  const r = await q(env,
    `INSERT INTO bookings (host_id, play_date, start_min, duration_min, start_at, end_at, status, court_price, deposit, created_at, kind, label)
     SELECT ?, ?, ?, ?, ?, ?, 'confirmed', 0, 0, ?, 'block', ?
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE play_date = ? AND ${ACTIVE} AND start_min < ? AND start_min + duration_min > ?)
     RETURNING id`,
    by, date, startMin, durationMin, start, start + durationMin * MIN, now(), label, date, now(), startMin + durationMin, startMin).first<{ id: number }>();
  return r?.id ?? null;
}

app.post('/manage/blocks', async (c) => {
  const { date, start_min, duration_min, label } = await c.req.json<Row>();
  const l = String(label ?? '').trim();
  if (!isDate(date) || !validSlot(start_min, duration_min) || !l || l.length > 60) return fail(c, 400, 'Pick a time and add a reason.');
  const id = await addBlock(c.env, c.get('user').id, date, start_min, duration_min, l);
  if (!id) return fail(c, 409, 'That time overlaps a booking.');
  return c.json({ id });
});

app.delete('/manage/blocks/:id', async (c) => {
  const t = await q(c.env, `SELECT t.name FROM tournament_days d JOIN tournaments t ON t.id = d.tournament_id WHERE d.block_booking_id = ? AND t.status != 'cancelled'`, Number(c.req.param('id'))).first<Row>();
  if (t) return fail(c, 400, `This is for ${t.name}. Ask the Club Admin to change the tournament's days.`);
  const b = await q(c.env, `UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND kind = 'block' AND status = 'confirmed' RETURNING play_date`,
    now(), Number(c.req.param('id'))).first<Row>();
  if (!b) return fail(c, 404, 'Not found.');
  later(c, notifyWaitlist(c.env, b.play_date));
  return c.json({ ok: true });
});

// ---------- Club Admin ----------

app.use('/admin/*', async (c, next) => {
  if (c.get('user').role !== 'club_admin') return fail(c, 403, 'Club Admin only.');
  await next();
});

// One copy of every kind of email to one address, to check how they look. At most once every 10 minutes.
// Players only, A to Z. Staff are not listed.
app.get('/admin/players', async (c) => {
  const term = (c.req.query('q') ?? '').trim().replace(/[%_]/g, ''), level = Number(c.req.query('level')) || 0;
  const { results } = await q(c.env,
    `SELECT u.id, u.name, u.email, u.phone, u.level, u.credit, u.late_drops, COALESCE(x.points, 0) + u.rank_adjust AS points
     FROM users u LEFT JOIN (${RANK_POINTS}) x ON x.uid = u.id
     WHERE u.role = 'player' AND u.name != '' AND u.email NOT LIKE '%@staff.invalid' AND (? = 0 OR u.level = ?)
       AND (? = '' OR u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?) ORDER BY u.name COLLATE NOCASE LIMIT 200`,
    level, level, term, `%${term}%`, `%${term}%`, `%${term}%`).all();
  return c.json(results);
});

// Level, and ranking points as a total: the difference from tournament points is kept, so later tournaments still add on top.
app.put('/admin/players/:id', async (c) => {
  const { level, points } = await c.req.json<{ level?: number; points?: number }>();
  const id = Number(c.req.param('id'));
  if (level !== undefined && !levelOk(level)) return fail(c, 400, 'Bad level.');
  if (points !== undefined && (!Number.isInteger(points) || points < 0 || points > 1_000_000)) return fail(c, 400, 'Enter the points as a whole number.');
  const r = await q(c.env,
    `UPDATE users SET level = COALESCE(?, level),
       rank_adjust = CASE WHEN ? IS NULL THEN rank_adjust ELSE ? - COALESCE((SELECT points FROM (${RANK_POINTS}) WHERE uid = users.id), 0) END
     WHERE id = ? AND role = 'player'`, level ?? null, points ?? null, points ?? null, id).run();
  if (!r.meta.changes) return fail(c, 404, 'Player not found.');
  return c.json({ ok: true });
});

app.get('/manage/promos', async (c) => c.json((await c.env.DB.prepare('SELECT * FROM promo_codes ORDER BY active DESC, created_at DESC').all()).results));

app.post('/manage/promos', async (c) => {
  const b = await c.req.json<Row>();
  const code = String(b.code ?? '').trim().toUpperCase();
  const value = Number(b.value), maxUses = b.max_uses ? Number(b.max_uses) : null, perPlayer = Number(b.per_player ?? 1);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) return fail(c, 400, 'Code: 3–20 letters or numbers.');
  if (!['percent', 'fixed'].includes(b.kind) || !Number.isInteger(value) || value <= 0 || (b.kind === 'percent' && value > 100)) return fail(c, 400, 'Check the discount.');
  if (b.expires_on && !isDate(b.expires_on)) return fail(c, 400, 'Bad expiry date.');
  if ((maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) || !Number.isInteger(perPlayer) || perPlayer < 1) return fail(c, 400, 'Check the limits.');
  const r = await q(c.env, 'INSERT OR IGNORE INTO promo_codes (code, kind, value, expires_on, max_uses, per_player, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    code, b.kind, value, b.expires_on || null, maxUses, perPlayer, now()).run();
  if (!r.meta.changes) return fail(c, 409, 'That code already exists.');
  return c.json({ ok: true });
});

app.put('/manage/promos/:code', async (c) => {
  const { active } = await c.req.json<{ active: boolean }>();
  await q(c.env, 'UPDATE promo_codes SET active = ? WHERE code = ?', active ? 1 : 0, c.req.param('code')).run();
  return c.json({ ok: true });
});

type TournamentIn = { name: string; type: CupType; scoring: Scoring; mode: string; win: number; draw: number; loss: number; rank: string; format: string; minL: number; maxL: number; fee: number; maxE: number; details: string; dates: string[]; start_min: number; duration_min: number };

function readTournament(b: Row): TournamentIn | string {
  const name = String(b.name ?? '').trim();
  const [minL, maxL, fee, maxE] = ['min_level', 'max_level', 'entry_fee', 'max_entries'].map((k) => Number(b[k]));
  const dates = [...new Set(Array.isArray(b.dates) ? b.dates : [])].sort();
  if (name.length < 3 || name.length > 60) return 'Give it a name.';
  if (!dates.length || dates.length > 14 || !dates.every(isDate) || !validSlot(b.start_min, b.duration_min)) return 'Pick 1 to 14 days and a time.';
  const info = Object.hasOwn(TYPES, String(b.type)) ? TYPES[b.type as CupType] : null;
  if (!info) return 'Pick the type of tournament.';
  if (!readScoring(String(b.scoring))) return 'Pick how a match is played.';
  const [win, draw, loss] = ['win_pts', 'draw_pts', 'loss_pts'].map((k) => Number(b[k] ?? 0));
  if (![win, draw, loss].every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) return 'Check the table points.';
  const rank = Array.isArray(b.rank_pts) ? b.rank_pts.map(Number) : [];
  if (rank.length !== 5 || !rank.every((n: number) => Number.isInteger(n) && n >= 0 && n <= 10_000)) return 'Check the ranking points.';
  const format = info.solo === true ? 'singles' : info.solo === false ? 'pairs' : b.format;
  if (!['pairs', 'singles'].includes(format) || !levelOk(minL) || !levelOk(maxL) || minL > maxL) return 'Check the format and levels.';
  if (!Number.isInteger(fee) || fee < 0) return 'Check the entry fee.';
  if (!Number.isInteger(maxE) || maxE < info.min || maxE > info.max) return `${info.name} works with ${info.min} to ${info.max} ${format === 'pairs' ? 'pairs' : 'players'}.`;
  return { name, type: b.type, scoring: b.scoring, mode: b.table_mode === 'score' ? 'score' : 'wins', win, draw, loss, rank: JSON.stringify(rank), format, minL, maxL, fee, maxE, details: String(b.details ?? '').slice(0, 2000), dates: dates as string[], start_min: b.start_min, duration_min: b.duration_min };
}

const unblock = async (env: Env, ids: number[]) => {
  if (ids.length) await env.DB.batch(ids.map((id) => q(env, `UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?`, now(), id)));
};

/** Blocks the court on every day, or on none: returns the day that is taken. */
async function blockDays(env: Env, by: number, t: TournamentIn, dates: string[]): Promise<{ date: string; id: number }[] | string> {
  const made: { date: string; id: number }[] = [];
  for (const date of dates) {
    const id = startAt(date, t.start_min) > now() ? await addBlock(env, by, date, t.start_min, t.duration_min, `Tournament: ${t.name}`) : null;
    if (!id) { await unblock(env, made.map((m) => m.id)); return date; }
    made.push({ date, id });
  }
  return made;
}
const takenDay = (d: string) => `The court is not free on ${d} at that time. Pick another time, or ask the Court Manager to clear the booking.`;
const addDay = (env: Env, tid: number, d: { date: string; id: number }) => q(env, 'INSERT INTO tournament_days (tournament_id, play_date, block_booking_id) VALUES (?, ?, ?)', tid, d.date, d.id);
const daysText = (t: TournamentIn) => `${t.dates.map(day).join(', ')}, ${clock(t.start_min)} to ${clock(t.start_min + t.duration_min)}`;
const entrants = async (env: Env, tid: number) => (await q(env,
  `SELECT u.email FROM tournament_entries e JOIN users u ON u.id = e.user_id OR u.id = e.partner_id WHERE e.tournament_id = ?`, tid).all<Row>()).results.map((u) => u.email as string);

app.post('/admin/tournaments', async (c) => {
  const t = readTournament(await c.req.json<Row>());
  if (typeof t === 'string') return fail(c, 400, t);
  const days = await blockDays(c.env, c.get('user').id, t, t.dates);
  if (typeof days === 'string') return fail(c, 409, takenDay(days));
  const r = await q(c.env,
    `INSERT INTO tournaments (name, type, scoring, table_mode, win_pts, draw_pts, loss_pts, rank_pts, play_date, start_min, duration_min, format, min_level, max_level, entry_fee, max_entries, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    t.name, t.type, t.scoring, t.mode, t.win, t.draw, t.loss, t.rank, t.dates[0], t.start_min, t.duration_min, t.format, t.minL, t.maxL, t.fee, t.maxE, t.details, now()).first<{ id: number }>();
  await c.env.DB.batch(days.map((d) => addDay(c.env, r!.id, d)));
  later(c, (async () => {
    const { results } = await q(c.env, `SELECT email FROM users WHERE role = 'player' AND level BETWEEN ? AND ? AND name != ''`, t.minL, t.maxL).all<Row>();
    await notify(c.env, results.map((u) => u.email), `New tournament: ${t.name}`,
      `${t.name}${t.type === 'custom' ? '' : ` (${TYPES[t.type].name})`}: ${daysText(t)}, for ${LEVELS[t.minL - 1]}${t.minL === t.maxL ? '' : ` to ${LEVELS[t.maxL - 1]}`} players${t.fee ? `, entry ${taka(t.fee)}` : ''}. Tap to sign up.`, '/#/events');
  })());
  return c.json({ id: r!.id });
});

// Change anything. Days that stay the same keep their block; the rest are freed and re-blocked.
app.put('/admin/tournaments/:id/details', async (c) => {
  const tid = Number(c.req.param('id'));
  const t = readTournament(await c.req.json<Row>());
  if (typeof t === 'string') return fail(c, 400, t);
  const old = await q(c.env, `SELECT * FROM tournaments WHERE id = ? AND status IN ('open', 'closed')`, tid).first<Row>();
  if (!old) return fail(c, 400, "This tournament can't be changed any more.");
  const count = await q(c.env, 'SELECT COUNT(*) AS n FROM tournament_entries WHERE tournament_id = ?', tid).first<{ n: number }>();
  if (count!.n && t.format !== old.format) return fail(c, 400, "Pairs or singles can't change after someone has signed up.");
  if (old.started_at && (t.type !== old.type || t.scoring !== old.scoring)) return fail(c, 400, "The type and scoring can't change after the start. Undo the start first.");
  if (t.maxE < count!.n) return fail(c, 400, `${count!.n} have already signed up.`);
  const oldDays = (await q(c.env, 'SELECT play_date, block_booking_id FROM tournament_days WHERE tournament_id = ?', tid).all<Row>()).results;
  const sameTime = old.start_min === t.start_min && old.duration_min === t.duration_min;
  const gone = oldDays.filter((d) => !sameTime || !t.dates.includes(d.play_date));
  const added = t.dates.filter((d) => !sameTime || !oldDays.some((o) => o.play_date === d));
  await unblock(c.env, gone.map((d) => d.block_booking_id));
  const days = await blockDays(c.env, c.get('user').id, t, added);
  if (typeof days === 'string') {
    // shortcut: puts the old blocks back without re-checking, a booking in that split second would overlap; lock if it ever happens
    if (gone.length) await c.env.DB.batch(gone.map((d) => q(c.env, `UPDATE bookings SET status = 'confirmed', cancelled_at = NULL WHERE id = ?`, d.block_booking_id)));
    return fail(c, 409, takenDay(days));
  }
  await c.env.DB.batch([
    ...gone.map((d) => q(c.env, 'DELETE FROM tournament_days WHERE tournament_id = ? AND play_date = ?', tid, d.play_date)),
    ...days.map((d) => addDay(c.env, tid, d)),
    q(c.env, `UPDATE tournaments SET name = ?, type = ?, scoring = ?, table_mode = ?, win_pts = ?, draw_pts = ?, loss_pts = ?, rank_pts = ?, play_date = ?, start_min = ?, duration_min = ?, format = ?, min_level = ?, max_level = ?, entry_fee = ?, max_entries = ?, details = ? WHERE id = ?`,
      t.name, t.type, t.scoring, t.mode, t.win, t.draw, t.loss, t.rank, t.dates[0], t.start_min, t.duration_min, t.format, t.minL, t.maxL, t.fee, t.maxE, t.details, tid),
    q(c.env, `UPDATE bookings SET label = ? WHERE id IN (SELECT block_booking_id FROM tournament_days WHERE tournament_id = ?)`, `Tournament: ${t.name}`, tid),
  ]);
  if (gone.length || days.length) later(c, (async () => {
    await notify(c.env, await entrants(c.env, tid), `${t.name}: new times`, `${t.name} is now on ${daysText(t)}.`, '/#/events');
    for (const d of new Set(gone.map((x) => x.play_date as string))) await notifyWaitlist(c.env, d);
  })());
  return c.json({ ok: true });
});

app.put('/admin/tournaments/:id', async (c) => {
  const { status } = await c.req.json<{ status: string }>();
  if (!['open', 'closed', 'finished', 'cancelled'].includes(status)) return fail(c, 400, 'Bad status.');
  const t = await q(c.env, `SELECT * FROM tournaments WHERE id = ? AND status != 'cancelled'`, Number(c.req.param('id'))).first<Row>();
  if (!t) return fail(c, 404, 'Not found.');
  if (status === 'open' && t.started_at) return fail(c, 400, 'The tournament has started.');
  const cup = cupOf(t), have = await cupMatches(c.env, t.id), players = await cupEntrants(c.env, t.id);
  const set = q(c.env, 'UPDATE tournaments SET status = ? WHERE id = ?', status, t.id);
  const played = have.filter((m) => m.winner);
  // Your own format without any scores: places and points are typed in by hand, so leave them alone.
  if (status === 'finished' && t.status !== 'finished' && (t.type !== 'custom' || played.length)) {
    if (!canFinish(cup, have)) return fail(c, 400, 'There are still matches to play.');
    const result = finalTable(cup, players, have).map((x) => ({ id: x.id, place: x.place, points: pointsForPlace(x.place, JSON.parse(t.rank_pts)) }));
    await c.env.DB.batch([
      set,
      q(c.env, `UPDATE tournament_entries SET place = json_extract(j.value, '$.place'), points = json_extract(j.value, '$.points')
        FROM json_each(?) j WHERE tournament_entries.id = json_extract(j.value, '$.id')`, JSON.stringify(result)),
    ]);
    later(c, (async () => notify(c.env, await entrants(c.env, t.id), `${t.name}: the results are in`, `${t.name} is finished. See the final places and your ranking points.`, '/#/events'))());
  } else if (t.status === 'finished' && status === 'closed' && (t.type !== 'custom' || played.length)) {
    await c.env.DB.batch([set, q(c.env, 'UPDATE tournament_entries SET place = NULL, points = 0 WHERE tournament_id = ?', t.id)]);
  } else await set.run();
  if (status === 'cancelled') {
    const days = (await q(c.env, 'SELECT play_date, block_booking_id FROM tournament_days WHERE tournament_id = ?', t.id).all<Row>()).results;
    await unblock(c.env, days.map((d) => d.block_booking_id));
    later(c, (async () => {
      await notify(c.env, await entrants(c.env, t.id), `${t.name} is cancelled`, `${t.name} on ${day(t.play_date)} is cancelled. The club will contact you about entry fees.`, '/#/events');
      for (const d of days) await notifyWaitlist(c.env, d.play_date);
    })());
  }
  return c.json({ ok: true });
});

// Makes the draw. From here the app decides who plays whom.
app.post('/admin/tournaments/:id/start', async (c) => {
  const tid = Number(c.req.param('id'));
  const { games, groups, third, order } = await c.req.json<{ games?: number; groups?: number; third?: boolean; order?: 'level' | 'random' }>();
  const t = await q(c.env, `SELECT * FROM tournaments WHERE id = ? AND status IN ('open', 'closed') AND started_at IS NULL AND type != 'custom'`, tid).first<Row>();
  if (!t) return fail(c, 400, 'This tournament has already started.');
  const list = (await q(c.env, `SELECT e.id, e.sex, u.level + COALESCE(pu.level, u.level) AS strength FROM tournament_entries e
    JOIN users u ON u.id = e.user_id LEFT JOIN users pu ON pu.id = e.partner_id WHERE e.tournament_id = ?`, tid).all<Entrant & { strength: number }>()).results;
  const rnd = new Map(list.map((e) => [e.id, crypto.getRandomValues(new Uint32Array(1))[0]]));
  list.sort((a, b) => (order === 'level' ? b.strength - a.strength : 0) || rnd.get(a.id)! - rnd.get(b.id)!);
  const cup: Cup = { ...cupOf(t), games: null, groups: null, third: third === false ? 0 : 1 };
  const no = cantStart(cup, list);
  if (no) return fail(c, 400, no);
  if (t.type === 'americano' || t.type === 'mixed') {
    if (!gamesOptions(t.type, list.length).includes(games!)) return fail(c, 400, 'Pick how many games each.');
    cup.games = games!;
  }
  if (t.type === 'groups') {
    if (!groupOptions(list.length).includes(groups!)) return fail(c, 400, 'Pick how many groups.');
    cup.groups = groups!;
  }
  await c.env.DB.batch([
    q(c.env, `UPDATE tournaments SET started_at = ?, status = 'closed', games = ?, groups = ?, third = ? WHERE id = ?`, now(), cup.games, cup.groups, cup.third, tid),
    q(c.env, 'UPDATE tournament_entries SET seed = (SELECT j.key FROM json_each(?) j WHERE j.value = tournament_entries.id) WHERE tournament_id = ?', JSON.stringify(list.map((e) => e.id)), tid),
    ...drawStatements(c.env.DB, tid, plan(cup, list, []), []),
  ]);
  later(c, (async () => notify(c.env, await entrants(c.env, tid), `${t.name}: the draw is ready`, `See who you play in ${t.name}.`, '/#/events'))());
  return c.json({ ok: true });
});

app.delete('/admin/tournaments/:id/start', async (c) => {
  const t = await q(c.env, `SELECT id FROM tournaments WHERE id = ? AND status = 'closed' AND started_at IS NOT NULL`, Number(c.req.param('id'))).first<Row>();
  if (!t) return fail(c, 400, "This tournament hasn't started.");
  await c.env.DB.batch([
    q(c.env, 'DELETE FROM tournament_matches WHERE tournament_id = ?', t.id),
    q(c.env, 'UPDATE tournament_entries SET seed = NULL WHERE tournament_id = ?', t.id),
    q(c.env, 'UPDATE tournaments SET started_at = NULL WHERE id = ?', t.id),
  ]);
  return c.json({ ok: true });
});

// Only for "your own format": every other type makes its own matches.
app.post('/admin/tournaments/:id/matches', async (c) => {
  const tid = Number(c.req.param('id'));
  const { label, a, b } = await c.req.json<Row>();
  const name = String(label ?? '').trim();
  if (name.length > 30 || a === b) return fail(c, 400, 'Pick two different sides.');
  const r = await q(c.env,
    `INSERT INTO tournament_matches (tournament_id, key, pos, label, a1, b1)
     SELECT ?1, 'c' || n, n, ?2, ?3, ?4 FROM (SELECT COALESCE(MAX(pos), 0) + 1 AS n FROM tournament_matches WHERE tournament_id = ?1)
     WHERE (SELECT COUNT(*) FROM tournament_entries WHERE tournament_id = ?1 AND id IN (?3, ?4)) = 2
       AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?1 AND type = 'custom' AND status IN ('open', 'closed'))`,
    tid, name, Number(a), Number(b)).run();
  if (!r.meta.changes) return fail(c, 400, 'Pick two entries from this tournament.');
  return c.json({ ok: true });
});

// Save a score, a walkover, or clear it. The next matches follow from it.
app.put('/admin/matches/:id', async (c) => {
  const { sets, walkover, force } = await c.req.json<{ sets?: [number, number][]; walkover?: 'a' | 'b'; force?: boolean }>();
  const m = await q(c.env, 'SELECT tournament_id, key FROM tournament_matches WHERE id = ?', Number(c.req.param('id'))).first<Row>();
  const t = m && await q(c.env, `SELECT * FROM tournaments WHERE id = ? AND status IN ('open', 'closed')`, m.tournament_id).first<Row>();
  if (!m || !t) return fail(c, 400, 'This tournament is finished. Undo that first to change a score.');
  const cup = cupOf(t), have = await cupMatches(c.env, t.id), players = await cupEntrants(c.env, t.id);
  const old = have.find((x) => x.key === m.key)!;
  if (!old.a1 || !old.b1) return fail(c, 400, "It isn't known yet who plays this match.");
  let score = '', winner: Match['winner'] = null;
  if (walkover === 'a' || walkover === 'b') winner = walkover;
  else if (sets) {
    if (!Array.isArray(sets) || !sets.length || sets.length > 3) return fail(c, 400, 'Enter the score.');
    const read = readScore(cup.scoring, sets, drawAllowed(cup.type, m.key));
    if (typeof read === 'string') return fail(c, 400, read);
    ({ score, winner } = read);
  }
  const next = have.map((x) => (x.key === m.key ? { ...x, score, winner } : x));
  const want = plan(cup, players, next);
  const lost = next.filter((x) => x.winner && !want.some((w) => w.key === x.key && sameSides(w, x))).length;
  if (lost && !force) return fail(c, 409, `This changes who plays next. ${lost} later score${lost > 1 ? 's' : ''} will be cleared.`);
  await c.env.DB.batch(drawStatements(c.env.DB, t.id, want, have));
  return c.json({ ok: true });
});

app.delete('/admin/matches/:id', async (c) => {
  await q(c.env, `DELETE FROM tournament_matches WHERE id = ? AND tournament_id IN (SELECT id FROM tournaments WHERE type = 'custom' AND status != 'finished')`, Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

app.put('/admin/entries/:id', async (c) => {
  const { paid, place, points, sex } = await c.req.json<{ paid?: boolean; place?: number | null; points?: number; sex?: string }>();
  if (sex !== undefined && sex !== 'm' && sex !== 'w') return fail(c, 400, 'Choose man or woman.');
  if (place != null && (!Number.isInteger(place) || place < 1 || place > 64)) return fail(c, 400, 'Bad place.');
  if (points !== undefined && (!Number.isInteger(points) || points < 0 || points > 10_000)) return fail(c, 400, 'Bad points.');
  await q(c.env,
    `UPDATE tournament_entries SET paid = COALESCE(?, paid), place = CASE WHEN ? THEN ? ELSE place END, points = COALESCE(?, points), sex = COALESCE(?, sex) WHERE id = ?`,
    paid === undefined ? null : paid ? 1 : 0, place !== undefined ? 1 : 0, place ?? null, points ?? null, sex ?? null, Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

app.delete('/admin/entries/:id', async (c) => {
  const on = await q(c.env, `SELECT 1 FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND t.started_at IS NOT NULL`, Number(c.req.param('id'))).first();
  if (on) return fail(c, 400, 'The tournament has started. Give their opponents a walkover, or undo the start.');
  await removeEntry(c.env, Number(c.req.param('id')));
  return c.json({ ok: true });
});

// Error reports from phones come through here, so ad blockers that block sentry.io don't drop them.
// Only ever forwarded to our own Sentry project.
app.post('/st', async (c) => {
  const dsn = c.env.SENTRY_DSN && new URL(c.env.SENTRY_DSN);
  const body = await c.req.text();
  if (!dsn || body.length > 500_000) return c.body(null, 204);
  let head: { dsn?: string } = {};
  try { head = JSON.parse(body.slice(0, body.indexOf('\n'))); } catch { /* not a report */ }
  if (head.dsn !== c.env.SENTRY_DSN) return c.body(null, 204);
  await fetch(`https://${dsn.host}/api${dsn.pathname}/envelope/`, { method: 'POST', body, headers: { 'content-type': 'application/x-sentry-envelope' } });
  return c.body(null, 204);
});

app.onError((err, c) => {
  console.error(err);
  Sentry.captureException(err);
  return c.json({ error: 'Something went wrong. Try again.' }, 500);
});

// ---------- every 5 minutes ----------

async function tick(env: Env) {
  if (loginOpen(env) && await q(env, 'SELECT 1 FROM users WHERE email LIKE ?', `%${DEMO_EMAIL}`).first()) await removeDemo(env.DB);
  const t = now();
  // 1. Release unpaid holds.
  const { results: expired } = await q(env, `UPDATE bookings SET status = 'expired' WHERE status = 'held' AND held_until <= ? RETURNING *`, t).all<Row>();
  for (const b of expired) await releaseHold(env, b);

  // 2. Close open spots 30 min before and tell the host what they can do.
  const { results: closed } = await q(env,
    `UPDATE open_spots SET status = 'closed' WHERE status = 'open'
     AND booking_id IN (SELECT id FROM bookings WHERE start_at - ? <= ?) RETURNING booking_id`, SPOT_CLOSE_MINUTES * MIN, t).all<Row>();
  for (const id of new Set(closed.map((r) => r.booking_id as number))) {
    const b = await loadBooking(env, id);
    if (!b || b.status !== 'confirmed' || b.start_at <= t) continue;
    await notify(env, [b.players[0].email], `Nobody took the open spot for ${clock(b.start_min)}`,
      `Your game at ${when(b)} has ${b.plays} of ${MAX_PLAYERS} players. You can play with ${b.plays}, reschedule it to another time in the app, or cancel.`, `/#/b/${b.id}`);
  }

  // 3. Reminders 2 hours before.
  const { results: soon } = await q(env,
    `UPDATE bookings SET reminder_sent = 1 WHERE status = 'confirmed' AND kind = 'game' AND reminder_sent = 0 AND start_at > ? AND start_at <= ? RETURNING id`,
    t, t + REMINDER_MINUTES * MIN).all<Row>();
  for (const r of soon) {
    const b = (await loadBooking(env, r.id))!;
    for (const p of b.players.filter((x: Row) => x.email && x.status === 'in')) {
      await notify(env, [p.email], `Padel today at ${clock(b.start_min)}`,
        `Reminder: O2 Padel, Oxygen Sports Zone, ${when(b)}. Your share of the court: ${taka(p.due)}, paid at the centre. Can't make it? Tap "Can't make it" so others can take your spot.`, `/#/b/${b.id}`);
    }
  }

  // 4. Tell the Court Manager to call the host. This runs every 5 minutes, so it arrives 30-35 minutes before.
  const { results: calls } = await q(env,
    `UPDATE bookings SET call_sent = 1 WHERE status = 'confirmed' AND kind = 'game' AND call_sent = 0 AND coming = 0 AND start_at > ? AND start_at <= ? RETURNING id`,
    t, t + (CALL_MINUTES + 5) * MIN).all<Row>();
  for (const r of calls) {
    const b = (await loadBooking(env, r.id))!, host = b.players[0];
    await notify(env, await managers(env), `Call ${host.name}: ${clock(b.start_min)} game`, `Are they coming at ${clock(b.start_min)}? Their number is ${host.phone}. If not, cancel the slot in the app.`, '/#/');
  }
}

// Log lines can hold email addresses, so they never go to Sentry; reports carry no names, emails, cookies or IPs.
export default Sentry.withSentry((env: Env) => ({ dsn: env.SENTRY_DSN || undefined, dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false }, beforeBreadcrumb: (b) => (b.category === 'console' ? null : b) }), {
  fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url);
    // One address only, so logins and the installed app never split between two sites.
    if (url.hostname.startsWith('www.')) { url.hostname = url.hostname.slice(4); return Response.redirect(url.href, 301); }
    return url.pathname.startsWith('/api/') || url.pathname === '/api' ? app.fetch(req, env, ctx) : env.ASSETS.fetch(req);
  },
  scheduled: (_e: ScheduledController, env: Env, ctx: ExecutionContext) => ctx.waitUntil(tick(env)),
} satisfies ExportedHandler<Env>);
