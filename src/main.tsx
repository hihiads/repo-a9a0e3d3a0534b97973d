import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthProvider } from './contexts/AuthContext';
import { SiteDesignProvider } from './services/siteDesign';
import { localizeDocument, t } from './services/i18n';
import { registerAlertWorker } from './services/alerts';
import TransitLoadingAnimation from './components/TransitLoadingAnimation';
import './index.css';
import 'leaflet/dist/leaflet.css';

// Stranice koje većina posjetitelja nikad ne otvori (admin, pravni tekstovi, potvrde) učitavaju se tek kad zatrebaju,
// pa ne povećavaju skriptu koju treba preuzeti prije prikaza karte.
const AdminPanel = React.lazy(() => import('./components/AdminPanel'));
const TransitHelp = React.lazy(() => import('./components/TransitHelp'));
const LegalPage = React.lazy(() => import('./components/LegalPage'));
const ParentConsentPage = React.lazy(() => import('./components/ParentConsentPage'));
const AccountDeletionPage = React.lazy(() => import('./components/AccountDeletionPage'));
const NativeTurnstilePage = React.lazy(() => import('./components/Auth/useTurnstile').then(module => ({ default: module.NativeTurnstilePage })));
const VehicleHistory = React.lazy(() => import('./components/VehicleHistory'));

localizeDocument();
registerAlertWorker();
// Minimalistički izgled za sve javne stranice; admin panel zadržava svoj
if (window.location.pathname !== '/admin') document.documentElement.classList.add('ui-min');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={<div className="transit-loader-page"><TransitLoadingAnimation mode="tram" label={t("Učitavam…")} /></div>}>
    {window.location.pathname === '/auth/turnstile' ? <NativeTurnstilePage /> :
      window.location.pathname === '/admin' ? <AdminPanel /> : <AuthProvider><SiteDesignProvider>{window.location.pathname === '/confirm-parent' ? <ParentConsentPage /> : window.location.pathname === '/delete-account' ? <AccountDeletionPage /> : ['/privacy', '/terms', '/cookies'].includes(window.location.pathname) ? <LegalPage /> : ['/status', '/feedback'].includes(window.location.pathname) ? <TransitHelp feedback={window.location.pathname === '/feedback'} /> : /^(\/praha)?\/vehicle-history\/?$/.test(window.location.pathname) ? (
        <React.Suspense fallback={<p role="status" className="p-4 text-sm">{t("Učitavam povijest vozila…")}</p>}>
          <VehicleHistory />
        </React.Suspense>
      ) : <App />}</SiteDesignProvider></AuthProvider>}
    </React.Suspense>
  </React.StrictMode>
);
