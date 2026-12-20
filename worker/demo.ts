// Demo players, games, promo codes and tournaments, so the club can try everything before launch.
// Added and removed from a staff profile; removed automatically once real player login opens.
import { OPEN_MINUTES, addDays, courtPrice, startAt, todayPlayDate } from '../src/shared/rules.ts';

type Row = Record<string, any>;
export const DEMO_EMAIL = '@demo.invalid'; // an address that can never exist, so nothing is ever emailed
const DEMO_USERS = `SELECT id FROM users WHERE email LIKE '%${DEMO_EMAIL}'`;
const DEMO_GAMES = 'SELECT id FROM bookings WHERE demo = 1';
const DEMO_CUPS = 'SELECT id FROM tournaments WHERE demo = 1';

// name, level, late drop-outs
const PEOPLE: [string, number, number][] = [
  ['Rafi Ahmed', 2, 0], ['Nadia Karim', 2, 0], ['Tanvir Hasan', 3, 0], ['Sadia Islam', 1, 0], ['Imran Chowdhury', 3, 2],
  ['Farah Rahman', 2, 0], ['Zayan Khan', 4, 0], ['Maliha Noor', 1, 1], ['Arif Hossain', 4, 0], ['Samira Das', 3, 0],
];
export const demoEmail = (name: string) => name.split(' ')[0].toLowerCase() + DEMO_EMAIL;

export async function removeDemo(db: D1Database) {
  const entries = `SELECT id FROM tournament_entries WHERE tournament_id IN (${DEMO_CUPS}) OR user_id IN (${DEMO_USERS}) OR partner_id IN (${DEMO_USERS})`;
  await db.batch([
    // Also games booked while logged in as a demo player, and blocks from a demo tournament that was edited.
    `UPDATE bookings SET demo = 1 WHERE host_id IN (${DEMO_USERS}) OR id IN (SELECT block_booking_id FROM tournament_days WHERE tournament_id IN (${DEMO_CUPS}))`,
    `DELETE FROM open_spots WHERE booking_id IN (${DEMO_GAMES})`,
    `UPDATE open_spots SET replaces_player_id = NULL WHERE replaces_player_id IN (SELECT id FROM booking_players WHERE booking_id IN (${DEMO_GAMES}))`,
    `DELETE FROM extras WHERE booking_id IN (${DEMO_GAMES})`,
    `DELETE FROM promo_uses WHERE booking_id IN (${DEMO_GAMES}) OR user_id IN (${DEMO_USERS}) OR code IN (SELECT code FROM promo_codes WHERE demo = 1)`,
    `DELETE FROM booking_players WHERE booking_id IN (${DEMO_GAMES})`,
    // A demo player inside someone's real game stays as a guest, so that bill doesn't change.
    `UPDATE booking_players SET guest_name = (SELECT name FROM users WHERE id = user_id), user_id = NULL WHERE user_id IN (${DEMO_USERS})`,
    `DELETE FROM tournament_matches WHERE a_entry IN (${entries}) OR b_entry IN (${entries})`,
    `DELETE FROM tournament_entries WHERE id IN (${entries})`,
    `DELETE FROM tournament_days WHERE tournament_id IN (${DEMO_CUPS})`,
    'DELETE FROM tournaments WHERE demo = 1',
    'DELETE FROM bookings WHERE demo = 1',
    'DELETE FROM promo_codes WHERE demo = 1',
    ...['waitlist', 'push_subscriptions', 'sessions', 'photos'].map((t) => `DELETE FROM ${t} WHERE user_id IN (${DEMO_USERS})`),
    `DELETE FROM users WHERE email LIKE '%${DEMO_EMAIL}'`,
  ].map((sql) => db.prepare(sql)));
}

/** One statement per table, however many rows: Cloudflare limits queries per request. */
function insert(db: D1Database, table: string, rows: Row[], returning = 'rowid') {
  const cols = Object.keys(rows[0]);
  return db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map((c) => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?) RETURNING ${returning}`)
    .bind(JSON.stringify(rows)).all<Row>();
}

type Game = {
  day: number; start: number; dur: number; host: number; others: number[]; guest?: string;
  racket?: number; balls?: number; spots?: number; coming?: boolean; state?: 'paid' | 'unpaid' | 'open';
};

/** Fresh demo data around the current time: a game being played, one to call about, bills to collect, a month of history. */
export async function addDemo(db: D1Database, staffId: number) {
  await removeDemo(db);
  const t = Date.now(), today = todayPlayDate(t);
  const prices = Object.fromEntries((await db.prepare('SELECT key, value FROM settings').all<Row>()).results.map((r) => [r.key, Number(r.value)]));

  const users = (await insert(db, 'users', PEOPLE.map(([name, level, late_drops], i) => ({
    email: demoEmail(name), name, level, late_drops, phone: `010000000${String(i).padStart(2, '0')}`, created_at: t, // 010 numbers belong to nobody
  })), 'id, email')).results;
  const uid = PEOPLE.map(([name]) => users.find((u) => u.email === demoEmail(name))!.id as number);

  const games: Game[] = [
    { day: -1, start: 420, dur: 90, host: 2, others: [0, 5, 9], racket: 2, state: 'unpaid' },
    { day: -1, start: 540, dur: 120, host: 6, others: [8, 4], state: 'open' },
    { day: 1, start: 360, dur: 90, host: 1, others: [5], spots: 2 },
    { day: 1, start: 480, dur: 120, host: 8, others: [6, 2, 9] },
    { day: 2, start: 480, dur: 60, host: 1, others: [3, 7], guest: 'Tahmid' },
    { day: 4, start: 300, dur: 90, host: 9, others: [4], spots: 1 },
    ...[2, 3, 5, 6, 8, 9, 12, 14, 17, 20, 24, 28].map((ago, i): Game => ({
      day: -ago, start: [420, 480, 360, 420, 540, 420][i % 6], dur: [90, 60, 120, 90][i % 4],
      host: i % 10, others: [(i + 3) % 10, (i + 5) % 10, (i + 7) % 10].slice(0, 1 + (i % 3)), racket: i % 3, balls: i % 2 ? 1 : 0, state: 'paid',
    })),
  ];
  // Today moves with the clock. Outside opening hours there is simply an evening game.
  const nowMin = Math.floor((t - startAt(today, 0)) / 60_000 / 30) * 30;
  if (nowMin >= 60 && nowMin + 30 <= OPEN_MINUTES) games.push({ day: 0, start: nowMin - 60, dur: 90, host: 4, others: [2, 3], state: 'open', coming: true });
  const next = nowMin < 0 ? 420 : nowMin + 30;
  if (next + 60 <= OPEN_MINUTES) games.push({ day: 0, start: next, dur: 60, host: 0, others: [5, 7] });
  if (next + 150 <= OPEN_MINUTES) games.push({ day: 0, start: next + 60, dur: 90, host: 3, others: [8], coming: true });

  // Tournaments and a maintenance block use the court too. Anything that would land on a real booking is left out.
  const cups = [
    { name: 'Demo Cup', days: [6, 7], start: 300, dur: 120 },
    { name: 'Demo Winter Open', days: [-10], start: 240, dur: 120 },
  ];
  const wanted = [
    ...games.map((g) => ({ g, day: g.day, start: g.start, dur: g.dur, label: null as string | null })),
    ...cups.flatMap((c) => c.days.map((day) => ({ g: null, day, start: c.start, dur: c.dur, label: `Tournament: ${c.name}` }))),
    { g: null, day: 3, start: 0, dur: 120, label: 'Demo: court cleaning' },
  ];
  const taken = (await db.prepare(`SELECT play_date, start_min, duration_min FROM bookings WHERE status IN ('confirmed', 'held') AND play_date BETWEEN ? AND ?`)
    .bind(addDays(today, -30), addDays(today, 10)).all<Row>()).results;
  const rows = wanted.flatMap((w) => {
    const date = addDays(today, w.day);
    if (taken.some((x) => x.play_date === date && x.start_min < w.start + w.dur && w.start < x.start_min + x.duration_min)) return [];
    taken.push({ play_date: date, start_min: w.start, duration_min: w.dur });
    const start_at = startAt(date, w.start), end_at = start_at + w.dur * 60_000;
    return [{ w, date, row: {
      host_id: w.g ? uid[w.g.host] : staffId, play_date: date, start_min: w.start, duration_min: w.dur, start_at, end_at, status: 'confirmed',
      court_price: w.g ? courtPrice(w.dur, prices.hourly_rate || 3000) : 0, deposit: 0, created_at: t, kind: w.g ? 'game' : 'block', label: w.label,
      coming: w.g?.coming ? 1 : 0, reminder_sent: w.day <= 0 ? 1 : 0, finished_at: w.g?.state === 'paid' || w.g?.state === 'unpaid' ? end_at : null, demo: 1,
    } }];
  });
  const made = (await insert(db, 'bookings', rows.map((r) => r.row), 'id, play_date, start_min')).results;
  const idOf = (date: string, start: number) => made.find((m) => m.play_date === date && m.start_min === start)?.id as number | undefined;

  const players: Row[] = [], extras: Row[] = [], spots: Row[] = [];
  for (const { w, date } of rows) {
    const g = w.g, booking_id = idOf(date, w.start);
    if (!g) continue;
    const paid = (i: number) => (g.state === 'paid' || (g.state === 'unpaid' && i === 0) ? 1 : 0);
    [g.host, ...g.others].forEach((p, i) => players.push({ booking_id, user_id: uid[p], guest_name: null, level: PEOPLE[p][1], is_host: i === 0 ? 1 : 0, paid: paid(i) }));
    if (g.guest) players.push({ booking_id, user_id: null, guest_name: g.guest, level: 1, is_host: 0, paid: 0 });
    if (g.racket) extras.push({ booking_id, label: `Racket ×${g.racket}`, amount: g.racket * (prices.racket_price || 250), payer_ids: '[]' });
    if (g.balls) extras.push({ booking_id, label: `Ball ×${g.balls}`, amount: g.balls * (prices.ball_price || 200), payer_ids: '[]' });
    for (let i = 0; i < (g.spots ?? 0); i++) spots.push({ booking_id, min_level: 1, created_at: t });
  }
  if (players.length) await insert(db, 'booking_players', players);
  if (extras.length) await insert(db, 'extras', extras);
  if (spots.length) await insert(db, 'open_spots', spots);

  await db.prepare(`INSERT OR IGNORE INTO promo_codes (code, kind, value, max_uses, per_player, created_at, demo) VALUES ('DEMO10', 'percent', 10, NULL, 5, ?, 1), ('DEMO500', 'fixed', 500, 20, 1, ?, 1)`).bind(t, t).run();
  await insert(db, 'waitlist', [{ user_id: uid[5], play_date: addDays(today, 1), start_min: 480, duration_min: 90, created_at: t }]);

  const cupIds = (await insert(db, 'tournaments', cups.map((c, i) => ({
    name: c.name, play_date: addDays(today, c.days[0]), start_min: c.start, duration_min: c.dur, format: 'pairs', min_level: 1, max_level: 4,
    entry_fee: 1000, max_entries: 8, details: i ? 'Finished: see the results and rankings.' : 'Groups on day one, finals on day two. Trophy for the winners.', status: i ? 'finished' : 'open', created_at: t, demo: 1,
  })), 'id, name')).results;
  const cupId = (i: number) => cupIds.find((c) => c.name === cups[i].name)!.id as number;
  const days = cups.flatMap((c, i) => c.days.flatMap((d) => {
    const block = idOf(addDays(today, d), c.start);
    return block ? [{ tournament_id: cupId(i), play_date: addDays(today, d), block_booking_id: block }] : [];
  }));
  if (days.length) await insert(db, 'tournament_days', days);
  const pair = (cup: number, a: number, b: number, place: number | null, points: number) =>
    ({ tournament_id: cupId(cup), user_id: uid[a], partner_id: uid[b], paid: cup || a === 2 ? 1 : 0, place, points, created_at: t });
  const entries = (await insert(db, 'tournament_entries', [
    pair(0, 2, 9, null, 0), pair(0, 6, 8, null, 0), pair(0, 1, 5, null, 0),
    pair(1, 8, 6, 1, 100), pair(1, 2, 4, 2, 60), pair(1, 1, 5, 3, 40), pair(1, 3, 7, 4, 20),
  ], 'id, tournament_id, user_id')).results;
  const entry = (cup: number, a: number) => entries.find((e) => e.tournament_id === cupId(cup) && e.user_id === uid[a])!.id as number;
  const match = (cup: number, round: string, a: number, b: number, score = '', won = false) =>
    ({ tournament_id: cupId(cup), round, a_entry: entry(cup, a), b_entry: entry(cup, b), score, winner: won ? entry(cup, a) : null });
  await insert(db, 'tournament_matches', [
    match(0, 'Group stage', 2, 6), match(0, 'Group stage', 6, 1),
    match(1, 'Semi-final', 8, 1, '6-3, 6-2', true), match(1, 'Semi-final', 2, 3, '6-4, 7-5', true),
    match(1, 'Third place', 1, 3, '6-2, 6-4', true), match(1, 'Final', 8, 2, '6-4, 3-6, 7-5', true),
  ]);
}
