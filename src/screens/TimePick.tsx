import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../ui.tsx';
import { MIN_DURATION, OPEN_MINUTES, STEP, clock, courtPrice, freeStarts, startAt, taka, type Busy } from '../shared/rules.ts';

export type Slot = { start: number; dur: number };

const PARTS: [string, number, number][] = [['Afternoon', 0, 300], ['Evening', 300, 540], ['Night', 540, OPEN_MINUTES]];
const short = (m: number) => clock(m).replace(':00', '').replace(' ', '\u00a0');
/** "7:00 – 8:30 PM" */
export const range = ({ start, dur }: Slot) => {
  const a = clock(start), b = clock(start + dur);
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} – ${b}`;
};

/** Longest game that fits from this start before the next booking or closing time. */
const room = (start: number, busy: Busy[]) =>
  Math.min(OPEN_MINUTES, ...busy.filter((b) => b.start_min >= start).map((b) => b.start_min)) - start;

/** Every half-hour length that fits after the chosen start. */
export function Lengths({ busy, value, onPick, rate }: { busy: Busy[]; value: Slot; onPick: (s: Slot) => void; rate?: number }) {
  const [longer, setLonger] = useState(value.dur > 240);
  const max = room(value.start, busy);
  const all = Array.from({ length: Math.max(0, (max - MIN_DURATION) / STEP + 1) }, (_, i) => MIN_DURATION + i * STEP);
  const shown = longer ? all : all.filter((d) => d <= 240);
  return (
    <div className="stack" role="group" aria-label="How long">
      <div className="times">
        {shown.map((d) => (
          <button type="button" key={d} className="chip" aria-pressed={d === value.dur} onClick={() => onPick({ start: value.start, dur: d })}>
            {d / 60}h{rate ? <small>{taka(courtPrice(d, rate))}</small> : null}
          </button>
        ))}
        {shown.length < all.length && <button type="button" className="chip" onClick={() => setLonger(true)}>Longer</button>}
      </div>
      {max < 240 && <span className="muted small">The court {value.start + max === OPEN_MINUTES ? 'closes' : 'is booked'} at {clock(value.start + max)}.</span>}
    </div>
  );
}

/** Start times for a day, in three parts. Picking one keeps the chosen length when it fits. */
export function TimePick({ date, busy, value, onPick, onFull }: {
  date: string; busy: Busy[]; value: Slot | null; onPick: (s: Slot) => void; onFull?: (start: number) => void;
}) {
  const all = freeStarts(date, MIN_DURATION, []);
  const free = new Set(freeStarts(date, MIN_DURATION, busy));
  if (!all.length) return <div className="card empty">This day is over. Pick another day.</div>;
  return (
    <>
      {PARTS.map(([name, from, to]) => {
        const starts = all.filter((s) => s >= from && s < to);
        return starts.length > 0 && (
          <div key={name} className="stack" role="group" aria-label={`${name} start times`}>
            <span className="muted small">{name}</span>
            <div className="times">
              {starts.map((s) => free.has(s) ? (
                <button type="button" key={s} className="chip" aria-pressed={s === value?.start}
                  onClick={() => onPick({ start: s, dur: Math.min(value?.dur ?? 90, room(s, busy)) })}>{short(s)}</button>
              ) : (
                <button type="button" key={s} className="chip full" disabled={!onFull} onClick={() => onFull?.(s)}
                  aria-label={`${clock(s)} is taken${onFull ? ', join the waitlist' : ''}`}><s>{short(s)}</s></button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Lengths as a card, for staff forms. Slides into view when a start is picked. */
export function LengthCard({ busy, slot, onPick }: { busy: Busy[]; slot: Slot; onPick: (s: Slot) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [slot.start]);
  return (
    <div className="card reveal" ref={ref}>
      <div className="between"><b>How long?</b><span className="muted">{range(slot)}</span></div>
      <Lengths key={slot.start} busy={busy} value={slot} onPick={onPick} />
    </div>
  );
}

/** A time box that opens a sheet of time chips. */
function TimeField({ id, label, value, options, placeholder, disabled, onPick }: {
  id: string; label: string; value: number | null; options: number[]; placeholder: string; disabled?: boolean; onPick: (t: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <button type="button" id={id} className="input pick" disabled={disabled} onClick={() => setOpen(true)}>
        {value === null ? <span className="muted">{placeholder}</span> : clock(value)}
      </button>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <div className="times">
            {options.map((t) => (
              <button type="button" key={t} className="chip" aria-pressed={t === value} onClick={() => { onPick(t); setOpen(false); }}>
                {clock(t).slice(0, -3)}<small>{clock(t).slice(-2)}</small>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Pick From, then To, each by hand. Only times that fit around other bookings are offered. */
export function FromTo({ date, busy, value, onPick }: { date: string; busy: Busy[]; value: Slot | null; onPick: (s: Slot | null) => void }) {
  const [from, setFrom] = useState<number | null>(value?.start ?? null);
  const [to, setTo] = useState<number | null>(value ? value.start + value.dur : null);
  const starts = freeStarts(date, MIN_DURATION, busy);
  // The parent clears the slot when someone else takes it: start over from what's still free.
  useEffect(() => {
    if (value) return;
    setTo(null);
    if (from !== null && !starts.includes(from)) setFrom(null);
  }, [value]); // eslint-disable-line
  if (!freeStarts(date, MIN_DURATION, []).length) return <div className="card empty">This day is over. Pick another day.</div>;
  if (!starts.length) return <div className="card empty">This day is fully booked. Pick another day.</div>;
  const max = from === null ? 0 : room(from, busy);
  const ends = Array.from({ length: from === null ? 0 : (max - MIN_DURATION) / STEP + 1 }, (_, i) => from! + MIN_DURATION + i * STEP);
  return (
    <div className="card">
      <div className="two">
        <TimeField id="from" label="From" value={from} options={starts} placeholder="Start"
          onPick={(t) => { setFrom(t); setTo(null); onPick(null); }} />
        <TimeField id="to" label="To" value={to} options={ends} placeholder="End" disabled={from === null}
          onPick={(t) => { setTo(t); onPick({ start: from!, dur: t - from! }); }} />
      </div>
      {from !== null && max < OPEN_MINUTES - from && <span className="muted small">The court is booked from {clock(from + max)}.</span>}
    </div>
  );
}

const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A month of days in the app's look. */
export function CalendarSheet({ title, value, min, onPick, onClose }: { title: string; value: string; min?: string; onPick: (d: string) => void; onClose: () => void }) {
  const [month, setMonth] = useState((value || min || new Date().toISOString()).slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (n: number) => setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10); // Bangladesh date
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="between">
        <button type="button" className="btn ghost small" style={{ width: 'auto' }} aria-label="Previous month" disabled={!!min && month <= min.slice(0, 7)} onClick={() => shift(-1)}>‹</button>
        <b>{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
        <button type="button" className="btn ghost small" style={{ width: 'auto' }} aria-label="Next month" onClick={() => shift(1)}>›</button>
      </div>
      <div className="cal">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="wd" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => d === null ? <span key={i} /> : (
          <button type="button" key={d} className={`chip${d === today ? ' today' : ''}`} aria-pressed={d === value} aria-label={longDay(d)}
            disabled={!!min && d < min} onClick={() => { onPick(d); onClose(); }}>{Number(d.slice(8))}</button>
        ))}
      </div>
    </Sheet>
  );
}

/** A date box that opens the calendar sheet. */
export function DateField({ id, label, value, min, placeholder = 'Pick a date', onPick }: { id: string; label: string; value: string; min?: string; placeholder?: string; onPick: (d: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field" style={{ flex: 1 }}>
      <label htmlFor={id}>{label}</label>
      <button type="button" id={id} className="input pick" onClick={() => setOpen(true)}>{value ? longDay(value) : <span className="muted">{placeholder}</span>}</button>
      {open && <CalendarSheet title={label} value={value} min={min} onPick={onPick} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The day's bookings, so players see what's taken. A future one can be waitlisted. */
export function BookedList({ date, busy, onWait }: { date: string; busy: Busy[]; onWait: (b: Busy) => void }) {
  const list = [...busy].sort((a, b) => a.start_min - b.start_min);
  return (
    <section className="card" aria-label="Booked on this day" style={{ gap: 4 }}>
      <h2>Booked on this day</h2>
      {list.length === 0 ? <span className="muted">Nothing booked yet. Every time is free.</span> : list.map((b) => (
        <div key={b.start_min} className="between" style={{ minHeight: 44 }}>
          <span className="nowrap">{range({ start: b.start_min, dur: b.duration_min })}</span>
          {startAt(date, b.start_min) > Date.now()
            ? <button type="button" className="btn ghost small" style={{ width: 'auto' }} onClick={() => onWait(b)}>Waitlist</button>
            : <span className="muted small">Playing or done</span>}
        </div>
      ))}
    </section>
  );
}
