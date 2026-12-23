import { useEffect, useRef, useState } from 'react';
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

/** Players' booking: pick From, then To. Only times that fit around other bookings are offered. */
export function FromTo({ date, busy, value, onPick }: { date: string; busy: Busy[]; value: Slot | null; onPick: (s: Slot) => void }) {
  if (!freeStarts(date, MIN_DURATION, []).length) return <div className="card empty">This day is over. Pick another day.</div>;
  const starts = freeStarts(date, MIN_DURATION, busy);
  if (!starts.length) return <div className="card empty">This day is fully booked. Pick another day, or join a waitlist below.</div>;
  const max = value ? room(value.start, busy) : 0;
  const ends = Array.from({ length: value ? (max - MIN_DURATION) / STEP + 1 : 0 }, (_, i) => value!.start + MIN_DURATION + i * STEP);
  return (
    <div className="card">
      <div className="two fromto">
        <div className="field">
          <label htmlFor="from">From</label>
          <select id="from" className="input" value={value?.start ?? ''}
            onChange={(e) => { const st = Number(e.target.value); onPick({ start: st, dur: Math.min(value?.dur ?? 90, room(st, busy)) }); }}>
            {!value && <option value="" disabled>Start</option>}
            {starts.map((st) => <option key={st} value={st}>{clock(st)}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="to">To</label>
          <select id="to" className="input" disabled={!value} value={value ? value.start + value.dur : ''}
            onChange={(e) => onPick({ start: value!.start, dur: Number(e.target.value) - value!.start })}>
            {!value && <option value="">End</option>}
            {ends.map((t) => <option key={t} value={t}>{clock(t)}</option>)}
          </select>
        </div>
      </div>
      {value && max < OPEN_MINUTES - value.start && <span className="muted small">The court is booked from {clock(value.start + max)}.</span>}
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
