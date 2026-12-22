// Demo players, games, promo codes and tournaments, so the club can try everything before launch.
// Added and removed from a staff profile; removed automatically once real player login opens.
import { plan, pointsForPlace, RANKING_POINTS, readScoring, sameSides, standings, type Cup, type Entrant, type Match } from '../src/shared/tournament.ts';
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
    // A real tournament that a demo player was in goes back to before the draw.
    `DELETE FROM tournament_matches WHERE tournament_id IN (SELECT tournament_id FROM tournament_entries WHERE id IN (${entries}))`,
    `UPDATE tournaments SET started_at = NULL WHERE status != 'finished' AND id IN (SELECT tournament_id FROM tournament_entries WHERE id IN (${entries}))`,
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

/** Writes a draw: only rows that changed, in one statement. */
export function drawStatements(db: D1Database, tid: number, want: Match[], have: Match[]) {
  const old = new Map(have.map((m) => [m.key, m]));
  const changed = want.map((m, pos) => ({ ...m, pos })).filter((m) => { const o = old.get(m.key); return !o || !sameSides(o, m) || o.score !== m.score || o.winner !== m.winner; });
  const cols = ['key', 'pos', 'label', 'round', 'grp', 'a1', 'a2', 'b1', 'b2', 'score', 'winner'];
  return [
    db.prepare('DELETE FROM tournament_matches WHERE tournament_id = ? AND key NOT IN (SELECT value FROM json_each(?))').bind(tid, JSON.stringify(want.map((m) => m.key))),
    db.prepare(`INSERT INTO tournament_matches (tournament_id, ${cols.join(', ')}) SELECT ?, ${cols.map((c) => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?) WHERE true
      ON CONFLICT (tournament_id, key) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}`).bind(tid, JSON.stringify(changed)),
  ];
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
  const cups: { name: string; days: number[]; start: number; dur: number; cup: Cup; pairs?: boolean; who: number; play: number; details: string }[] = [
    { name: 'Demo Americano', days: [1], start: 60, dur: 240, cup: { type: 'americano', scoring: 's1g6', games: 4, groups: null, third: 1, table_mode: 'wins', win_pts: 5, draw_pts: 0, loss_pts: 0 }, who: 6, play: 3, details: '6 players, 4 matches each, 5 points a win.' },
    { name: 'Demo Masters', days: [5, 6], start: 300, dur: 180, cup: { type: 'groups', scoring: 's1g6', games: null, groups: 2, third: 1, table_mode: 'wins', win_pts: 3, draw_pts: 1, loss_pts: 0 }, pairs: true, who: 8, play: 11, details: 'After the last group match, the knockout fills itself in.' },
    { name: 'Demo Cup', days: [7], start: 300, dur: 180, cup: { type: 'knockout', scoring: 's2g6', games: null, groups: null, third: 1 }, pairs: true, who: 6, play: 0, details: 'Ready to start: open it as Club Admin and tap Start.' },
    { name: 'Demo King & Queen', days: [8], start: 300, dur: 120, cup: { type: 'kingqueen', scoring: 's1g4', games: null, groups: null, third: 1 }, pairs: true, who: 6, play: 0, details: 'Ready to start. Each pair is a man and a woman.' },
    { name: 'Demo Mixed Americano', days: [9], start: 300, dur: 180, cup: { type: 'mixed', scoring: 'p24', games: null, groups: null, third: 1, table_mode: 'score' }, who: 8, play: 0, details: 'Ready to start: 4 men and 4 women.' },
    { name: 'Demo Winter Open', days: [-10], start: 240, dur: 180, cup: { type: 'knockout', scoring: 's3g6', games: null, groups: null, third: 1 }, pairs: true, who: 8, play: 99, details: 'Finished: see the results and rankings.' },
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

  const SEX = 'mwmwmwmwmw', live = (c: typeof cups[number]) => c.play > 0, over = (c: typeof cups[number]) => c.play === 99;
  const cupIds = (await insert(db, 'tournaments', cups.map((c) => ({
    name: c.name, play_date: addDays(today, c.days[0]), start_min: c.start, duration_min: c.dur, format: c.pairs ? 'pairs' : 'singles', min_level: 1, max_level: 4,
    entry_fee: 1000, max_entries: c.pairs ? 8 : 12, details: c.details, status: over(c) ? 'finished' : live(c) ? 'closed' : 'open', created_at: t, demo: 1,
    type: c.cup.type, scoring: c.cup.scoring, games: c.cup.games, groups: c.cup.groups, third: 1, started_at: live(c) ? t : null,
    table_mode: c.cup.table_mode ?? 'wins', win_pts: c.cup.win_pts ?? 3, draw_pts: c.cup.draw_pts ?? 1, loss_pts: c.cup.loss_pts ?? 0,
  })), 'id, name')).results;
  const cupId = (c: { name: string }) => cupIds.find((x) => x.name === c.name)!.id as number;
  const days = cups.flatMap((c) => c.days.flatMap((d) => {
    const block = idOf(addDays(today, d), c.start);
    return block ? [{ tournament_id: cupId(c), play_date: addDays(today, d), block_booking_id: block }] : [];
  }));
  if (days.length) await insert(db, 'tournament_days', days);
  const GUESTS = ['Tahmid', 'Rumana', 'Shafin', 'Lamia', 'Nabil', 'Orin', 'Fahim', 'Zara'];
  const made2 = (await insert(db, 'tournament_entries', cups.flatMap((c) => Array.from({ length: c.who }, (_, i) => ({
    tournament_id: cupId(c), user_id: uid[i], partner_id: null, partner_name: c.pairs ? GUESTS[i] : null, sex: c.cup.type === 'mixed' ? SEX[i] : null,
    paid: live(c) || i % 2 ? 1 : 0, seed: live(c) ? i : null, created_at: t,
  }))), 'id, tournament_id, user_id')).results;
  const draws: D1PreparedStatement[] = [];
  for (const c of cups.filter(live)) {
    const ps: Entrant[] = made2.filter((e) => e.tournament_id === cupId(c)).sort((a, b) => uid.indexOf(a.user_id) - uid.indexOf(b.user_id)).map((e) => ({ id: e.id, sex: null }));
    let ms = plan(c.cup, ps, []);
    for (let n = 0; n < c.play; n++) {
      const at = ms.findIndex((m) => !m.winner);
      if (at < 0) break;
      const a = n % 3 !== 1, x = readScoring(c.cup.scoring)!, [hi, lo] = x.race ? [x.race / 2 + 2 + (n % 3), x.race / 2 - 2 - (n % 3)] : [x.games, n % (x.games - 1)];
      const set = a ? `${hi}-${lo}` : `${lo}-${hi}`;
      ms = plan(c.cup, ps, ms.map((m, i) => (i === at ? { ...m, winner: a ? 'a' : 'b', score: x.sets > 1 ? `${set} ${set}` : set } : m)));
    }
    draws.push(...drawStatements(db, cupId(c), ms, []));
    if (over(c)) for (const x of standings(c.cup, ps, ms)) draws.push(db.prepare('UPDATE tournament_entries SET place = ?, points = ? WHERE id = ?').bind(x.place, pointsForPlace(x.place, RANKING_POINTS), x.id));
  }
  await db.batch(draws);
}
