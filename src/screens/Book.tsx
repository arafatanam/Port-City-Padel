import { useEffect, useMemo, useState } from 'react';
import { api, type Me } from '../api.ts';
import { Avatar, LevelPick, go } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import {
  LEVELS, MAX_PLAYERS, HOLD_MINUTES, SPOT_CLOSE_MINUTES, addDays, todayPlayDate, freeStarts, clock, hours, courtPrice,
  deposit, discountFor, splitEven, startAt, taka, type Busy,
} from '../shared/rules.ts';

type Other = { user_id?: number; guest_name?: string; name: string; level: number; photo_at?: number };
type Promo = { code: string; kind: 'percent' | 'fixed'; value: number };
const DURATIONS = [60, 90, 120, 150, 180, 240];

export function DayPicker({ date, onPick, days = 14 }: { date: string; onPick: (d: string) => void; days?: number }) {
  const today = todayPlayDate();
  const list = useMemo(() => Array.from({ length: days }, (_, i) => addDays(today, i)), [today, days]);
  return (
    <div className="chips">
      {list.map((d, i) => {
        const [wd, ...rest] = dayLabel(d).split(' ');
        return <button key={d} className="chip" aria-pressed={d === date} onClick={() => onPick(d)}>{i === 0 ? 'Today' : wd}<small>{rest.join(' ')}</small></button>;
      })}
    </div>
  );
}

/** Every future start time for the day; taken ones are marked Full. */
export function SlotGrid({ date, dur, busy, value, onPick, onFull }: {
  date: string; dur: number; busy: Busy[]; value: number | null; onPick: (s: number) => void; onFull?: (s: number) => void;
}) {
  const all = freeStarts(date, dur, []);
  const free = new Set(freeStarts(date, dur, busy));
  if (all.length === 0) return <div className="card empty">This day is over. Pick another day.</div>;
  return (
    <div className="slots">
      {all.map((s) => free.has(s) ? (
        <button key={s} className="chip" aria-pressed={s === value} onClick={() => onPick(s)}>{clock(s)}<small>to {clock(s + dur)}</small></button>
      ) : (
        <button key={s} className="chip full" aria-pressed={false} disabled={!onFull} onClick={() => onFull?.(s)} aria-label={`${clock(s)} is full${onFull ? ', join waitlist' : ''}`}>
          {clock(s)}<small>Full{onFull ? ' · waitlist' : ''}</small>
        </button>
      ))}
    </div>
  );
}

export default function Book({ me, onBooked }: { me: Me; onBooked: () => void }) {
  const [date, setDate] = useState(todayPlayDate());
  const [dur, setDur] = useState(90);
  const [start, setStart] = useState<number | null>(null);
  const [waitFor, setWaitFor] = useState<number | null>(null);
  const [busy, setBusy] = useState<Busy[] | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [others, setOthers] = useState<Other[]>([]);
  const [spots, setSpots] = useState(0);
  const [spotLevel, setSpotLevel] = useState(me.level);
  const [promoText, setPromoText] = useState('');
  const [promo, setPromo] = useState<Promo | null>(null);
  const [trx, setTrx] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => { api('/settings').then(setSettings); }, []);
  const loadBusy = () => api<Busy[]>(`/availability?date=${date}`).then(setBusy).catch(() => setBusy([]));
  useEffect(() => { setBusy(null); setStart(null); setWaitFor(null); loadBusy(); }, [date]); // eslint-disable-line
  useEffect(() => {
    if (start !== null && busy && !freeStarts(date, dur, busy).includes(start)) setStart(null);
    setWaitFor(null);
  }, [dur, busy]); // eslint-disable-line
  useEffect(() => { setSpots((n) => Math.min(n, MAX_PLAYERS - 1 - others.length)); }, [others.length]);

  const price = courtPrice(dur, Number(settings.hourly_rate || 3000));
  const discount = discountFor(price, promo);
  const dep = deposit(price - discount);
  const credit = Math.min(me.credit, dep);
  const payNow = dep - credit;
  const players = others.length + 1 + spots;
  const each = [...splitEven(price - discount, Array.from({ length: players }, (_, i) => i)).values()];
  const spotsAllowed = start === null || startAt(date, start) - Date.now() > SPOT_CLOSE_MINUTES * 60_000;

  async function applyPromo() {
    setErr('');
    try { setPromo(await api<Promo>(`/promo/${encodeURIComponent(promoText.trim())}?date=${date}`)); }
    catch (x) { setPromo(null); setErr((x as Error).message); }
  }

  async function joinWaitlist() {
    setErr(''); setNote('');
    try { await api('/waitlist', { body: { date, start_min: waitFor, duration_min: dur } }); setNote(`You're on the waitlist for ${clock(waitFor!)}. We'll notify you if it frees up.`); setWaitFor(null); }
    catch (x) { setErr((x as Error).message); }
  }

  async function submit() {
    setErr(''); setSending(true);
    try {
      const r = await api<{ id: number }>('/bookings', {
        body: {
          date, start_min: start, duration_min: dur, trx, promo: promo?.code,
          spots: { count: spotsAllowed ? spots : 0, min_level: spotLevel },
          players: others.map(({ user_id, guest_name, level }) => ({ user_id, guest_name, level })),
        },
      });
      onBooked();
      go(`#/b/${r.id}`);
    } catch (x) {
      setErr((x as Error).message);
      loadBusy();
    }
    setSending(false);
  }

  return (
    <>
      <h1>Book O2 Padel</h1>

      <section className="stack" aria-label="Day">
        <h2>1 · Day</h2>
        <DayPicker date={date} onPick={setDate} />
      </section>

      <section className="stack" aria-label="How long">
        <h2>2 · How long</h2>
        <div className="chips">
          {DURATIONS.map((d) => (
            <button key={d} className="chip" aria-pressed={d === dur} onClick={() => setDur(d)}>{hours(d)}<small>{taka(courtPrice(d, Number(settings.hourly_rate || 3000)))}</small></button>
          ))}
        </div>
      </section>

      <section className="stack" aria-label="Start time">
        <h2>3 · Start time</h2>
        {busy === null ? <p className="muted">Checking the court…</p> : (
          <SlotGrid date={date} dur={dur} busy={busy} value={start} onPick={(s) => { setStart(s); setWaitFor(null); }} onFull={(s) => { setWaitFor(s); setStart(null); }} />
        )}
        {waitFor !== null && (
          <div className="card">
            <b>{clock(waitFor)} is taken.</b>
            <span className="muted">Join the waitlist and we'll notify you if it frees up.</span>
            <button className="btn ghost" onClick={joinWaitlist}>Join waitlist</button>
          </div>
        )}
        {note && <p className="muted" role="status">{note}</p>}
      </section>

      <section className="stack" aria-label="Players">
        <h2>4 · Players ({others.length + 1}/{MAX_PLAYERS})</h2>
        <div className="card" style={{ gap: 4 }}>
          <PlayerRow name={me.name} id={me.id} photo={me.photo_at} label={`${me.name} (you)`} level={me.level} tag="Host" />
          {others.map((o, i) => (
            <PlayerRow key={i} name={o.name} id={o.user_id} photo={o.photo_at} level={o.level} tag={o.user_id ? 'Member' : 'Guest'}
              onRemove={() => setOthers(others.filter((_, j) => j !== i))} />
          ))}
          {others.length + spots < MAX_PLAYERS - 1 && <AddPlayer taken={others.flatMap((o) => (o.user_id ? [o.user_id] : []))} onAdd={(o) => setOthers([...others, o])} />}
        </div>
        <p className="muted small" style={{ margin: 0 }}>Members you add get a notification. Guests don't need an account.</p>
      </section>

      {others.length < MAX_PLAYERS - 1 && (
        <section className="stack" aria-label="Find players">
          <h2>5 · Need more players?</h2>
          <div className="card">
            <span className="muted">We notify everyone at the level you pick. First to tap Join gets the spot.</span>
            <div className="chips">
              {Array.from({ length: MAX_PLAYERS - others.length }, (_, n) => (
                <button key={n} className="chip" aria-pressed={spots === n} onClick={() => setSpots(n)} disabled={n > 0 && !spotsAllowed}>
                  {n === 0 ? 'No thanks' : `Find ${n}`}
                </button>
              ))}
            </div>
            {spots > 0 && <LevelPick value={spotLevel} onChange={setSpotLevel} label="Lowest level you want" />}
            {spots > 0 && <span className="muted small">That means {LEVELS[spotLevel - 1]} or higher. Spots close {SPOT_CLOSE_MINUTES} minutes before the game.</span>}
            {!spotsAllowed && <span className="muted small">Too close to start to look for players.</span>}
          </div>
        </section>
      )}

      {start !== null && (
        <section className="card" aria-label="Payment">
          <h2>{others.length < MAX_PLAYERS - 1 ? '6' : '5'} · Deposit</h2>
          <div className="lines">
            <div className="between"><span>{dayLabel(date)} · {clock(start)} – {clock(start + dur)}</span><span>{taka(price)}</span></div>
            {discount > 0 && <div className="between"><span>Promo {promo!.code}</span><span>−{taka(discount)}</span></div>}
            <div className="between"><span className="muted">{players > 1 ? `Split ${players} ways` : 'Players'}</span><span className="muted">{players > 1 ? `about ${taka(each.at(-1)!)} each` : 'just you'}</span></div>
            <div className="between"><span>Deposit (25%, from you)</span><span>{taka(dep)}</span></div>
            {credit > 0 && <div className="between"><span>Your credit</span><span>−{taka(credit)}</span></div>}
            <div className="between total"><span>Pay now by bKash</span><span>{taka(payNow)}</span></div>
          </div>

          {!promo ? (
            <div className="row">
              <input className="input" placeholder="Promo code" aria-label="Promo code" autoCapitalize="characters" value={promoText}
                onChange={(e) => setPromoText(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              <button className="btn ghost small" disabled={promoText.length < 3} onClick={applyPromo}>Apply</button>
            </div>
          ) : (
            <div className="between"><span className="badge lime">{promo.code}: {promo.kind === 'percent' ? `${promo.value}% off` : `${taka(promo.value)} off`}</span>
              <button className="btn ghost small" onClick={() => { setPromo(null); setPromoText(''); }}>Remove</button></div>
          )}

          {payNow > 0 ? (
            <>
              <p className="muted" style={{ margin: 0 }}>
                Send Money <b style={{ color: 'var(--ink)' }}>{taka(payNow)}</b> to bKash <b style={{ color: 'var(--ink)' }}>{settings.bkash_number || '(number coming soon)'}</b>, then paste the transaction ID. We hold the slot for {HOLD_MINUTES} minutes while the Court Manager checks it.
              </p>
              <div className="field">
                <label htmlFor="trx">bKash transaction ID</label>
                <input id="trx" className="input" autoCapitalize="characters" autoComplete="off" placeholder="e.g. 8N7A6B5C4D"
                  value={trx} onChange={(e) => setTrx(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={12} />
              </div>
            </>
          ) : <p className="muted" style={{ margin: 0 }}>Your credit covers the deposit. The booking is confirmed straight away.</p>}
          <p className="muted small" style={{ margin: 0 }}>Cancel 1 hour or more before and the deposit comes back as credit. The rest is split on the day, by bKash or cash.</p>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn" disabled={sending || (payNow > 0 && trx.length < 8)} onClick={submit}>
            {payNow > 0 ? 'Book and send for checking' : 'Book now'}
          </button>
        </section>
      )}
      {start === null && err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

function PlayerRow({ name, id, photo, label, level, tag, onRemove }: { name: string; id?: number; photo?: number; label?: string; level: number; tag: string; onRemove?: () => void }) {
  return (
    <div className="row" style={{ padding: '6px 0' }}>
      <Avatar name={name} id={id} photo={photo} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontWeight: 700, display: 'block' }}>{label ?? name}</span>
        <span className="muted small">{LEVELS[level - 1]} · {tag}</span>
      </span>
      {onRemove && <button className="btn ghost small" onClick={onRemove} aria-label={`Remove ${name}`}>Remove</button>}
    </div>
  );
}

type Found = { id: number; name: string; level: number; photo_at: number };

export function MemberSearch({ taken = [], onPick, placeholder = 'Type a name' }: {
  taken?: number[]; onPick: (m: Found) => void; placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => api(`/players?q=${encodeURIComponent(q.trim())}`).then(setFound), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <>
      <input className="input" placeholder={placeholder} aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.filter((f) => !taken.includes(f.id)).map((f) => (
        <button key={f.id} className="list-btn" onClick={() => { onPick(f); setQ(''); }}>
          <Avatar name={f.name} id={f.id} photo={f.photo_at} />
          <span style={{ flex: 1 }}>{f.name}<br /><span className="muted small">{LEVELS[f.level - 1]}</span></span>
          <span className="badge lime">Add</span>
        </button>
      ))}
      {q.trim().length >= 2 && found.length === 0 && <span className="muted small">No member found.</span>}
    </>
  );
}

function AddPlayer({ taken, onAdd }: { taken: number[]; onAdd: (o: Other) => void }) {
  const [mode, setMode] = useState<'member' | 'guest'>('member');
  const [guest, setGuest] = useState('');
  const [level, setLevel] = useState(1);
  return (
    <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12, marginTop: 6 }}>
      <div className="seg" role="group" aria-label="Add a player">
        <button aria-pressed={mode === 'member'} onClick={() => setMode('member')}>Find member</button>
        <button aria-pressed={mode === 'guest'} onClick={() => setMode('guest')}>Add guest</button>
      </div>
      {mode === 'member' ? (
        <MemberSearch taken={taken} onPick={(f) => onAdd({ user_id: f.id, name: f.name, level: f.level, photo_at: f.photo_at })} />
      ) : (
        <>
          <input className="input" placeholder="Guest name" aria-label="Guest name" value={guest} onChange={(e) => setGuest(e.target.value)} />
          <LevelPick value={level} onChange={setLevel} label="Their level" />
          <button className="btn ghost" disabled={guest.trim().length < 2} onClick={() => { onAdd({ guest_name: guest.trim(), name: guest.trim(), level }); setGuest(''); setLevel(1); }}>
            Add guest
          </button>
        </>
      )}
    </div>
  );
}
