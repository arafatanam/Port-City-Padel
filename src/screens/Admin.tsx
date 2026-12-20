import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, useGet, type Me } from '../api.ts';
import { Back, LevelPick, Loading, ask } from '../ui.tsx';
import { MemberSearch } from './Book.tsx';
import { LengthCard, TimePick, type Slot } from './TimePick.tsx';
import { dayLabel } from './Home.tsx';
import { MatchLine, PartnerPick, levelRange, partnerBody, placeLabel, sideName, tournamentWhen, type Entry, type Match, type Partner, type Tournament, type TournamentFull } from './Events.tsx';
import { LEVELS, addDays, taka, todayPlayDate, type Busy } from '../shared/rules.ts';

const staffName: Record<string, string> = { court_manager: 'Court Manager', club_admin: 'Club Admin' };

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
      {!list ? <Loading /> : !list.length ? <div className="card empty">No players found.</div> : list.map((p) => (
        <section key={p.id} className="card">
          <button className="list-btn" style={{ padding: 0 }} onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
            <span style={{ flex: 1 }}>
              <b>{p.name}</b><br />
              <span className="muted small">{[p.phone, p.email.endsWith('@staff.invalid') ? 'PIN login' : p.email].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="stack" style={{ alignItems: 'flex-end', gap: 4 }}>
              {p.role === 'player' && <span className="badge">{LEVELS[p.level - 1]}</span>}
              {p.role !== 'player' && <span className="badge blue">{staffName[p.role]}</span>}
            </span>
          </button>
          {open === p.id && (
            <>
              {p.role === 'player' && <span className="muted small">Credit {taka(p.credit)} · {p.late_drops} late drop-out{p.late_drops === 1 ? '' : 's'}</span>}
              {p.role === 'player' && <LevelPick value={p.level} onChange={(level) => save(p.id, { level })} label="Level" />}
              {p.role !== 'player' && p.id !== me.id && (
                <button className="btn danger" onClick={async () => (await ask(`Log ${p.name} out of the ${staffName[p.role]} portal on every phone? Change the PIN too, or they can log back in.`, 'Log out everywhere')) && save(p.id, { role: 'player' })}>Remove staff access</button>
              )}
              {p.id === me.id && <span className="muted small">This is you.</span>}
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
  const [list, load] = useGet<Promo[]>('/manage/promos');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ code: '', kind: 'percent', value: '', expires_on: '', max_uses: '', per_player: '1' });
  const [err, setErr] = useState('');

  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try {
      await api('/manage/promos', { body: { ...f, value: Number(f.value), max_uses: f.max_uses ? Number(f.max_uses) : null, per_player: Number(f.per_player) } });
      setF({ code: '', kind: 'percent', value: '', expires_on: '', max_uses: '', per_player: '1' }); setAdding(false); load();
    } catch (x) { setErr((x as Error).message); }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'code' ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : e.target.value });

  if (adding) return (
    <form className="card promo" onSubmit={create}>
      <div className="between"><h2>New promo code</h2><button type="button" className="btn ghost small" onClick={() => setAdding(false)}>Close</button></div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="pc">Code</label><input id="pc" className="input" placeholder="NEWYEAR" autoComplete="off" value={f.code} onChange={set('code')} /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="pe">Last game date</label><input id="pe" className="input" type="date" min={todayPlayDate()} value={f.expires_on} onChange={set('expires_on')} /></div>
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: 1 }}><label htmlFor="pv">Discount</label><input id="pv" className="input" inputMode="numeric" placeholder={f.kind === 'percent' ? '10' : '500'} value={f.value} onChange={set('value')} /></div>
        <div className="seg" role="group" aria-label="Discount type" style={{ flex: 1 }}>
          <button type="button" style={{ flex: 1 }} aria-pressed={f.kind === 'percent'} onClick={() => setF({ ...f, kind: 'percent' })}>%</button>
          <button type="button" style={{ flex: 1 }} aria-pressed={f.kind === 'fixed'} onClick={() => setF({ ...f, kind: 'fixed' })}>৳</button>
        </div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="pm">Total uses</label><input id="pm" className="input" inputMode="numeric" placeholder="No limit" value={f.max_uses} onChange={set('max_uses')} /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="pp">Per player</label><input id="pp" className="input" inputMode="numeric" value={f.per_player} onChange={set('per_player')} /></div>
      </div>
      {err ? <p className="error" role="alert">{err}</p> : <span className="muted small">Leave the date empty if the code never ends.</span>}
      <button className="btn" disabled={f.code.length < 3 || !f.value}>Create code</button>
    </form>
  );
  return (
    <>
      <button className="btn" onClick={() => setAdding(true)}>New promo code</button>
      {!list ? <Loading /> : !list.length && <div className="card empty">No promo codes yet.</div>}
      {list?.map((p) => (
        <section key={p.code} className="card" style={{ opacity: p.active ? 1 : 0.6 }}>
          <div className="between">
            <span className="head" style={{ fontSize: 24 }}>{p.code}</span>
            <span className="badge lime">{p.kind === 'percent' ? `${p.value}% off` : `${taka(p.value)} off`}</span>
          </div>
          <span className="muted small">
            Used {p.uses}{p.max_uses ? `/${p.max_uses}` : ''} · {p.per_player}× per player{p.expires_on ? ` · until ${dayLabel(p.expires_on)}` : ''}
          </span>
          <button className="btn ghost small" onClick={() => api(`/manage/promos/${p.code}`, { method: 'PUT', body: { active: !p.active } }).then(load)}>
            {p.active ? 'Turn off' : 'Turn on'}
          </button>
        </section>
      ))}
    </>
  );
}

// ---------- tournaments ----------

export function AdminTournaments() {
  const [list, load] = useGet<Tournament[]>('/tournaments');
  const [open, setOpen] = useState<number | 'new' | null>(null);
  if (open === 'new') return <TournamentForm onDone={() => { setOpen(null); load(); }} />;
  if (typeof open === 'number') return <ManageTournament id={open} onClose={() => { setOpen(null); load(); }} />;
  return (
    <>
      <button className="btn" onClick={() => setOpen('new')}>New tournament</button>
      {!list ? <Loading /> : !list.length ? <div className="card empty">No tournaments yet. Create one and every player at that level is notified.</div> : list.map((t) => (
        <button key={t.id} className="card list-btn" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }} onClick={() => setOpen(t.id)}>
          <span className="between"><span className="head" style={{ fontSize: 24 }}>{t.name}</span><span className="badge">{t.status}</span></span>
          <span className="muted">{tournamentWhen(t)} · {t.entries}/{t.max_entries} entries</span>
        </button>
      ))}
    </>
  );
}

/** Create a tournament, or change `t`. The court is blocked at these hours on every chosen day. */
function TournamentForm({ t, onDone }: { t?: TournamentFull; onDone: () => void }) {
  const [f, setF] = useState(t
    ? { name: t.name, format: t.format as string, min_level: t.min_level, max_level: t.max_level, entry_fee: String(t.entry_fee), max_entries: String(t.max_entries), details: t.details }
    : { name: '', format: 'pairs', min_level: 1, max_level: 4, entry_fee: '0', max_entries: '8', details: '' });
  const [dates, setDates] = useState<string[]>(t?.dates ?? []);
  const [slot, setSlot] = useState<Slot | null>(t ? { start: t.start_min, dur: t.duration_min } : null);
  const [busy, setBusy] = useState<Busy[] | null>([]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const today = todayPlayDate();
  const days = useMemo(() => [...new Set([...(t?.dates ?? []), ...Array.from({ length: 60 }, (_, i) => addDays(today, i))])].sort(), [today]); // eslint-disable-line

  // Taken on any chosen day = taken. The tournament's own hours don't count.
  useEffect(() => {
    let live = true;
    setBusy(null);
    Promise.all(dates.map((d) => api<Busy[]>(`/availability?date=${d}`).then((list) =>
      t?.dates.includes(d) ? list.filter((b) => b.start_min !== t.start_min || b.duration_min !== t.duration_min) : list)))
      .then((all) => { if (live) setBusy(all.flat()); }).catch((e) => setErr(e.message));
    return () => { live = false; };
  }, [dates]); // eslint-disable-line
  const clash = !!slot && !!busy && busy.some((b) => slot.start < b.start_min + b.duration_min && b.start_min < slot.start + slot.dur);

  async function save() {
    setErr(''); setSaving(true);
    const body = { ...f, entry_fee: Number(f.entry_fee), max_entries: Number(f.max_entries), dates, start_min: slot!.start, duration_min: slot!.dur };
    try { await (t ? api(`/admin/tournaments/${t.id}/details`, { method: 'PUT', body }) : api('/admin/tournaments', { body })); onDone(); }
    catch (e) { setErr((e as Error).message); }
    setSaving(false);
  }

  const last = [...dates].sort().at(-1);
  return (
    <section className="stack" style={{ gap: 14 }}>
      <Back onClick={onDone} />
      <div className="card">
        <h2>{t ? 'Edit tournament' : 'New tournament'}</h2>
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
        <h2>Days</h2>
        <span className="muted small">Tap every day it runs. The court is blocked automatically on all of them.</span>
        <div className="chips">
          {days.map((d) => {
            const [wd, ...rest] = dayLabel(d).split(' ');
            return <button type="button" key={d} className="chip" aria-pressed={dates.includes(d)} onClick={() => setDates(dates.includes(d) ? dates.filter((x) => x !== d) : [...dates, d])}>{d === today ? 'Today' : wd}<small>{rest.join(' ')}</small></button>;
          })}
        </div>
        {dates.length > 0 && <b>{[...dates].sort().map(dayLabel).join(', ')}</b>}
      </div>
      {/* The last day decides which start times are still ahead when editing a tournament that has begun. */}
      {dates.length > 0 && (busy ? <TimePick date={t ? last! : [...dates].sort()[0]} busy={busy} value={slot} onPick={setSlot} /> : <Loading />)}
      {dates.length > 0 && busy && slot && (clash
        ? <p className="error" role="alert">The court is booked at that time on one of these days. Pick another time, or ask the Court Manager to clear the booking.</p>
        : <LengthCard busy={busy} slot={slot} onPick={setSlot} />)}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={saving || !slot || !busy || clash || !dates.length || f.name.trim().length < 3} onClick={save}>
        {!dates.length ? 'Pick the days' : !slot ? 'Pick a time' : t ? 'Save changes' : 'Publish and notify players'}
      </button>
    </section>
  );
}

function ManageTournament({ id, onClose }: { id: number; onClose: () => void }) {
  const [t, load] = useGet<TournamentFull>(`/tournaments/${id}`);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  const run = (p: Promise<unknown>) => { setErr(''); return p.then(load).catch((e) => setErr(e.message)); };
  const status = (s: string) => run(api(`/admin/tournaments/${id}`, { method: 'PUT', body: { status: s } }));
  if (!t) return <Loading />;
  if (editing) return <TournamentForm t={t} onDone={() => { setEditing(false); load(); }} />;
  const live = t.status === 'open' || t.status === 'closed';

  return (
    <section className="stack" style={{ gap: 14 }}>
      <Back onClick={onClose} label="All tournaments" />
      <div className="hero">
        <span className="badge blue" style={{ alignSelf: 'flex-start' }}>{t.status}</span>
        <h1>{t.name}</h1>
        <span className="muted" style={{ color: '#b9c6da' }}>{tournamentWhen(t)} · {t.format} · {levelRange(t)} · {taka(t.entry_fee)}</span>
      </div>
      <div className="chips">
        {live && <button className="chip" onClick={() => setEditing(true)}>Edit</button>}
        {t.status === 'open' && <button className="chip" onClick={() => status('closed')}>Close sign-up</button>}
        {t.status === 'closed' && <button className="chip" onClick={() => status('open')}>Reopen sign-up</button>}
        {live && <button className="chip" onClick={() => status('finished')}>Mark finished</button>}
        {t.status === 'finished' && <button className="chip" onClick={() => status('closed')}>Undo finished</button>}
        {live && (
          <button className="chip" onClick={async () => (await ask('Cancel the tournament? Entrants are notified and the court is freed.', 'Cancel tournament')) && status('cancelled')}>Cancel</button>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="card">
        <h2>Matches</h2>
        {t.entries.length < 2 && <span className="muted">Add matches once two {t.format === 'pairs' ? 'pairs' : 'players'} have signed up.</span>}
        {t.matches.map((m) => <MatchRow key={m.id} m={m} entries={t.entries} run={run} />)}
        {t.entries.length >= 2 && <AddMatch t={t} run={run} />}
      </div>
      <div className="card">
        <h2>Entries ({t.entries.length}/{t.max_entries})</h2>
        <span className="muted small">Give each {t.format === 'pairs' ? 'pair' : 'player'} their place and points. {t.format === 'pairs' ? 'Both partners get the points. ' : ''}Rankings update at once.</span>
        {t.entries.length === 0 && <span className="muted">No entries yet.</span>}
        {t.entries.map((e) => <EntryRow key={e.id} e={e} fee={t.entry_fee} onSave={(body) => run(api(`/admin/entries/${e.id}`, { method: 'PUT', body }))}
          onRemove={async () => (await ask(`Remove ${e.name} from the tournament? Their matches go too.`, 'Remove')) && run(api(`/admin/entries/${e.id}`, { method: 'DELETE' }))} />)}
      </div>
      {live && t.entries.length < t.max_entries && <AddEntry t={t} run={run} />}
    </section>
  );
}

type Run = (p: Promise<unknown>) => Promise<unknown>;

function AddMatch({ t, run }: { t: TournamentFull; run: Run }) {
  const [a, setA] = useState(0), [b, setB] = useState(0);
  const [round, setRound] = useState('');
  const side = (value: number, set: (n: number) => void, label: string) => (
    <select className="input" aria-label={label} value={value} onChange={(e) => set(Number(e.target.value))}>
      <option value={0}>{label}</option>
      {t.entries.map((e) => <option key={e.id} value={e.id}>{sideName(e)}</option>)}
    </select>
  );
  return (
    <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <select className="input" aria-label="Round" value={round} onChange={(e) => setRound(e.target.value)}>
        {['', 'Group stage', 'Quarter-final', 'Semi-final', 'Third place', 'Final'].map((x) => <option key={x} value={x}>{x || 'Round (optional)'}</option>)}
      </select>
      {side(a, setA, 'First side')}
      {side(b, setB, 'Second side')}
      <button className="btn ghost" disabled={!a || !b || a === b} onClick={() => run(api(`/admin/tournaments/${t.id}/matches`, { body: { round, a_entry: a, b_entry: b } })).then(() => { setA(0); setB(0); })}>Add match</button>
    </div>
  );
}

function MatchRow({ m, entries, run }: { m: Match; entries: Entry[]; run: Run }) {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState(m.score);
  const [winner, setWinner] = useState(m.winner);
  return (
    <div className="stack">
      <MatchLine m={m} entries={entries} />
      {!open ? <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>{m.score ? 'Edit score' : 'Enter score'}</button> : (
        <>
          <input className="input" aria-label="Score" placeholder="Score, e.g. 6-4, 6-3" maxLength={40} value={score} onChange={(e) => setScore(e.target.value)} />
          <span style={{ fontWeight: 700, fontSize: 14 }}>Who won</span>
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {[m.a_entry, m.b_entry].map((id) => <button key={id} className="chip" aria-pressed={winner === id} onClick={() => setWinner(winner === id ? null : id)}>{sideName(entries.find((e) => e.id === id))}</button>)}
          </div>
          <div className="row">
            <button className="btn danger" onClick={async () => (await ask('Delete this match?', 'Delete match')) && run(api(`/admin/matches/${m.id}`, { method: 'DELETE' }))}>Delete</button>
            <button className="btn" onClick={() => run(api(`/admin/matches/${m.id}`, { method: 'PUT', body: { score, winner } })).then(() => setOpen(false))}>Save score</button>
          </div>
        </>
      )}
    </div>
  );
}

/** For players who sign up by phone or at the club. */
function AddEntry({ t, run }: { t: TournamentFull; run: Run }) {
  const [player, setPlayer] = useState<{ id: number; name: string } | null>(null);
  const [partner, setPartner] = useState<Partner>({ name: '' });
  const taken = t.entries.flatMap((e) => [e.user_id, e.partner_id ?? 0]);
  return (
    <div className="card">
      <h2>Add a {t.format === 'pairs' ? 'pair' : 'player'}</h2>
      {!player ? <MemberSearch taken={taken} onPick={setPlayer} placeholder="Search a member" /> : (
        <>
          <div className="between"><span>Player: <b>{player.name}</b></span><button className="btn ghost small" onClick={() => setPlayer(null)}>Change</button></div>
          {t.format === 'pairs' && <PartnerPick value={partner} onChange={setPartner} taken={[...taken, player.id]} />}
          <button className="btn ghost" disabled={t.format === 'pairs' && partner.name.trim().length < 2}
            onClick={() => run(api(`/tournaments/${t.id}/enter`, { body: { user_id: player.id, ...partnerBody(partner) } })).then(() => { setPlayer(null); setPartner({ name: '' }); })}>Add to the tournament</button>
        </>
      )}
    </div>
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
