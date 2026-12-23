import { useEffect, useState } from 'react';
import { api, useGet } from '../api.ts';
import { ask } from '../ui.tsx';
import { platform, inAppBrowser, canPromptInstall, onInstallReady, promptInstall, enablePush, permission, pushSupported } from '../pwa.ts';

const ShareIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share" role="img" style={{ verticalAlign: 'middle' }}>
    <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </svg>
);

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <span className="avatar" style={{ background: 'var(--primary)', color: 'var(--on-primary)' }}>{n}</span>
      <span style={{ paddingTop: 8, flex: 1 }}>{children}</span>
    </div>
  );
}

/** Shown on phones until the app is opened from the home screen. */
export function InstallScreen() {
  const [ready, setReady] = useState(canPromptInstall());
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => onInstallReady(() => setReady(true)), []);

  return (
    <div className="stack" style={{ gap: 18, paddingTop: 8 }}>
      <h1>Get the app</h1>
      <p className="muted" style={{ margin: 0 }}>
        Port City Padel works as an app on your phone: free, no app store, 10 seconds to add. You'll get alerts when a spot opens, someone drops out, or your game is about to start.
      </p>

      {inAppBrowser ? (
        <section className="card">
          <h2>Open in {platform === 'ios' ? 'Safari' : 'Chrome'} first</h2>
          <span>You're inside another app's browser, which can't install apps. Tap <b>⋯</b> or <b>⋮</b> at the top and choose <b>Open in {platform === 'ios' ? 'Safari' : 'browser'}</b>.</span>
          <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(location.origin).then(() => setCopied(true))}>{copied ? 'Link copied' : 'Copy link'}</button>
        </section>
      ) : platform === 'ios' ? (
        <section className="card">
          <h2>iPhone · in Safari</h2>
          <Step n={1}>Tap the Share button <ShareIcon /> at the bottom of the screen.</Step>
          <Step n={2}>Scroll down and tap <b>Add to Home Screen</b>.</Step>
          <Step n={3}>Tap <b>Add</b> in the top corner.</Step>
          <Step n={4}>Open <b>Port City Padel</b> from your Home Screen and log in there.</Step>
        </section>
      ) : done ? (
        <section className="card">
          <h2>Installed!</h2>
          <span>Open <b>Port City Padel</b> from your home screen or app drawer and log in there.</span>
        </section>
      ) : (
        <section className="card">
          <h2>Android</h2>
          {ready ? (
            <button className="btn" onClick={async () => setDone(await promptInstall())}>Install app</button>
          ) : (
            <>
              <Step n={1}>In Chrome, tap <b>⋮</b> at the top right.</Step>
              <Step n={2}>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</Step>
            </>
          )}
          <Step n={ready ? 1 : 3}>Open <b>Port City Padel</b> from your home screen and log in there.</Step>
        </section>
      )}
    </div>
  );
}

/** One-time step inside the installed app. */
export function NotificationsStep({ manager, onDone }: { manager?: boolean; onDone: () => void }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function turnOn() {
    setBusy(true); setErr('');
    const e = await enablePush().catch((x) => (x as Error).message);
    setBusy(false);
    if (e) setErr(e); else onDone();
  }
  return (
    <div className="stack" style={{ gap: 18, paddingTop: 8 }}>
      <h1>Turn on notifications</h1>
      <section className="card">
        {manager ? (
          <span>We alert you 30 minutes before each game, so you can call the host and check they're coming.</span>
        ) : (
          <>
            <span>We'll only message you about your games:</span>
            <span className="muted">• A spot opens at your level<br />• Someone joins or drops out<br />• Reminder 2 hours before you play<br />• Your share when the game ends</span>
          </>
        )}
      </section>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={busy} onClick={turnOn}>Turn on notifications</button>
      <button className="btn ghost small" style={{ alignSelf: 'center', border: 0, color: 'var(--muted)' }} onClick={onDone}>Not now</button>
    </div>
  );
}

/** Card for Home/Profile when notifications are off. */
export function NotificationsCard({ missing = 'open spots and drop-out alerts' }: { missing?: string }) {
  const [state, setState] = useState(permission());
  const [msg, setMsg] = useState('');
  if (!pushSupported() || state === 'granted') return null;
  return (
    <section className="card">
      <h2>Notifications are off</h2>
      {state === 'denied' ? (
        <span className="muted">
          {platform === 'ios' ? 'Open Settings → Notifications → Port City Padel → Allow Notifications.' : 'Long-press the app icon → App info → Notifications → Allow.'} Then reopen the app.
        </span>
      ) : (
        <>
          <span className="muted">You'll miss {missing}.</span>
          <button type="button" className="btn" onClick={async () => { const e = await enablePush(); setMsg(e ?? ''); setState(permission()); }}>Turn on</button>
        </>
      )}
      {msg && <p className="error" role="alert">{msg}</p>}
    </section>
  );
}

/** Staff profile, test mode only: fills the app with pretend players and games, and takes them out again. */
export function DemoCard() {
  const [settings] = useGet<Record<string, string>>('/settings');
  const [people, load] = useGet<{ name: string; email: string }[]>('/demo');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!people || !settings || (!settings.test_mode && !people.length)) return null;
  const run = async (method: string, done: string) => {
    setBusy(true); setMsg('');
    await api('/demo', { method }).then(() => { setMsg(done); load(); }).catch((e) => setMsg(e.message));
    setBusy(false);
  };
  return (
    <section className="card">
      <h2>Demo data</h2>
      {people.length === 0 ? (
        <span className="muted">Fills the app with 10 pretend players, games, bills, promo codes and tournaments, so you can try everything. You can remove it all in one tap.</span>
      ) : (
        <>
          <span className="muted">Log in as any of these players from the opening screen, with the test code:</span>
          <span className="small">{people.map((p) => p.email).join(', ')}</span>
        </>
      )}
      {settings.test_mode && <button type="button" className="btn ghost" disabled={busy} onClick={() => run('POST', 'Demo data is ready. Look around.')}>{busy ? 'Working…' : people.length ? 'Fresh demo data' : 'Add demo data'}</button>}
      {people.length > 0 && <button type="button" className="btn danger" disabled={busy} onClick={async () => (await ask('Remove all demo players, their games, promo codes and tournaments? Real accounts stay.', 'Remove demo data')) && run('DELETE', 'Demo data removed.')}>Remove demo data</button>}
      {msg && <p className="muted" role="status" style={{ margin: 0 }}>{msg}</p>}
    </section>
  );
}

/** Club Admin profile: get one of every email the app sends, to check how they look. */
export function EmailSamplesCard() {
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="card">
      <h2>Check the emails</h2>
      <span className="muted">Sends one of every email players can get, with pretend names and times, to the address below.</span>
      <input className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" aria-label="Email address" placeholder="you@example.com" value={to} onChange={(e) => setTo(e.target.value)} />
      <button type="button" className="btn ghost" disabled={busy || !to.includes('@')} onClick={async () => {
        setBusy(true); setMsg('');
        await api<{ count: number }>('/admin/email-samples', { body: { to: to.trim() } }).then((r) => setMsg(`Sending ${r.count} emails. They arrive over the next few minutes.`)).catch((e) => setMsg(e.message));
        setBusy(false);
      }}>{busy ? 'Sending…' : 'Email me every kind'}</button>
      {msg && <p className="muted" role="status" style={{ margin: 0 }}>{msg}</p>}
    </section>
  );
}
