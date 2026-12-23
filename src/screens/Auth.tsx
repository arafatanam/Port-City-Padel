import { useState } from 'react';
import { createPortal } from 'react-dom';
import { splashActions } from '../splash.ts';
import { api, savePhoto, type Me } from '../api.ts';
import { Back, CodeBoxes, LevelPick, LevelRow, PhotoPick, go } from '../ui.tsx';
import { taka } from '../shared/rules.ts';
import { DemoCard, NotificationsCard } from './Setup.tsx';
import { PrivacyLink } from './Privacy.tsx';
import { permission } from '../pwa.ts';

export type Portal = 'club_admin' | 'court_manager';
export const portalName = { club_admin: 'Club Admin', court_manager: 'Court Manager' };

/** The three ways in, drawn on the opening screen under the logo. */
export function Welcome({ onLogin, onStaff }: { onLogin: () => void; onStaff: (p: Portal) => void }) {
  return createPortal(
    <div>
      <div className="welcome">
        <button className="btn" onClick={onLogin}>Log in</button>
        <div>
          <button onClick={() => onStaff('club_admin')}>Club Admin</button>
          <button onClick={() => onStaff('court_manager')}>Court Manager</button>
        </div>
      </div>
    </div>, splashActions);
}

/** The PIN logs in. Only the very first time a role is used does it ask for a name and picture. */
export function StaffLogin({ role, onBack, onDone }: { role: Portal; onBack: () => void; onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [pinOk, setPinOk] = useState(false);
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<Blob>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr('');
    try { await f(); } catch (x) { setErr((x as Error).message); if (!pinOk) setPin(''); }
    setBusy(false);
  }
  const typePin = (v: string) => {
    if (busy) return;
    setPin(v); setErr('');
    if (v.length === 6) run(async () => {
      const r = await api<{ needs_name?: boolean }>('/staff/login', { body: { role, pin: v } });
      if (r.needs_name) setPinOk(true); else { go('#/'); onDone(); }
    });
  };
  const finish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinOk) return;
    run(async () => {
      await api('/staff/login', { body: { role, pin, name } });
      if (photo) await savePhoto(photo).catch(() => {}); // logged in either way; they can add it in Profile
      go('#/');
      onDone();
    });
  };

  return (
    <form className="stack" style={{ gap: 18, paddingTop: 8 }} onSubmit={finish}>
      <Back onClick={onBack} />
      <h1>{portalName[role]}</h1>
      {!pinOk ? (
        <>
          <p className="muted" style={{ margin: 0 }}>{busy ? 'Checking…' : 'Enter your 6-digit PIN.'}</p>
          <CodeBoxes value={pin} onChange={typePin} label={`${portalName[role]} PIN`} secret invalid={!!err} />
        </>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>Add your name and a photo. We ask only this once; you can change both later in your profile.</p>
          <PhotoPick name={name} onPick={setPhoto} />
          <div className="field">
            <label htmlFor="staff-name">Your name</label>
            <input id="staff-name" className="input" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button className="btn" disabled={busy || name.trim().length < 2}>Continue</button>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

export function Login({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [test, setTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (!sent) { const r = await api<{ test?: boolean }>('/auth/request', { body: { email } }); setTest(!!r.test); setSent(true); }
      else { await api('/auth/verify', { body: { email, code } }); go('#/'); onDone(); }
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  return (
    <form className="stack" style={{ gap: 18, paddingTop: 8 }} onSubmit={submit}>
      <Back onClick={onBack} />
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
          <span style={{ fontSize: 14, fontWeight: 700 }}>{test ? 'Test mode: enter the test code' : `Code sent to ${email}`}</span>
          <CodeBoxes value={code} onChange={(v) => { setCode(v); setErr(''); }} label="6-digit code" invalid={!!err} />
          <button type="button" className="btn ghost small" onClick={() => { setSent(false); setCode(''); }}>Use another email</button>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={busy || (sent && code.length !== 6)}>{sent ? 'Log in' : 'Send code'}</button>
      <PrivacyLink />
    </form>
  );
}

export function Profile({ me, first, onDone, onLogout }: { me: Me; first?: boolean; onDone: () => void; onLogout: () => void }) {
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState('');
  const [level, setLevel] = useState(me.level);
  const staff = me.role !== 'player';
  const dirty = name !== me.name || phone !== me.phone;

  async function put(newLevel: number) {
    setErr(''); setSaved(false);
    try { await api('/me', { method: 'PUT', body: { name, phone, level: newLevel } }); setSaved(true); onDone(); if (first) go('#/'); }
    catch (x) { setErr((x as Error).message); setLevel(me.level); }
  }

  return (
    <form className="stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); put(level); }}>
      {first && <h1>Welcome! Tell us about you</h1>}
      <PhotoPick name={name} src={me.photo_at ? `/api/photo/${me.id}?v=${me.photo_at}` : undefined}
        onPick={async (p) => { await savePhoto(p); onDone(); }} />
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="phone">Mobile number{staff && ' (optional)'}</label>
        <input id="phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="017XXXXXXXX"
          value={phone} onChange={(e) => setPhone(e.target.value)} required={!staff} />
      </div>
      {first && (
        <>
          <LevelPick value={level} onChange={setLevel} label="Your level" />
          <p className="muted small" style={{ margin: 0 }}>Not sure? Pick Beginner. You can change it later in Profile.</p>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {(first || dirty) && <button className="btn">{first ? 'Continue' : 'Save'}</button>}
      {saved && !first && !dirty && <p className="muted" role="status" style={{ margin: 0 }}>Saved.</p>}
      {!first && (
        <>
          <div className="card">
            {staff
              ? <div className="between"><span>Portal</span><span className="badge blue">{portalName[me.role as Portal]}</span></div>
              : <LevelRow value={level} onChange={(n) => { setLevel(n); put(n); }} label="Your level" />}
            {me.email && <div className="between"><span>Email</span><span className="muted">{me.email}</span></div>}
            {!staff && me.credit > 0 && <div className="between"><span>Credit</span><span style={{ fontWeight: 800 }}>{taka(me.credit)}</span></div>}
          </div>
          {me.role !== 'club_admin' && <NotificationsCard missing={staff ? 'the reminders to call each host' : undefined} />}
          {permission() === 'granted' && me.role !== 'club_admin' && (
            <button type="button" className="btn ghost" onClick={() => api('/push/test', { body: {} }).then(() => setTest('Sent. It should arrive in a few seconds.'))}>Send a test notification</button>
          )}
          {test && <p className="muted" role="status" style={{ margin: 0 }}>{test}</p>}
          {staff && <DemoCard />}
          {!staff && <PrivacyLink />}
          <button type="button" className="btn danger" onClick={onLogout}>Log out</button>
        </>
      )}
    </form>
  );
}
