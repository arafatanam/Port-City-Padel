import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type Booking, type Me } from '../api.ts';
import { BookingBody } from './Booking.tsx';
import { dayLabel } from './Home.tsx';
import { SlotGrid } from './Book.tsx';
import { AdminPlayers, AdminPromos, AdminTournaments } from './Admin.tsx';
import { addDays, BOOK_AHEAD_DAYS, clock, hours, taka, todayPlayDate } from '../shared/rules.ts';

type Tab = 'day' | 'pending' | 'prices' | 'players' | 'promos' | 'tournaments';
const TABS: [Tab, string, boolean][] = [
  ['day', 'Day', false], ['pending', 'Deposits', false], ['prices', 'Prices', false],
  ['players', 'Players', true], ['promos', 'Promo codes', true], ['tournaments', 'Tournaments', true],
];

export default function Manage({ me }: { me: Me }) {
  const [tab, setTab] = useState<Tab>('day');
  const admin = me.role === 'club_admin';
  const [settings, setSettings] = useState<Record<string, string> | null>(null);
  const loadSettings = useCallback(() => { api('/settings').then(setSettings); }, []);
  useEffect(loadSettings, [loadSettings]);

  return (
    <>
      <h1>{admin ? 'Club desk' : 'Court desk'}</h1>
      <div className="chips" role="group" aria-label="Desk section">
        {TABS.filter(([, , adminOnly]) => admin || !adminOnly).map(([k, label]) => (
          <button key={k} className="chip" aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'day' && settings && <Day settings={settings} />}
      {tab === 'pending' && <Pending />}
      {tab === 'prices' && settings && <Prices settings={settings} onSaved={loadSettings} />}
      {tab === 'players' && admin && <AdminPlayers me={me} />}
      {tab === 'promos' && admin && <AdminPromos />}
      {tab === 'tournaments' && admin && <AdminTournaments />}
    </>
  );
}

function Day({ settings }: { settings: Record<string, string> }) {
  const today = todayPlayDate();
  const days = useMemo(() => Array.from({ length: BOOK_AHEAD_DAYS + 2 }, (_, i) => addDays(today, i - 1)), [today]);
  const [date, setDate] = useState(today);
  const [list, setList] = useState<Booking[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => { api<Booking[]>(`/manage/day?date=${date}`).then(setList); }, [date]);
  useEffect(() => { setList(null); load(); }, [load]);

  return (
    <>
      <div className="chips">
        {days.map((d) => (
          <button key={d} className="chip" aria-pressed={d === date} onClick={() => { setDate(d); setOpen(null); }}>
            {d === today ? 'Today' : dayLabel(d).split(' ')[0]}<small>{dayLabel(d).split(' ').slice(1).join(' ')}</small>
          </button>
        ))}
      </div>
      <label className="between">
        <span className="muted">{dayLabel(date)} · or pick any date</span>
        <input className="input" type="date" style={{ width: 170 }} value={date} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setOpen(null); } }} />
      </label>
      {open === null && <BlockCourt date={date} onDone={load} />}
      {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <div className="card empty">No bookings on {dayLabel(date)}.</div> : (
        list.map((b) => {
          const due = b.players.reduce((a, p) => a + (p.paid || p.status === 'left' ? 0 : p.due), 0);
          return open === b.id ? (
            <div key={b.id} className="stack" style={{ gap: 14 }}>
              <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(null)}>← All bookings</button>
              <BookingBody b={b} me={null} staff settings={settings} reload={load} />
            </div>
          ) : open === null ? (
            <button key={b.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => setOpen(b.id)}>
              <span className="between">
                <span className="head" style={{ fontSize: 24 }}>{clock(b.start_min)} – {clock(b.start_min + b.duration_min)}</span>
                {b.kind === 'block' ? <span className="badge blue">Blocked</span> : b.status === 'held' ? <span className="badge warn">Deposit</span> : due > 0 ? <span className="badge blue">{taka(due)} to collect</span> : <span className="badge lime">All paid</span>}
              </span>
              <span className="muted">{hours(b.duration_min)} · {b.kind === 'block' ? b.label : b.players.filter((p) => p.status !== 'left').map((p) => p.name.split(' ')[0]).join(', ')}{b.spots.length ? ` · ${b.spots.length} open spot${b.spots.length > 1 ? 's' : ''}` : ''}</span>
            </button>
          ) : null;
        })
      )}
    </>
  );
}

function Pending() {
  const [list, setList] = useState<Booking[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<Booking[]>('/manage/pending').then(setList); }, []);
  useEffect(load, [load]);
  const act = (id: number, what: 'confirm' | 'reject') =>
    api(`/manage/bookings/${id}/${what}`, { body: {} }).then(load).catch((e) => { setErr(e.message); load(); });

  if (!list) return <p className="muted">Loading…</p>;
  if (!list.length) return <div className="card empty">No deposits waiting. New ones show up here.</div>;
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {list.map((b) => (
        <section key={b.id} className="card">
          <div className="between">
            <span className="head" style={{ fontSize: 22 }}>{dayLabel(b.play_date)} · {clock(b.start_min)}</span>
            <span className="muted small">until {new Date(b.held_until!).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}</span>
          </div>
          <div className="lines">
            <div className="between"><span>Host</span><span>{b.players[0]?.name} · {b.players[0]?.phone}</span></div>
            <div className="between"><span>Should receive</span><span>{taka(b.deposit - b.credit_used)}</span></div>
            <div className="between"><span>TrxID</span><span style={{ fontFamily: 'monospace', fontSize: 17 }}>{b.deposit_trx}</span></div>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Check the bKash app for this TrxID and amount before confirming.</p>
          <div className="row">
            <button className="btn danger" onClick={() => confirm('Release this slot? The host is notified.') && act(b.id, 'reject')}>Not found</button>
            <button className="btn" onClick={() => act(b.id, 'confirm')}>Received</button>
          </div>
        </section>
      ))}
    </>
  );
}

function Prices({ settings, onSaved }: { settings: Record<string, string>; onSaved: () => void }) {
  const [v, setV] = useState(settings);
  const [msg, setMsg] = useState('');
  const fields: [string, string, string][] = [
    ['hourly_rate', 'Court price per hour (৳)', 'numeric'],
    ['racket_price', 'Racket rent per booking (৳)', 'numeric'],
    ['ball_price', 'Balls, per can/set (৳)', 'numeric'],
    ['bkash_number', 'Club bKash number', 'tel'],
    ['tutorial_ios', 'iPhone install video link', 'url'],
    ['tutorial_android', 'Android install video link', 'url'],
  ];
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    try { await api('/manage/settings', { method: 'PUT', body: v }); setMsg('Saved.'); onSaved(); } catch (x) { setMsg((x as Error).message); }
  }
  return (
    <form className="card" onSubmit={save}>
      {fields.map(([k, label, mode]) => (
        <div key={k} className="field">
          <label htmlFor={k}>{label}</label>
          <input id={k} className="input" inputMode={mode as 'numeric'} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value.trim() })} />
        </div>
      ))}
      <p className="muted small" style={{ margin: 0 }}>New prices apply to new bookings. Existing bookings keep their price.</p>
      {msg && <p className="muted" role="status">{msg}</p>}
      <button className="btn">Save prices</button>
    </form>
  );
}

function BlockCourt({ date, onDone }: { date: string; onDone: () => void }) {
  const [openForm, setOpenForm] = useState(false);
  const [dur, setDur] = useState(60);
  const [start, setStart] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<{ start_min: number; duration_min: number }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (openForm) { setStart(null); api(`/availability?date=${date}`).then(setBusy); } }, [openForm, date, dur]);
  async function save() {
    setErr('');
    try { await api('/manage/blocks', { body: { date, start_min: start, duration_min: dur, label } }); setOpenForm(false); setLabel(''); onDone(); }
    catch (e) { setErr((e as Error).message); }
  }
  if (!openForm) return <button className="btn ghost" onClick={() => setOpenForm(true)}>Block the court (tournament, maintenance…)</button>;
  return (
    <section className="card" aria-label="Block the court">
      <div className="between"><h2>Block the court</h2><button className="btn ghost small" onClick={() => setOpenForm(false)}>Close</button></div>
      <input className="input" placeholder="Reason, e.g. Tournament" aria-label="Reason" value={label} onChange={(e) => setLabel(e.target.value)} />
      <div className="chips">
        {[60, 90, 120, 180, 240, 360, 780].map((d) => <button key={d} className="chip" aria-pressed={d === dur} onClick={() => setDur(d)}>{d === 780 ? 'All day' : hours(d)}</button>)}
      </div>
      {busy && <SlotGrid date={date} dur={dur} busy={busy} value={start} onPick={setStart} />}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={start === null || label.trim().length < 2} onClick={save}>Block {start !== null ? `${clock(start)} – ${clock(start + dur)}` : ''}</button>
    </section>
  );
}
