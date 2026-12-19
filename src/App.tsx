import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Me } from './api.ts';
import { Avatar, useHash, HomeIcon, CalIcon, UserIcon, DeskIcon, CupIcon } from './ui.tsx';
import { Login, Profile, StaffLogin, Welcome, type Portal } from './screens/Auth.tsx';
import Home from './screens/Home.tsx';
import Book from './screens/Book.tsx';
import BookingView from './screens/Booking.tsx';
import Manage from './screens/Manage.tsx';
import Events from './screens/Events.tsx';
import { InstallScreen, NotificationsStep } from './screens/Setup.tsx';
import { setSplash } from './splash.ts';
import { platform, isStandalone, pushSupported, permission, syncPush, updateAvailable } from './pwa.ts';

const flag = (k: string) => localStorage.getItem(k) === '1';

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const hash = useHash();
  const reload = useCallback(() => {
    setOffline(false);
    api<Me>('/me').then(setMe).catch((e) => { if (e instanceof ApiError && e.status === 401) setMe(null); else setOffline(true); });
  }, []);
  useEffect(reload, [reload]);
  const [entry, setEntry] = useState<'welcome' | 'login' | Portal>('welcome');
  const [notifAsked, setNotifAsked] = useState(flag('notifAsked'));
  const [update, setUpdate] = useState(false);
  const atHome = useRef(false);
  atHome.current = !!me?.name && hash === '#/';

  // Re-register this device for push on every start (subscriptions can change).
  useEffect(() => { if (me?.id) syncPush().catch(() => {}); }, [me?.id]);

  // New version deployed? Reload when the app comes back to the screen on Home. Anywhere else someone may be
  // halfway through a form (e.g. back from bKash with a transaction ID), so show a button instead.
  useEffect(() => {
    const check = async (reloadNow: boolean) => {
      if (!(await updateAvailable())) return;
      if (reloadNow && atHome.current) location.reload(); else setUpdate(true);
    };
    const onVis = () => document.visibilityState === 'visible' && check(true);
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(() => check(false), 10 * 60_000);
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(t); };
  }, []);

  const needsInstall = platform !== 'desktop' && !isStandalone();
  useEffect(() => {
    if (!needsInstall && me === null && entry === 'welcome') setSplash('welcome');
    else if (needsInstall || me !== undefined || offline) setSplash('hidden');
  }, [needsInstall, me, offline, entry]);

  if (needsInstall) {
    return <Shell><InstallScreen /></Shell>;
  }
  if (me === undefined) {
    return offline
      ? <Shell><div className="card empty"><p>Can't reach the club. Check your internet connection.</p><button className="btn" onClick={reload}>Try again</button></div></Shell>
      : <Shell><p className="muted">Loading…</p></Shell>;
  }
  if (me === null) {
    const back = () => setEntry('welcome');
    return (
      <>
        <Welcome onLogin={() => setEntry('login')} onStaff={setEntry} />
        {entry !== 'welcome' && (
          <Shell>{entry === 'login' ? <Login onBack={back} onDone={reload} /> : <StaffLogin role={entry} onBack={back} onDone={reload} />}</Shell>
        )}
      </>
    );
  }
  if (!me.name) return <Shell><Profile me={me} first onDone={reload} /></Shell>;
  if (isStandalone() && pushSupported() && permission() === 'default' && !notifAsked) {
    return <Shell><NotificationsStep onDone={() => { localStorage.setItem('notifAsked', '1'); setNotifAsked(true); }} /></Shell>;
  }

  const staff = me.role === 'club_admin' || me.role === 'court_manager';
  const [, page, id] = hash.split('/');
  let screen;
  if (page === 'book') screen = <Book me={me} onBooked={reload} />;
  else if (page === 'b' && id) screen = <BookingView id={Number(id)} me={me} onChange={reload} />;
  else if (page === 'profile') screen = <Profile me={me} onDone={reload} />;
  else if (page === 'events') screen = <Events me={me} />;
  else if (page === 'manage' && staff) screen = <Manage me={me} />;
  else screen = <Home me={me} />;

  const tab = (href: string, label: string, Icon: () => React.JSX.Element, active: boolean) => (
    <a href={href} aria-current={active ? 'page' : undefined}><Icon />{label}</a>
  );
  return (
    <Shell me={me}>
      {update && (
        <button className="btn" onClick={() => location.reload()}>New version ready · tap to update</button>
      )}
      {screen}
      <div className="tabs">
        <nav aria-label="Main">
          {tab('#/', 'Home', HomeIcon, !page || page === 'b')}
          {tab('#/book', 'Book', CalIcon, page === 'book')}
          {tab('#/events', 'Events', CupIcon, page === 'events')}
          {staff && tab('#/manage', 'Desk', DeskIcon, page === 'manage')}
          {tab('#/profile', 'Profile', UserIcon, page === 'profile')}
        </nav>
      </div>
    </Shell>
  );
}

function Shell({ me, children }: { me?: Me; children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="top">
        <img src="/icon-192.png" alt="" />
        <span className="head">Port City Padel</span>
        {me && <a href="#/profile" aria-label={`${me.name}, your profile`} style={{ textDecoration: 'none', color: 'inherit' }}><Avatar name={me.name} id={me.id} photo={me.photo_at} size={44} /></a>}
      </header>
      <main>{children}</main>
    </div>
  );
}
