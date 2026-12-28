import { Component, type ReactNode } from 'react';
import { t } from '../services/i18n';

// Nova objava briše stare datoteke, pa otvorena stranica više ne može učitati svoje dijelove. Osvježavanje donosi novu
// verziju; najviše jednom u minuti, a bez pohrane ili mreže nikad, da se stranica ne vrti u krug.
const reloadedKey = 'transit-chunk-reload';
window.addEventListener('vite:preloadError', () => {
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(reloadedKey)) < 60_000) return;
    sessionStorage.setItem(reloadedKey, String(Date.now()));
    window.location.reload();
  } catch { /* bez pohrane ostaje poruka ispod */ }
});

export function LoadError({ text }: { text: string }) {
  return (
    <div role="alert" className="flex h-full min-h-dvh w-full items-center justify-center bg-[#f3f7f6] p-4">
      <div className="max-w-md rounded-3xl border border-rose-100 bg-white p-8 text-center shadow-xl shadow-slate-900/5">
        <h1 className="mb-2 text-xl font-bold text-slate-900">{t("Nešto nije učitano")}</h1>
        <p className="text-sm leading-6 text-slate-600">{text}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-white">{t("Osvježi stranicu")}</button>
      </div>
    </div>
  );
}

/** Greška u bilo kojem dijelu stranice inače ostavi prazan ekran */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <LoadError text={t("Provjeri internetsku vezu i pokušaj ponovno.")} /> : this.props.children; }
}
