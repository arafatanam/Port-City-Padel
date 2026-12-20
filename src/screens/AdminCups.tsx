import { useEffect, useMemo, useState } from 'react';
import { api, useGet } from '../api.ts';
import { Back, Loading, ask } from '../ui.tsx';
import { MemberSearch } from './Book.tsx';
import { LengthCard, TimePick, type Slot } from './TimePick.tsx';
import { dayLabel } from './Home.tsx';
import { PartnerPick, SexPick, TournamentCard, partnerBody, type Partner } from './Events.tsx';
import { CupBoard, Meta, Names, cupFacts, entryNames, levelRange, stateBadge, unit, whenItems, type Entry, type Tournament, type TournamentFull } from './Cup.tsx';
import { MATCH_MINUTES, SCORINGS, TYPES, allPlayed, canFinish, cantStart, gamesOptions, groupOptions, plan, scoringsFor, type CupType, type Scoring } from '../shared/tournament.ts';
import { LEVELS, addDays, todayPlayDate, type Busy } from '../shared/rules.ts';

type Run = (p: Promise<unknown>) => Promise<unknown>;

export function AdminTournaments() {
  const [list, load] = useGet<Tournament[]>('/tournaments');
  const [open, setOpen] = useState<number | 'new' | null>(null);
  if (open === 'new') return <TournamentForm onDone={() => { setOpen(null); load(); }} />;
  if (typeof open === 'number') return <ManageTournament id={open} onClose={() => { setOpen(null); load(); }} />;
  return (
    <>
      <button className="btn" onClick={() => setOpen('new')}>New tournament</button>
      {!list ? <Loading /> : !list.length ? <div className="card empty">No tournaments yet. Create one and every player at that level is notified.</div>
        : list.map((t) => <TournamentCard key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}
    </>
  );
}

// ---------- create or edit, in three short steps ----------

/** The court is blocked at these hours on every chosen day. */
function TournamentForm({ t, onDone }: { t?: TournamentFull; onDone: () => void }) {
  const [step, setStep] = useState(t ? 1 : 0);
  const [type, setType] = useState<CupType>(t?.type ?? 'americano');
  const [scoring, setScoring] = useState<Scoring>(t?.scoring ?? 'p24');
  const [f, setF] = useState(t
    ? { name: t.name, format: t.format as string, min_level: t.min_level, max_level: t.max_level, entry_fee: String(t.entry_fee), max_entries: String(t.max_entries), details: t.details }
    : { name: '', format: 'singles', min_level: 1, max_level: 4, entry_fee: '0', max_entries: '8', details: '' });
  const [dates, setDates] = useState<string[]>(t?.dates ?? []);
  const [slot, setSlot] = useState<Slot | null>(t ? { start: t.start_min, dur: t.duration_min } : null);
  const [busy, setBusy] = useState<Busy[] | null>([]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const today = todayPlayDate(), info = TYPES[type];
  const days = useMemo(() => [...new Set([...(t?.dates ?? []), ...Array.from({ length: 60 }, (_, i) => addDays(today, i))])].sort(), [today]); // eslint-disable-line

  function pick(k: CupType) {
    const x = TYPES[k];
    setType(k);
    if (!scoringsFor(k).includes(scoring)) setScoring('p24');
    if (['knockout', 'roundrobin', 'groups', 'custom'].includes(k) && scoring[0] === 'p') setScoring('1set');
    const format = x.solo ? 'singles' : 'pairs';
    setF({ ...f, format, max_entries: String(Math.min(x.max, Math.max(x.min, 8))) });
  }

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
    const body = { ...f, type, scoring, entry_fee: Number(f.entry_fee), max_entries: Number(f.max_entries), dates, start_min: slot!.start, duration_min: slot!.dur };
    try { await (t ? api(`/admin/tournaments/${t.id}/details`, { method: 'PUT', body }) : api('/admin/tournaments', { body })); onDone(); }
    catch (e) { setErr((e as Error).message); }
    setSaving(false);
  }

  if (step === 0) return (
    <section className="stack" style={{ gap: 14 }} key="type">
      <Back onClick={() => (t ? setStep(1) : onDone())} />
      <div className="card">
        <h2>Type of tournament</h2>
        <div className="two">
          {(Object.keys(TYPES) as CupType[]).map((k) => <button type="button" key={k} className="chip" aria-pressed={type === k} onClick={() => pick(k)}>{TYPES[k].name}</button>)}
        </div>
        <p className="muted" role="status" style={{ margin: 0, minHeight: '4.4em' }}>{info.about} For {info.min} to {info.max} {info.solo ? 'players' : 'pairs or players'}.</p>
      </div>
      <button className="btn" onClick={() => setStep(1)}>Next: details</button>
    </section>
  );

  const max = Number(f.max_entries), badMax = max < info.min || max > info.max;
  if (step === 1) return (
    <section className="stack" style={{ gap: 10 }} key="details">
      <Back onClick={() => (t ? onDone() : setStep(0))} />
      <div className="card promo">
        <div className="between"><h2>{info.name}</h2>
          {t && !t.started_at && <button className="btn ghost small" onClick={() => setStep(0)}>Change</button>}</div>
        <div className="field"><label htmlFor="tn">Name</label><input id="tn" className="input" maxLength={60} placeholder="Friday Night Cup" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        {info.solo === null && (
          <div className="seg wide" role="group" aria-label="Pairs or singles">
            <button aria-pressed={f.format === 'pairs'} onClick={() => setF({ ...f, format: 'pairs' })}>Pairs</button>
            <button aria-pressed={f.format === 'singles'} onClick={() => setF({ ...f, format: 'singles' })}>Singles</button>
          </div>
        )}
        {!t?.started_at && (
          <div className="field"><label htmlFor="ts">One match is</label>
            <select id="ts" className="input" value={scoring} onChange={(e) => setScoring(e.target.value as Scoring)}>{scoringsFor(type).map((s) => <option key={s} value={s}>{SCORINGS[s]} (about {MATCH_MINUTES[s]} min)</option>)}</select></div>
        )}
        <div className="row">
          {(['min_level', 'max_level'] as const).map((k) => (
            <div className="field" key={k} style={{ flex: 1 }}><label htmlFor={k}>{k === 'min_level' ? 'From level' : 'To level'}</label>
              <select id={k} className="input" value={f[k]} onChange={(e) => { const n = Number(e.target.value); setF({ ...f, [k]: n, ...(k === 'min_level' ? { max_level: Math.max(n, f.max_level) } : { min_level: Math.min(n, f.min_level) }) }); }}>
                {LEVELS.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}</select></div>
          ))}
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}><label htmlFor="tf">Entry fee (৳)</label><input id="tf" className="input" inputMode="numeric" value={f.entry_fee} onChange={(e) => setF({ ...f, entry_fee: e.target.value.replace(/\D/g, '') })} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="tm">Most {unit(f as { format: 'pairs' })}</label><input id="tm" className="input" inputMode="numeric" value={f.max_entries} onChange={(e) => setF({ ...f, max_entries: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></div>
        </div>
        {badMax && <p className="error" role="alert">{info.name} works with {info.min} to {info.max} {unit(f as { format: 'pairs' })}.</p>}
        <div className="field"><label htmlFor="td">Prizes and rules (optional)</label>
          <textarea id="td" className="input" rows={1} style={{ padding: 11 }} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></div>
      </div>
      <button className="btn" disabled={f.name.trim().length < 3 || badMax} onClick={() => setStep(2)}>{f.name.trim().length < 3 ? 'Give it a name' : 'Next: days and time'}</button>
    </section>
  );

  const last = [...dates].sort().at(-1);
  return (
    <section className="stack" style={{ gap: 14 }} key="days">
      <Back onClick={() => setStep(1)} />
      <div className="card">
        <h2>Days</h2>
        <span className="muted small">Tap every day it runs. The court is blocked for you.</span>
        <div className="chips">
          {days.map((d) => {
            const [wd, ...rest] = dayLabel(d).split(' ');
            return <button type="button" key={d} className="chip" aria-pressed={dates.includes(d)} onClick={() => setDates(dates.includes(d) ? dates.filter((x) => x !== d) : [...dates, d])}>{d === today ? 'Today' : wd}<small>{rest.join(' ')}</small></button>;
          })}
        </div>
        {dates.length > 0 && <Meta className="strong" items={[...dates].sort().map(dayLabel)} />}
      </div>
      {/* The last day decides which start times are still ahead when editing a tournament that has begun. */}
      {dates.length > 0 && (busy ? <TimePick date={t ? last! : [...dates].sort()[0]} busy={busy} value={slot} onPick={setSlot} /> : <Loading />)}
      {dates.length > 0 && busy && slot && (clash
        ? <p className="error" role="alert">The court is booked at that time on one of these days. Pick another time, or ask the Court Manager to clear the booking.</p>
        : <LengthCard busy={busy} slot={slot} onPick={setSlot} />)}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={saving || !slot || !busy || clash || !dates.length} onClick={save}>
        {!dates.length ? 'Pick the days' : !slot ? 'Pick a time' : t ? 'Save changes' : 'Publish and notify players'}
      </button>
    </section>
  );
}

// ---------- run it ----------

function ManageTournament({ id, onClose }: { id: number; onClose: () => void }) {
  const [t, load] = useGet<TournamentFull>(`/tournaments/${id}`);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  const run: Run = (p) => { setErr(''); return p.then(load).catch((e) => setErr(e.message)); };
  const status = (s: string) => run(api(`/admin/tournaments/${id}`, { method: 'PUT', body: { status: s } }));
  if (!t) return <Loading />;
  if (editing) return <TournamentForm t={t} onDone={() => { setEditing(false); load(); }} />;

  const live = t.status === 'open' || t.status === 'closed', own = t.type === 'custom';
  const going = !!t.started_at || t.matches.length > 0, done = canFinish(t, t.matches), all = allPlayed(t.matches);
  const finish = async () => (all || own && !t.matches.length || await ask('Finish now? Matches without a score are left out, and everyone gets their final place and ranking points.', 'Finish tournament')) && status('finished');
  const people = <People t={t} run={run} />;

  return (
    <section className="stack" style={{ gap: 14 }}>
      <Back onClick={onClose} label="All tournaments" />
      <div className="hero cup">
        <div className="between"><h1>{t.name}</h1>{stateBadge(t)}</div>
        <Meta items={[...cupFacts(t), levelRange(t)]} />
        <Meta items={whenItems(t)} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {live && !going && !own && <StartCard t={t} run={run} />}
      {live && all && done && <button className="btn" onClick={finish}>Finish and give ranking points</button>}
      {going || t.status === 'finished'
        ? <CupBoard t={t} admin reload={load} extra={{ label: t.format === 'pairs' ? 'Pairs' : 'Players', body: people }} />
        : people}
      {live && own && t.entries.length >= 2 && <AddMatch t={t} run={run} />}
      <div className="row actions">
        {live && <button className="btn ghost small" onClick={() => setEditing(true)}>Edit</button>}
        {live && !t.started_at && <button className="btn ghost small" onClick={() => status(t.status === 'open' ? 'closed' : 'open')}>{t.status === 'open' ? 'Close sign-up' : 'Reopen sign-up'}</button>}
        {live && !all && (done || (own && t.entries.length > 0)) && <button className="btn ghost small" onClick={finish}>Finish now</button>}
        {live && t.started_at && <button className="btn ghost small" onClick={async () => (!t.matches.some((m) => m.winner) || await ask('Undo the start? Every score entered so far is deleted.', 'Delete scores and undo')) && run(api(`/admin/tournaments/${id}/start`, { method: 'DELETE' }))}>Undo start</button>}
        {t.status === 'finished' && <button className="btn ghost small" onClick={async () => (await ask('Open it again to change scores? Places and ranking points are worked out again when you finish.', 'Open again')) && status('closed')}>Change scores</button>}
        {live && <button className="btn danger small" onClick={async () => (await ask('Cancel the tournament? Everyone signed up is told and the court is freed.', 'Cancel tournament')) && status('cancelled')}>Cancel</button>}
      </div>
    </section>
  );
}

/** Says what's missing, or lets the Club Admin set the last choices and make the draw. */
function StartCard({ t, run }: { t: TournamentFull; run: Run }) {
  const n = t.entries.length, no = cantStart(t, t.entries), each = t.type === 'americano' || t.type === 'mixed';
  const minutes = t.duration_min * t.dates.length;
  const opts = each ? gamesOptions(t.type, n) : t.type === 'groups' ? groupOptions(n) : [];
  const matches = (o: number | null) => plan({ ...t, games: o, groups: t.type === 'groups' ? o : null, third }, t.entries, []).length;
  const [order, setOrder] = useState<'level' | 'random'>(['knockout', 'groups', 'box', 'mexicano'].includes(t.type) ? 'level' : 'random');
  const [third, setThird] = useState(1);
  const [picked, setPicked] = useState<number | null>(null);
  if (no) return <div className="card"><h2>Not ready yet</h2><span className="muted">{no}</span></div>;
  // The most games that still fit in the booked hours.
  const games = (g: number) => (each ? (n * g) / 4 : 0);
  const choice = picked !== null && opts.includes(picked) ? picked : each ? [...opts].reverse().find((g) => games(g) * MATCH_MINUTES[t.scoring] <= minutes) ?? opts[0] : opts[0] ?? null;
  const endless = ['mexicano', 'king', 'kingqueen', 'box'].includes(t.type);
  const count = endless ? 0 : matches(choice), hoursNeeded = Math.ceil((count * MATCH_MINUTES[t.scoring]) / 30) / 2;
  const fits = hoursNeeded * 60 <= minutes;
  return (
    <div className="card">
      <h2>Ready to start</h2>
      {opts.length > 0 && (
        <div className="field"><label htmlFor="so">{each ? 'Games for each player' : 'Groups'}</label>
          <select id="so" className="input" value={choice!} onChange={(e) => setPicked(Number(e.target.value))}>{opts.map((o) => <option key={o} value={o}>{o}{each ? ` (${games(o)} matches)` : ' groups'}</option>)}</select></div>
      )}
      <div className="field"><span style={{ fontWeight: 700, fontSize: 14 }}>Draw</span>
        <div className="seg wide" role="group" aria-label="Draw">
          <button aria-pressed={order === 'level'} onClick={() => setOrder('level')}>By level</button>
          <button aria-pressed={order === 'random'} onClick={() => setOrder('random')}>Random</button>
        </div></div>
      {(t.type === 'knockout' || t.type === 'groups') && n >= 4 && (
        <div className="between"><b style={{ fontSize: 14 }}>Match for 3rd place</b>
          <div className="seg" role="group" aria-label="Match for third place"><button aria-pressed={!!third} onClick={() => setThird(1)}>Yes</button><button aria-pressed={!third} onClick={() => setThird(0)}>No</button></div></div>
      )}
      {endless ? <span className="muted small">The next matches appear by themselves after each score. Finish whenever you like.</span>
        : <span className={fits ? 'muted small' : 'error'}>{count} matches, about {hoursNeeded} hours on one court. {fits ? '' : `You have ${minutes / 60} hours booked.`}</span>}
      <button className="btn" onClick={async () => (t.status === 'closed' || await ask(`Start with ${n} ${unit(t)}? Sign-up closes and everyone is told the draw is ready.`, 'Start')) &&
        run(api(`/admin/tournaments/${t.id}/start`, { body: { games: each ? choice : undefined, groups: t.type === 'groups' ? choice : undefined, third: !!third, order } }))}>Start tournament</button>
    </div>
  );
}

function People({ t, run }: { t: TournamentFull; run: Run }) {
  const [open, setOpen] = useState<number | null>(null);
  const live = t.status === 'open' || t.status === 'closed', editable = live && !t.started_at;
  const paid = t.entries.filter((e) => e.paid).length;
  return (
    <>
      <section className="card" aria-label="Signed up">
        <div className="between"><h2>{t.format === 'pairs' ? 'Pairs' : 'Players'}</h2>
          <Meta className="muted small" items={[`${t.entries.length} of ${t.max_entries}`, t.entry_fee > 0 && `${paid} paid`]} /></div>
        {!t.entries.length && <span className="muted">Nobody has signed up yet.</span>}
        {t.entries.map((e) => (
          <div key={e.id} className="person">
            <button type="button" className="row" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
              <Names names={entryNames(e)} />
              {TYPES[t.type].mixed && <span className={`badge ${e.sex ? '' : 'warn'}`}>{e.sex === 'm' ? 'Man' : e.sex === 'w' ? 'Woman' : 'Man or woman?'}</span>}
              {t.entry_fee > 0 && <span className={`badge ${e.paid ? 'lime' : ''}`}>{e.paid ? 'Paid' : 'Not paid'}</span>}
              {t.entry_fee === 0 && <span className="badge">{LEVELS[e.level - 1]}</span>}
            </button>
            {open === e.id && <PersonEdit t={t} e={e} run={run} editable={editable} />}
          </div>
        ))}
      </section>
      {editable && t.entries.length < t.max_entries && <AddEntry t={t} run={run} />}
    </>
  );
}

function PersonEdit({ t, e, run, editable }: { t: TournamentFull; e: Entry; run: Run; editable: boolean }) {
  const save = (body: object) => run(api(`/admin/entries/${e.id}`, { method: 'PUT', body }));
  const [place, setPlace] = useState(e.place ? String(e.place) : '');
  const [points, setPoints] = useState(String(e.points));
  const byHand = t.status === 'finished' || t.type === 'custom';
  return (
    <div className="stack reveal">
      {TYPES[t.type].mixed && editable && <SexPick value={e.sex} onChange={(sex) => save({ sex })} />}
      {byHand && (
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor={`p${e.id}`}>Place</label><input id={`p${e.id}`} className="input" inputMode="numeric" value={place} onChange={(x) => setPlace(x.target.value.replace(/\D/g, '').slice(0, 2))} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor={`q${e.id}`}>Points</label><input id={`q${e.id}`} className="input" inputMode="numeric" value={points} onChange={(x) => setPoints(x.target.value.replace(/\D/g, '').slice(0, 5))} /></div>
          <button className="btn small" style={{ minHeight: 52 }} disabled={place === (e.place ? String(e.place) : '') && points === String(e.points)} onClick={() => save({ place: place ? Number(place) : null, points: Number(points || 0) })}>Save</button>
        </div>
      )}
      <div className="row actions">
        {t.entry_fee > 0 && <button className="btn ghost small" onClick={() => save({ paid: !e.paid })}>{e.paid ? 'Mark as not paid' : 'Mark as paid'}</button>}
        {editable && <button className="btn danger small" onClick={async () => (await ask(`Remove ${entryNames(e).join(' & ')} from the tournament?`, 'Remove')) && run(api(`/admin/entries/${e.id}`, { method: 'DELETE' }))}>Remove</button>}
      </div>
    </div>
  );
}

/** For players who sign up by phone or at the club. */
function AddEntry({ t, run }: { t: TournamentFull; run: Run }) {
  const [player, setPlayer] = useState<{ id: number; name: string } | null>(null);
  const [partner, setPartner] = useState<Partner>({ name: '' });
  const [sex, setSex] = useState<string | null>(null);
  const taken = t.entries.flatMap((e) => [e.user_id, e.partner_id ?? 0]), mixed = TYPES[t.type].mixed;
  return (
    <div className="card">
      <h2>Add a {t.format === 'pairs' ? 'pair' : 'player'}</h2>
      {!player ? <MemberSearch taken={taken} onPick={setPlayer} placeholder="Search a member" /> : (
        <>
          <div className="between"><b className="line">{player.name}</b><button className="btn ghost small" onClick={() => setPlayer(null)}>Change</button></div>
          {t.format === 'pairs' && <PartnerPick value={partner} onChange={setPartner} taken={[...taken, player.id]} />}
          {mixed && <SexPick value={sex} onChange={setSex} />}
          <button className="btn" disabled={(t.format === 'pairs' && partner.name.trim().length < 2) || (mixed && !sex)}
            onClick={() => run(api(`/tournaments/${t.id}/enter`, { body: { user_id: player.id, sex, ...partnerBody(partner) } })).then(() => { setPlayer(null); setPartner({ name: '' }); setSex(null); })}>Add to the tournament</button>
        </>
      )}
    </div>
  );
}

/** Only for "your own format". */
function AddMatch({ t, run }: { t: TournamentFull; run: Run }) {
  const [a, setA] = useState(0), [b, setB] = useState(0);
  const [label, setLabel] = useState('');
  const side = (value: number, set: (n: number) => void, name: string) => (
    <select className="input" aria-label={name} value={value} onChange={(e) => set(Number(e.target.value))}>
      <option value={0}>{name}</option>
      {t.entries.map((e) => <option key={e.id} value={e.id}>{entryNames(e).join(' & ')}</option>)}
    </select>
  );
  return (
    <div className="card">
      <h2>Add a match</h2>
      <select className="input" aria-label="Round" value={label} onChange={(e) => setLabel(e.target.value)}>
        {['', 'Group stage', 'Quarter-final', 'Semi-final', 'Third place', 'Final'].map((x) => <option key={x} value={x}>{x || 'Round (optional)'}</option>)}
      </select>
      {side(a, setA, 'First side')}
      {side(b, setB, 'Second side')}
      <button className="btn ghost" disabled={!a || !b || a === b} onClick={() => run(api(`/admin/tournaments/${t.id}/matches`, { body: { label, a, b } })).then(() => { setA(0); setB(0); })}>Add match</button>
    </div>
  );
}
