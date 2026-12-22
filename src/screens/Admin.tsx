import { useCallback, useEffect, useState } from 'react';
import { api, useGet } from '../api.ts';
import { PointsEdit } from './Events.tsx';
import { LevelPick, Loading, ask } from '../ui.tsx';
import { dayLabel } from './Home.tsx';
import { LEVELS, taka, todayPlayDate } from '../shared/rules.ts';

const staffName: Record<string, string> = { court_manager: 'Court Manager', club_admin: 'Club Admin' };

// ---------- players ----------

type PlayerRow = { id: number; name: string; email: string; phone: string; level: number; credit: number; late_drops: number; points: number };

/** Players only, A to Z, filtered by level and search. */
export function AdminPlayers() {
  const [q, setQ] = useState('');
  const [level, setLevel] = useState(0);
  const [list, setList] = useState<PlayerRow[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<PlayerRow[]>(`/admin/players?level=${level}&q=${encodeURIComponent(q.trim())}`).then(setList).catch((e) => setErr(e.message)); }, [q, level]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const save = (id: number, body: object) => { setErr(''); api(`/admin/players/${id}`, { method: 'PUT', body }).then(load).catch((e) => setErr(e.message)); };

  return (
    <>
      <input className="input" type="search" placeholder="Search name, email or phone" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips" role="group" aria-label="Level">
        {['All', ...LEVELS].map((l, i) => <button key={l} type="button" className="chip" aria-pressed={level === i} onClick={() => setLevel(i)}>{l}</button>)}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!list ? <Loading /> : !list.length ? <div className="card empty">No players found.</div> : (
        <section className="card" aria-label="Players">
          <span className="muted small">{list.length === 200 ? 'First 200. Search to find others.' : `${list.length} player${list.length === 1 ? '' : 's'}`}</span>
          {list.map((p) => (
            <div key={p.id} className="rank">
              <button type="button" className="row" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                <span style={{ flex: 1, minWidth: 0 }}><b className="line">{p.name}</b><span className="muted small line">{p.phone || p.email}</span></span>
                <span className="badge">{LEVELS[p.level - 1]}</span>
                <b className="nowrap" style={{ minWidth: 52, textAlign: 'right' }}>{p.points} pts</b>
              </button>
              {open === p.id && (
                <div className="stack reveal" style={{ paddingBottom: 6 }}>
                  <span className="muted small">{[p.email, `credit ${taka(p.credit)}`, `${p.late_drops} late drop-out${p.late_drops === 1 ? '' : 's'}`].join(' · ')}</span>
                  <LevelPick value={p.level} onChange={(lvl) => save(p.id, { level: lvl })} label="Level" />
                  <span style={{ fontSize: 14, fontWeight: 700 }}>Ranking points</span>
                  <PointsEdit id={p.id} points={p.points} onSaved={load} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}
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
