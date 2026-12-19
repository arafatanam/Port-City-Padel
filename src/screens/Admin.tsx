import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api.ts';
import { LevelPick } from '../ui.tsx';
import { DayPicker, SlotGrid } from './Book.tsx';
import { dayLabel } from './Home.tsx';
import { levelRange, placeLabel, type Entry, type Tournament } from './Events.tsx';
import { LEVELS, clock, hours, taka, todayPlayDate, type Busy } from '../shared/rules.ts';

const ROLES: [string, string][] = [['player', 'Player'], ['court_manager', 'Court Manager'], ['club_admin', 'Club Admin']];

// ---------- players ----------

type PlayerRow = { id: number; name: string; email: string; phone: string; level: number; role: string; credit: number; late_drops: number };

export function AdminPlayers({ me }: { me: Me }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<PlayerRow[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<PlayerRow[]>(`/admin/players?q=${encodeURIComponent(q.trim())}`).then(setList); }, [q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const save = (id: number, body: object) => { setErr(''); api(`/admin/players/${id}`, { method: 'PUT', body }).then(load).catch((e) => setErr(e.message)); };

  return (
    <>
      <input className="input" placeholder="Search name, email or phone" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <p className="error" role="alert">{err}</p>}
      {!list ? <p className="muted">Loading…</p> : !list.length ? <div className="card empty">No players found.</div> : list.map((p) => (
        <section key={p.id} className="card">
          <button className="list-btn" style={{ padding: 0 }} onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
            <span style={{ flex: 1 }}>
              <b>{p.name}</b><br />
              <span className="muted small">{[p.phone, p.email.endsWith('@staff.invalid') ? 'PIN login' : p.email].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="stack" style={{ alignItems: 'flex-end', gap: 4 }}>
              <span className="badge">{LEVELS[p.level - 1]}</span>
              {p.role !== 'player' && <span className="badge blue">{ROLES.find(([k]) => k === p.role)?.[1]}</span>}
            </span>
          </button>
          {open === p.id && (
            <>
              <span className="muted small">Credit {taka(p.credit)} · {p.late_drops} late drop-out{p.late_drops === 1 ? '' : 's'}</span>
              <LevelPick value={p.level} onChange={(level) => save(p.id, { level })} label="Level" />
              {p.id !== me.id && (
                <div className="field">
                  <span style={{ fontSize: 14, fontWeight: 700 }}>Role</span>
                  <div className="chips">
                    {ROLES.map(([k, label]) => <button key={k} className="chip" aria-pressed={p.role === k} onClick={() => save(p.id, { role: k })}>{label}</button>)}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      ))}
    </>
  );
}

// ---------- promo codes ----------

type Promo = { code: string; kind: 'percent' | 'fixed'; value: number; expires_on: string | null; max_uses: number | null; per_player: number; uses: number; active: number };

export function AdminPromos() {
  const [list, setList] = useState<Promo[] | null>(null);
  const [f, setF] = useState({ code: '', kind: 'percent', value: '', expires_on: '', max_uses: '', per_player: '1' });
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<Promo[]>('/admin/promos').then(setList); }, []);
  useEffect(load, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try {
      await api('/admin/promos', { body: { ...f, value: Number(f.value), max_uses: f.max_uses ? Number(f.max_uses) : null, per_player: Number(f.per_player) } });
      setF({ code: '', kind: 'percent', value: '', expires_on: '', max_uses: '', per_player: '1' }); load();
    } catch (x) { setErr((x as Error).message); }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'code' ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : e.target.value });

  return (
    <>
      <form className="card" onSubmit={create}>
        <h2>New promo code</h2>
        <div className="field"><label htmlFor="pc">Code</label><input id="pc" className="input" placeholder="e.g. NEWYEAR" value={f.code} onChange={set('code')} /></div>
        <div className="seg" role="group" aria-label="Discount type" style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={f.kind === 'percent'} onClick={() => setF({ ...f, kind: 'percent' })}>% off</button>
          <button type="button" aria-pressed={f.kind === 'fixed'} onClick={() => setF({ ...f, kind: 'fixed' })}>৳ off</button>
        </div>
        <div className="field"><label htmlFor="pv">{f.kind === 'percent' ? 'Percent off the court price' : 'Taka off the court price'}</label>
          <input id="pv" className="input" inputMode="numeric" value={f.value} onChange={set('value')} /></div>
        <div className="field"><label htmlFor="pe">Last game date it works for (optional)</label><input id="pe" className="input" type="date" min={todayPlayDate()} value={f.expires_on} onChange={set('expires_on')} /></div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}><label htmlFor="pm">Total uses</label><input id="pm" className="input" inputMode="numeric" placeholder="No limit" value={f.max_uses} onChange={set('max_uses')} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pp">Per player</label><input id="pp" className="input" inputMode="numeric" value={f.per_player} onChange={set('per_player')} /></div>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn" disabled={f.code.length < 3 || !f.value}>Create code</button>
      </form>
      {list?.map((p) => (
        <section key={p.code} className="card" style={{ opacity: p.active ? 1 : 0.6 }}>
          <div className="between">
            <span className="head" style={{ fontSize: 24 }}>{p.code}</span>
            <span className="badge lime">{p.kind === 'percent' ? `${p.value}% off` : `${taka(p.value)} off`}</span>
          </div>
          <span className="muted small">
            Used {p.uses}{p.max_uses ? `/${p.max_uses}` : ''} · {p.per_player}× per player{p.expires_on ? ` · until ${dayLabel(p.expires_on)}` : ''}
          </span>
          <button className="btn ghost small" onClick={() => api(`/admin/promos/${p.code}`, { method: 'PUT', body: { active: !p.active } }).then(load)}>
            {p.active ? 'Turn off' : 'Turn on'}
          </button>
        </section>
      ))}
    </>
  );
}

// ---------- tournaments ----------

export function AdminTournaments() {
  const [list, setList] = useState<Tournament[] | null>(null);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const load = useCallback(() => { api<Tournament[]>('/tournaments').then(setList); }, []);
  useEffect(load, [load]);
  if (open === 'new') return <NewTournament onDone={() => { setOpen(null); load(); }} />;
  if (typeof open === 'number') return <ManageTournament id={open} onClose={() => { setOpen(null); load(); }} />;
  return (
    <>
      <button className="btn" onClick={() => setOpen('new')}>New tournament</button>
      {list?.map((t) => (
        <button key={t.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => setOpen(t.id)}>
          <span className="between"><span className="head" style={{ fontSize: 24 }}>{t.name}</span><span className="badge">{t.status}</span></span>
          <span className="muted">{dayLabel(t.play_date)} · {clock(t.start_min)} · {t.entries}/{t.max_entries} entries</span>
        </button>
      ))}
    </>
  );
}

function NewTournament({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', format: 'pairs', min_level: 1, max_level: 4, entry_fee: '0', max_entries: '8', details: '' });
  const [date, setDate] = useState(todayPlayDate());
  const [dur, setDur] = useState(180);
  const [start, setStart] = useState<number | null>(null);
  const [busy, setBusy] = useState<Busy[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { setStart(null); api<Busy[]>(`/availability?date=${date}`).then(setBusy); }, [date, dur]);

  async function save() {
    setErr('');
    try {
      await api('/admin/tournaments', { body: { ...f, entry_fee: Number(f.entry_fee), max_entries: Number(f.max_entries), play_date: date, start_min: start, duration_min: dur } });
      onDone();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <section className="stack" style={{ gap: 14 }}>
      <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onDone}>← Back</button>
      <div className="card">
        <h2>New tournament</h2>
        <div className="field"><label htmlFor="tn">Name</label><input id="tn" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="seg" role="group" aria-label="Format" style={{ alignSelf: 'flex-start' }}>
          <button aria-pressed={f.format === 'pairs'} onClick={() => setF({ ...f, format: 'pairs' })}>Pairs</button>
          <button aria-pressed={f.format === 'singles'} onClick={() => setF({ ...f, format: 'singles' })}>Singles</button>
        </div>
        <LevelPick value={f.min_level} onChange={(n) => setF({ ...f, min_level: n, max_level: Math.max(n, f.max_level) })} label="Lowest level" />
        <LevelPick value={f.max_level} onChange={(n) => setF({ ...f, max_level: n, min_level: Math.min(n, f.min_level) })} label="Highest level" />
        <div className="row">
          <div className="field" style={{ flex: 1 }}><label htmlFor="tf">Entry fee (৳)</label><input id="tf" className="input" inputMode="numeric" value={f.entry_fee} onChange={(e) => setF({ ...f, entry_fee: e.target.value.replace(/\D/g, '') })} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="tm">Max {f.format === 'pairs' ? 'pairs' : 'players'}</label><input id="tm" className="input" inputMode="numeric" value={f.max_entries} onChange={(e) => setF({ ...f, max_entries: e.target.value.replace(/\D/g, '') })} /></div>
        </div>
        <div className="field"><label htmlFor="td">Details (format, prizes, rules)</label>
          <textarea id="td" className="input" rows={4} style={{ padding: 12, minHeight: 100 }} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></div>
      </div>
      <div className="card">
        <h2>When</h2>
        <span className="muted small">The court is blocked for players at this time.</span>
        <DayPicker date={date} onPick={setDate} days={30} />
        <div className="chips">
          {[120, 180, 240, 300, 360, 480].map((d) => <button key={d} className="chip" aria-pressed={d === dur} onClick={() => setDur(d)}>{hours(d)}</button>)}
        </div>
        {busy && <SlotGrid date={date} dur={dur} busy={busy} value={start} onPick={setStart} />}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={start === null || f.name.trim().length < 3} onClick={save}>Publish and notify players</button>
    </section>
  );
}

function ManageTournament({ id, onClose }: { id: number; onClose: () => void }) {
  const [t, setT] = useState<(Tournament & { entries: Entry[] }) | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api(`/tournaments/${id}`).then(setT); }, [id]);
  useEffect(load, [load]);
  const run = (p: Promise<unknown>) => { setErr(''); p.then(load).catch((e) => setErr(e.message)); };
  const status = (s: string) => run(api(`/admin/tournaments/${id}`, { method: 'PUT', body: { status: s } }));
  if (!t) return <p className="muted">Loading…</p>;

  return (
    <section className="stack" style={{ gap: 14 }}>
      <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onClose}>← All tournaments</button>
      <div className="hero">
        <span className="badge blue" style={{ alignSelf: 'flex-start' }}>{t.status}</span>
        <h1>{t.name}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>{dayLabel(t.play_date)} · {clock(t.start_min)} · {t.format} · {levelRange(t)} · {taka(t.entry_fee)}</span>
      </div>
      <div className="chips">
        {t.status === 'open' && <button className="chip" onClick={() => status('closed')}>Close sign-up</button>}
        {t.status === 'closed' && <button className="chip" onClick={() => status('open')}>Reopen sign-up</button>}
        {t.status !== 'finished' && t.status !== 'cancelled' && <button className="chip" onClick={() => status('finished')}>Mark finished</button>}
        {t.status === 'finished' && <button className="chip" onClick={() => status('closed')}>Undo finished</button>}
        {t.status !== 'cancelled' && t.status !== 'finished' && (
          <button className="chip" onClick={() => confirm('Cancel the tournament? Entrants are notified and the court is freed.') && status('cancelled')}>Cancel</button>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="card">
        <h2>Entries ({t.entries.length}/{t.max_entries})</h2>
        <span className="muted small">After the tournament, set each place and ranking points. Rankings add up points from all tournaments.</span>
        {t.entries.length === 0 && <span className="muted">No entries yet.</span>}
        {t.entries.map((e) => <EntryRow key={e.id} e={e} fee={t.entry_fee} onSave={(body) => run(api(`/admin/entries/${e.id}`, { method: 'PUT', body }))}
          onRemove={() => confirm(`Remove ${e.name} from the tournament?`) && run(api(`/admin/entries/${e.id}`, { method: 'DELETE' }))} />)}
      </div>
    </section>
  );
}

function EntryRow({ e, fee, onSave, onRemove }: { e: Entry; fee: number; onSave: (b: object) => void; onRemove: () => void }) {
  const [place, setPlace] = useState(e.place ? String(e.place) : '');
  const [points, setPoints] = useState(String(e.points));
  const dirty = place !== (e.place ? String(e.place) : '') || points !== String(e.points);
  return (
    <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="between">
        <span><b>{e.name}{e.partner ? ` & ${e.partner}` : ''}</b><br /><span className="muted small">{LEVELS[e.level - 1]}{e.place ? ` · ${placeLabel(e.place)}` : ''}</span></span>
        {fee > 0 && <button className="btn ghost small" onClick={() => onSave({ paid: !e.paid })}>{e.paid ? 'Paid ✓' : 'Mark paid'}</button>}
      </div>
      <div className="row">
        <input className="input" inputMode="numeric" placeholder="Place" aria-label={`Place for ${e.name}`} value={place} onChange={(x) => setPlace(x.target.value.replace(/\D/g, ''))} />
        <input className="input" inputMode="numeric" placeholder="Points" aria-label={`Points for ${e.name}`} value={points} onChange={(x) => setPoints(x.target.value.replace(/\D/g, ''))} />
        <button className="btn small" disabled={!dirty} onClick={() => onSave({ place: place ? Number(place) : null, points: Number(points || 0) })}>Save</button>
      </div>
      <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onRemove}>Remove entry</button>
    </div>
  );
}
