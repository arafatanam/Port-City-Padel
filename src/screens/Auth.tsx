import { useState } from 'react';
import { api, type Me } from '../api.ts';
import { LevelPick, go } from '../ui.tsx';
import { LEVELS, taka } from '../shared/rules.ts';
import { NotificationsCard } from './Setup.tsx';
import { permission } from '../pwa.ts';

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (!sent) { await api('/auth/request', { body: { email } }); setSent(true); }
      else { await api('/auth/verify', { body: { email, code } }); onDone(); }
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  return (
    <form className="stack" style={{ gap: 18, paddingTop: 24 }} onSubmit={submit}>
      <h1>Book O2 Padel</h1>
      <p className="muted" style={{ margin: 0 }}>Oxygen Sports Zone, Chattogram · 12 PM – 1 AM</p>
      {!sent ? (
        <div className="field">
          <label htmlFor="email">Your email</label>
          <input id="email" className="input" type="email" inputMode="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <span className="muted small">We'll email you a 6-digit code. No password needed.</span>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="code">Code sent to {email}</label>
          <input id="code" className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
          <button type="button" className="btn ghost small" onClick={() => { setSent(false); setCode(''); }}>Use another email</button>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={busy || (sent && code.length !== 6)}>{sent ? 'Log in' : 'Send code'}</button>
    </form>
  );
}

export function Profile({ me, first, onDone }: { me: Me; first?: boolean; onDone: () => void }) {
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone);
  const [level, setLevel] = useState(me.level);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setSaved(false);
    try { await api('/me', { method: 'PUT', body: { name, phone, level } }); setSaved(true); onDone(); if (first) go('#/'); }
    catch (x) { setErr((x as Error).message); }
  }

  return (
    <form className="stack" style={{ gap: 18 }} onSubmit={save}>
      <h1>{first ? 'Welcome! Tell us about you' : 'Your profile'}</h1>
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="phone">Mobile number</label>
        <input id="phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="017XXXXXXXX"
          value={phone} onChange={(e) => setPhone(e.target.value)} required />
      </div>
      <LevelPick value={level} onChange={setLevel} label="Your level" />
      <p className="muted small" style={{ margin: 0 }}>Not sure? Pick Beginner. The Club Admin may adjust it after you play.</p>
      {err && <p className="error" role="alert">{err}</p>}
      {saved && !first && <p className="muted" role="status">Saved.</p>}
      <button className="btn">{first ? 'Continue' : 'Save'}</button>
      {!first && <NotificationsCard />}
      {!first && <StaffAccess me={me} onDone={onDone} />}
      {!first && (
        <div className="card">
          <div className="between"><span>Email</span><span className="muted">{me.email}</span></div>
          <div className="between"><span>Credit</span><span style={{ fontWeight: 800 }}>{taka(me.credit)}</span></div>
          <div className="between"><span>Level</span><span className="badge">{LEVELS[me.level - 1]}</span></div>
          {permission() === 'granted' && (
            <button type="button" className="btn ghost" onClick={() => api('/push/test', { body: {} }).then(() => setTest('Sent. It should arrive in a few seconds.'))}>Send a test notification</button>
          )}
          {test && <p className="muted" role="status">{test}</p>}
          <button type="button" className="btn ghost" onClick={() => api('/auth/logout', { body: {} }).then(() => location.reload())}>Log out</button>
        </div>
      )}
    </form>
  );
}

/** 6-digit PIN that opens the Club Admin or Court Manager portal on this account. */
function StaffAccess({ me, onDone }: { me: Me; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  if (me.role !== 'player') {
    return (
      <div className="card">
        <div className="between"><span>Staff access</span><span className="badge blue">{me.role === 'club_admin' ? 'Club Admin' : 'Court Manager'}</span></div>
        <a className="btn ghost" href="#/manage">Open the desk</a>
      </div>
    );
  }
  async function unlock() {
    setErr('');
    try { await api('/staff/unlock', { body: { pin } }); setPin(''); onDone(); go('#/manage'); }
    catch (e) { setErr((e as Error).message); setPin(''); }
  }
  if (!open) return <button type="button" className="btn ghost" onClick={() => setOpen(true)}>Staff access</button>;
  return (
    <div className="card">
      <h2>Staff access</h2>
      <span className="muted">Club Admin and Court Manager each have their own PIN.</span>
      <input className="input code" type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="Staff PIN"
        value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (pin.length === 6) unlock(); } }} />
      {err && <p className="error" role="alert">{err}</p>}
      <button type="button" className="btn" disabled={pin.length !== 6} onClick={unlock}>Unlock</button>
    </div>
  );
}
