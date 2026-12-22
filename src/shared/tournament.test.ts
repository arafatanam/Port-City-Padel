import test from 'node:test';
import assert from 'node:assert/strict';
import { allPlayed, canFinish, cantStart, gamesOptions, needsTiebreak, parseScore, plan, readScore, readScoring, sameSides, sideIds, standings, tiebreakOf, type Cup, type CupType, type Entrant, type Match, type Winner } from './tournament.ts';

const cup = (type: CupType, x: Partial<Cup> = {}): Cup => ({ type, scoring: 's1g6', games: null, groups: null, third: 1, ...x });
const people = (n: number, mixed = false): Entrant[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, sex: mixed ? (i % 2 ? 'w' : 'm') : null }));
const all = (m: Match) => [...sideIds(m, 'a'), ...sideIds(m, 'b')];

/** Plays matches in order, like the app does: save a score, then plan again. Lower total id wins. */
function play(c: Cup, ps: Entrant[], most = 200, win?: (m: Match) => Winner): Match[] {
  let ms = plan(c, ps, []);
  for (let i = 0; i < most; i++) {
    const at = ms.findIndex((m) => !m.winner);
    if (at < 0) break;
    const m = ms[at], sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
    assert.ok(m.a1 && m.b1, `${c.type}: ${m.key} has both sides when its turn comes`);
    assert.equal(new Set(all(m)).size, all(m).length, `${c.type}: nobody is on court twice`);
    const w = win ? win(m) : sum(sideIds(m, 'a')) / sideIds(m, 'a').length <= sum(sideIds(m, 'b')) / sideIds(m, 'b').length ? 'a' : 'b';
    const next = ms.map((x, j) => (j === at ? { ...x, winner: w, score: readScoring(c.scoring)!.race ? (w === 'a' ? '15-9' : '9-15') : w === 'a' ? '6-3' : '3-6' } : x));
    ms = plan(c, ps, next);
    for (const x of next.filter((y) => y.winner)) assert.ok(ms.some((y) => y.key === x.key && sameSides(x, y) && y.winner === x.winner), `${c.type}: played matches never change`);
  }
  return ms;
}

test('scoring: sets of any length, or points', () => {
  assert.deepEqual(readScoring('s2g6'), { race: 0, sets: 2, games: 6 });
  assert.deepEqual(readScoring('p24'), { race: 24, sets: 0, games: 0 });
  for (const bad of ['1set', 's4g6', 's1g0', 'p2', '__proto__', '']) assert.equal(readScoring(bad), null);
});

test('scores: who won, and what is not a score', () => {
  assert.deepEqual(readScore('s1g6', [[6, 4]], false), { score: '6-4', winner: 'a' });
  assert.deepEqual(readScore('s1g4', [[3, 5]], false), { score: '3-5', winner: 'b' });
  assert.deepEqual(readScore('s3g6', [[6, 4], [3, 6], [7, 5]], false), { score: '6-4 3-6 7-5', winner: 'a' });
  assert.deepEqual(readScore('s2g6', [[6, 4], [6, 2]], true), { score: '6-4 6-2', winner: 'a' });
  assert.deepEqual(readScore('s2g6', [[6, 2], [4, 6]], true), { score: '6-2 4-6', winner: 'a' }, 'one set each: more games');
  assert.deepEqual(readScore('s2g6', [[6, 4], [4, 6]], true), { score: '6-4 4-6', winner: 'd' });
  assert.ok(needsTiebreak('s2g6', [[6, 4], [4, 6]], false) && !needsTiebreak('s2g6', [[6, 2], [4, 6]], false));
  assert.deepEqual(readScore('s2g6', [[6, 4], [4, 6], [10, 8]], false), { score: '6-4 4-6 [10-8]', winner: 'a' });
  assert.deepEqual(readScore('p24', [[12, 12]], true), { score: '12-12', winner: 'd' });
  assert.deepEqual([parseScore('6-4 4-6 [10-8]'), tiebreakOf('6-4 4-6 [10-8]')], [[[6, 4], [4, 6]], [10, 8]]);
  for (const bad of [
    readScore('s1g6', [[6, 6]], false), readScore('s1g6', [[8, 2]], false), readScore('s1g6', [[6, 4], [6, 4]], false), readScore('s3g6', [[6, 4]], false),
    readScore('s3g6', [[6, 4], [6, 4], [6, 4]], false), readScore('s2g6', [[6, 4]], true), readScore('s2g6', [[6, 4], [4, 6]], false),
    readScore('s2g6', [[6, 4], [4, 6], [8, 8]], false), readScore('s2g6', [[6, 4], [6, 4], [7, 5]], false),
    readScore('p24', [[12, 12]], false), readScore('p24', [[20, 5]], true), readScore('p24', [[-1, 25]], true), readScore('s1g6', [], false),
  ]) assert.equal(typeof bad, 'string');
});

test("the club's Americano: 6 players, 4 matches each, 5 points a win", () => {
  const c = cup('americano', { games: 4, table_mode: 'wins', win_pts: 5, draw_pts: 0, loss_pts: 0 });
  assert.equal(plan(c, people(6), []).length, 6);
  const ms = play(c, people(6), 99, (m) => (all(m).includes(1) ? (sideIds(m, 'a').includes(1) ? 'a' : 'b') : 'a'));
  const top = standings(c, people(6), ms)[0];
  assert.deepEqual([top.id, top.pts, top.won], [1, 20, 4]);
});

test('table by every point won', () => {
  const c = cup('americano', { scoring: 'p24', table_mode: 'score' }), ms = play(c, people(8));
  assert.equal(standings(c, people(8), ms).reduce((s, r) => s + r.pts, 0), ms.length * 24 * 2);
});

test('americano: new partner every match, equal games, any number of players', () => {
  for (let n = 4; n <= 20; n++) for (const games of gamesOptions('americano', n)) {
    const ms = plan(cup('americano', { games }), people(n), []);
    assert.equal(ms.length, (n * games) / 4, `${n} players, ${games} games`);
    const partners = new Set<string>(), count = new Map<number, number>();
    for (const m of ms) {
      assert.equal(new Set(all(m)).size, 4);
      for (const s of ['a', 'b'] as const) { const k = sideIds(m, s).sort().join(); assert.ok(!partners.has(k)); partners.add(k); }
      for (const p of all(m)) count.set(p, (count.get(p) ?? 0) + 1);
    }
    assert.ok([...count.values()].every((c) => c === games) && count.size === n);
  }
});

test('mixed: one man and one woman on each side', () => {
  for (let n = 4; n <= 20; n += 2) for (const games of gamesOptions('mixed', n)) {
    const ps = people(n, true), ms = plan(cup('mixed', { games }), ps, []), sex = (id: number) => ps.find((p) => p.id === id)!.sex;
    assert.equal(ms.length, ((n / 2) * games) / 2);
    for (const m of ms) assert.ok(new Set(all(m)).size === 4 && sex(m.a1!) === 'm' && sex(m.a2!) === 'w' && sex(m.b1!) === 'm' && sex(m.b2!) === 'w');
  }
  assert.match(cantStart(cup('mixed'), people(7, true))!, /as many men/);
  assert.match(cantStart(cup('mixed'), people(6))!, /man or woman/);
});

test('king of the court (and king & queen): winner stays, loser queues', () => {
  for (const type of ['king', 'kingqueen'] as const) {
    const ms = play(cup(type), people(4), 4, () => 'b');
    assert.deepEqual(ms.map((m) => [m.a1, m.b1]), [[1, 2], [2, 3], [3, 4], [4, 1], [1, 2]]);
  }
});

test('knockout: any number, favourites meet last, right places', () => {
  for (let n = 2; n <= 33; n++) {
    const ms = play(cup('knockout'), people(n)), s = standings(cup('knockout'), people(n), ms);
    assert.equal(ms.length, n - 1 + (n >= 4 ? 1 : 0), `${n} entries`);
    assert.ok(canFinish(cup('knockout'), ms));
    const at = (p: number) => s.filter((r) => r.place === p).map((r) => r.id);
    assert.deepEqual([at(1), at(2)], [[1], [2]]);
    if (n >= 4) assert.deepEqual([at(3), at(4)], [[3], [4]]);
    assert.ok(s.every((r) => r.place));
  }
});

test('round robin: everyone meets once; two level on points go by their own match', () => {
  for (let n = 3; n <= 12; n++) {
    const ms = plan(cup('roundrobin'), people(n), []);
    assert.equal(new Set(ms.map((m) => all(m).sort((a, b) => a - b).join())).size, (n * (n - 1)) / 2);
  }
  const beats = [[1, 2], [4, 1], [2, 3], [2, 4], [1, 3], [3, 4]];
  const ms = play(cup('roundrobin'), people(4), 99, (m) => (beats.some(([w, l]) => w === m.a1 && l === m.b1) ? 'a' : 'b'));
  assert.deepEqual(standings(cup('roundrobin'), people(4), ms).map((r) => r.id).slice(0, 2), [1, 2]);
});

test('groups: top 2 go through, group rivals only meet again in the final', () => {
  for (const [n, groups] of [[6, 2], [7, 2], [8, 2], [12, 4], [14, 4], [16, 4], [24, 8]]) {
    const c = cup('groups', { groups }), ms = play(c, people(n)), s = standings(c, people(n), ms);
    assert.ok(allPlayed(ms) && canFinish(c, ms));
    const grp = (id: number) => s.find((r) => r.id === id)!.grp;
    for (const m of ms.filter((x) => x.key.startsWith('k1-'))) assert.notEqual(grp(m.a1!), grp(m.b1!));
    assert.deepEqual([...s.map((r) => r.place!)].sort((a, b) => a - b).slice(0, 4), [1, 2, 3, 4]);
    assert.equal(s.find((r) => r.place === 1)!.id, 1);
  }
});

test('changing an early result is caught when later matches were played on it', () => {
  const c = cup('knockout'), ps = people(4), ms = play(c, ps);
  const changed = ms.map((m) => (m.key === 'k1-0' ? { ...m, winner: 'b' as const } : m)), wanted = plan(c, ps, changed);
  assert.ok(changed.some((x) => x.winner && !wanted.some((w) => w.key === x.key && sameSides(w, x))));
});
