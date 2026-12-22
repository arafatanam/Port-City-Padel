import { useEffect, useState } from 'react';
import { api, useGet, type Booking, type Me } from '../api.ts';
import { Avatar, LevelRow, Loading, ask, go, Bits } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import { DayPicker, SlotGrid } from './Book.tsx';
import {
  LEVELS, MAX_PLAYERS, OPEN_MINUTES, STEP, FREE_DROP_MINUTES, SPOT_CLOSE_MINUTES, cancelGivesCredit, canDropFree, canReschedule, spotsOpen,
  clock, hours, taka, type Busy,
} from '../shared/rules.ts';

export default function BookingView({ id, me, onChange }: { id: number; me: Me; onChange: () => void }) {
  const [b, load, err] = useGet<Booking>(`/bookings/${id}`);
  if (!b) return err ? <div className="card empty">{err}</div> : <Loading rows={3} />;
  return (
    <>
      <a href="#/" className="muted small" style={{ textDecoration: 'none' }}>← Home</a>
      <BookingBody b={b} me={me} staff={false} reload={() => { load(); onChange(); }} />
    </>
  );
}

export function StatusBadge({ b }: { b: Booking }) {
  if (b.kind === 'block') return <span className="badge blue">Court blocked</span>;
  if (b.status === 'held') return <span className="badge warn">Checking deposit</span>;
  if (b.finished_at) return <span className="badge">Finished</span>;
  if (b.status === 'confirmed') return <span className="badge lime">Confirmed</span>;
  return <span className="badge">{b.status === 'cancelled' ? 'Cancelled' : 'Released'}</span>;
}

export function BookingBody({ b, me, staff, reload, settings }: {
  b: Booking; me: Me | null; staff: boolean; reload: () => void; settings?: Record<string, string>;
}) {
  const [err, setErr] = useState('');
  const [spotLevel, setSpotLevel] = useState(me?.level ?? 1);
  const amHost = me?.id === b.host_id;
  const active = b.status === 'held' || b.status === 'confirmed';
  const future = b.start_at > Date.now();
  const mine = b.players.find((p) => p.user_id === me?.id && p.status === 'in');
  const owing = b.players.filter((p) => p.status !== 'left' && !p.paid).reduce((a, p) => a + p.due, 0);
  const total = b.court_price - b.discount + b.extras.reduce((a, e) => a + e.amount, 0);
  const host = b.players[0];
  const myBill = b.players.find((p) => p.user_id === me?.id && p.status !== 'left' && !p.paid);
  const run = (p: Promise<unknown>) => { setErr(''); return p.then(reload).catch((e) => setErr(e.message)); };

  const togglePaid = (pid: number, paid: boolean) => run(api(`/manage/players/${pid}/paid`, { method: 'PUT', body: { paid } }));

  if (b.kind === 'block') {
    return (
      <section className="hero">
        <StatusBadge b={b} />
        <h1>{clock(b.start_min)} – {clock(b.start_min + b.duration_min)}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>{b.label}</span>
        {staff && active && (
          <button className="btn danger" onClick={async () => (await ask('Remove this block and free the court?', 'Remove block')) && run(api(`/manage/blocks/${b.id}`, { method: 'DELETE' }))}>Remove block</button>
        )}
        {err && <p className="error" role="alert">{err}</p>}
      </section>
    );
  }

  async function cancel() {
    const credit = b.status === 'confirmed' ? cancelGivesCredit(b.start_at) : true;
    const msg = !b.deposit ? 'Cancel this booking? Everyone in the game is notified.' : credit
      ? 'Cancel this booking? Your deposit comes back as credit. Everyone in the game is notified.'
      : 'Less than 1 hour to go: the deposit will NOT come back. Cancel anyway?';
    if (!(await ask(msg, 'Cancel booking'))) return;
    try { await api(`/bookings/${b.id}/cancel`, { body: {} }); reload(); go('#/'); } catch (e) { setErr((e as Error).message); }
  }

  async function leave() {
    const msg = canDropFree(b.start_at)
      ? "Drop out of this game? You won't owe anything, and the host is notified."
      : `Less than ${FREE_DROP_MINUTES} minutes to go. Your spot opens to others, but you still owe your share unless someone takes it. Drop out anyway?`;
    if (!(await ask(msg, 'Drop out'))) return;
    try { await api(`/bookings/${b.id}/leave`, { body: {} }); reload(); go('#/'); } catch (e) { setErr((e as Error).message); }
  }

  const joinable = !mine && !amHost && !staff && me && b.status === 'confirmed' && spotsOpen(b.start_at)
    ? b.spots.filter((s) => s.min_level <= me.level).sort((x, y) => y.min_level - x.min_level)[0] : undefined;

  return (
    <>
      <section className="hero">
        <div className="between"><StatusBadge b={b} /><span className="muted small">#{b.id}</span></div>
        <h1><Bits parts={[dayLabel(b.play_date), clock(b.start_min)]} /></h1>
        <span className="muted" style={{ color: '#b9c6da' }}>to {clock(b.start_min + b.duration_min)} · {hours(b.duration_min)} · O2 Padel</span>
        {b.status === 'held' && !staff && (
          <span className="small" style={{ color: '#ffd98a' }}>The Court Manager is checking the bKash deposit. If it isn't confirmed by {new Date(b.held_until!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, the slot is released.</span>
        )}
        {b.finished_at && myBill && myBill.due > 0 && (
          <span><b>Your share is {taka(myBill.due)}.</b> Pay at the centre: scan the bKash QR code or pay cash.</span>
        )}
        {joinable && (
          <button className="btn" onClick={() => run(api(`/spots/${joinable.id}/join`, { body: {} }))}>Join this game</button>
        )}
      </section>

      {staff && b.status === 'confirmed' && !b.finished_at && (future || !b.coming) && (
        <section className="card" aria-label="Call the host">
          <div className="between">
            <h2>{b.coming ? "They're coming" : 'Are they coming?'}</h2>
            {b.coming > 0 && <button className="btn ghost small" onClick={() => run(api(`/manage/bookings/${b.id}/coming`, { method: 'PUT', body: { coming: false } }))}>Undo</button>}
          </div>
          {!b.coming && (
            <>
              <span className="muted">Call {host.name} on {host.phone} about 30 minutes before the game.</span>
              <div className="row">
                <a className="btn ghost" href={`tel:${host.phone}`}>Call</a>
                <a className="btn ghost" style={{ width: 'auto' }} href={`sms:${host.phone}?body=${encodeURIComponent(`Port City Padel: are you coming for your ${clock(b.start_min)} game today? Please reply YES or NO.`)}`}>Text</a>
              </div>
              <div className="row">
                <button className="btn danger" onClick={async () => (await ask(`Cancel ${host.name}'s game because they're not coming? The players are notified and the slot opens for others.`, 'Cancel the slot')) && run(api(`/manage/bookings/${b.id}/cancel`, { body: { reason: 'not_coming' } }))}>Not coming</button>
                <button className="btn" onClick={() => run(api(`/manage/bookings/${b.id}/coming`, { method: 'PUT', body: { coming: true } }))}>Coming</button>
              </div>
            </>
          )}
        </section>
      )}

      <section className="card" aria-label="Players and shares">
        <div className="between"><h2>Who pays what</h2><span className="muted small">{b.plays} of {MAX_PLAYERS} playing</span></div>
        {b.players.map((p) => {
          const gone = p.status !== 'in';
          return (
            <div key={p.id} className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 10, opacity: p.status === 'left' ? 0.5 : 1 }}>
              <div className="row">
                <Avatar name={p.name} id={p.user_id} photo={p.photo_at} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontWeight: 700, display: 'block', textDecoration: gone ? 'line-through' : undefined }}>{p.name}{p.user_id === me?.id ? ' (you)' : ''}</span>
                  <span className="muted small">{LEVELS[p.level - 1]} · {p.is_host ? 'Host' : p.user_id ? 'Member' : 'Guest'}{staff && p.phone && <> · <a className="phone" href={`tel:${p.phone}`}>{p.phone}</a></>}</span>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <span style={{ fontWeight: 800, display: 'block' }}>{taka(p.due)}</span>
                  {p.status === 'late' ? <span className="badge warn">Dropped late</span>
                    : p.status === 'left' ? <span className="muted small">dropped out</span>
                    : p.paid ? <span className="badge lime">Paid</span>
                    : p.is_host && b.deposit > 0 ? <span className="muted small">{b.status === 'held' ? 'deposit in check' : 'deposit paid'}</span> : null}
                </span>
              </div>
              {staff && b.finished_at && p.due > 0 && p.status !== 'left' && (
                <button className="btn ghost small" style={{ alignSelf: 'flex-end' }} onClick={() => togglePaid(p.id, !p.paid)}>{p.paid ? 'Undo paid' : 'Mark paid'}</button>
              )}
            </div>
          );
        })}
        {b.spots.map((s) => (
          <div key={s.id} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            <span className="avatar" style={{ border: '1px dashed var(--muted)', background: 'transparent' }}>?</span>
            <span style={{ flex: 1 }}>
              <span style={{ fontWeight: 700, display: 'block' }}>Open spot</span>
              <span className="muted small">{LEVELS[s.min_level - 1]} or higher{s.replaces_player_id ? ' · replaces a late drop-out' : ''}</span>
            </span>
            {amHost && active && <button className="btn ghost small" onClick={() => run(api(`/bookings/${b.id}/spots/${s.id}`, { method: 'DELETE' }))}>Remove</button>}
          </div>
        ))}
      </section>

      {amHost && active && future && b.plays + b.spots.length < MAX_PLAYERS && (
        spotsOpen(b.start_at) ? (
          <section className="card" aria-label="Find a player">
            <h2>Find {b.plays + b.spots.length === MAX_PLAYERS - 1 ? 'a 4th' : 'another'} player</h2>
            <LevelRow value={spotLevel} onChange={setSpotLevel} label="Level you're looking for" suffix=" or higher" />
            <button className="btn" onClick={() => run(api(`/bookings/${b.id}/spots`, { body: { min_level: spotLevel } }))}>
              Notify {LEVELS[spotLevel - 1]}+ players
            </button>
            <span className="muted small">Spots close {SPOT_CLOSE_MINUTES} minutes before the game.</span>
          </section>
        ) : b.status === 'confirmed' && canReschedule(b.start_at, b.plays) ? <Reschedule b={b} onDone={reload} /> : null
      )}

      <section className="card" aria-label="Bill">
        <h2>Bill</h2>
        <div className="lines">
          <div className="between"><span>Court · {hours(b.duration_min)}</span><span>{taka(b.court_price)}</span></div>
          {b.discount > b.club_discount && <div className="between"><span>Promo</span><span>−{taka(b.discount - b.club_discount)}</span></div>}
          {b.club_discount > 0 && <div className="between"><span>Discount{b.off_kind === 'percent' ? ` ${b.off_value}%` : ''}</span><span>−{taka(b.club_discount)}</span></div>}
          {b.extras.map((e) => (
            <div key={e.id} className="between">
              <span>{e.label} <span className="muted small">· {e.payer_ids.length ? b.players.filter((p) => e.payer_ids.includes(p.id)).map((p) => p.name.split(' ')[0]).join(', ') : 'everyone'}</span></span>
              <span className="row">{taka(e.amount)}{staff && b.status === 'confirmed' && <button className="btn ghost small" onClick={() => run(api(`/manage/extras/${e.id}`, { method: 'DELETE' }))} aria-label={`Remove ${e.label}`}>✕</button>}</span>
            </div>
          ))}
          {b.deposit > 0 && <div className="between"><span className="muted">Deposit paid by host{b.credit_used ? ` (${taka(b.credit_used)} from credit)` : ''}</span><span className="muted">{taka(b.deposit)}</span></div>}
          {staff && b.deposit_trx && <div className="between"><span className="muted">bKash TrxID</span><span style={{ fontFamily: 'monospace' }}>{b.deposit_trx}</span></div>}
          <div className="between total"><span>Total</span><span>{taka(total)}</span></div>
        </div>
      </section>

      {staff && b.status === 'confirmed' && (
        <>
          {!b.players.some((p) => p.paid && p.due > 0) && <BillAdjust b={b} reload={reload} />}
          {settings && !b.finished_at && <AddExtra b={b} settings={settings} onAdded={reload} />}
          {!future && !b.finished_at && (
            <button className="btn" onClick={async () => (await ask(`Finish this slot? The total is ${taka(total)}. Every player gets a notification with their share.`, 'Finish slot')) && run(api(`/manage/bookings/${b.id}/finish`, { body: {} }))}>Finish slot · {taka(total)}</button>
          )}
          {b.finished_at && owing > 0 && (
            <>
              <button className="btn" onClick={async () => (await ask(`Have you received the remaining ${taka(owing)}? Everyone is marked as paid.`, 'Payment done')) && run(api(`/manage/bookings/${b.id}/paid`, { body: {} }))}>Payment done · {taka(owing)} left</button>
              <button className="btn ghost" onClick={async () => (await ask('Send the bill again to everyone who has not paid?', 'Send again')) && run(api(`/manage/bookings/${b.id}/finish`, { body: {} }))}>Send the bill again</button>
            </>
          )}
          {b.finished_at && owing === 0 && <p className="badge lime" role="status" style={{ alignSelf: 'center', margin: 0 }}>All paid</p>}
          {settings && b.finished_at && <AddExtra b={b} settings={settings} onAdded={reload} />}
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {mine && !amHost && active && future && (
        <>
          <button className="btn ghost" onClick={leave}>Can't make it</button>
          <p className="muted small" style={{ margin: 0 }}>Free to drop out until {FREE_DROP_MINUTES} minutes before. After that your spot opens to others, but you pay your share unless someone takes it.</p>
        </>
      )}
      {staff && b.status === 'confirmed' && future && (
        <button className="btn danger" onClick={async () => (await ask('Cancel this game because the club needs the court? Everyone is notified.', 'Cancel game')) && run(api(`/manage/bookings/${b.id}/cancel`, { body: {} }))}>Cancel game (club needs the court)</button>
      )}
      {amHost && active && future && <button className="btn danger" onClick={cancel}>Cancel booking</button>}
    </>
  );
}

function Reschedule({ b, onDone }: { b: Booking; onDone: () => void }) {
  const [date, setDate] = useState(b.play_date);
  const [busy, setBusy] = useState<Busy[] | null>(null);
  const [start, setStart] = useState<number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { setBusy(null); setStart(null); api<Busy[]>(`/availability?date=${date}`).then(setBusy); }, [date]);
  async function save() {
    setErr('');
    try { await api(`/bookings/${b.id}/reschedule`, { body: { date, start_min: start } }); onDone(); }
    catch (e) { setErr((e as Error).message); }
  }
  return (
    <section className="card" aria-label="Reschedule">
      <h2>Still {MAX_PLAYERS - b.plays} short?</h2>
      <span className="muted">Nobody took the open spot. Play with {b.plays}, cancel, or move the game to another {hours(b.duration_min)} slot.</span>
      <DayPicker date={date} onPick={setDate} />
      {busy && <SlotGrid date={date} dur={b.duration_min} busy={busy} value={start} onPick={setStart} />}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={start === null} onClick={save}>{start === null ? 'Pick a new time' : `Move to ${dayLabel(date)} · ${clock(start)}`}</button>
    </section>
  );
}

/** How long they really played, and an on-the-spot discount. Changes save at once. */
function BillAdjust({ b, reload }: { b: Booking; reload: () => void }) {
  const [kind, setKind] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const off = b.off_kind ? { kind: b.off_kind, value: b.off_value! } : null;
  async function save(to: number, next: typeof off) {
    setBusy(true); setErr('');
    try { await api(`/manage/bookings/${b.id}/bill`, { method: 'PUT', body: { from: b.duration_min, to, off: next } }); setValue(''); }
    catch (e) { setErr((e as Error).message); }
    reload(); setBusy(false);
  }
  return (
    <section className="card" aria-label="Time and discount">
      <div className="between">
        <span><b>Time played</b><br /><span className="muted small">until {clock(b.start_min + b.duration_min)}</span></span>
        <div className="row">
          <button className="btn ghost small" aria-label="30 minutes less" disabled={busy || b.duration_min <= STEP} onClick={() => save(b.duration_min - STEP, off)}>−</button>
          <b aria-live="polite" style={{ minWidth: 44, textAlign: 'center' }}>{hours(b.duration_min)}</b>
          <button className="btn ghost small" aria-label="30 minutes more" disabled={busy || b.start_min + b.duration_min + STEP > OPEN_MINUTES} onClick={() => save(b.duration_min + STEP, off)}>+</button>
        </div>
      </div>
      {off ? (
        <div className="between">
          <span><b>Discount</b><br /><span className="muted small">{off.kind === 'percent' ? `${off.value}% off the court` : 'off the court'} · −{taka(b.club_discount)}</span></span>
          <button className="btn ghost small" disabled={busy} onClick={() => save(b.duration_min, null)}>Remove</button>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="bd">Discount on the court</label>
          <div className="row">
            <input id="bd" className="input" style={{ flex: 1, minWidth: 0 }} inputMode="numeric" placeholder={kind === 'percent' ? '10' : '500'} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 5))} />
            <div className="seg" role="group" aria-label="Discount type">
              <button aria-pressed={kind === 'percent'} onClick={() => setKind('percent')}>%</button>
              <button aria-pressed={kind === 'fixed'} onClick={() => setKind('fixed')}>৳</button>
            </div>
            <button className="btn small" disabled={busy || !Number(value) || (kind === 'percent' && Number(value) > 100)} onClick={() => save(b.duration_min, { kind, value: Number(value) })}>Apply</button>
          </div>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

const ITEMS = { racket: { name: 'Racket', max: 4 }, ball: { name: 'Ball', max: 2 }, other: { name: 'Something else', max: 1 } };

/** Pick the item, check the price (it stays as you last set it), say who pays. */
function AddExtra({ b, settings, onAdded }: { b: Booking; settings: Record<string, string>; onAdded: () => void }) {
  const [kind, setKind] = useState<keyof typeof ITEMS>('racket');
  const usual = (k: string) => (Number(settings[`${k}_price`]) > 0 ? settings[`${k}_price`] : '');
  const [price, setPrice] = useState(() => usual('racket'));
  const [qty, setQty] = useState(1);
  const [label, setLabel] = useState('');
  const [picked, setPicked] = useState<number[]>([]); // nobody picked = everyone splits it
  const [err, setErr] = useState('');
  const players = b.players.filter((p) => p.status !== 'left');
  const item = ITEMS[kind], total = Number(price) * qty;

  async function add() {
    setErr('');
    try {
      await api(`/manage/bookings/${b.id}/extras`, { body: { kind, label, price: Number(price), qty, payer_ids: picked } });
      setPicked([]); setLabel(''); setQty(1); if (kind === 'other') setPrice(''); onAdded();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <section className="card" aria-label="Add to the bill">
      <h2>Add to the bill</h2>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="xk">Item</label>
          <select id="xk" className="input" value={kind} onChange={(e) => { const k = e.target.value as typeof kind; setKind(k); setPrice(usual(k)); setQty(1); }}>
            {Object.entries(ITEMS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 120 }}>
          <label htmlFor="xp">Price{kind === 'other' ? '' : ' each'} (৳)</label>
          <input id="xp" className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </div>
      </div>
      {kind === 'other' ? (
        <input className="input" placeholder="What is it?" aria-label="What is it?" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />
      ) : (
        <>
          <div className="times" role="group" aria-label="How many">
            {Array.from({ length: item.max }, (_, i) => i + 1).map((n) => <button key={n} className="chip" aria-pressed={qty === n} onClick={() => setQty(n)}>{n}</button>)}
          </div>
          <span className="muted small">{price === usual(kind) ? 'This is your usual price. Change it here and it stays changed.' : `From now on, a ${item.name.toLowerCase()} costs ${taka(Number(price))}.`}</span>
        </>
      )}
      <span style={{ fontWeight: 700, fontSize: 14 }}>Who pays</span>
      <div className="chips" style={{ flexWrap: 'wrap' }}>
        <button className="chip" aria-pressed={picked.length === 0} onClick={() => setPicked([])}>Everyone</button>
        {players.map((p) => (
          <button key={p.id} className="chip" aria-pressed={picked.includes(p.id)}
            onClick={() => setPicked(picked.includes(p.id) ? picked.filter((x) => x !== p.id) : [...picked, p.id])}>{p.name.split(' ')[0]}</button>
        ))}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn ghost" disabled={total <= 0 || (kind === 'other' && !label.trim())} onClick={add}>
        Add {taka(total)}{picked.length === 1 ? ` to ${players.find((p) => p.id === picked[0])?.name.split(' ')[0]}` : `, split by ${picked.length || players.length}`}
      </button>
    </section>
  );
}
