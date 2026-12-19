import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { splashActions } from '../splash.ts';
import { api, savePhoto, type Me } from '../api.ts';
import { CodeBoxes, LevelPick, PhotoPick, go } from '../ui.tsx';
import { LEVELS, taka } from '../shared/rules.ts';
import { NotificationsCard } from './Setup.tsx';
import { permission } from '../pwa.ts';

export type Portal = 'club_admin' | 'court_manager';
const portalName = { club_admin: 'Club Admin', court_manager: 'Court Manager' };

/** The three ways in, drawn on the opening screen under the logo. */
export function Welcome({ onLogin, onStaff }: { onLogin: () => void; onStaff: (p: Portal) => void }) {
  const [open, setOpen] = useState<boolean>();
  const [note, setNote] = useState(false);
  useEffect(() => { api('/settings').then((s) => setOpen(s.login_open)).catch(() => {}); }, []);
  return createPortal(
    <div>
      <div className="welcome">
        <button className="btn" onClick={() => (open === false ? setNote(true) : onLogin())}>Log in</button>
        <p role="status">{note && 'Player login opens soon. Check back in a few days.'}</p>
        <div>
          <button onClick={() => onStaff('club_admin')}>Club Admin</button>
          <button onClick={() => onStaff('court_manager')}>Court Manager</button>
        </div>
      </div>
    </div>, splashActions);
}

const Back = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onClick}>← Back</button>
);

/** PIN first, then a name and picture. The same name brings back the same profile. */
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
    if (v.length === 6) run(async () => { await api('/staff/login', { body: { role, pin: v } }); setPinOk(true); });
  };
  const finish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinOk) return;
    run(async () => {
      await api('/staff/login', { body: { role, pin, name } });
      if (photo) await savePhoto(photo).catch(() => {}); // logged in either way; they can add it in Profile
      go('#/manage');
      onDone();
    });
  };

  return (
    <form className="stack" style={{ gap: 18, paddingTop: 8 }} onSubmit={finish}>
      <Back onClick={onBack} />
      <h1>{portalName[role]}</h1>
      {!pinOk ? (
        <>
          <p className="muted" style={{ margin: 0 }}>Enter your 6-digit PIN.</p>
          <CodeBoxes value={pin} onChange={typePin} label={`${portalName[role]} PIN`} secret invalid={!!err} />
        </>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>Add your name and a photo. You can change both later in Profile. Been here before? Use the same name to get your profile back.</p>
          <PhotoPick name={name} onPick={setPhoto} />
          <div className="field">
            <label htmlFor="staff-name">Your name</label>
            <input id="staff-name" className="input" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button className="btn" disabled={busy || name.trim().length < 2}>Open the desk</button>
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
          <span style={{ fontSize: 14, fontWeight: 700 }}>Code sent to {email}</span>
          <CodeBoxes value={code} onChange={setCode} label="6-digit code" invalid={!!err} />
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

  const staff = me.role !== 'player';

  return (
    <form className="stack" style={{ gap: 18 }} onSubmit={save}>
      <h1>{first ? 'Welcome! Tell us about you' : 'Your profile'}</h1>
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
      <LevelPick value={level} onChange={setLevel} label="Your level" />
      <p className="muted small" style={{ margin: 0 }}>Not sure? Pick Beginner. The Club Admin may adjust it after you play.</p>
      {err && <p className="error" role="alert">{err}</p>}
      {saved && !first && <p className="muted" role="status">Saved.</p>}
      <button className="btn">{first ? 'Continue' : 'Save'}</button>
      {!first && <NotificationsCard />}
      {!first && (
        <div className="card">
          {staff && <div className="between"><span>Role</span><span className="badge blue">{portalName[me.role as Portal]}</span></div>}
          {me.email && <div className="between"><span>Email</span><span className="muted">{me.email}</span></div>}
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
