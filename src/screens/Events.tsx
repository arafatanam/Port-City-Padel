import { useState } from 'react';
import { api, useGet, type Me } from '../api.ts';
import { Avatar, Back, Loading, ask } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import { MemberSearch } from './Book.tsx';
import { range } from './TimePick.tsx';
import { LEVELS, taka } from '../shared/rules.ts';

export type Tournament = {
  id: number; name: string; play_date: string; dates: string[]; start_min: number; duration_min: number; format: 'pairs' | 'singles';
  min_level: number; max_level: number; entry_fee: number; max_entries: number; details: string;
  status: 'open' | 'closed' | 'finished' | 'cancelled'; entries?: number; my_entry?: number | null;
};
export type Entry = { id: number; user_id: number; partner_id: number | null; paid: number; place: number | null; points: number; name: string; level: number; partner: string | null; photo_at: number };

export type Match = { id: number; round: string; a_entry: number; b_entry: number; score: string; winner: number | null };
export type TournamentFull = Omit<Tournament, 'entries'> & { entries: Entry[]; matches: Match[] };

/** "Thu 24 Dec, Fri 25 Dec · 5:00 – 7:00 PM" */
export const tournamentWhen = (t: Pick<Tournament, 'dates' | 'start_min' | 'duration_min'>) =>
  `${t.dates.map(dayLabel).join(', ')} · ${range({ start: t.start_min, dur: t.duration_min })}`;
export const sideName = (e?: Entry) => (e ? `${e.name}${e.partner ? ` & ${e.partner}` : ''}` : '');

export const levelRange = (t: Pick<Tournament, 'min_level' | 'max_level'>) =>
  t.min_level === t.max_level ? LEVELS[t.min_level - 1] : `${LEVELS[t.min_level - 1]} – ${LEVELS[t.max_level - 1]}`;
export const placeLabel = (n: number) => (n === 1 ? 'Winner' : n === 2 ? 'Runner-up' : n === 3 ? '3rd' : `${n}th`);
const statusText = { open: 'Sign-up open', closed: 'Sign-up closed', finished: 'Finished', cancelled: 'Cancelled' };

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
  return (
    <>
      {list.map((t) => (
        <button key={t.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => setOpen(t.id)}>
          <span className="between">
            <span className="head" style={{ fontSize: 24 }}>{t.name}</span>
            {t.my_entry ? <span className="badge lime">You're in</span> : <span className={`badge ${t.status === 'open' ? 'blue' : ''}`}>{statusText[t.status]}</span>}
          </span>
          <span className="muted">{tournamentWhen(t)} · {t.format === 'pairs' ? 'Pairs' : 'Singles'} · {levelRange(t)}</span>
          <span className="muted small">{t.entries}/{t.max_entries} {t.format === 'pairs' ? 'pairs' : 'players'}{t.entry_fee ? ` · entry ${taka(t.entry_fee)}` : ' · free'}</span>
        </button>
      ))}
    </>
  );
}

function TournamentDetail({ id, me, onClose }: { id: number; me: Me; onClose: () => void }) {
  const [t, load] = useGet<TournamentFull>(`/tournaments/${id}`);
  const [partner, setPartner] = useState<Partner>({ name: '' });
  const [err, setErr] = useState('');
  if (!t) return <Loading />;

  const mine = t.entries.find((e) => e.user_id === me.id || e.partner_id === me.id);
  const fits = me.level >= t.min_level && me.level <= t.max_level;
  const full = t.entries.length >= t.max_entries;
  const run = (p: Promise<unknown>) => { setErr(''); p.then(load).catch((e) => setErr(e.message)); };
  const enter = () => run(api(`/tournaments/${id}/enter`, { body: partnerBody(partner) }));

  return (
    <section className="stack" style={{ gap: 14 }}>
      <Back onClick={onClose} label="All tournaments" />
      <div className="hero">
        <span className="badge blue" style={{ alignSelf: 'flex-start' }}>{statusText[t.status]}</span>
        <h1>{t.name}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>{tournamentWhen(t)} · O2 Padel</span>
        <span className="muted" style={{ color: '#b9c6da' }}>{t.format === 'pairs' ? 'Pairs' : 'Singles'} · {levelRange(t)} · {t.entry_fee ? `entry ${taka(t.entry_fee)}${t.format === 'pairs' ? ' per pair' : ''}` : 'free entry'}</span>
        {t.details && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{t.details}</p>}
      </div>

      {t.status === 'open' && !mine && (
        <div className="card">
          <h2>Sign up</h2>
          {!fits ? <span className="muted">This one is for {levelRange(t)} players.</span> : full ? <span className="muted">Full. Check back in case someone withdraws.</span> : (
            <>
              {t.format === 'pairs' && <PartnerPick value={partner} onChange={setPartner} taken={[me.id]} />}
              <button className="btn" disabled={t.format === 'pairs' && partner.name.trim().length < 2} onClick={enter}>
                Sign up{t.entry_fee ? ` · pay ${taka(t.entry_fee)} at the desk` : ''}
              </button>
            </>
          )}
        </div>
      )}
      {mine && t.status === 'open' && mine.user_id === me.id && (
        <button className="btn ghost" onClick={async () => (await ask('Withdraw from this tournament?', 'Withdraw')) && run(api(`/tournaments/${id}/enter`, { method: 'DELETE' }))}>Withdraw</button>
      )}
      {err && <p className="error" role="alert">{err}</p>}

      {t.matches.length > 0 && (
        <div className="card">
          <h2>Matches</h2>
          {t.matches.map((m) => <MatchLine key={m.id} m={m} entries={t.entries} />)}
        </div>
      )}

      <div className="card">
        <h2>{t.status === 'finished' ? 'Results' : `Entries (${t.entries.length}/${t.max_entries})`}</h2>
        {t.entries.length === 0 ? <span className="muted">No one yet. Be the first!</span> : t.entries.map((e) => (
          <div key={e.id} className="row">
            {e.place ? <span className="avatar">#{e.place}</span> : <Avatar name={e.name} id={e.user_id} photo={e.photo_at} />}
            <span style={{ flex: 1 }}>
              <b>{e.name}{e.partner ? ` & ${e.partner}` : ''}</b><br />
              <span className="muted small">{e.place ? placeLabel(e.place) : LEVELS[e.level - 1]}{e.points ? ` · ${e.points} pts` : ''}</span>
            </span>
            {(e.user_id === me.id || e.partner_id === me.id) && <span className="badge lime">You</span>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** One match: both sides, winner in bold lime, score on the right. */
export function MatchLine({ m, entries }: { m: Match; entries: Entry[] }) {
  return (
    <div className="between" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <span>
        {m.round && <span className="muted small" style={{ display: 'block' }}>{m.round}</span>}
        {[m.a_entry, m.b_entry].map((id) => (
          <span key={id} style={{ display: 'block', fontWeight: m.winner === id ? 800 : 500, color: m.winner === id ? 'var(--primary)' : undefined }}>
            {sideName(entries.find((e) => e.id === id))}{m.winner === id ? ' (won)' : ''}
          </span>
        ))}
      </span>
      <b style={{ textAlign: 'right' }}>{m.score || <span className="muted small">Not played yet</span>}</b>
    </div>
  );
}

export type Partner = { id?: number; name: string };
export const partnerBody = (p: Partner) => (p.id ? { partner_id: p.id } : { partner_name: p.name });

/** A member from search, or just a typed name. */
export function PartnerPick({ value, onChange, taken }: { value: Partner; onChange: (p: Partner) => void; taken: number[] }) {
  if (value.id) return <div className="between"><span>Partner: <b>{value.name}</b></span><button className="btn ghost small" onClick={() => onChange({ name: '' })}>Change</button></div>;
  return (
    <>
      <span style={{ fontWeight: 700, fontSize: 14 }}>Partner</span>
      <MemberSearch taken={taken} onPick={(m) => onChange({ id: m.id, name: m.name })} placeholder="Search a member" />
      <input className="input" placeholder="…or type their name" aria-label="Partner name" value={value.name} onChange={(e) => onChange({ name: e.target.value })} />
    </>
  );
}

type Rank = { id: number; name: string; level: number; points: number; wins: number; played: number };

export function Rankings({ me }: { me: Me }) {
  const [list] = useGet<Rank[]>('/rankings');
  if (!list) return <Loading />;
  if (!list.length) return <div className="card empty">Rankings start after the first tournament. Points come from tournament results.</div>;
  return (
    <>
      {[4, 3, 2, 1].map((lvl) => {
        const rows = list.filter((r) => r.level === lvl);
        if (!rows.length) return null;
        return (
          <section key={lvl} className="card" aria-label={`${LEVELS[lvl - 1]} rankings`}>
            <h2>{LEVELS[lvl - 1]}</h2>
            {rows.map((r, i) => (
              <div key={r.id} className="row" style={{ background: r.id === me.id ? 'var(--tint)' : undefined, borderRadius: 12, padding: 6 }}>
                <span className="head" style={{ width: 32, fontSize: 22, color: i === 0 ? 'var(--primary)' : undefined }}>{i + 1}</span>
                <span style={{ flex: 1 }}><b>{r.name}</b><br /><span className="muted small">{r.played} played · {r.wins} won</span></span>
                <b>{r.points} pts</b>
              </div>
            ))}
          </section>
        );
      })}
      <p className="muted small" style={{ margin: 0 }}>Points are set by the Club Admin after each tournament.</p>
    </>
  );
}
