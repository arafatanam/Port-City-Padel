import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api.ts';
import { Avatar } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import { MemberSearch } from './Book.tsx';
import { LEVELS, clock, hours, taka } from '../shared/rules.ts';

export type Tournament = {
  id: number; name: string; play_date: string; start_min: number; duration_min: number; format: 'pairs' | 'singles';
  min_level: number; max_level: number; entry_fee: number; max_entries: number; details: string;
  status: 'open' | 'closed' | 'finished' | 'cancelled'; entries?: number; my_entry?: number | null;
};
export type Entry = { id: number; user_id: number; partner_id: number | null; paid: number; place: number | null; points: number; name: string; level: number; partner: string | null; photo_at: number };

export const levelRange = (t: Tournament) =>
  t.min_level === t.max_level ? LEVELS[t.min_level - 1] : `${LEVELS[t.min_level - 1]} – ${LEVELS[t.max_level - 1]}`;
export const placeLabel = (n: number) => (n === 1 ? 'Winner' : n === 2 ? 'Runner-up' : n === 3 ? '3rd' : `${n}th`);
const statusText = { open: 'Sign-up open', closed: 'Sign-up closed', finished: 'Finished', cancelled: 'Cancelled' };

export default function Events({ me }: { me: Me }) {
  const [tab, setTab] = useState<'tournaments' | 'rankings'>('tournaments');
  return (
    <>
      <h1>Events</h1>
      <div className="seg" role="group" aria-label="Events section" style={{ alignSelf: 'flex-start' }}>
        <button aria-pressed={tab === 'tournaments'} onClick={() => setTab('tournaments')}>Tournaments</button>
        <button aria-pressed={tab === 'rankings'} onClick={() => setTab('rankings')}>Rankings</button>
      </div>
      {tab === 'tournaments' ? <Tournaments me={me} /> : <Rankings me={me} />}
    </>
  );
}

function Tournaments({ me }: { me: Me }) {
  const [list, setList] = useState<Tournament[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => { api<Tournament[]>('/tournaments').then(setList); }, []);
  useEffect(load, [load]);
  if (!list) return <p className="muted">Loading…</p>;
  if (!list.length) return <div className="card empty">No tournaments yet. You'll get a notification when the Club Admin announces one.</div>;
  return (
    <>
      {list.map((t) => open === t.id ? <TournamentDetail key={t.id} id={t.id} me={me} onClose={() => { setOpen(null); load(); }} /> : (
        <button key={t.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => setOpen(t.id)}>
          <span className="between">
            <span className="head" style={{ fontSize: 24 }}>{t.name}</span>
            {t.my_entry ? <span className="badge lime">You're in</span> : <span className={`badge ${t.status === 'open' ? 'blue' : ''}`}>{statusText[t.status]}</span>}
          </span>
          <span className="muted">{dayLabel(t.play_date)} · {clock(t.start_min)} · {t.format === 'pairs' ? 'Pairs' : 'Singles'} · {levelRange(t)}</span>
          <span className="muted small">{t.entries}/{t.max_entries} {t.format === 'pairs' ? 'pairs' : 'players'}{t.entry_fee ? ` · entry ${taka(t.entry_fee)}` : ' · free'}</span>
        </button>
      ))}
    </>
  );
}

function TournamentDetail({ id, me, onClose }: { id: number; me: Me; onClose: () => void }) {
  const [t, setT] = useState<(Tournament & { entries: Entry[] }) | null>(null);
  const [partner, setPartner] = useState<{ id?: number; name: string } | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => { api(`/tournaments/${id}`).then(setT); }, [id]);
  useEffect(load, [load]);
  if (!t) return <p className="muted">Loading…</p>;

  const mine = t.entries.find((e) => e.user_id === me.id || e.partner_id === me.id);
  const fits = me.level >= t.min_level && me.level <= t.max_level;
  const full = t.entries.length >= t.max_entries;
  const run = (p: Promise<unknown>) => { setErr(''); p.then(load).catch((e) => setErr(e.message)); };
  const enter = () => run(api(`/tournaments/${id}/enter`, { body: partner?.id ? { partner_id: partner.id } : { partner_name: partner?.name ?? partnerName } }));

  return (
    <section className="stack" style={{ gap: 14 }}>
      <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onClose}>← All tournaments</button>
      <div className="hero">
        <span className="badge blue" style={{ alignSelf: 'flex-start' }}>{statusText[t.status]}</span>
        <h1>{t.name}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>{dayLabel(t.play_date)} · {clock(t.start_min)} – {clock(t.start_min + t.duration_min)} ({hours(t.duration_min)}) · O2 Padel</span>
        <span className="muted" style={{ color: '#b9c6da' }}>{t.format === 'pairs' ? 'Pairs' : 'Singles'} · {levelRange(t)} · {t.entry_fee ? `entry ${taka(t.entry_fee)}${t.format === 'pairs' ? ' per pair' : ''}` : 'free entry'}</span>
        {t.details && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{t.details}</p>}
      </div>

      {t.status === 'open' && !mine && (
        <div className="card">
          <h2>Sign up</h2>
          {!fits ? <span className="muted">This one is for {levelRange(t)} players.</span> : full ? <span className="muted">Full. Check back in case someone withdraws.</span> : (
            <>
              {t.format === 'pairs' && (partner ? (
                <div className="between"><span>Partner: <b>{partner.name}</b></span><button className="btn ghost small" onClick={() => setPartner(null)}>Change</button></div>
              ) : (
                <>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>Your partner</span>
                  <MemberSearch taken={[me.id]} onPick={(m) => setPartner(m)} placeholder="Search a member" />
                  <input className="input" placeholder="…or type their name" aria-label="Partner name" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} />
                </>
              ))}
              <button className="btn" disabled={t.format === 'pairs' && !partner && partnerName.trim().length < 2} onClick={enter}>
                Sign up{t.entry_fee ? ` · pay ${taka(t.entry_fee)} at the desk` : ''}
              </button>
            </>
          )}
        </div>
      )}
      {mine && t.status === 'open' && mine.user_id === me.id && (
        <button className="btn ghost" onClick={() => confirm('Withdraw from this tournament?') && run(api(`/tournaments/${id}/enter`, { method: 'DELETE' }))}>Withdraw</button>
      )}
      {err && <p className="error" role="alert">{err}</p>}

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

type Rank = { id: number; name: string; level: number; points: number; wins: number; played: number };

function Rankings({ me }: { me: Me }) {
  const [list, setList] = useState<Rank[] | null>(null);
  useEffect(() => { api<Rank[]>('/rankings').then(setList); }, []);
  if (!list) return <p className="muted">Loading…</p>;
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
