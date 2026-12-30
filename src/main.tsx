import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthProvider } from './contexts/AuthContext';
import { SiteDesignProvider } from './services/siteDesign';
import { localizeDocument, t } from './services/i18n';
import { registerAlertWorker } from './services/alerts';
import TransitLoadingAnimation from './components/TransitLoadingAnimation';
import ErrorBoundary from './components/ErrorBoundary';
import './index.css';
import { christmasSeason } from './services/christmas';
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
// Božićni ukras od 1. prosinca do 6. siječnja; u Postavkama se može isključiti, admin ga nema
try {
  if (christmasSeason() && window.location.pathname !== '/admin' && localStorage.getItem('transit-xmas') !== '0') document.documentElement.classList.add('xmas');
} catch { /* storage unavailable */ }
try { if (localStorage.getItem('transit-large-text') === '1') document.documentElement.classList.add('large-text'); } catch { /* storage unavailable */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
    <React.Suspense fallback={<div className="transit-loader-page"><TransitLoadingAnimation mode="tram" label={t("Učitavam…")} /></div>}>
    {window.location.pathname === '/auth/turnstile' ? <NativeTurnstilePage /> :
      window.location.pathname === '/admin' ? <AdminPanel /> : <AuthProvider><SiteDesignProvider>{window.location.pathname === '/confirm-parent' ? <ParentConsentPage /> : window.location.pathname === '/delete-account' ? <AccountDeletionPage /> : ['/privacy', '/terms', '/cookies'].includes(window.location.pathname) ? <LegalPage /> : ['/status', '/feedback'].includes(window.location.pathname) ? <TransitHelp feedback={window.location.pathname === '/feedback'} /> : /^(\/praha|\/rijeka)?\/vehicle-history\/?$/.test(window.location.pathname) ? (
        <React.Suspense fallback={<p role="status" className="p-4 text-sm">{t("Učitavam povijest vozila…")}</p>}>
          <VehicleHistory />
        </React.Suspense>
      ) : <App />}</SiteDesignProvider></AuthProvider>}
    </React.Suspense>
    </ErrorBoundary>
  </React.StrictMode>
);
