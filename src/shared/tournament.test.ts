import test from 'node:test';
import assert from 'node:assert/strict';
import { allPlayed, canFinish, cantStart, gamesOptions, plan, readScore, sameSides, sideIds, standings, type Cup, type CupType, type Entrant, type Match, type Winner } from './tournament.ts';

const cup = (type: CupType, x: Partial<Cup> = {}): Cup => ({ type, scoring: ['knockout', 'roundrobin', 'groups'].includes(type) ? '1set' : 'p24', games: null, groups: null, third: 1, ...x });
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
    const next = ms.map((x, j) => (j === at ? { ...x, winner: w, score: c.scoring[0] === 'p' ? (w === 'a' ? '15-9' : '9-15') : w === 'a' ? '6-3' : '3-6' } : x));
    ms = plan(c, ps, next);
    for (const x of next.filter((y) => y.winner)) assert.ok(ms.some((y) => y.key === x.key && sameSides(x, y) && y.winner === x.winner), `${c.type}: played matches never change`);
  }
  return ms;
}

test('scores: who won, and what is not a score', () => {
  assert.deepEqual(readScore('1set', [[6, 4]], false), { score: '6-4', winner: 'a' });
  assert.deepEqual(readScore('3sets', [[6, 4], [3, 6], [7, 5]], false), { score: '6-4 3-6 7-5', winner: 'a' });
  assert.deepEqual(readScore('p24', [[12, 12]], true), { score: '12-12', winner: 'd' });
  for (const bad of [
    readScore('1set', [[6, 5]], false), readScore('1set', [[6, 4], [6, 4]], false), readScore('3sets', [[6, 4]], false), readScore('3sets', [[6, 4], [6, 4], [6, 4]], false),
    readScore('3sets', [[6, 4], [4, 6]], false), readScore('p24', [[12, 12]], false), readScore('p24', [[20, 5]], true), readScore('p24', [[-1, 25]], true), readScore('1set', [], false),
  ]) assert.equal(typeof bad, 'string');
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
  const ms = play(cup('americano'), people(8));
  assert.equal(ms.length, 14);
  assert.equal(standings(cup('americano'), people(8), ms).reduce((s, r) => s + r.pts, 0), 14 * 24 * 2);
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

test('mexicano: the table pairs 1st with 4th, and rests go round', () => {
  const ms = play(cup('mexicano'), people(6), 6);
  const rested = [1, 2, 3].flatMap((r) => people(6).map((p) => p.id).filter((id) => !ms.filter((m) => m.round === r).some((m) => all(m).includes(id))));
  assert.deepEqual(rested.sort(), [1, 2, 3, 4, 5, 6]); // 6 players, 2 rest each round: everyone once in 3 rounds
  const eight = play(cup('mexicano'), people(8), 2), t = standings(cup('mexicano'), people(8), eight).map((r) => r.id);
  const r2 = eight.find((m) => m.key === 'r2-0')!;
  assert.deepEqual([sideIds(r2, 'a'), sideIds(r2, 'b')], [[t[0], t[3]], [t[1], t[2]]]);
});

test('king of the court: winner stays, loser queues', () => {
  const ms = play(cup('king'), people(4), 4, () => 'b');
  assert.deepEqual(ms.map((m) => [m.a1, m.b1]), [[1, 2], [2, 3], [3, 4], [4, 1], [1, 2]]);
  assert.equal(typeof readScore('p24', [[12, 12]], false), 'string');
});

test('king & queen: winners stay and split, one of each on every side', () => {
  const ps = people(6, true), ms = play(cup('kingqueen'), ps, 12, (m) => (m.round % 2 ? 'a' : 'b'));
  const sex = (id: number) => ps.find((p) => p.id === id)!.sex;
  ms.forEach((m, i) => {
    assert.ok(sex(m.a1!) === 'm' && sex(m.a2!) === 'w' && sex(m.b1!) === 'm' && sex(m.b2!) === 'w');
    if (!i) return;
    const won = sideIds(ms[i - 1], ms[i - 1].winner as 'a');
    assert.equal(m.a1, won[0]); assert.equal(m.b2, won[1]);
  });
  const s = standings(cup('kingqueen'), ps, ms);
  assert.equal(s.filter((r) => r.place === 1).length, 2);
});

test('beat the box: partner everyone, then best up and last down', () => {
  const ps = people(8), first = play(cup('box'), ps, 6);
  const box = (r: number, b: number) => new Set(first.filter((m) => m.round === r && m.grp === b).flatMap(all));
  assert.deepEqual([...box(1, 0)].sort(), [1, 2, 3, 4]);
  assert.deepEqual([...box(2, 0)].sort(), [1, 2, 3, 5]); // 4 was last, 5 was best below
  assert.deepEqual([...box(2, 1)].sort(), [4, 6, 7, 8]);
  assert.deepEqual(standings(cup('box'), ps, first).map((r) => r.place), [1, 2, 3, 4, 5, 6, 7, 8]);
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

test('round robin: everyone meets once; two level on wins go by their own match', () => {
  for (let n = 3; n <= 12; n++) {
    const ms = plan(cup('roundrobin'), people(n), []);
    assert.equal(new Set(ms.map((m) => all(m).sort((a, b) => a - b).join())).size, (n * (n - 1)) / 2);
  }
  // 1 beats 2 and 4; 2 beats 3 and 4; 3 beats 1 and 4 → three level. Then make it two: 3 loses to 4.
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

test('correcting an old score never redraws a round that has begun', () => {
  for (const type of ['mexicano', 'box'] as const) {
    const c = cup(type), ps = people(8), perRound = type === 'box' ? 6 : 2;
    const ms = play(c, ps, perRound + 1);
    const fixed = ms.map((m, i) => (i === 0 ? { ...m, score: '2-22', winner: 'b' as const } : m)), want = plan(c, ps, fixed);
    assert.ok(fixed.every((x) => want.some((w) => w.key === x.key && sameSides(w, x) && w.winner === x.winner)), type);
    // Not begun yet: the new table decides.
    const early = play(c, ps, perRound), again = plan(c, ps, early.map((m, i) => (i === 0 ? { ...m, score: '2-22', winner: 'b' as const } : m)));
    assert.ok(early.some((x) => x.round === 2 && !again.some((w) => w.key === x.key && sameSides(w, x))), type);
  }
});
