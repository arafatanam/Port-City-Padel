import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import './styles.css';
import App from './App.tsx';

// Error reports from the live site only. No names, emails, cookies or IPs; log lines stay on the phone.
Sentry.init({
  dsn: 'https://65fcb6e27628457503505c12277c3149@o4512655215034368.ingest.de.sentry.io/4512655221719120',
  enabled: location.hostname === 'portcitypadel.com',
  tunnel: '/api/st', // via our own server, so ad blockers don't drop reports
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
  beforeBreadcrumb: (b) => (b.category === 'console' ? null : b),
});

createRoot(document.getElementById('root')!, {
  onUncaughtError: Sentry.reactErrorHandler(),
  onCaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
}).render(<App />);
