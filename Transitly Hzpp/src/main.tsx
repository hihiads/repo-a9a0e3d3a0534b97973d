import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './TransitlyHzpp';
import ErrorBoundary from '../../src/components/ErrorBoundary';
import { AuthProvider } from '../../src/contexts/AuthContext';
import { SiteDesignProvider } from '../../src/services/siteDesign';
import { localizeDocument } from '../../src/services/i18n';
import { registerAlertWorker } from '../../src/services/alerts';
// DM Sans ships with the build, so no request reaches Google Fonts with the visitor's IP.
import '@fontsource-variable/dm-sans/wght.css';
import '../../src/index.css';
import './style.css';

localizeDocument();
registerAlertWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary><AuthProvider><SiteDesignProvider><App /></SiteDesignProvider></AuthProvider></ErrorBoundary></React.StrictMode>
);
