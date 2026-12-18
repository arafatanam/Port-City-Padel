import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api.ts';
import { go } from '../ui.tsx';
import { LEVELS, MAX_PLAYERS, clock, hours, taka } from '../shared/rules.ts';

type Row = { id: number; play_date: string; start_min: number; duration_min: number; status: string; held_until: number | null; host_id: number; open_spots: number };
type Spot = { id: number; min_level: number; booking_id: number; play_date: string; start_min: number; duration_min: number; court_price: number; discount: number; host_name: string; players: number };
type Wait = { id: number; play_date: string; start_min: number; duration_min: number; notified: number };

export const dayLabel = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;

export default function Home({ me }: { me: Me }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [waits, setWaits] = useState<Wait[]>([]);
  const [err, setErr] = useState('');
  const [hideTip, setHideTip] = useState(localStorage.getItem('hideInstallTip') === '1');
  const load = useCallback(() => {
    api<Row[]>('/bookings/mine').then(setRows).catch(() => setRows([]));
    api<Spot[]>('/spots').then(setSpots).catch(() => {});
    api<Wait[]>('/waitlist').then(setWaits).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const live = rows?.filter((r) => r.status === 'confirmed' || (r.held_until ?? 0) > Date.now());

  async function join(s: Spot) {
    setErr('');
    try { const r = await api<{ booking_id: number }>(`/spots/${s.id}/join`, { body: {} }); go(`#/b/${r.booking_id}`); }
    catch (e) { setErr((e as Error).message); load(); }
  }

  return (
    <>
      <section className="hero">
        <h1>Hi {me.name.split(' ')[0]}</h1>
        <p className="muted" style={{ margin: 0, color: '#b9c6da' }}>O2 Padel · Oxygen Sports Zone · open 12 PM – 1 AM</p>
        <a className="btn" href="#/book">Book a court</a>
        {me.credit > 0 && <span className="badge lime" style={{ alignSelf: 'flex-start' }}>{taka(me.credit)} credit ready to use</span>}
      </section>

      {!installed && !hideTip && (
        <section className="card">
          <div className="between"><h2>Add to home screen</h2>
            <button className="btn ghost small" onClick={() => { localStorage.setItem('hideInstallTip', '1'); setHideTip(true); }}>Hide</button>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {isIos
              ? 'In Safari, tap the Share button, then "Add to Home Screen". It opens like an app.'
              : 'In Chrome, tap ⋮ then "Install app" (or "Add to Home screen").'}
          </p>
        </section>
      )}

      <section className="stack">
        <h2>Your games</h2>
        {rows === null ? <p className="muted">Loading…</p> : !live?.length ? (
          <div className="card empty">No games yet. Book a court, or join an open game below.</div>
        ) : live.map((r) => (
          <a key={r.id} href={`#/b/${r.id}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="between">
              <span className="head" style={{ fontSize: 24 }}>{dayLabel(r.play_date)} · {clock(r.start_min)}</span>
              {r.status === 'held' ? <span className="badge warn">Deposit check</span> : <span className="badge lime">Confirmed</span>}
            </div>
            <span className="muted">
              {hours(r.duration_min)}{r.host_id === me.id ? ' · You are the host' : ''}
              {r.open_spots ? ` · looking for ${r.open_spots} more` : ''}
            </span>
          </a>
        ))}
      </section>

      <section className="stack">
        <h2>Open games for you</h2>
        {err && <p className="error" role="alert">{err}</p>}
        {spots.length === 0 ? (
          <div className="card empty">No open spots right now. When a host needs a {LEVELS[me.level - 1]} player, you'll get an email.</div>
        ) : spots.map((s) => (
          <div key={s.id} className="card">
            <div className="between">
              <span className="head" style={{ fontSize: 24 }}>{dayLabel(s.play_date)} · {clock(s.start_min)}</span>
              <span className="badge blue">{LEVELS[s.min_level - 1]}+</span>
            </div>
            <span className="muted">{hours(s.duration_min)} · {s.host_name} has {s.players} of {MAX_PLAYERS} · about {taka(Math.round((s.court_price - s.discount) / MAX_PLAYERS))} each</span>
            <div className="row">
              <a className="btn ghost" href={`#/b/${s.booking_id}`}>See game</a>
              <button className="btn" onClick={() => join(s)}>Join</button>
            </div>
          </div>
        ))}
      </section>

      {waits.length > 0 && (
        <section className="stack">
          <h2>Your waitlist</h2>
          {waits.map((w) => (
            <div key={w.id} className="card" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <span style={{ flex: 1 }}>
                <b>{dayLabel(w.play_date)} · {clock(w.start_min)}</b><br />
                <span className="muted small">{hours(w.duration_min)} · {w.notified ? 'It freed up! Book it fast.' : "We'll email you if it frees up."}</span>
              </span>
              <button className="btn ghost small" onClick={() => api(`/waitlist/${w.id}`, { method: 'DELETE' }).then(load)}>Remove</button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
