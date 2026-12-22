// A tournament once it is running: matches, tables, bracket and the score sheet.
// Players and the Club Admin see the same screens; only the Club Admin can tap a match to score it.
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api.ts';
import { ask } from '../ui.tsx';
import { drawAllowed, finalTable, needsTiebreak, parseScore, readScore, readScoring, scoringName, sideIds, standings, tiebreakOf, TYPES, type Cup, type Match, type Standing } from '../shared/tournament.ts';
import { LEVELS } from '../shared/rules.ts';
import { dayLabel } from './Home.tsx';
import { range } from './TimePick.tsx';

export type Tournament = Cup & {
  id: number; name: string; play_date: string; dates: string[]; start_min: number; duration_min: number; format: 'pairs' | 'singles';
  min_level: number; max_level: number; entry_fee: number; max_entries: number; details: string; started_at: number | null;
  status: 'open' | 'closed' | 'finished' | 'cancelled'; entries?: number; my_entry?: number | null; rank_pts: string;
};
export type Entry = { id: number; user_id: number; partner_id: number | null; paid: number; place: number | null; points: number; sex: string | null; name: string; level: number; partner: string | null; photo_at: number };
export type CupMatch = Match & { id: number };
export type TournamentFull = Omit<Tournament, 'entries'> & { entries: Entry[]; matches: CupMatch[] };

export const levelRange = (t: Pick<Tournament, 'min_level' | 'max_level'>) =>
  t.min_level === 1 && t.max_level === 4 ? 'All levels' : t.min_level === t.max_level ? LEVELS[t.min_level - 1] : `${LEVELS[t.min_level - 1]} to ${LEVELS[t.max_level - 1]}`;
export const placeLabel = (n: number) => (n === 1 ? 'Winner' : n === 2 ? 'Runner-up' : n === 3 ? '3rd' : `${n}th`);
export const unit = (t: Pick<Tournament, 'format'>) => (t.format === 'pairs' ? 'pairs' : 'players');
export const stateBadge = (t: Pick<Tournament, 'status' | 'started_at'>) =>
  t.status === 'finished' ? <span className="badge">Finished</span> : t.started_at ? <span className="badge lime">Playing</span>
    : t.status === 'open' ? <span className="badge blue">Sign-up open</span> : <span className="badge">{t.status === 'closed' ? 'Sign-up closed' : 'Cancelled'}</span>;

/** Short facts side by side. A fact that doesn't fit moves to the next line as a whole, never split. */
export const Meta = ({ items, className = 'muted' }: { items: (string | false | null | undefined | 0)[]; className?: string }) => (
  <span className={`meta ${className}`}>{items.filter(Boolean).map((x) => <span key={String(x)}>{x}</span>)}</span>
);
export const whenItems = (t: Pick<Tournament, 'dates' | 'start_min' | 'duration_min'>) => [
  t.dates.length > 3 ? `${dayLabel(t.dates[0])} to ${dayLabel(t.dates.at(-1)!)}` : t.dates.map(dayLabel).join(', '), range({ start: t.start_min, dur: t.duration_min }),
];

/** Names under each other, one line each. */
export const Names = ({ names }: { names: string[] }) => <span className="names">{names.map((n, i) => <span key={i}>{n}</span>)}</span>;
export const entryNames = (e: Entry) => (e.partner ? [e.name, e.partner] : [e.name]);
const namesOf = (t: TournamentFull, ids: number[]) => ids.flatMap((id) => { const e = t.entries.find((x) => x.id === id); return e ? entryNames(e) : []; });
const isMine = (t: TournamentFull, me: number | undefined, ids: number[]) =>
  !!me && ids.some((id) => { const e = t.entries.find((x) => x.id === id); return e?.user_id === me || e?.partner_id === me; });

// ---------- one match ----------

function Side({ t, m, side, score }: { t: TournamentFull; m: Match; side: 'a' | 'b'; score: [number, number][] }) {
  const names = namesOf(t, sideIds(m, side)), i = side === 'a' ? 0 : 1, tb = tiebreakOf(m.score);
  return (
    <span className="side" data-won={m.winner === side || undefined}>
      {names.length ? <Names names={names} /> : <span className="muted">To be decided</span>}
      {score.map((s, n) => <b key={n} className="num" data-lost={s[i] < s[1 - i] || undefined}>{s[i]}</b>)}
      {tb && <b className="num tb" title="Tiebreak" data-lost={tb[i] < tb[1 - i] || undefined}>{tb[i]}</b>}
      {m.winner && !score.length && <b className="num wide">{m.winner === side ? 'Won' : '–'}</b>}
    </span>
  );
}

function MatchCard({ t, m, me, next, onScore }: { t: TournamentFull; m: CupMatch; me?: number; next?: boolean; onScore?: (m: CupMatch) => void }) {
  const score = parseScore(m.score), mine = isMine(t, me, [...sideIds(m, 'a'), ...sideIds(m, 'b')]);
  const can = onScore && !!m.a1 && !!m.b1;
  const body = (
    <>
      <span className="between small"><span className="muted">{m.label || 'Match'}</span>
        {mine ? <span className="badge blue">You</span> : m.winner === 'd' ? <span className="badge">Draw</span> : m.winner && !score.length ? <span className="badge">Walkover</span> : null}</span>
      <Side t={t} m={m} side="a" score={score} />
      <span className="vs" aria-hidden={!!m.winner}>vs</span>
      <Side t={t} m={m} side="b" score={score} />
      {can && (next ? <span className="btn">Add score</span> : <span className="tap">{m.winner ? 'Change score' : 'Add score'}</span>)}
    </>
  );
  return can ? <button type="button" className="match" data-next={next || undefined} onClick={() => onScore(m)}>{body}</button> : <div className="match" data-next={next || undefined}>{body}</div>;
}

function Section({ title, list, first, render }: { title: string; list: CupMatch[]; first: number; render: (m: CupMatch) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <section className="stack" style={{ gap: 10 }} aria-label={title}>
      <div className="between"><h2>{title}</h2><span className="muted small">{list.length}</span></div>
      {(all ? list : list.slice(0, first)).map(render)}
      {list.length > first && <button type="button" className="btn ghost small" style={{ width: '100%' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </section>
  );
}

// ---------- tables ----------

function Table({ t, rows, title, me, through = 0 }: { t: TournamentFull; rows: Standing[]; title?: string; me?: number; through?: number }) {
  const pts = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1));
  return (
    <section className="card table" aria-label={title ?? 'Table'}>
      {title && <h2>{title}</h2>}
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">{t.format === 'pairs' ? 'Pair' : 'Player'}</th><th scope="col"><abbr title="Matches played">P</abbr></th><th scope="col"><abbr title="Matches won">W</abbr></th><th scope="col"><abbr title={readScoring(t.scoring)?.race ? 'Points won minus lost' : 'Games won minus lost'}>+/−</abbr></th><th scope="col"><abbr title="Table points">Pts</abbr></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} data-me={isMine(t, me, [r.id]) || undefined} data-through={i < through || undefined}>
              <td>{i + 1}</td><td><Names names={namesOf(t, [r.id])} /></td><td>{r.played}</td><td>{r.won}</td><td>{r.diff > 0 ? `+${r.diff}` : r.diff}</td><td><b>{pts(r.pts)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Tables({ t, me }: { t: TournamentFull; me?: number }) {
  const rows = t.status === 'finished' ? finalTable(t, t.entries, t.matches) : standings(t, t.entries, t.matches);
  const by = (g: number) => rows.filter((r) => r.grp === g);
  if (t.type === 'groups') return <>{Array.from({ length: t.groups ?? 0 }, (_, g) => <Table key={g} t={t} me={me} rows={by(g)} title={`Group ${'ABCDEFGH'[g]}`} through={2} />)}<p className="muted small" style={{ margin: 0 }}>The first two of each group go to the knockout.</p></>;
  return <Table t={t} me={me} rows={rows} />;
}

function Bracket({ t, me, onScore }: { t: TournamentFull; me?: number; onScore?: (m: CupMatch) => void }) {
  const ko = t.matches.filter((m) => m.key[0] === 'k' && m.key !== 'k3rd'), third = t.matches.find((m) => m.key === 'k3rd');
  const rounds = [...new Set(ko.map((m) => m.round))].map((r) => ko.filter((m) => m.round === r));
  return (
    <div className="bracket" tabIndex={0} aria-label="Bracket, swipe sideways">
      {rounds.map((ms) => (
        <section key={ms[0].round} aria-label={ms[0].label}>
          <h2>{ms[0].label}</h2>
          <div>{ms.map((m) => <MatchCard key={m.key} t={t} m={m} me={me} onScore={onScore} />)}{ms[0].label === 'Final' && third && <MatchCard t={t} m={third} me={me} onScore={onScore} />}</div>
        </section>
      ))}
    </div>
  );
}

// ---------- results ----------

/** Final places. Two people can share first: the king and the queen. */
export function Results({ t, me }: { t: TournamentFull; me?: number }) {
  const list = t.entries.filter((e) => e.place).sort((a, b) => a.place! - b.place! || (a.sex ?? '').localeCompare(b.sex ?? ''));
  if (!list.length) return null;
  return (
    <section className="card" aria-label="Final places">
      <h2>Final places</h2>
      {list.map((e) => (
        <div key={e.id} className="result" data-first={e.place === 1 || undefined}>
          <span className="head">{e.place}</span>
          <Names names={entryNames(e)} />
          {isMine(t, me, [e.id]) && <span className="badge blue">You</span>}
          <span style={{ textAlign: 'right' }}><b>{e.points}</b> <span className="muted small">pts</span></span>
        </div>
      ))}
    </section>
  );
}

// ---------- the whole running tournament ----------

type View = 'matches' | 'table' | 'bracket' | 'results';
/** `reload` after a score; without `admin` nothing can be changed. */
export function CupBoard({ t, me, admin, reload, extra }: { t: TournamentFull; me?: number; admin?: boolean; reload: () => void; extra?: { label: string; body: React.ReactNode } }) {
  const over = t.status === 'finished';
  const [view, setView] = useState<View | 'extra'>(over ? 'results' : 'matches');
  const [scoring, setScoring] = useState<CupMatch | null>(null);
  useEffect(() => { setView(over ? 'results' : 'matches'); }, [over]);
  const ready = t.matches.filter((m) => !m.winner && m.a1 && m.b1), waiting = t.matches.filter((m) => !m.winner && !(m.a1 && m.b1));
  const played = t.matches.filter((m) => m.winner).reverse();
  const onScore = admin && !over ? setScoring : undefined;
  const mineNext = me ? ready.findIndex((m) => isMine(t, me, [...sideIds(m, 'a'), ...sideIds(m, 'b')])) : -1;
  const has = { results: over && t.entries.some((e) => e.place), matches: t.matches.length > 0, table: t.type !== 'knockout' && t.matches.length > 0, bracket: t.matches.some((m) => m.key[0] === 'k') };
  const views: [View | 'extra', string][] = [...(has.results ? [['results', 'Results']] as [View, string][] : []), ...(has.matches ? [['matches', 'Matches']] as [View, string][] : []),
    ...(has.table ? [['table', 'Table']] as [View, string][] : []), ...(has.bracket ? [['bracket', 'Bracket']] as [View, string][] : []), ...(extra ? [['extra', extra.label]] as ['extra', string][] : [])];
  const now = views.some(([v]) => v === view) ? view : views[0]?.[0];
  const card = (m: CupMatch) => <MatchCard key={m.key} t={t} m={m} me={me} onScore={onScore} />;

  return (
    <>
      {views.length > 1 && (
        <div className="seg wide" role="group" aria-label="Tournament section">
          {views.map(([v, label]) => <button type="button" key={v} aria-pressed={now === v} onClick={() => setView(v)}>{label}</button>)}
        </div>
      )}
      {now === 'results' && <Results t={t} me={me} />}
      {now === 'matches' && (
        <>
          {!over && mineNext >= 0 && <div className="card" role="status"><b>{mineNext === 0 ? 'You play the next match.' : `You play after ${mineNext} more match${mineNext > 1 ? 'es' : ''}.`}</b></div>}
          {!over && ready[0] && <section className="stack" style={{ gap: 10 }} aria-label="Up next"><h2>Up next</h2><MatchCard t={t} m={ready[0]} me={me} next onScore={onScore} /></section>}
          {!over && <Section title="Coming up" list={[...ready.slice(1), ...waiting]} first={2} render={card} />}
          <Section title="Played" list={played} first={3} render={card} />
        </>
      )}
      {now === 'table' && <Tables t={t} me={me} />}
      {now === 'bracket' && <Bracket t={t} me={me} onScore={onScore} />}
      {now === 'extra' && extra!.body}
      {scoring && <ScoreSheet t={t} m={scoring} onClose={() => setScoring(null)} onSaved={reload} />}
    </>
  );
}

// ---------- score sheet ----------

/** Tap a box, tap a number. Points formats fill in the other side by themselves. */
function ScoreSheet({ t, m, onClose, onSaved }: { t: TournamentFull; m: CupMatch; onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const x = readScoring(t.scoring)!, total = x.race, canDraw = drawAllowed(t.type, m.key), tbOld = tiebreakOf(m.score);
  const old = [...parseScore(m.score), ...(tbOld ? [tbOld] : [])];
  const pairs = x.sets > 1 ? 3 : 1; // 2 sets: the third pair is a tiebreak, only when needed
  const [cells, setCells] = useState<(number | null)[]>(() => Array.from({ length: pairs * 2 }, (_, i) => old[i >> 1]?.[i % 2] ?? null)); // a1 b1 a2 b2 a3 b3
  const [at, setAt] = useState(0);
  const [walk, setWalk] = useState<'a' | 'b' | 'pick' | null>(m.winner && m.winner !== 'd' && !old.length ? m.winner : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { ref.current!.showModal(); ref.current!.focus(); }, []);

  const set = (c: typeof cells, n: number): [number | null, number | null] => [c[n * 2], c[n * 2 + 1]];
  const shownIn = (c: typeof cells) => {
    if (pairs === 1) return 1;
    const [s1, s2] = [set(c, 0), set(c, 1)];
    if (![...s1, ...s2].every((v) => v !== null)) return 2;
    const two = [s1, s2] as [number, number][];
    if (x.sets === 3) return Math.sign(two[0][0] - two[0][1]) === -Math.sign(two[1][0] - two[1][1]) && two[0][0] !== two[0][1] ? 3 : 2;
    return needsTiebreak(t.scoring, two, canDraw) ? 3 : 2;
  };
  const shown = shownIn(cells), tbCell = (i: number) => x.sets === 2 && i >= 4;
  const sets = Array.from({ length: shown }, (_, n) => set(cells, n));
  const full = sets.every((p) => p.every((v) => v !== null));
  const read = full ? readScore(t.scoring, sets as [number, number][], canDraw) : null;
  const ok = read && typeof read !== 'string' ? read : null;
  const a = namesOf(t, sideIds(m, 'a')), b = namesOf(t, sideIds(m, 'b'));
  const winner = walk ? (walk === 'pick' ? null : walk) : ok?.winner;
  const keys = total ? total + 1 : tbCell(at) ? 16 : x.games + 2;
  const label = (n: number) => (total ? 'Points' : x.sets === 2 && n === 2 ? 'Tiebreak' : `Set ${n + 1}`);

  function tap(n: number) {
    setErr('');
    const next = [...cells];
    next[at] = n;
    if (total) next[1 - at] = total - n;
    setCells(next);
    if (!total) { const free = next.slice(0, shownIn(next) * 2).findIndex((v, i) => i > at && v === null); if (free >= 0) setAt(free); }
  }
  async function save(body: object, force = false): Promise<void> {
    setBusy(true); setErr('');
    try { await api(`/admin/matches/${m.id}`, { method: 'PUT', body: { ...body, force } }); onSaved(); ref.current?.close(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 409 && !force) { if (await ask(e.message, 'Save and clear them')) return save(body, true); }
      else setErr((e as Error).message);
    }
    setBusy(false);
  }

  const row = (side: 0 | 1, names: string[]) => (
    <div className="side">
      <Names names={names} />
      {walk ? <button type="button" className="chip" aria-pressed={walk === 'ab'[side]} onClick={() => setWalk('ab'[side] as 'a' | 'b')}>Won</button>
        : Array.from({ length: shown }, (_, n) => {
          const i = n * 2 + side;
          return <button type="button" key={n} className="cell" data-tb={tbCell(i) || undefined} aria-pressed={at === i} aria-label={`${names.join(' and ')}, ${label(n).toLowerCase()}: ${cells[i] ?? 'empty'}`} onClick={() => setAt(i)}>{cells[i] ?? ''}</button>;
        })}
    </div>
  );
  return (
    <dialog ref={ref} tabIndex={-1} className="sheet score" aria-label="Score" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current!.close(); }}>
      <div className="between"><h2>{m.label || 'Score'}</h2><button type="button" className="btn ghost small" onClick={() => ref.current!.close()}>Close</button></div>
      {!walk && shown > 1 && <div className="side cols" aria-hidden="true"><span className="names" />{sets.map((_, n) => <span key={n}>{label(n).replace('Tiebreak', 'TB')}</span>)}</div>}
      {row(0, a)}
      <span className="vs">vs</span>
      {row(1, b)}
      {!walk && (
        <div className="keys" style={{ gridTemplateColumns: `repeat(${keys > 25 ? 7 : keys > 16 ? 5 : 4}, minmax(0, 1fr))` }} role="group" aria-label="Number">
          {Array.from({ length: keys }, (_, n) => <button type="button" key={n} className="chip" aria-pressed={cells[at] === n} onClick={() => tap(n)}>{n}</button>)}
        </div>
      )}
      <p className={err || typeof read === 'string' ? 'error' : 'muted'} role="status" style={{ margin: 0, textAlign: 'center' }}>
        {err || (typeof read === 'string' ? read : winner === 'd' ? 'A draw.' : winner ? <b style={{ color: 'var(--primary)' }}>{(winner === 'a' ? a : b).join(' & ')} won</b>
          : walk ? 'Who goes through?' : total ? `Tap the points of the marked side. Both add up to ${total}.` : shown === 3 && x.sets === 2 ? 'One set each and level on games. Enter the tiebreak.' : 'Tap a box, then the games won.')}
      </p>
      <button type="button" className="btn" disabled={busy || !winner} onClick={() => save(walk ? { walkover: walk } : { sets })}>Save score</button>
      <div className="row">
        <button type="button" className="btn ghost small" style={{ flex: 1 }} onClick={() => { setErr(''); setWalk(walk ? null : 'pick'); }}>{walk ? 'Enter a score' : "A side didn't play"}</button>
        {m.winner && <button type="button" className="btn danger small" style={{ flex: 1 }} disabled={busy} onClick={() => save({})}>Clear score</button>}
        {t.type === 'custom' && !m.winner && <button type="button" className="btn danger small" style={{ flex: 1 }} disabled={busy} onClick={() => api(`/admin/matches/${m.id}`, { method: 'DELETE' }).then(() => { onSaved(); ref.current?.close(); }).catch((e) => setErr(e.message))}>Delete match</button>}
      </div>
    </dialog>
  );
}

export const cupFacts = (t: Pick<Tournament, 'type' | 'scoring' | 'format' | 'started_at' | 'table_mode' | 'win_pts'>) => [
  TYPES[t.type].name, TYPES[t.type].solo ? !t.started_at && 'Sign up alone' : t.format === 'pairs' ? 'Pairs' : 'Singles', scoringName(t.scoring),
  t.table_mode === 'score' ? `Every ${readScoring(t.scoring)?.race ? 'point' : 'game'} counts` : `${t.win_pts} pts a win`,
];
