// How each tournament type runs on one court. Shared by the app and the API.
// `plan` says which matches should exist, given the results so far; the server compares that with what is stored.

export type CupType = 'americano' | 'mixed' | 'king' | 'kingqueen' | 'knockout' | 'roundrobin' | 'groups' | 'custom';
/** 'p24' = 24 points shared in a match; 's2g6' = 2 sets of 6 games; 's3g6' = best of 3 sets of 6. */
export type Scoring = string;
export type Winner = 'a' | 'b' | 'd'; // d = draw
/** Table points are chosen by the Club Admin: per result (win, draw, loss), or every point or game won ('score'). */
export type Cup = {
  type: CupType; scoring: Scoring; games: number | null; groups: number | null; third: number;
  table_mode?: 'wins' | 'score'; win_pts?: number; draw_pts?: number; loss_pts?: number;
};
/** One entry: a pair, or a single player. Listed in draw order. */
export type Entrant = { id: number; sex?: string | null };
export type Match = {
  key: string; label: string; round: number; grp: number | null;
  a1: number | null; a2: number | null; b1: number | null; b2: number | null; score: string; winner: Winner | null;
};
export type Standing = { id: number; played: number; won: number; diff: number; pts: number; grp: number | null; place: number | null };

/** solo: true = players sign up alone, false = pairs only, null = the Club Admin chooses pairs or singles. */
type Info = { name: string; short?: string; about: string; solo: boolean | null; mixed?: boolean; min: number; max: number };
export const TYPES: Record<CupType, Info> = {
  americano: { name: 'Americano', about: 'Sign up alone. A new partner every match.', solo: true, min: 4, max: 20 },
  mixed: { name: 'Mixed Americano', short: 'Mixed', about: 'Sign up alone. One man and one woman on each side, a new partner every match.', solo: true, mixed: true, min: 4, max: 20 },
  king: { name: 'King of the Court', about: 'Winners stay on. Losers go to the back of the queue.', solo: null, min: 3, max: 16 },
  kingqueen: { name: 'King & Queen of the Court', short: 'King & Queen', about: 'King of the Court with mixed pairs: a man and a woman on each side.', solo: false, min: 3, max: 16 },
  knockout: { name: 'Knockout', about: 'Lose and you are out. Winners go on until the final.', solo: null, min: 2, max: 64 },
  roundrobin: { name: 'Round Robin', about: 'Everyone plays everyone.', solo: null, min: 3, max: 12 },
  groups: { name: 'Groups + Knockout', about: 'Small groups first. The top 2 of each group go to the knockout.', solo: null, min: 6, max: 32 },
  custom: { name: 'Your own format', about: 'You add the matches yourself.', solo: null, min: 2, max: 64 },
};

export function readScoring(s: string): { race: number; sets: number; games: number } | null {
  const p = /^p(\d{1,2})$/.exec(s), g = /^s([123])g([1-9])$/.exec(s);
  if (p && Number(p[1]) >= 4) return { race: Number(p[1]), sets: 0, games: 0 };
  return g ? { race: 0, sets: Number(g[1]), games: Number(g[2]) } : null;
}
export function scoringName(s: string) {
  const x = readScoring(s);
  if (!x) return '';
  return x.race ? `${x.race} points` : x.sets === 3 ? `Best of 3 sets of ${x.games}` : `${x.sets} set${x.sets > 1 ? 's' : ''} of ${x.games}`;
}
/** Rough minutes one match takes, warm-up and change-over included. */
export function matchMinutes(s: string) {
  const x = readScoring(s)!;
  return x.race ? Math.round(x.race * 0.7) + 3 : Math.round(x.games * 5.5 * (x.sets === 3 ? 2.4 : x.sets)) + 5;
}
/** Points shared out in one match, or 0 when playing sets. */
export const pointsIn = (s: Scoring) => readScoring(s)?.race ?? 0;
/** Somebody has to win when the loser leaves the court or the tournament. */
export const drawAllowed = (type: CupType, key: string) => !(type === 'king' || type === 'kingqueen' || type === 'knockout' || key[0] === 'k');

// ---------- scores ----------

/** Sets or points, without the tiebreak. "6-4 4-6 [10-8]" → [[6,4],[4,6]] */
export const parseScore = (s: string): [number, number][] => [...s.replace(/\[[^\]]*\]/g, '').matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
export const tiebreakOf = (s: string): [number, number] | null => { const m = /\[(\d+)-(\d+)\]/.exec(s); return m ? [Number(m[1]), Number(m[2])] : null; };

/** Two sets at one each and level on games, where somebody must win: a tiebreak decides. */
export function needsTiebreak(scoring: Scoring, sets: [number, number][], canDraw: boolean) {
  const x = readScoring(scoring);
  if (canDraw || x?.sets !== 2 || sets.length < 2) return false;
  const [s1, s2] = sets;
  return Math.sign(s1[0] - s1[1]) === -Math.sign(s2[0] - s2[1]) && s1[0] !== s1[1] && s1[0] + s2[0] === s1[1] + s2[1];
}

/** Checks a score and says who won, or returns what is wrong with it. With 2 sets the third pair is the tiebreak. */
export function readScore(scoring: Scoring, sets: [number, number][], canDraw: boolean): { score: string; winner: Winner } | string {
  if (!sets.every((s) => Array.isArray(s) && s.length === 2 && s.every((n) => Number.isInteger(n) && n >= 0 && n <= 99))) return 'Fill in both sides.';
  const x = readScoring(scoring);
  if (!x) return 'Unknown scoring.';
  if (x.race) {
    if (sets.length !== 1 || sets[0][0] + sets[0][1] !== x.race) return `The two sides must add up to ${x.race}.`;
    const [a, b] = sets[0];
    if (a === b && !canDraw) return 'This match needs a winner. Play one more point.';
    return { score: sets[0].join('-'), winner: a === b ? 'd' : a > b ? 'a' : 'b' };
  }
  const G = x.games, main = x.sets === 2 ? sets.slice(0, 2) : sets, tb = x.sets === 2 ? sets[2] : undefined;
  const bad = main.findIndex(([a, b]) => { const hi = Math.max(a, b), lo = Math.min(a, b); return !(hi === G ? lo < G : hi === G + 1 && lo >= G - 1); });
  if (bad >= 0) return `Set ${bad + 1} must end at ${G} or ${G + 1} games.`;
  const a = main.filter((s) => s[0] > s[1]).length, b = main.length - a;
  const score = main.map((s) => s.join('-')).join(' ') + (tb ? ` [${tb.join('-')}]` : '');
  if (x.sets === 1) return main.length === 1 ? { score, winner: a ? 'a' : 'b' } : 'Enter one set.';
  if (x.sets === 3) {
    if (Math.max(a, b) !== 2) return 'One side must win 2 sets.';
    if (main.length === 3 && main.slice(0, 2).filter((s) => (a > b ? s[0] > s[1] : s[1] > s[0])).length === 2) return 'The match was already won.';
    return { score, winner: a > b ? 'a' : 'b' };
  }
  if (main.length !== 2) return 'Enter both sets.';
  if (a !== b) return tb ? 'No tiebreak needed.' : { score, winner: a > b ? 'a' : 'b' };
  const games = main.reduce((s, [p, q]) => s + p - q, 0); // one set each: more games wins
  if (games) return tb ? 'No tiebreak needed.' : { score, winner: games > 0 ? 'a' : 'b' };
  if (canDraw) return tb ? 'No tiebreak needed.' : { score, winner: 'd' };
  if (!tb) return 'Level. Enter the tiebreak.';
  if (tb[0] === tb[1]) return 'The tiebreak needs a winner.';
  return { score, winner: tb[0] > tb[1] ? 'a' : 'b' };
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
    if (m !== w) return `You need as many men as women. You have ${m} men and ${w} women.`;
  }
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

    case 'king': case 'kingqueen': {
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
  }
}

// ---------- tables and places ----------

/** Plain table over these matches, by the points the Club Admin chose. */
function table(cup: Cup, players: Entrant[], matches: Match[]): Standing[] {
  const x = readScoring(cup.scoring)!, byScore = cup.table_mode === 'score';
  const full = x.race || x.games * (x.sets === 3 ? 2 : x.sets); // a walkover winner gets a full match's worth
  const rows = new Map(players.map((p) => [p.id, { id: p.id, played: 0, won: 0, diff: 0, pts: 0, grp: null, place: null, sets: 0, run: 0, best: 0 }]));
  const played = matches.filter(done);
  for (const m of played) {
    const score = parseScore(m.score), games = score.reduce((s, [a, b]) => s + a - b, 0);
    const sets = x.race ? 0 : score.reduce((s, [a, b]) => s + Math.sign(a - b), 0);
    for (const side of ['a', 'b'] as const) for (const id of sideIds(m, side)) {
      const r = rows.get(id);
      if (!r) continue;
      const sign = side === 'a' ? 1 : -1, won = m.winner === side, i = side === 'a' ? 0 : 1;
      r.played++; r.won += won ? 1 : 0; r.diff += sign * (score.length ? games : won ? full : -full); r.sets += sign * sets;
      r.run = won ? r.run + 1 : 0; r.best = Math.max(r.best, r.run);
      r.pts += byScore ? (score.length ? score.reduce((s, g) => s + g[i], 0) : won ? full : 0)
        : won ? cup.win_pts ?? 3 : m.winner === 'd' ? cup.draw_pts ?? 1 : cup.loss_pts ?? 0;
    }
  }
  const king = cup.type === 'king' || cup.type === 'kingqueen';
  const order = players.map((p) => p.id);
  const list = [...rows.values()].sort((a, b) => b.pts - a.pts || (king ? b.best - a.best : 0) || b.won - a.won || b.sets - a.sets || b.diff - a.diff || order.indexOf(a.id) - order.indexOf(b.id));
  // Exactly two level on points: whoever won their match goes first.
  if (!king) for (let i = 0; i + 1 < list.length; i++) {
    const [p, q] = [list[i], list[i + 1]];
    if (list.filter((r) => r.pts === p.pts).length !== 2 || p.pts !== q.pts) continue;
    const met = played.find((m) => (m.a1 === p.id && m.b1 === q.id && !m.a2) || (m.a1 === q.id && m.b1 === p.id && !m.a2));
    if (met && met.winner !== 'd' && sideIds(met, met.winner as 'a' | 'b')[0] === q.id) list.splice(i, 2, q, p);
  }
  return list.map(({ sets, run, best, ...r }, i) => ({ ...r, place: i + 1 }));
}

/** Standings for the whole tournament, best first. `place` is null while it can't be known. */
export function standings(cup: Cup, players: Entrant[], matches: Match[]): Standing[] {
  const all = table(cup, players, matches);
  const row = new Map(all.map((r) => [r.id, r]));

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

/** The table when it's over: matches without a score are left out. */
export const finalTable = (cup: Cup, players: Entrant[], matches: Match[]) => standings(cup, players, matches.filter(done));

/** Ready to finish? Knockouts need their final; the rest can stop whenever the Club Admin wants. */
export function canFinish(cup: Cup, matches: Match[]): boolean {
  if (cup.type === 'knockout' || cup.type === 'groups') return matches.some((m) => m.label === 'Final' && done(m)) && matches.every(done);
  return matches.some(done);
}
/** True when there is nothing left to play. King of the Court goes on until you stop them. */
export const allPlayed = (matches: Match[]) => matches.length > 0 && matches.every(done);

export const RANKING_POINTS = [100, 60, 40, 20, 10]; // suggested: 1st, 2nd, 3rd, 4th, everyone else
/** Ranking points the Club Admin set for each place; the last number is for everyone further down. */
export const pointsForPlace = (place: number | null, scale: number[]) => (place ? scale[Math.min(place, scale.length) - 1] : 0);
