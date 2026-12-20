// How each tournament type runs on one court. Shared by the app and the API.
// `plan` says which matches should exist, given the results so far; the server compares that with what is stored.

export type CupType = 'americano' | 'mexicano' | 'mixed' | 'king' | 'kingqueen' | 'box' | 'knockout' | 'roundrobin' | 'groups' | 'custom';
export type Scoring = '1set' | '3sets' | 'p16' | 'p21' | 'p24' | 'p32';
export type Winner = 'a' | 'b' | 'd'; // d = draw
export type Cup = { type: CupType; scoring: Scoring; games: number | null; groups: number | null; third: number };
/** One entry: a pair, or a single player. Listed in draw order. */
export type Entrant = { id: number; sex?: string | null };
export type Match = {
  key: string; label: string; round: number; grp: number | null;
  a1: number | null; a2: number | null; b1: number | null; b2: number | null; score: string; winner: Winner | null;
};
export type Standing = { id: number; played: number; won: number; diff: number; pts: number; grp: number | null; place: number | null };

type Info = { name: string; about: string; solo: boolean | null; mixed?: boolean; pointsOnly?: boolean; min: number; max: number };
/** solo: true = players sign up alone, null = the Club Admin chooses pairs or singles. */
export const TYPES: Record<CupType, Info> = {
  americano: { name: 'Americano', about: 'Sign up alone. A new partner every match. Every point counts for you.', solo: true, pointsOnly: true, min: 4, max: 20 },
  mexicano: { name: 'Mexicano', about: 'Like Americano, but the table decides who plays whom, so matches stay close.', solo: true, pointsOnly: true, min: 4, max: 24 },
  mixed: { name: 'Mixed Americano', about: 'Each side is one man and one woman. A new partner every match.', solo: true, mixed: true, pointsOnly: true, min: 4, max: 20 },
  king: { name: 'King of the Court', about: 'Winners stay on. Losers go to the back of the queue.', solo: null, pointsOnly: true, min: 3, max: 16 },
  kingqueen: { name: 'King & Queen of the Court', about: 'Man and woman on each side. Winners stay on but split up. One king, one queen.', solo: true, mixed: true, pointsOnly: true, min: 4, max: 24 },
  box: { name: 'Beat the Box', about: 'Boxes of 4. Play with everyone in your box, then the best moves up and the last moves down.', solo: true, pointsOnly: true, min: 8, max: 24 },
  knockout: { name: 'Knockout', about: 'Lose and you are out. Winners go on until the final.', solo: null, min: 2, max: 64 },
  roundrobin: { name: 'Round Robin', about: 'Everyone plays everyone. Most wins takes it.', solo: null, min: 3, max: 12 },
  groups: { name: 'Groups + Knockout', about: 'Small groups first. The top 2 of each group go to the knockout.', solo: null, min: 6, max: 32 },
  custom: { name: 'Your own format', about: 'You add the matches yourself.', solo: null, min: 2, max: 64 },
};
export const SCORINGS: Record<Scoring, string> = { '1set': '1 set', '3sets': 'Best of 3 sets', p16: '16 points', p21: '21 points', p24: '24 points', p32: '32 points' };
/** Rough minutes one match takes, warm-up and change-over included. */
export const MATCH_MINUTES: Record<Scoring, number> = { '1set': 35, '3sets': 80, p16: 12, p21: 15, p24: 17, p32: 22 };
export const scoringsFor = (type: CupType) => (Object.keys(SCORINGS) as Scoring[]).filter((s) => !TYPES[type].pointsOnly || s[0] === 'p');
/** Points shared out in one match, or 0 when playing sets. */
export const pointsIn = (s: Scoring) => (s[0] === 'p' ? Number(s.slice(1)) : 0);
/** Somebody has to win when the loser leaves the court or the tournament. */
export const drawAllowed = (type: CupType, key: string) => !(type === 'king' || type === 'kingqueen' || type === 'knockout' || key[0] === 'k');

// ---------- scores ----------

export const parseScore = (s: string): [number, number][] => [...s.matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const setOk = (a: number, b: number) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6)); };

/** Checks a score and says who won, or returns what is wrong with it. */
export function readScore(scoring: Scoring, sets: [number, number][], canDraw: boolean): { score: string; winner: Winner } | string {
  if (!sets.every((s) => Array.isArray(s) && s.length === 2 && s.every((n) => Number.isInteger(n) && n >= 0))) return 'Fill in both sides.';
  const score = sets.map((s) => s.join('-')).join(' ');
  const total = pointsIn(scoring);
  if (total) {
    if (sets.length !== 1 || sets[0][0] + sets[0][1] !== total) return `The two sides must add up to ${total}.`;
    const [a, b] = sets[0];
    if (a === b && !canDraw) return 'This match needs a winner. Play one more point.';
    return { score, winner: a === b ? 'd' : a > b ? 'a' : 'b' };
  }
  const bad = sets.findIndex(([a, b]) => !setOk(a, b));
  if (bad >= 0) return `Set ${bad + 1} must end 6-0 to 6-4, 7-5 or 7-6.`;
  const a = sets.filter((s) => s[0] > s[1]).length, b = sets.length - a, need = scoring === '1set' ? 1 : 2;
  if (Math.max(a, b) !== need) return need === 1 ? 'Enter one set.' : 'One side must win 2 sets.';
  if (sets.length > 1 && sets.slice(0, -1).filter((s) => (a > b ? s[0] > s[1] : s[1] > s[0])).length === need) return 'The match was already won.';
  return { score, winner: a > b ? 'a' : 'b' };
}

// ---------- before the start ----------

/** How many games each player can get so that everybody plays the same number. */
export function gamesOptions(type: CupType, n: number): number[] {
  const most = type === 'mixed' ? n / 2 : n - 1;
  const ok = (g: number) => (type === 'mixed' ? ((n / 2) * g) % 2 === 0 : (n * g) % 4 === 0);
  return Array.from({ length: Math.max(0, Math.floor(most)) }, (_, i) => i + 1).filter((g) => ok(g) && (g > 1 || most < 2));
}
export const groupOptions = (n: number) => [2, 4, 8].filter((g) => n >= g * 3);

/** Why this tournament can't start yet, or null. */
export function cantStart(cup: Cup, players: Entrant[]): string | null {
  const t = TYPES[cup.type], n = players.length;
  if (n < t.min) return `${t.name} needs at least ${t.min}. You have ${n}.`;
  if (n > t.max) return `${t.name} works for up to ${t.max}. You have ${n}.`;
  if (t.mixed) {
    const m = players.filter((p) => p.sex === 'm').length, w = players.filter((p) => p.sex === 'w').length;
    if (m + w < n) return 'Choose man or woman for every player first.';
    if (Math.min(m, w) < 2) return `You need at least 2 men and 2 women. You have ${m} and ${w}.`;
    if (cup.type === 'mixed' && m !== w) return `You need as many men as women. You have ${m} men and ${w} women.`;
  }
  if (cup.type === 'box' && n % 4) return `Boxes have 4 players each, so you need 8, 12, 16, 20 or 24. You have ${n}.`;
  return null;
}

// ---------- making matches ----------

type Pair = [number, number];
type Maker = (key: string, label: string, round: number, grp: number | null, a: (number | null)[], b: (number | null)[]) => Match;
const done = (m: Match) => m.winner !== null;
export const sideIds = (m: Match, side: 'a' | 'b') => (side === 'a' ? [m.a1, m.a2] : [m.b1, m.b2]).filter((x): x is number => x !== null);
export const sameSides = (x: Match, y: Match) => x.a1 === y.a1 && x.a2 === y.a2 && x.b1 === y.b1 && x.b2 === y.b2;

/** Round-robin rounds by the circle method; the odd one out rests. */
function circle(ids: number[]): Pair[][] {
  const list: (number | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
  return Array.from({ length: list.length - 1 }, () => {
    const pairs = Array.from({ length: list.length / 2 }, (_, i) => [list[i], list[list.length - 1 - i]]).filter((p): p is Pair => p[0] !== null && p[1] !== null);
    list.splice(1, 0, list.pop()!);
    return pairs;
  });
}

/** Partner pairs in which nobody repeats a partner and everybody plays `games` times. */
function partners(ids: number[], games: number): Pair[] {
  if (ids.length % 2 === 0) return circle(ids).slice(0, games).flat();
  return Array.from({ length: games / 2 }, (_, d) => ids.map((id, i): Pair => [id, ids[(i + d + 1) % ids.length]])).flat();
}

/** Puts partner pairs against each other, spreading opponents as evenly as it can. */
function pairUp(pairs: Pair[]): [Pair, Pair][] {
  let best: [Pair, Pair][] = [], bestCost = Infinity, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < Math.max(8, 600 / pairs.length) || (bestCost === Infinity && t < 3000); t++) {
    const left = [...pairs], out: [Pair, Pair][] = [], met = new Map<string, number>(), last = new Map<number, number>();
    const k = (x: number, y: number) => (x < y ? `${x}:${y}` : `${y}:${x}`);
    let cost = 0;
    while (left.length) {
      const p = left.shift()!;
      let pick = -1, low = Infinity;
      left.forEach((o, i) => {
        if (o.includes(p[0]) || o.includes(p[1])) return;
        const again = p.reduce((s, x) => s + o.reduce((r, y) => r + (met.get(k(x, y)) ?? 0), 0), 0);
        const tired = [...p, ...o].filter((x) => last.get(x) === out.length - 1).length;
        const c = again * 4 + tired + i * 0.4 + (t ? rnd() * 4 : 0);
        if (c < low) { low = c; pick = i; }
      });
      if (pick < 0) { cost = Infinity; break; }
      const [o] = left.splice(pick, 1);
      for (const x of p) for (const y of o) { const n = met.get(k(x, y)) ?? 0; cost += n * 2; met.set(k(x, y), n + 1); }
      for (const x of [...p, ...o]) last.set(x, out.length);
      out.push([p, o]);
    }
    if (cost < bestCost) { bestCost = cost; best = out; }
  }
  return best;
}

/** 1 plays the last seed, 2 the one before, with 1 and 2 only meeting in the final. */
function seedSlots(size: number): number[] {
  let s = [1];
  while (s.length < size) { const sum = s.length * 2 + 1; s = s.flatMap((x) => [x, sum - x]); }
  return s;
}

/** Bracket from first-round slots: an id, null = not known yet, 'bye' = nobody. */
function bracket(slots: (number | null | 'bye')[], third: boolean, make: Maker): Match[] {
  const out: Match[] = [];
  let cur = slots, semis: Match[] = [];
  for (let r = 1; cur.length > 1; r++) {
    const size = cur.length, label = size === 2 ? 'Final' : size === 4 ? 'Semi-final' : size === 8 ? 'Quarter-final' : `Round of ${size}`;
    const next: (number | null | 'bye')[] = [], round: Match[] = [];
    for (let i = 0; i < size; i += 2) {
      const x = cur[i], y = cur[i + 1];
      if (x === 'bye' || y === 'bye') { next.push(x === 'bye' ? y : x); continue; }
      const m = make(`k${r}-${i / 2}`, label, 100 + r, null, [x], [y]);
      round.push(m);
      next.push(m.winner === 'a' ? x : m.winner === 'b' ? y : null);
    }
    if (size === 4) semis = round;
    if (size === 2 && third && semis.length === 2) {
      const loser = (m: Match) => (m.winner === 'a' ? m.b1 : m.winner === 'b' ? m.a1 : null);
      out.push(make('k3rd', 'Third place', 100 + r, null, [loser(semis[0])], [loser(semis[1])]));
    }
    out.push(...round);
    cur = next;
  }
  return out;
}

const groupsOf = (cup: Cup, players: Entrant[]) => {
  const g = cup.groups ?? 2, out: number[][] = Array.from({ length: g }, () => []);
  // Snake order keeps the groups equally strong: A B C D, D C B A, …
  players.forEach((p, i) => { const row = Math.floor(i / g), col = i % g; out[row % 2 ? g - 1 - col : col].push(p.id); });
  return out;
};
export const groupName = (i: number) => `Group ${'ABCDEFGH'[i]}`;

/** Every match that should exist now. Results are read from `have` where the same players are on court. */
export function plan(cup: Cup, players: Entrant[], have: Match[]): Match[] {
  const byKey = new Map(have.map((m) => [m.key, m]));
  const make: Maker = (key, label, round, grp, a, b) => {
    const m: Match = { key, label, round, grp, a1: a[0] ?? null, a2: a[1] ?? null, b1: b[0] ?? null, b2: b[1] ?? null, score: '', winner: null };
    const old = byKey.get(key);
    return old && sameSides(old, m) ? { ...m, score: old.score, winner: old.winner } : m;
  };
  const ids = players.map((p) => p.id), out: Match[] = [];
  const men = players.filter((p) => p.sex === 'm').map((p) => p.id), women = players.filter((p) => p.sex === 'w').map((p) => p.id);

  switch (cup.type) {
    case 'custom': return have;

    case 'americano': case 'mixed': {
      if (have.length) return have; // drawn once
      const games = cup.games ?? gamesOptions(cup.type, ids.length).at(-1)!;
      const pairs = cup.type === 'americano' ? partners(ids, games)
        : Array.from({ length: games }, (_, r) => men.map((m, i): Pair => [m, women[(i + r) % women.length]])).flat();
      return pairUp(pairs).map(([a, b], i) => make(`m${i}`, `Match ${i + 1}`, i + 1, null, a, b));
    }

    case 'roundrobin':
      return have.length ? have : circle(ids).flatMap((round, r) => round.map((p, i) => make(`m${r}-${i}`, `Round ${r + 1}`, r + 1, null, [p[0]], [p[1]])));

    case 'knockout': {
      const size = 2 ** Math.ceil(Math.log2(ids.length));
      return bracket(seedSlots(size).map((s) => ids[s - 1] ?? 'bye'), !!cup.third, make);
    }

    case 'groups': {
      const groups = groupsOf(cup, players);
      const rounds = groups.map(circle);
      for (let r = 0; r < Math.max(...rounds.map((x) => x.length)); r++) {
        rounds.forEach((g, gi) => g[r]?.forEach((p, i) => out.push(make(`g${gi}-${r}-${i}`, groupName(gi), r + 1, gi, [p[0]], [p[1]]))));
      }
      const top = out.every(done) ? groups.map((g, i) => table(cup, g.map((id) => ({ id })), out.filter((m) => m.grp === i))) : null;
      const at = (g: number, pos: number) => top?.[g][pos].id ?? null;
      // A1–B2, C1–D2 … in one half, B1–A2, D1–C2 … in the other: the same group can only meet again in the final.
      const half = (swap: boolean) => Array.from({ length: groups.length / 2 }, (_, i) => (swap ? [at(2 * i + 1, 0), at(2 * i, 1)] : [at(2 * i, 0), at(2 * i + 1, 1)])).flat();
      return [...out, ...bracket([...half(false), ...half(true)], !!cup.third, make)];
    }

    case 'mexicano': {
      const rests = new Map(ids.map((id) => [id, 0])), restN = ids.length % 4;
      for (let r = 1; r < 200; r++) {
        // A round that has begun stays as drawn, even if an older score is corrected.
        const begun = have.filter((m) => m.round === r);
        if (begun.some(done)) {
          ids.filter((id) => !begun.some((m) => [m.a1, m.a2, m.b1, m.b2].includes(id))).forEach((id) => rests.set(id, rests.get(id)! + 1));
          out.push(...begun);
          if (!begun.every(done)) break;
          continue;
        }
        const order = r === 1 ? ids : table(cup, players, out).map((s) => s.id);
        const resting = [...order].reverse().sort((a, b) => rests.get(a)! - rests.get(b)!).slice(0, restN);
        resting.forEach((id) => rests.set(id, rests.get(id)! + 1));
        const on = order.filter((id) => !resting.includes(id));
        const round = Array.from({ length: on.length / 4 }, (_, i) => {
          const [p1, p2, p3, p4] = on.slice(i * 4, i * 4 + 4);
          return make(`r${r}-${i}`, `Round ${r}`, r, null, [p1, p4], [p2, p3]);
        });
        out.push(...round);
        if (!round.every(done)) break;
      }
      return out;
    }

    case 'king': {
      const queue = [...ids];
      let king = queue.shift()!;
      for (let r = 1; r < 400; r++) {
        const next = queue.shift()!;
        const m = make(`r${r}`, `Match ${r}`, r, null, [king], [next]);
        out.push(m);
        if (!done(m)) break;
        queue.push(m.winner === 'a' ? next : king);
        if (m.winner === 'b') king = next;
      }
      return out;
    }

    case 'kingqueen': {
      const mq = [...men], wq = [...women];
      let a: Pair = [mq.shift()!, wq.shift()!], b: Pair = [mq.shift()!, wq.shift()!];
      for (let r = 1; r < 400; r++) {
        const m = make(`r${r}`, `Match ${r}`, r, null, a, b);
        out.push(m);
        if (!done(m)) break;
        const [win, lose] = m.winner === 'a' ? [a, b] : [b, a];
        mq.push(lose[0]); wq.push(lose[1]);
        a = [win[0], wq.shift()!]; b = [mq.shift()!, win[1]]; // the winners split up
      }
      return out;
    }

    case 'box': {
      let boxes = Array.from({ length: ids.length / 4 }, (_, i) => ids.slice(i * 4, i * 4 + 4));
      for (let r = 1; r < 100; r++) {
        // As in Mexicano: a round that has begun keeps its boxes.
        const begun = have.filter((m) => m.round === r);
        if (begun.some(done)) boxes = boxes.map((p, b) => { const m = begun.find((x) => x.key === `r${r}-0-${b}`); return m ? [m.a1!, m.a2!, m.b1!, m.b2!] : p; });
        const round = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]].flatMap(([w, x, y, z], i) =>
          boxes.map((p, b) => make(`r${r}-${i}-${b}`, `Round ${r} · Box ${b + 1}`, r, b, [p[w], p[x]], [p[y], p[z]])));
        out.push(...round);
        if (!round.every(done)) break;
        const s = boxes.map((p, b) => table(cup, p.map((id) => ({ id })), round.filter((m) => m.grp === b)).map((x) => x.id));
        boxes = s.map((p, b) => [b ? s[b - 1][3] : p[0], p[1], p[2], b < s.length - 1 ? s[b + 1][0] : p[3]]);
      }
      return out;
    }
  }
}

// ---------- tables and places ----------

/** Plain table over these matches: points for points formats, wins for everything else. */
function table(cup: Cup, players: Entrant[], matches: Match[]): Standing[] {
  const total = pointsIn(cup.scoring), byPoints = ['americano', 'mexicano', 'mixed', 'box'].includes(cup.type);
  const rows = new Map(players.map((p) => [p.id, { id: p.id, played: 0, won: 0, diff: 0, pts: 0, grp: null, place: null, sets: 0, run: 0, best: 0 }]));
  const played = matches.filter(done);
  for (const m of played) {
    const score = parseScore(m.score), games = score.reduce((s, [a, b]) => s + a - b, 0);
    const sets = total ? 0 : score.reduce((s, [a, b]) => s + Math.sign(a - b), 0);
    for (const side of ['a', 'b'] as const) for (const id of sideIds(m, side)) {
      const r = rows.get(id);
      if (!r) continue;
      const sign = side === 'a' ? 1 : -1, won = m.winner === side;
      r.played++; r.won += won ? 1 : 0; r.diff += sign * games; r.sets += sign * sets;
      r.run = won ? r.run + 1 : 0; r.best = Math.max(r.best, r.run);
      // A walkover has no score: the winner gets all the points.
      r.pts += byPoints ? (score.length ? score[0][side === 'a' ? 0 : 1] : won ? total : 0) : won ? 1 : m.winner === 'd' ? 0.5 : 0;
    }
  }
  if (cup.type === 'mexicano') { // resting a round is worth half the points, so nobody falls behind for it
    const rounds = new Set(matches.map((m) => m.round));
    for (const n of rounds) {
      const round = matches.filter((m) => m.round === n);
      if (!round.every(done)) continue;
      const on = new Set(round.flatMap((m) => [...sideIds(m, 'a'), ...sideIds(m, 'b')]));
      for (const r of rows.values()) if (!on.has(r.id)) r.pts += Math.floor(total / 2);
    }
  }
  const king = cup.type === 'king' || cup.type === 'kingqueen';
  const order = players.map((p) => p.id);
  const list = [...rows.values()].sort((x, y) => y.pts - x.pts || (king ? y.best - x.best : 0) || (byPoints ? y.won - x.won : y.sets - x.sets) || y.diff - x.diff || order.indexOf(x.id) - order.indexOf(y.id));
  // Exactly two level on wins: whoever won their match goes first.
  if (!byPoints && !king) for (let i = 0; i + 1 < list.length; i++) {
    const [x, y] = [list[i], list[i + 1]];
    if (list.filter((r) => r.pts === x.pts).length !== 2 || x.pts !== y.pts) continue;
    const met = played.find((m) => (m.a1 === x.id && m.b1 === y.id) || (m.a1 === y.id && m.b1 === x.id));
    if (met && sideIds(met, met.winner === 'a' ? 'a' : 'b')[0] === y.id && met.winner !== 'd') list.splice(i, 2, y, x);
  }
  return list.map(({ sets, run, best, ...r }, i) => ({ ...r, place: i + 1 }));
}

/** Standings for the whole tournament, best first. `place` is null while it can't be known. */
export function standings(cup: Cup, players: Entrant[], matches: Match[]): Standing[] {
  const all = table(cup, players, matches);
  const row = new Map(all.map((r) => [r.id, r]));

  if (cup.type === 'kingqueen') {
    const list = (sex: string, grp: number) => all.filter((r) => players.find((p) => p.id === r.id)?.sex === sex).map((r, i) => ({ ...r, grp, place: i + 1 }));
    return [...list('m', 0), ...list('w', 1)];
  }
  if (cup.type === 'box') {
    const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => b - a);
    const full = rounds.find((n) => matches.filter((m) => m.round === n).every(done)) ?? rounds[0];
    let place = 0;
    return [...new Set(matches.map((m) => m.grp!))].sort((a, b) => a - b).flatMap((b) => {
      const ms = matches.filter((m) => m.round === full && m.grp === b);
      const ids = new Set(ms.flatMap((m) => [...sideIds(m, 'a'), ...sideIds(m, 'b')]));
      return table(cup, players.filter((p) => ids.has(p.id)), ms).map((r) => ({ ...r, grp: b, place: ++place }));
    });
  }
  if (cup.type === 'knockout' || cup.type === 'groups') {
    const ko = matches.filter((m) => m.key[0] === 'k'), place = new Map<number, number>();
    for (const m of ko) {
      if (!done(m)) continue;
      const win = m.winner === 'a' ? m.a1! : m.b1!, lose = m.winner === 'a' ? m.b1! : m.a1!;
      const size = { Final: 2, 'Semi-final': 4, 'Quarter-final': 8 }[m.label] ?? Number(m.label.split(' ').at(-1));
      if (m.key === 'k3rd') { place.set(win, 3); place.set(lose, 4); }
      else { if (m.label === 'Final') place.set(win, 1); if (!place.has(lose)) place.set(lose, size / 2 + 1); }
    }
    const inKo = new Set(ko.flatMap((m) => [m.a1, m.b1]));
    const groupsDone = cup.type === 'groups' && matches.filter((m) => m.grp !== null).every(done);
    const groups = cup.type === 'groups' ? groupsOf(cup, players) : [];
    const grpRows = groups.flatMap((g, gi) => table(cup, g.map((id) => ({ id })), matches.filter((m) => m.grp === gi)).map((r) => ({ ...r, grp: gi })));
    if (groupsDone) {
      let n = groups.length * 2;
      grpRows.filter((r) => !inKo.has(r.id)).sort((x, y) => x.place! - y.place! || y.pts - x.pts || y.diff - x.diff).forEach((r) => place.set(r.id, ++n));
    }
    return (cup.type === 'groups' ? grpRows : [...row.values()]).map((r) => ({ ...r, place: place.get(r.id) ?? null }));
  }
  return all;
}

/** The table when it's over. Stopping mid-round: whoever was still waiting in Mexicano counts as rested, and Beat the Box goes by its last full round. */
export const finalTable = (cup: Cup, players: Entrant[], matches: Match[]) => standings(cup, players, cup.type === 'box' ? matches : matches.filter(done));

/** Ready to finish? Knockouts need their final; the rest can stop whenever the Club Admin wants. */
export function canFinish(cup: Cup, matches: Match[]): boolean {
  if (cup.type === 'knockout' || cup.type === 'groups') return matches.some((m) => m.label === 'Final' && done(m)) && matches.every(done);
  return matches.some(done);
}
/** True when there is nothing left to play. King of the Court, Mexicano and boxes go on until you stop them. */
export const allPlayed = (matches: Match[]) => matches.length > 0 && matches.every(done);

export const RANKING_POINTS = [100, 60, 40, 20, 10]; // 1st, 2nd, 3rd, 4th, everyone else
export const pointsForPlace = (place: number | null, scale: number[]) => (place ? scale[Math.min(place, scale.length) - 1] : 0);
