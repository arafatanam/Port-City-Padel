import { useEffect, useState } from 'react';
import { api, useGet, type Booking, type Me } from '../api.ts';
import { Avatar, LevelRow, Loading, ask, go } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import { DayPicker, SlotGrid } from './Book.tsx';
import {
  LEVELS, MAX_PLAYERS, FREE_DROP_MINUTES, SPOT_CLOSE_MINUTES, cancelGivesCredit, canDropFree, canReschedule, spotsOpen,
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
  if (b.status === 'confirmed') return <span className="badge lime">Confirmed</span>;
  return <span className="badge">{b.status === 'cancelled' ? 'Cancelled' : 'Released'}</span>;
}

export function BookingBody({ b, me, staff, cashier, reload, settings }: {
  b: Booking; me: Me | null; staff: boolean; cashier?: boolean; reload: () => void; settings?: Record<string, string>;
}) {
  const [err, setErr] = useState('');
  const [spotLevel, setSpotLevel] = useState(me?.level ?? 1);
  const amHost = me?.id === b.host_id;
  const active = b.status === 'held' || b.status === 'confirmed';
  const future = b.start_at > Date.now();
  const mine = b.players.find((p) => p.user_id === me?.id && p.status === 'in');
  const run = (p: Promise<unknown>) => { setErr(''); return p.then(reload).catch((e) => setErr(e.message)); };

  const setMethod = (pid: number, method: string) => run(api(`/bookings/${b.id}/players/${pid}/method`, { method: 'PUT', body: { method } }));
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
    const msg = credit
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
        <h1>{dayLabel(b.play_date)} · {clock(b.start_min)}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>to {clock(b.start_min + b.duration_min)} · {hours(b.duration_min)} · O2 Padel</span>
        {b.status === 'held' && !staff && (
          <span className="small" style={{ color: '#ffd98a' }}>The Court Manager is checking the bKash deposit. If it isn't confirmed by {new Date(b.held_until!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, the slot is released.</span>
        )}
        {joinable && (
          <button className="btn" onClick={() => run(api(`/spots/${joinable.id}/join`, { body: {} }))}>Join this game</button>
        )}
      </section>

      <section className="card" aria-label="Players and shares">
        <div className="between"><h2>Who pays what</h2><span className="muted small">{b.plays} of {MAX_PLAYERS} playing</span></div>
        {b.players.map((p) => {
          const canPay = p.user_id === me?.id || (amHost && !p.user_id);
          const gone = p.status !== 'in';
          return (
            <div key={p.id} className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 10, opacity: p.status === 'left' ? 0.5 : 1 }}>
              <div className="row">
                <Avatar name={p.name} id={p.user_id} photo={p.photo_at} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontWeight: 700, display: 'block', textDecoration: gone ? 'line-through' : undefined }}>{p.name}{p.user_id === me?.id ? ' (you)' : ''}</span>
                  <span className="muted small">{LEVELS[p.level - 1]} · {p.is_host ? 'Host' : p.user_id ? 'Member' : 'Guest'}{staff && p.phone ? ` · ${p.phone}` : ''}</span>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <span style={{ fontWeight: 800, display: 'block' }}>{taka(p.due)}</span>
                  {p.status === 'late' ? <span className="badge warn">Dropped late</span>
                    : p.status === 'left' ? <span className="muted small">dropped out</span>
                    : p.is_host ? <span className="muted small">{b.status === 'held' ? 'deposit in check' : 'deposit paid'}</span>
                    : p.paid ? <span className="badge lime">Paid</span> : null}
                </span>
              </div>
              {active && (canPay || cashier) && p.due > 0 && p.status !== 'left' && (
                <div className="between">
                  <div className="seg" role="group" aria-label={`How ${p.name} pays`}>
                    <button aria-pressed={p.pay_method === 'bkash'} onClick={() => setMethod(p.id, 'bkash')}>bKash</button>
                    <button aria-pressed={p.pay_method === 'cash'} onClick={() => setMethod(p.id, 'cash')}>Cash</button>
                  </div>
                  {cashier && <button className="btn ghost small" onClick={() => togglePaid(p.id, !p.paid)}>{p.paid ? 'Undo paid' : 'Mark paid'}</button>}
                </div>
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
        {b.bkash_number && !staff && <p className="muted small" style={{ margin: 0 }}>bKash: send your share to <b style={{ color: 'var(--ink)' }}>{b.bkash_number}</b>.</p>}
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
          {b.discount > 0 && <div className="between"><span>Promo</span><span>−{taka(b.discount)}</span></div>}
          {b.extras.map((e) => (
            <div key={e.id} className="between">
              <span>{e.label} <span className="muted small">· {e.payer_ids.length ? b.players.filter((p) => e.payer_ids.includes(p.id)).map((p) => p.name.split(' ')[0]).join(', ') : 'everyone'}</span></span>
              <span className="row">{taka(e.amount)}{cashier && active && <button className="btn ghost small" onClick={() => run(api(`/manage/extras/${e.id}`, { method: 'DELETE' }))} aria-label={`Remove ${e.label}`}>✕</button>}</span>
            </div>
          ))}
          <div className="between"><span className="muted">Deposit paid by host{b.credit_used ? ` (${taka(b.credit_used)} from credit)` : ''}</span><span className="muted">{taka(b.deposit)}</span></div>
          {staff && b.deposit_trx && <div className="between"><span className="muted">bKash TrxID</span><span style={{ fontFamily: 'monospace' }}>{b.deposit_trx}</span></div>}
          <div className="between total"><span>Total</span><span>{taka(b.court_price - b.discount + b.extras.reduce((a, e) => a + e.amount, 0))}</span></div>
        </div>
      </section>

      {cashier && active && settings && <AddExtra b={b} settings={settings} onAdded={reload} />}
      {err && <p className="error" role="alert">{err}</p>}
      {mine && !amHost && active && future && (
        <>
          <button className="btn ghost" onClick={leave}>Can't make it</button>
          <p className="muted small" style={{ margin: 0 }}>Free to drop out until {FREE_DROP_MINUTES} minutes before. After that your spot opens to others, but you pay your share unless someone takes it.</p>
        </>
      )}
      {staff && b.status === 'confirmed' && future && (
        <button className="btn danger" onClick={async () => (await ask(`Cancel this game for the club? The host gets ${taka(b.deposit)} back as credit and everyone is notified.`, 'Cancel game')) && run(api(`/manage/bookings/${b.id}/cancel`, { body: {} }))}>Cancel game (club needs the court)</button>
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
      <span className="muted">Nobody took the open spot. Play with {b.plays}, cancel, or move the game to another {hours(b.duration_min)} slot. Your deposit moves with it.</span>
      <DayPicker date={date} onPick={setDate} />
      {busy && <SlotGrid date={date} dur={b.duration_min} busy={busy} value={start} onPick={setStart} />}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={start === null} onClick={save}>{start === null ? 'Pick a new time' : `Move to ${dayLabel(date)} · ${clock(start)}`}</button>
    </section>
  );
}

function AddExtra({ b, settings, onAdded }: { b: Booking; settings: Record<string, string>; onAdded: () => void }) {
  const [kind, setKind] = useState<'racket' | 'balls' | 'other'>('racket');
  const [count, setCount] = useState(1);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [who, setWho] = useState<'all' | 'pick'>('pick');
  const [picked, setPicked] = useState<number[]>([]);
  const [err, setErr] = useState('');

  const unit = kind === 'racket' ? Number(settings.racket_price) : kind === 'balls' ? Number(settings.ball_price) : 0;
  const total = kind === 'other' ? Number(amount) || 0 : unit * count;
  const name = kind === 'racket' ? `Racket ×${count}` : kind === 'balls' ? `Balls ×${count}` : label.trim();

  async function add() {
    setErr('');
    try {
      await api(`/manage/bookings/${b.id}/extras`, { body: { label: name, amount: total, payer_ids: who === 'all' ? [] : picked } });
      setPicked([]); setLabel(''); setAmount(''); setCount(1); onAdded();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <section className="card" aria-label="Add extra">
      <h2>Add racket, balls…</h2>
      <div className="seg" role="group" aria-label="Extra type">
        {(['racket', 'balls', 'other'] as const).map((k) => (
          <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'racket' ? 'Racket' : k === 'balls' ? 'Balls' : 'Other'}</button>
        ))}
      </div>
      {kind === 'other' ? (
        <div className="row">
          <input className="input" placeholder="What" aria-label="What" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="input" placeholder="৳" aria-label="Amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} style={{ maxWidth: 110 }} />
        </div>
      ) : (
        <div className="between">
          <span>{taka(unit)} each{kind === 'balls' && unit === 0 ? ' (set the ball price on Prices)' : ''}</span>
          <div className="row">
            <button className="btn ghost small" onClick={() => setCount(Math.max(1, count - 1))} aria-label="Fewer">−</button>
            <b aria-live="polite">{count}</b>
            <button className="btn ghost small" onClick={() => setCount(count + 1)} aria-label="More">+</button>
          </div>
        </div>
      )}
      <span style={{ fontWeight: 700, fontSize: 14 }}>Who pays</span>
      <div className="seg" role="group" aria-label="Who pays">
        <button aria-pressed={who === 'pick'} onClick={() => setWho('pick')}>Only some</button>
        <button aria-pressed={who === 'all'} onClick={() => setWho('all')}>Split by everyone</button>
      </div>
      {who === 'pick' && (
        <div className="chips">
          {b.players.map((p) => (
            <button key={p.id} className="chip" aria-pressed={picked.includes(p.id)}
              onClick={() => setPicked(picked.includes(p.id) ? picked.filter((x) => x !== p.id) : [...picked, p.id])}>{p.name.split(' ')[0]}</button>
          ))}
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!name || total <= 0 || (who === 'pick' && picked.length === 0)} onClick={add}>
        Add {taka(total)}{who === 'pick' && picked.length > 1 ? `, split by ${picked.length}` : ''}
      </button>
    </section>
  );
}
