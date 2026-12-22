import { useEffect, useMemo, useRef, useState } from 'react';
import { api, useGet, type Me } from '../api.ts';
import { Lengths, TimePick, range, type Slot } from './TimePick.tsx';
import { Avatar, Back, LevelPick, LevelRow, Loading } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import {
  LEVELS, MAX_PLAYERS, MAX_UPCOMING, MIN_DURATION, OPEN_MINUTES, HOLD_MINUTES, SPOT_CLOSE_MINUTES, addDays, todayPlayDate, freeStarts, clock, hours, courtPrice,
  deposit, discountFor, splitEven, startAt, taka, type Busy,
} from '../shared/rules.ts';

export type Other = { user_id?: number; guest_name?: string; name: string; level: number; photo_at?: number };
type Promo = { code: string; kind: 'percent' | 'fixed'; value: number };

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

type Mine = { host_id: number; status: string; held_until: number | null; finished_at: number | null; start_at: number; duration_min: number };

/** Players with 2 games waiting are asked to call; everyone else gets the booking steps. */
export default function Book(props: Parameters<typeof Steps>[0]) {
  const [mine] = useGet<Mine[]>('/bookings/mine');
  const [settings] = useGet<Record<string, string>>('/settings');
  const [first, setFirst] = useState<boolean>(); // decided once, so a booking being sent isn't swapped for the limit screen
  const upcoming = mine?.filter((b) => b.host_id === props.me.id && !b.finished_at && b.start_at + b.duration_min * 60_000 > Date.now()
    && (b.status === 'confirmed' || (b.held_until ?? 0) > Date.now())).length;
  useEffect(() => { if (upcoming !== undefined) setFirst(upcoming >= MAX_UPCOMING); }, [upcoming, props.step]);
  if (upcoming === undefined || first === undefined) return <Loading rows={3} />;
  if (!first) return <Steps {...props} />;
  const phone = settings?.club_phone;
  return (
    <>
      <h1>You have {MAX_UPCOMING} bookings</h1>
      <div className="card">
        <p style={{ margin: 0 }}>You can book again in the app after one of your games is played. Want another slot before that? Call the Court Manager and they'll book it for you.</p>
        {phone ? <a className="btn" href={`tel:${phone}`}>Call {phone}</a> : <span className="muted">Ask at the centre for the Court Manager's number.</span>}
        <a className="btn ghost" href="#/">See your games</a>
      </div>
    </>
  );
}

/** Three short steps: when, who, check and book. The step is in the address, so the phone's back gesture works. */
function Steps({ me, step, onBooked, onPaying }: { me: Me; step?: string; onBooked: () => void; onPaying: (p: boolean) => void }) {
  const [date, setDate] = useState(() => (freeStarts(todayPlayDate(), MIN_DURATION, []).length ? todayPlayDate() : addDays(todayPlayDate(), 1)));
  const [slot, setSlot] = useState<Slot | null>(null);
  const [waitFor, setWaitFor] = useState<Slot | null>(null);
  const [busy, loadBusy] = useGet<Busy[]>(`/availability?date=${date}`);
  const [settings] = useGet<Record<string, string>>('/settings');
  const [others, setOthers] = useState<Other[]>([]);
  const [spots, setSpots] = useState(0);
  const [spotLevel, setSpotLevel] = useState(me.level);
  const [promoText, setPromoText] = useState('');
  const [promo, setPromo] = useState<Promo | null>(null);
  const [trx, setTrx] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [inviting, setInviting] = useState(false);
  const guests = others.filter((o) => !o.user_id);

  // Someone else may take the time while this screen is open.
  useEffect(() => {
    if (slot && busy && !freeStarts(date, slot.dur, busy).includes(slot.start)) { setSlot(null); setErr('That time was just taken. Pick another.'); }
  }, [busy]); // eslint-disable-line
  useEffect(() => { setSpots((n) => Math.min(n, MAX_PLAYERS - 1 - others.length)); }, [others.length]);
  const at = slot && (step === 'players' || step === 'pay') ? step : 'when';
  useEffect(() => { onPaying(at === 'pay'); return () => onPaying(false); }, [at]); // eslint-disable-line

  const rate = Number(settings?.hourly_rate || 3000);
  const price = courtPrice(slot?.dur ?? 0, rate);
  const discount = discountFor(price, promo);
  const dep = deposit(price - discount);
  const credit = Math.min(me.credit, dep);
  const payNow = dep - credit;
  const players = others.length + 1 + spots;
  const each = [...splitEven(price - discount, Array.from({ length: players }, (_, i) => i)).values()];
  const spotsAllowed = !slot || startAt(date, slot.start) - Date.now() > SPOT_CLOSE_MINUTES * 60_000;

  const pickDay = (d: string) => { setDate(d); setSlot(null); setWaitFor(null); setErr(''); setNote(''); };

  async function applyPromo() {
    setErr('');
    try { setPromo(await api<Promo>(`/promo/${encodeURIComponent(promoText.trim())}?date=${date}`)); }
    catch (x) { setPromo(null); setErr((x as Error).message); }
  }

  async function joinWaitlist() {
    setErr(''); setNote('');
    try {
      await api('/waitlist', { body: { date, start_min: waitFor!.start, duration_min: waitFor!.dur } });
      setNote(`You're on the waitlist for ${range(waitFor!)}. We'll notify you if it frees up.`); setWaitFor(null);
    } catch (x) { setErr((x as Error).message); }
  }

  async function submit(emails: string[] = []) {
    setInviting(false); setErr(''); setSending(true);
    try {
      const b = await api<{ id: number }>('/bookings', {
        body: {
          date, start_min: slot!.start, duration_min: slot!.dur, trx, promo: promo?.code,
          spots: { count: spotsAllowed ? spots : 0, min_level: spotLevel },
          players: others.map((o) => ({ user_id: o.user_id, guest_name: o.guest_name, level: o.level, guest_email: o.user_id ? undefined : emails[guests.indexOf(o)] })),
        },
      });
      onBooked();
      location.replace(`#/b/${b.id}`); // so back never returns to a payment that's already sent
    } catch (x) {
      setErr((x as Error).message);
      loadBusy();
    }
    setSending(false);
  }

  const bar = slot && (
    <div className="nextbar">
      {at === 'when' && busy && <Lengths key={slot.start} busy={busy} value={slot} onPick={setSlot} rate={rate} />}
      <div className="row">
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: 'block' }}>{range(slot)}</b>
        <span className="muted small">{dayLabel(date)} · {hours(slot.dur)} · {taka(price)}</span>
      </span>
      <a className="btn" href={at === 'when' ? '#/book/players' : '#/book/pay'}>Next</a>
      </div>
    </div>
  );

  return (
    <div key={at} className="step">
      {at === 'when' && (
        <>
          <h1>Pick a time</h1>
          <DayPicker date={date} onPick={pickDay} days={30} />
          {err && <p className="error" role="alert">{err}</p>}
          {busy === null ? <Loading rows={3} /> : (
            <TimePick date={date} busy={busy} value={slot}
              onPick={(v) => { setSlot(v); setWaitFor(null); setErr(''); setNote(''); }}
              onFull={(start) => { setSlot(null); setNote(''); setWaitFor({ start, dur: Math.min(90, OPEN_MINUTES - start) }); }} />
          )}
          {waitFor && (
            <div className="card reveal">
              <b>{clock(waitFor.start)} is taken</b>
              <span className="muted">We'll notify you if it frees up. How long would you play?</span>
              <div className="times">
                {[60, 90, 120, 150, 180].filter((d) => waitFor.start + d <= OPEN_MINUTES).map((d) => (
                  <button key={d} className="chip" aria-pressed={d === waitFor.dur} onClick={() => setWaitFor({ ...waitFor, dur: d })}>{hours(d)}</button>
                ))}
              </div>
              <button className="btn ghost" onClick={joinWaitlist}>Join waitlist</button>
            </div>
          )}
          {note && <p className="muted" role="status">{note}</p>}
          {!slot && !waitFor && <p className="muted small" style={{ margin: 0 }}>Tap a start time. Crossed-out times are taken: tap one to join its waitlist.</p>}
          {bar}
        </>
      )}

      {at === 'players' && (
        <>
          <Back steps onClick={() => history.back()} />
          <h1>Who's playing?</h1>
          <div className="card" style={{ gap: 4 }}>
            <PlayerRow name={me.name} id={me.id} photo={me.photo_at} label={`${me.name} (you)`} level={me.level} tag="Host" />
            {others.map((o, i) => (
              <PlayerRow key={i} name={o.name} id={o.user_id} photo={o.photo_at} level={o.level} tag={o.user_id ? 'Member' : 'Guest'}
                onRemove={() => setOthers(others.filter((_, j) => j !== i))} />
            ))}
            {others.length + spots < MAX_PLAYERS - 1 && <AddPlayer taken={others.flatMap((o) => (o.user_id ? [o.user_id] : []))} onAdd={(o) => setOthers([...others, o])} />}
          </div>
          {others.length < MAX_PLAYERS - 1 && (
            <section className="card" aria-label="Find players">
              <h2>Short of players?</h2>
              <span className="muted">We notify everyone at your level. First to tap Join gets the spot.</span>
              <div className="times">
                {Array.from({ length: MAX_PLAYERS - others.length }, (_, n) => (
                  <button key={n} className="chip" aria-pressed={spots === n} onClick={() => setSpots(n)} disabled={n > 0 && !spotsAllowed}>
                    {n === 0 ? 'No' : `Find ${n}`}
                  </button>
                ))}
              </div>
              {spots > 0 && <LevelRow value={spotLevel} onChange={setSpotLevel} label="Level you're looking for" suffix=" or higher" />}
              {!spotsAllowed && <span className="muted small">Too close to the start to look for players.</span>}
            </section>
          )}
          {bar}
        </>
      )}

      {at === 'pay' && slot && (
        <>
          <Back steps onClick={() => history.back()} />
          <h1>{dep ? 'Pay the deposit' : 'Check and book'}</h1>
          <section className="card" aria-label="Summary">
            <div className="lines">
              <div className="between"><span>{dayLabel(date)} · {range(slot)}</span><span>{taka(price)}</span></div>
              {discount > 0 && <div className="between"><span>Promo {promo!.code}</span><span>−{taka(discount)}</span></div>}
              <div className="between"><span className="muted">{players > 1 ? `Split ${players} ways` : 'Players'}</span><span className="muted">{players > 1 ? `about ${taka(each.at(-1)!)} each` : 'just you'}</span></div>
              {dep > 0 && <div className="between"><span>Deposit (25%, from you)</span><span>{taka(dep)}</span></div>}
              {credit > 0 && <div className="between"><span>Your credit</span><span>−{taka(credit)}</span></div>}
              <div className="between total"><span>{dep ? 'Pay now by bKash' : 'Court total'}</span><span>{taka(dep ? payNow : price - discount)}</span></div>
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
          </section>
          <section className="card" aria-label="Payment">
            {payNow > 0 ? (
              <>
                <p style={{ margin: 0 }}>
                  Send Money <b>{taka(payNow)}</b> to bKash <b>{settings?.bkash_number || '(number coming soon)'}</b>, then paste the transaction ID here.
                </p>
                <div className="field">
                  <label htmlFor="trx">bKash transaction ID</label>
                  <input id="trx" className="input" autoCapitalize="characters" autoComplete="off" placeholder="e.g. 8N7A6B5C4D"
                    value={trx} onChange={(e) => setTrx(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={12} />
                </div>
                <span className="muted small">We hold the slot for {HOLD_MINUTES} minutes while the Court Manager checks it.</span>
              </>
            ) : dep === 0 ? (
              <p style={{ margin: 0 }}><b>Nothing to pay now.</b> After the game, everyone pays their share at the centre by bKash QR or cash. Rackets and balls are added then.</p>
            ) : <p className="muted" style={{ margin: 0 }}>Your credit covers the deposit. The booking is confirmed straight away.</p>}
            {err && <p className="error" role="alert">{err}</p>}
            <button className="btn" disabled={sending || (payNow > 0 && trx.length < 8)} onClick={() => (guests.length ? setInviting(true) : submit())}>
              {sending ? 'Booking…' : payNow > 0 ? 'Book and send for checking' : 'Book now'}
            </button>
            <p className="muted small" style={{ margin: 0 }}>{dep
              ? 'Cancel 1 hour or more before and the deposit comes back as credit. The rest is split on the day, by bKash or cash.'
              : "The club calls you about 30 minutes before to check you're coming. Can't make it? Cancel in the app so others can play."}</p>
          </section>
          {inviting && <GuestInvites names={guests.map((g) => g.name)} onClose={() => setInviting(false)} onBook={submit} />}
        </>
      )}
    </div>
  );
}

/** Popup before booking: emails for guests, so they get the game details and how to join the app. */
function GuestInvites({ names, onClose, onBook }: { names: string[]; onClose: () => void; onBook: (emails: string[]) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [emails, setEmails] = useState(() => names.map(() => ''));
  useEffect(() => { ref.current!.showModal(); }, []);
  const some = emails.some((e) => e.trim());
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); onBook(emails.map((x) => x.trim())); }}>
        <h2>Invite your guest{names.length > 1 ? 's' : ''}</h2>
        <p className="muted">We email them the game details and how to get the app. They don't need it for this game: they pay at the centre, by bKash QR or cash.</p>
        {names.map((n, i) => (
          <div key={i} className="field">
            <label htmlFor={`ge${i}`}>{n}'s email</label>
            <input id={`ge${i}`} className="input" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" placeholder="Optional"
              value={emails[i]} onChange={(e) => setEmails(emails.map((x, j) => (j === i ? e.target.value : x)))} />
          </div>
        ))}
        <button className="btn">{some ? 'Send and book' : 'Book without inviting'}</button>
        <button type="button" className="btn ghost" onClick={onClose}>Go back</button>
      </form>
    </dialog>
  );
}

export function PlayerRow({ name, id, photo, label, level, tag, onRemove }: { name: string; id?: number; photo?: number; label?: string; level: number; tag: string; onRemove?: () => void }) {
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

export function AddPlayer({ taken, onAdd }: { taken: number[]; onAdd: (o: Other) => void }) {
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
