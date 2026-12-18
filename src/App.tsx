import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type Me } from './api.ts';
import { useHash, HomeIcon, CalIcon, UserIcon, DeskIcon, CupIcon } from './ui.tsx';
import { Login, Profile } from './screens/Auth.tsx';
import Home from './screens/Home.tsx';
import Book from './screens/Book.tsx';
import BookingView from './screens/Booking.tsx';
import Manage from './screens/Manage.tsx';
import Events from './screens/Events.tsx';

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const hash = useHash();
  const reload = useCallback(() => {
    api<Me>('/me').then(setMe).catch((e) => setMe(e instanceof ApiError && e.status === 401 ? null : undefined));
  }, []);
  useEffect(reload, [reload]);

  if (me === undefined) return <div className="shell"><main><p className="muted">Loading…</p></main></div>;
  if (me === null) return <Shell><Login onDone={reload} /></Shell>;
  if (!me.name) return <Shell><Profile me={me} first onDone={reload} /></Shell>;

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
    <Shell>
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="top">
        <img src="/icon-192.png" alt="" />
        <span className="head">Port City Padel</span>
      </header>
      <main>{children}</main>
    </div>
  );
}
