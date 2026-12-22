import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, logout, type Me } from './api.ts';
import { Avatar, Loading, useHash, HomeIcon, CalIcon, UserIcon, CupIcon, RankIcon, PeopleIcon, TagIcon, CashIcon, CheckIcon } from './ui.tsx';
import { Login, Profile, StaffLogin, Welcome, portalName, type Portal } from './screens/Auth.tsx';
import Home from './screens/Home.tsx';
import Book from './screens/Book.tsx';
import BookingView from './screens/Booking.tsx';
import { DEPOSITS_ON } from './shared/rules.ts';
import { Day, Payments, Pending, Prices, Report } from './screens/Manage.tsx';
import { AdminPlayers, AdminPromos } from './screens/Admin.tsx';
import { AdminTournaments } from './screens/AdminCups.tsx';
import Events, { Rankings } from './screens/Events.tsx';
import { InstallScreen, NotificationsStep } from './screens/Setup.tsx';
import { setSplash } from './splash.ts';
import { platform, isStandalone, pushSupported, permission, syncPush, updateAvailable } from './pwa.ts';

type Tab = { page: string; label: string; icon: () => React.JSX.Element };
// Each kind of user has their own app. `page` is the address after #/; the first tab is home.
const TABS: Record<string, Tab[]> = {
  player: [
    { page: '', label: 'Home', icon: HomeIcon }, { page: 'book', label: 'Book', icon: CalIcon },
    { page: 'events', label: 'Events', icon: CupIcon }, { page: 'profile', label: 'Profile', icon: UserIcon },
  ],
  club_admin: [
    { page: '', label: 'Events', icon: CupIcon }, { page: 'rankings', label: 'Rankings', icon: RankIcon },
    { page: 'players', label: 'Players', icon: PeopleIcon }, { page: 'promos', label: 'Promos', icon: TagIcon },
  ],
  court_manager: [
    { page: '', label: 'Court', icon: CalIcon }, { page: 'payments', label: 'Payments', icon: CheckIcon },
    ...(DEPOSITS_ON ? [{ page: 'deposits', label: 'Deposits', icon: CheckIcon }] : []),
    { page: 'prices', label: 'Prices', icon: CashIcon }, { page: 'promos', label: 'Promos', icon: TagIcon },
    { page: 'report', label: 'Report', icon: RankIcon },
  ],
};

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
  const [paying, setPaying] = useState(false);
  const [fresh, setFresh] = useState(0); // tapping the tab you're on goes back to its first screen
  // Re-register this device for push on every start (subscriptions can change).
  useEffect(() => { if (me?.id) syncPush().catch(() => {}); }, [me?.id]);

  // New version deployed? Look when the app comes back to the screen, when changing page, and every 2 minutes.
  const looked = useRef(0);
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - looked.current < 30_000) return;
      looked.current = Date.now();
      if (await updateAvailable()) setUpdate(true);
    };
    check();
    document.addEventListener('visibilitychange', check);
    const t = setInterval(check, 2 * 60_000);
    return () => { document.removeEventListener('visibilitychange', check); clearInterval(t); };
  }, [hash]);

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
      : <Shell><Loading /></Shell>;
  }
  // On the last booking step the popup waits, so nobody loses a filled-in booking.
  const popup = update && !paying && <UpdatePopup />;
  const page = hash.split('/')[1] ?? '', id = hash.split('/')[2];

  if (me === null) {
    const back = () => setEntry('welcome');
    return (
      <>
        <Welcome onLogin={() => setEntry('login')} onStaff={setEntry} />
        {entry !== 'welcome' && (
          <Shell key={entry}>{entry === 'login' ? <Login onBack={back} onDone={reload} /> : <StaffLogin role={entry} onBack={back} onDone={reload} />}</Shell>
        )}
        {popup}
      </>
    );
  }
  // The screen changes at once; the server catches up. If it can't be reached they are still logged in, so show that.
  const leave = () => { setEntry('welcome'); setMe(null); logout().catch(reload); };
  if (!me.name) return <Shell><Profile me={me} first onDone={reload} onLogout={leave} /></Shell>;
  if (me.role !== 'club_admin' && isStandalone() && pushSupported() && permission() === 'default' && !notifAsked) {
    return <Shell><NotificationsStep manager={me.role === 'court_manager'} onDone={() => { localStorage.setItem('notifAsked', '1'); setNotifAsked(true); }} /></Shell>;
  }

  const tabs = TABS[me.role] ?? TABS.player;
  const profile = <Profile me={me} onDone={reload} onLogout={leave} />;
  let title: string | undefined, screen;
  if (me.role === 'club_admin') {
    if (page === 'rankings') [title, screen] = ['Rankings', <Rankings me={me} admin />];
    else if (page === 'players') [title, screen] = ['Players', <AdminPlayers />];
    else if (page === 'promos') [title, screen] = ['Promo codes', <AdminPromos />];
    else if (page === 'profile') [title, screen] = ['Your profile', profile];
    else [title, screen] = ['Tournaments', <AdminTournaments />];
  } else if (me.role === 'court_manager') {
    if (page === 'payments') [title, screen] = ['Payments', <Payments />];
    else if (page === 'deposits') [title, screen] = ['Deposits', <Pending />];
    else if (page === 'report') [title, screen] = ['Report', <Report />];
    else if (page === 'prices') [title, screen] = ['Prices', <Prices />];
    else if (page === 'promos') [title, screen] = ['Promo codes', <AdminPromos />];
    else if (page === 'profile') [title, screen] = ['Your profile', profile];
    else [title, screen] = ['Court', <Day />];
  } else if (page === 'book') screen = <Book me={me} step={id} onBooked={reload} onPaying={setPaying} />;
  else if (page === 'b' && id) screen = <BookingView id={Number(id)} me={me} onChange={reload} />;
  else if (page === 'profile') [title, screen] = ['Your profile', profile];
  else if (page === 'events') screen = <Events me={me} />;
  else screen = <Home me={me} />;

  const known = tabs.findIndex((t) => t.page === page);
  const active = known >= 0 ? known : page === 'profile' ? -1 : 0;
  return (
    <>
      <Shell key="app" me={me} page={`${page === 'b' ? hash : page}:${fresh}`} title={title} tabs={
        <nav className="tabs" aria-label="Main" style={{ '--n': tabs.length, '--i': active } as React.CSSProperties}>
          {tabs.map((t, i) => (
            <a key={t.page} href={`#/${t.page}`} aria-current={i === active ? 'page' : undefined} onClick={() => { if (t.page === page) setFresh(fresh + 1); }}><t.icon />{t.label}</a>
          ))}
          <i data-on={active >= 0} aria-hidden="true" />
        </nav>
      }>{screen}</Shell>
      {popup}
    </>
  );
}

/** Can't be dismissed: the only way on is to restart into the new version. */
function UpdatePopup() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className="sheet update" onCancel={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Escape') e.preventDefault(); }}>
      <h2>New version ready</h2>
      <p>Please restart the app to get the latest version. It takes a few seconds and you stay logged in.</p>
      <button className="btn" onClick={() => location.reload()}>Restart app</button>
    </dialog>
  );
}

function Shell({ me, page = '', title, tabs, children }: { me?: Me; page?: string; title?: string; tabs?: React.ReactNode; children: React.ReactNode }) {
  const portal = me && portalName[me.role as Portal];
  return (
    <div className="shell">
      <header className="top">
        <img src="/icon-192.png" alt="" />
        <span className="head">{portal ?? 'Port City Padel'}</span>
        {me && <a href="#/profile" aria-label={`${me.name}, your profile`} style={{ textDecoration: 'none', color: 'inherit' }}><Avatar name={me.name} id={me.id} photo={me.photo_at} size={44} /></a>}
      </header>
      <main key={page}>{title && <h1>{title}</h1>}{children}</main>
      {tabs}
    </div>
  );
}
