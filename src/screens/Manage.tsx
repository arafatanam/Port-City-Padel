import { useEffect, useMemo, useState } from 'react';
import { api, useGet, type Booking } from '../api.ts';
import { Back, Loading, ask } from '../ui.tsx';
import { BookingBody } from './Booking.tsx';
import { NotificationsCard } from './Setup.tsx';
import { dayLabel } from './Home.tsx';
import { LengthCard, TimePick, range, type Slot } from './TimePick.tsx';
import { addDays, BOOK_AHEAD_DAYS, DEPOSITS_ON, OPEN_MINUTES, clock, hours, taka, todayPlayDate, type Busy } from '../shared/rules.ts';

function Badge({ b }: { b: Booking }) {
  const due = b.players.reduce((a, p) => a + (p.paid || p.status === 'left' ? 0 : p.due), 0);
  const left = b.start_at - Date.now();
  if (b.kind === 'block') return <span className="badge blue">Blocked</span>;
  if (b.status === 'held') return <span className="badge warn">Deposit</span>;
  if (b.finished_at) return due > 0 ? <span className="badge warn">{taka(due)} to collect</span> : <span className="badge lime">Paid</span>;
  if (left <= 0) return Date.now() < b.start_at + b.duration_min * 60_000 ? <span className="badge blue">Playing</span> : <span className="badge warn">Finish slot</span>;
  if (b.coming) return <span className="badge lime">Coming</span>;
  return left <= 60 * 60_000 ? <span className="badge warn">Call now</span> : <span className="badge">Booked</span>;
}

/** Games as cards; tapping one opens it in place of the list. */
function Games({ list, load, day, children, empty }: { list: Booking[] | null; load: () => void; day?: boolean; children?: React.ReactNode; empty: string }) {
  const [settings, loadSettings] = useGet<Record<string, string>>('/settings');
  const [open, setOpen] = useState<number | null>(null);
  const [last, setLast] = useState<Booking>(); // keeps a game on screen after it leaves the list (just paid)
  const opened = open === null ? undefined : list?.find((b) => b.id === open) ?? last;
  useEffect(() => { if (open !== null) api<Booking>(`/bookings/${open}`).then(setLast).catch(() => {}); }, [open, list]);
  if (opened && opened.id === open) {
    return (
      <>
        <Back onClick={() => setOpen(null)} label="All games" />
        <BookingBody b={opened} me={null} staff settings={settings ?? undefined} reload={() => { load(); loadSettings(); }} />
      </>
    );
  }
  return (
    <>
      {children}
      {list === null ? <Loading /> : list.length === 0 ? <div className="card empty">{empty}</div> : list.map((b) => (
        <button key={b.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => { setLast(b); setOpen(b.id); }}>
          <span className="between">
            <span className="head" style={{ fontSize: 24 }}>{range({ start: b.start_min, dur: b.duration_min })}</span>
            <Badge b={b} />
          </span>
          <span className="muted">{day ? '' : `${dayLabel(b.play_date)} · `}{hours(b.duration_min)} · {b.kind === 'block' ? b.label : b.players.filter((p) => p.status !== 'left').map((p) => p.name.split(' ')[0]).join(', ')}{b.spots.length ? ` · ${b.spots.length} open spot${b.spots.length > 1 ? 's' : ''}` : ''}</span>
        </button>
      ))}
    </>
  );
}

/** The court, day by day. */
export function Day() {
  const today = todayPlayDate();
  const days = useMemo(() => Array.from({ length: BOOK_AHEAD_DAYS + 2 }, (_, i) => addDays(today, i - 1)), [today]);
  const [date, setDate] = useState(today);
  const [list, load] = useGet<Booking[]>(`/manage/day?date=${date}`);
  return (
    <Games key={date} list={list} load={load} day empty={`No bookings on ${dayLabel(date)}.`}>
      <NotificationsCard missing="the reminders to call each host" />
      <div className="chips">
        {days.map((d) => (
          <button key={d} className="chip" aria-pressed={d === date} onClick={() => setDate(d)}>
            {d === today ? 'Today' : dayLabel(d).split(' ')[0]}<small>{dayLabel(d).split(' ').slice(1).join(' ')}</small>
          </button>
        ))}
      </div>
      <label className="between">
        <span className="muted">{dayLabel(date)} · or pick any date</span>
        <input className="input" type="date" style={{ width: 170 }} value={date} onChange={(e) => { if (e.target.value) setDate(e.target.value); }} />
      </label>
      <BlockCourt date={date} onDone={load} />
    </Games>
  );
}

/** Every game that started and isn't finished or fully paid, from any day. */
export function Payments() {
  const [list, load] = useGet<Booking[]>('/manage/open');
  return <Games list={list} load={load} empty="Nothing to collect. Games show up here once they start, until everyone has paid." />;
}

export function Pending() {
  const [list, load] = useGet<Booking[]>('/manage/pending');
  const [err, setErr] = useState('');
  const act = (id: number, what: 'confirm' | 'reject') =>
    api(`/manage/bookings/${id}/${what}`, { body: {} }).then(load).catch((e) => { setErr(e.message); load(); });

  if (!list) return <Loading />;
  if (!list.length) return <div className="card empty">No deposits waiting. New ones show up here.</div>;
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {list.map((b) => (
        <section key={b.id} className="card">
          <div className="between">
            <span className="head" style={{ fontSize: 22 }}>{dayLabel(b.play_date)} · {clock(b.start_min)}</span>
            <span className="muted small">until {new Date(b.held_until!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
          </div>
          <div className="lines">
            <div className="between"><span>Host</span><span>{b.players[0]?.name} · {b.players[0]?.phone}</span></div>
            <div className="between"><span>Should receive</span><span>{taka(b.deposit - b.credit_used)}</span></div>
            <div className="between"><span>TrxID</span><span style={{ fontFamily: 'monospace', fontSize: 17 }}>{b.deposit_trx}</span></div>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Check the bKash app for this TrxID and amount before confirming.</p>
          <div className="row">
            <button className="btn danger" onClick={async () => (await ask('Release this slot? The host is notified.', 'Release slot')) && act(b.id, 'reject')}>Not found</button>
            <button className="btn" onClick={() => act(b.id, 'confirm')}>Received</button>
          </div>
        </section>
      ))}
    </>
  );
}

export function Prices() {
  const [settings, reload] = useGet<Record<string, string>>('/settings');
  const [msg, setMsg] = useState('');
  if (!settings) return <Loading rows={3} />;
  return <PriceForm key={JSON.stringify(settings)} settings={settings} msg={msg} setMsg={setMsg} onSaved={reload} />; // key: show new prices if they changed elsewhere
}

function PriceForm({ settings, msg, setMsg, onSaved }: { settings: Record<string, string>; msg: string; setMsg: (m: string) => void; onSaved: () => void }) {
  const [v, setV] = useState(settings);
  const fields: [string, string, string][] = [
    ['hourly_rate', 'Court price per hour (৳)', 'numeric'],
    ['racket_price', 'Racket rent, each (৳)', 'numeric'],
    ['ball_price', 'Ball, each (৳)', 'numeric'],
    ...(DEPOSITS_ON ? [['bkash_number', 'Club bKash number', 'tel'] as [string, string, string]] : []),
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
  const [slot, setSlot] = useState<Slot | null>(null);
  const [label, setLabel] = useState('');
  const [busy, loadBusy] = useGet<Busy[]>(`/availability?date=${date}`);
  const [err, setErr] = useState('');
  async function save() {
    setErr('');
    try { await api('/manage/blocks', { body: { date, start_min: slot!.start, duration_min: slot!.dur, label } }); setOpenForm(false); setLabel(''); setSlot(null); onDone(); loadBusy(); }
    catch (e) { setErr((e as Error).message); }
  }
  if (!openForm) return <button className="btn ghost" onClick={() => { loadBusy(); setOpenForm(true); }}>Block the court</button>;
  return (
    <section className="card reveal" aria-label="Block the court">
      <div className="between"><h2>Block the court</h2><button className="btn ghost small" onClick={() => setOpenForm(false)}>Close</button></div>
      <input className="input" placeholder="Reason, e.g. Tournament" aria-label="Reason" value={label} onChange={(e) => setLabel(e.target.value)} />
      {busy?.length === 0 && <button className="btn ghost small" aria-pressed={slot?.dur === OPEN_MINUTES} onClick={() => setSlot({ start: 0, dur: OPEN_MINUTES })}>All day</button>}
      {busy && <TimePick date={date} busy={busy} value={slot} onPick={setSlot} />}
      {busy && slot && <LengthCard busy={busy} slot={slot} onPick={setSlot} />}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!slot || label.trim().length < 2} onClick={save}>{slot ? `Block ${range(slot)}` : 'Pick a time'}</button>
    </section>
  );
}
