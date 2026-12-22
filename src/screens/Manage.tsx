import { useEffect, useMemo, useState } from 'react';
import { api, useGet, type Booking } from '../api.ts';
import { Back, Loading, ask, Bits } from '../ui.tsx';
import { BookingBody } from './Booking.tsx';
import { AddPlayer, MemberSearch, PlayerRow, type Other } from './Book.tsx';
import { NotificationsCard } from './Setup.tsx';
import { dayLabel } from './Home.tsx';
import { LengthCard, TimePick, range, type Slot } from './TimePick.tsx';
import { addDays, BOOK_AHEAD_DAYS, DEPOSITS_ON, MAX_PLAYERS, OPEN_MINUTES, courtPrice, clock, hours, taka, todayPlayDate, type Busy } from '../shared/rules.ts';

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
            <span className="head nowrap" style={{ fontSize: 24 }}>{range({ start: b.start_min, dur: b.duration_min })}</span>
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
        <span className="muted nowrap">Or pick a date</span>
        <input className="input" type="date" style={{ width: 170 }} value={date} onChange={(e) => { if (e.target.value) setDate(e.target.value); }} />
      </label>
      <BookFor date={date} onDone={load} />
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
            <span className="head" style={{ fontSize: 22 }}><Bits parts={[dayLabel(b.play_date), clock(b.start_min)]} /></span>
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
  const [price, setPrice] = useState(settings.court_price);
  const [minutes, setMinutes] = useState(Number(settings.court_minutes) || 60);
  const [phone, setPhone] = useState(settings.club_phone);
  const [bkash, setBkash] = useState(settings.bkash_number);
  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => setMsg('') ?? set(e.target.value.replace(/\D/g, '').slice(0, 11));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    try { await api('/manage/settings', { method: 'PUT', body: { court_price: price, court_minutes: String(minutes), club_phone: phone, ...(DEPOSITS_ON ? { bkash_number: bkash } : {}) } }); setMsg('Saved.'); onSaved(); }
    catch (x) { setMsg((x as Error).message); }
  }
  return (
    <form className="card" onSubmit={save}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: 1 }}><label htmlFor="cp">Court price (৳)</label><input id="cp" className="input" inputMode="numeric" value={price} onChange={digits(setPrice)} /></div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="cm">For</label>
          <select id="cm" className="input" value={minutes} onChange={(e) => { setMsg(''); setMinutes(Number(e.target.value)); }}>
            {Array.from({ length: 8 }, (_, i) => (i + 1) * 30).map((m) => <option key={m} value={m}>{m === 30 ? '30 minutes' : m === 60 ? '1 hour' : `${m / 60} hours`}</option>)}
          </select>
        </div>
      </div>
      <div className="times" aria-label="What players pay">
        {[60, 90, 120, 180].map((m) => (
          <span key={m} style={{ textAlign: 'center' }}><span className="muted small">{hours(m)}</span><br /><b>{taka(courtPrice(m, (Number(price) * 60) / minutes))}</b></span>
        ))}
      </div>
      <div className="field"><label htmlFor="cf">Number players call to book more</label><input id="cf" className="input" type="tel" inputMode="tel" placeholder="017XXXXXXXX" value={phone} onChange={digits(setPhone)} /></div>
      {DEPOSITS_ON && <div className="field"><label htmlFor="cb">Club bKash number</label><input id="cb" className="input" type="tel" inputMode="tel" value={bkash} onChange={digits(setBkash)} /></div>}
      <p className="muted small" role="status" style={{ margin: 0 }}>{msg || 'Existing bookings keep their price. Racket and ball prices are set when you add them to a bill.'}</p>
      <button className="btn" disabled={!Number(price)}>Save</button>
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

/** The manager books for a player who called. No booking limit here. */
function BookFor({ date, onDone }: { date: string; onDone: () => void }) {
  const [openForm, setOpenForm] = useState(false);
  const [host, setHost] = useState<Other | null>(null);
  const [others, setOthers] = useState<Other[]>([]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [busy, loadBusy] = useGet<Busy[]>(`/availability?date=${date}`);
  const [settings] = useGet<Record<string, string>>('/settings');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const close = () => { setOpenForm(false); setHost(null); setOthers([]); setSlot(null); setErr(''); };
  async function save() {
    setErr(''); setSending(true);
    try {
      await api('/bookings', { body: { host_id: host!.user_id, date, start_min: slot!.start, duration_min: slot!.dur, players: others.map((o) => ({ user_id: o.user_id, guest_name: o.guest_name, level: o.level })) } });
      close(); onDone();
    } catch (e) { setErr((e as Error).message); }
    loadBusy(); setSending(false);
  }
  if (!openForm) return <button className="btn ghost" onClick={() => { loadBusy(); setOpenForm(true); }}>Book for a player</button>;
  const taken = [host?.user_id ?? 0, ...others.map((o) => o.user_id ?? 0)];
  return (
    <section className="card reveal" aria-label="Book for a player">
      <div className="between"><h2>Book for a player</h2><button className="btn ghost small" onClick={close}>Close</button></div>
      {!host ? <MemberSearch taken={taken} onPick={(m) => setHost({ user_id: m.id, name: m.name, level: m.level, photo_at: m.photo_at })} placeholder="Who called? Search a member" /> : (
        <>
          <PlayerRow name={host.name} id={host.user_id} photo={host.photo_at} level={host.level} tag="Host" onRemove={() => setHost(null)} />
          {others.map((o, i) => <PlayerRow key={i} name={o.name} id={o.user_id} photo={o.photo_at} level={o.level} tag={o.user_id ? 'Member' : 'Guest'} onRemove={() => setOthers(others.filter((_, j) => j !== i))} />)}
          {others.length < MAX_PLAYERS - 1 && <AddPlayer taken={taken} onAdd={(o) => setOthers([...others, o])} />}
          {busy && <TimePick date={date} busy={busy} value={slot} onPick={setSlot} />}
          {busy && slot && <LengthCard busy={busy} slot={slot} onPick={setSlot} />}
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {host && <button className="btn" disabled={!slot || sending} onClick={save}>{slot ? `Book ${range(slot)} · ${taka(courtPrice(slot.dur, Number(settings?.hourly_rate || 3000)))}` : 'Pick a time'}</button>}
    </section>
  );
}

type Monthly = {
  games: number; hours: number; cancelled: number; court: number; extras: number; unpaid: number;
  busiest: { start_min: number; hours: number }[]; players: { id: number; name: string; games: number }[];
};

export function Report() {
  const [month, setMonth] = useState(() => todayPlayDate().slice(0, 7));
  const [r] = useGet<Monthly>(`/manage/report?month=${month}`);
  const move = (n: number) => { const [y, m] = month.split('-').map(Number); setMonth(new Date(Date.UTC(y, m - 1 + n)).toISOString().slice(0, 7)); };
  const title = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <>
      <div className="between">
        <button className="btn ghost small" onClick={() => move(-1)} aria-label="Previous month">←</button>
        <b>{title}</b>
        <button className="btn ghost small" disabled={month >= todayPlayDate().slice(0, 7)} onClick={() => move(1)} aria-label="Next month">→</button>
      </div>
      {!r ? <Loading rows={3} /> : r.games + r.cancelled === 0 ? <div className="card empty">No games in {title}.</div> : (
        <>
          <section className="hero">
            <span className="muted" style={{ color: '#b9c6da' }}>Received</span>
            <h1>{taka(r.court + r.extras - r.unpaid)}</h1>
            {r.unpaid > 0 && <a className="badge warn" style={{ alignSelf: 'flex-start', textDecoration: 'none' }} href="#/payments">{taka(r.unpaid)} still to collect</a>}
          </section>
          <section className="card">
            <h2>Income</h2>
            <div className="lines">
              <div className="between"><span>Court</span><span>{taka(r.court)}</span></div>
              <div className="between"><span>Rackets, balls, other</span><span>{taka(r.extras)}</span></div>
              <div className="between total"><span>Total billed</span><span>{taka(r.court + r.extras)}</span></div>
            </div>
            <span className="muted small">{r.games} {r.games === 1 ? 'game' : 'games'} · {r.hours}h played · {r.cancelled} cancelled. Tournament entry fees are not included.</span>
          </section>
          {r.busiest.length > 0 && (
            <section className="card">
              <h2>Busiest hours</h2>
              <div className="lines">{r.busiest.map((h) => <div key={h.start_min} className="between"><span>{range({ start: h.start_min, dur: 60 })}</span><span>{h.hours}h played</span></div>)}</div>
            </section>
          )}
          {r.players.length > 0 && (
            <section className="card">
              <h2>Most active players</h2>
              <div className="lines">{r.players.map((p) => <div key={p.id} className="between"><span>{p.name}</span><span>{p.games} {p.games === 1 ? 'game' : 'games'}</span></div>)}</div>
            </section>
          )}
        </>
      )}
    </>
  );
}
