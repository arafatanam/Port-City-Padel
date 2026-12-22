import { useEffect, useState } from 'react';
import { api, useGet, type Me } from '../api.ts';
import { Avatar, Back, Loading, ask } from '../ui.tsx';
import { MemberSearch } from './Book.tsx';
import { CupBoard, Meta, Names, cupFacts, entryNames, levelRange, stateBadge, unit, whenItems, type Tournament, type TournamentFull } from './Cup.tsx';
import { TYPES } from '../shared/tournament.ts';
import { LEVELS, taka } from '../shared/rules.ts';

export default function Events({ me }: { me: Me }) {
  const [tab, setTab] = useState<'tournaments' | 'rankings'>('tournaments');
  return (
    <>
      <h1>Events</h1>
      <div className="seg wide" role="group" aria-label="Events section">
        <button aria-pressed={tab === 'tournaments'} onClick={() => setTab('tournaments')}>Tournaments</button>
        <button aria-pressed={tab === 'rankings'} onClick={() => setTab('rankings')}>Rankings</button>
      </div>
      {tab === 'tournaments' ? <Tournaments me={me} /> : <Rankings me={me} />}
    </>
  );
}

function Tournaments({ me }: { me: Me }) {
  const [list, load] = useGet<Tournament[]>('/tournaments');
  const [open, setOpen] = useState<number | null>(null);
  if (!list) return <Loading />;
  if (!list.length) return <div className="card empty">No tournaments yet. You'll get a notification when the Club Admin announces one.</div>;
  if (open !== null) return <TournamentDetail id={open} me={me} onClose={() => { setOpen(null); load(); }} />;
  return <>{list.map((t) => <TournamentCard key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}</>;
}

export const TournamentCard = ({ t, onOpen }: { t: Tournament; onOpen: () => void }) => (
  <button className="card list-btn cup" onClick={onOpen}>
    <span className="between"><span className="head line">{t.name}</span>{t.my_entry && t.status !== 'finished' && !t.started_at ? <span className="badge lime">You're in</span> : stateBadge(t)}</span>
    <Meta items={whenItems(t)} />
    <Meta items={[TYPES[t.type].name, levelRange(t), `${t.entries}/${t.max_entries} ${unit(t)}`]} />
  </button>
);

function TournamentDetail({ id, me, onClose }: { id: number; me: Me; onClose: () => void }) {
  const [t, load] = useGet<TournamentFull>(`/tournaments/${id}`);
  const [partner, setPartner] = useState<Partner>({ name: '' });
  const [sex, setSex] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const playing = !!t?.started_at && t.status !== 'finished';
  useEffect(() => { if (!playing) return; const i = setInterval(() => document.visibilityState === 'visible' && load(), 20_000); return () => clearInterval(i); }, [playing, load]); // scores as they come in
  if (!t) return <Loading />;

  const mine = t.entries.find((e) => e.user_id === me.id || e.partner_id === me.id);
  const fits = me.level >= t.min_level && me.level <= t.max_level;
  const full = t.entries.length >= t.max_entries;
  const run = (p: Promise<unknown>) => { setErr(''); p.then(load).catch((e) => setErr(e.message)); };
  const enter = () => run(api(`/tournaments/${id}/enter`, { body: { sex, ...partnerBody(partner) } }));

  return (
    <section className="stack" style={{ gap: 14 }}>
      <Back onClick={onClose} label="All tournaments" />
      <div className="hero cup">
        <span>{stateBadge(t)}</span>
        <h1>{t.name}</h1>
        <Meta items={[...cupFacts(t), levelRange(t), t.entry_fee ? `${taka(t.entry_fee)}${t.format === 'pairs' ? ' per pair' : ''}` : 'Free entry']} />
        <Meta items={whenItems(t)} />
        {!t.started_at && t.type !== 'custom' && <span className="small">{TYPES[t.type].about}</span>}
        {t.details && <p className="small" style={{ margin: 0, whiteSpace: 'pre-line' }}>{t.details}</p>}
      </div>

      {t.status === 'open' && !mine && (
        <div className="card">
          <h2>Sign up</h2>
          {!fits ? <span className="muted">This one is for {levelRange(t)} players.</span> : full ? <span className="muted">Full. Check back in case someone withdraws.</span> : (
            <>
              {t.format === 'pairs' && <PartnerPick value={partner} onChange={setPartner} taken={[me.id]} />}
              {TYPES[t.type].mixed && <SexPick value={sex} onChange={setSex} />}
              <button className="btn" disabled={(t.format === 'pairs' && partner.name.trim().length < 2) || (TYPES[t.type].mixed && !sex)} onClick={enter}>Sign up</button>
              {t.entry_fee > 0 && <span className="muted small" style={{ textAlign: 'center' }}>Pay {taka(t.entry_fee)} at the desk.</span>}
            </>
          )}
        </div>
      )}
      {mine && t.status === 'open' && mine.user_id === me.id && (
        <button className="btn ghost" onClick={async () => (await ask('Withdraw from this tournament?', 'Withdraw')) && run(api(`/tournaments/${id}/enter`, { method: 'DELETE' }))}>Withdraw</button>
      )}
      {err && <p className="error" role="alert">{err}</p>}

      {t.matches.length > 0 || t.status === 'finished' ? <CupBoard t={t} me={me.id} reload={load} extra={{ label: t.format === 'pairs' ? 'Pairs' : 'Players', body: <SignedUp t={t} me={me} /> }} /> : <SignedUp t={t} me={me} />}
    </section>
  );
}

function SignedUp({ t, me }: { t: TournamentFull; me: Me }) {
  return (
    <div className="card">
      <div className="between"><h2>Signed up</h2><span className="muted small">{t.entries.length} of {t.max_entries}</span></div>
      {t.entries.length === 0 ? <span className="muted">No one yet. Be the first!</span> : t.entries.map((e) => (
        <div key={e.id} className="row">
          <Avatar name={e.name} id={e.user_id} photo={e.photo_at} />
          <Names names={entryNames(e)} />
          {e.user_id === me.id || e.partner_id === me.id ? <span className="badge lime">You</span> : <span className="badge">{LEVELS[e.level - 1]}</span>}
        </div>
      ))}
    </div>
  );
}

export const SexPick = ({ value, onChange }: { value: string | null; onChange: (v: string) => void }) => (
  <div className="seg wide" role="group" aria-label="Man or woman">
    <button type="button" aria-pressed={value === 'm'} onClick={() => onChange('m')}>Man</button>
    <button type="button" aria-pressed={value === 'w'} onClick={() => onChange('w')}>Woman</button>
  </div>
);

export type Partner = { id?: number; name: string };
export const partnerBody = (p: Partner) => (p.id ? { partner_id: p.id } : { partner_name: p.name });

/** A member from search, or just a typed name. */
export function PartnerPick({ value, onChange, taken }: { value: Partner; onChange: (p: Partner) => void; taken: number[] }) {
  if (value.id) return <div className="between"><b className="line">{value.name}</b><button className="btn ghost small" onClick={() => onChange({ name: '' })}>Change</button></div>;
  return (
    <>
      <span style={{ fontWeight: 700, fontSize: 14 }}>Partner</span>
      <MemberSearch taken={taken} onPick={(m) => onChange({ id: m.id, name: m.name })} placeholder="Search a member" />
      <input className="input" placeholder="…or type their name" aria-label="Partner name" value={value.name} onChange={(e) => onChange({ name: e.target.value })} />
    </>
  );
}

type Rank = { id: number; name: string; level: number; points: number; wins: number; played: number };

/** By level, or everyone together. The Club Admin can type in anyone's points, e.g. from the club's other software. */
export function Rankings({ me, admin }: { me: Me; admin?: boolean }) {
  const [list, load] = useGet<Rank[]>('/rankings');
  const [view, setView] = useState<'level' | 'all'>('level');
  const [edit, setEdit] = useState<number | null>(null);
  if (!list) return <Loading />;
  const row = (r: Rank, i: number, level: boolean) => (
    <div key={r.id} className="rank" data-me={r.id === me.id || undefined}>
      <button type="button" className="row" disabled={!admin} aria-expanded={admin ? edit === r.id : undefined} onClick={() => setEdit(edit === r.id ? null : r.id)}>
        <span className="head" data-top={i === 0 || undefined}>{i + 1}</span>
        <span style={{ flex: 1, minWidth: 0 }}><b className="line">{r.name}</b><span className="muted small line">{level ? `${r.played} played · ${r.wins} won` : LEVELS[r.level - 1]}</span></span>
        <b className="nowrap">{r.points} pts</b>
      </button>
      {admin && edit === r.id && <PointsEdit id={r.id} points={r.points} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
  return (
    <>
      <div className="seg wide" role="group" aria-label="Ranking">
        <button aria-pressed={view === 'level'} onClick={() => setView('level')}>By level</button>
        <button aria-pressed={view === 'all'} onClick={() => setView('all')}>Overall</button>
      </div>
      {!list.length ? <div className="card empty">No ranking points yet. {admin ? 'Give a player points from Players, or finish a tournament.' : 'Points come from tournaments.'}</div>
        : view === 'all' ? <section className="card" aria-label="Overall ranking">{list.map((r, i) => row(r, i, false))}</section>
        : [4, 3, 2, 1].map((lvl) => {
          const rows = list.filter((r) => r.level === lvl);
          return rows.length > 0 && <section key={lvl} className="card" aria-label={`${LEVELS[lvl - 1]} ranking`}><h2>{LEVELS[lvl - 1]}</h2>{rows.map((r, i) => row(r, i, true))}</section>;
        })}
      {admin && list.length > 0 && <p className="muted small" style={{ margin: 0 }}>Tap a player to change their points.</p>}
    </>
  );
}

/** Ranking points as a total. Later tournaments still add on top. */
export function PointsEdit({ id, points, onSaved }: { id: number; points: number; onSaved: () => void }) {
  const [v, setV] = useState(String(points));
  const [err, setErr] = useState('');
  return (
    <div className="stack reveal">
      <div className="row">
        <input className="input" inputMode="numeric" aria-label="Ranking points" style={{ flex: 1, minWidth: 0 }} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 7))} />
        <button type="button" className="btn small" style={{ minHeight: 52 }} disabled={v === '' || Number(v) === points} onClick={() => api(`/admin/players/${id}`, { method: 'PUT', body: { points: Number(v) } }).then(onSaved).catch((e) => setErr(e.message))}>Save</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
