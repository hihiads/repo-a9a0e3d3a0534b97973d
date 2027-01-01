import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { t } from '../services/i18n';
import { API_ROOT, isNativeApp } from '../services/platform';
import { vehicleTypeLabel } from '../services/vehicleType';
import type { Vehicle } from '../types';

interface LateTrip { tripId: string; type: Vehicle['type']; zetId: string | null; direction: string; from: number; to: number; at: number; minutes: number }

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Oduzima se od datuma, a ne od trenutka: dan pomicanja sata ima 23 ili 25 sati
const zagrebDay = (back: number) => new Date(Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short' }).format(Date.now())) - back * 86_400_000).toISOString().slice(0, 10);
const minuteOf = (text: string) => { const [hour, minute] = text.split(':').map(Number); return hour * 60 + minute; };
const field = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base';
/** Vožnja je mogla biti tvoja ako je kasnila do ovoliko minuta prije ili poslije upisanog vremena */
const AROUND = 30;

/** Potvrda o kašnjenju ZET-ove vožnje; s `tripId` (iz kartice vozila) odmah se izdaje, inače korisnik nađe svoju vožnju */
export default function DelayCertificatePanel({ tripId, line: startLine = '', onClose }: { tripId?: string; line?: string; onClose: () => void }) {
  const [line, setLine] = useState(startLine);
  const [day, setDay] = useState(() => zagrebDay(0));
  const [time, setTime] = useState(() => clock.format(Date.now()));
  const [trips, setTrips] = useState<LateTrip[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [made, setMade] = useState<{ code: string; minutes: number } | null>(null);

  async function ask<T>(path: string, options?: RequestInit): Promise<T | null> {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`${API_ROOT}/zagreb/${path}`, options), body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error);
      return body;
    } catch (error) {
      setMessage(error instanceof Error && !(error instanceof TypeError) && error.message ? t(error.message) : t("Nema veze sa serverom. Pokušaj ponovno."));
      return null;
    } finally { setBusy(false); }
  }
  const issue = async (id: string, on?: string) => setMade(await ask('delay-certificates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day: on, tripId: id }) }));
  const asked = useRef(false);
  useEffect(() => { if (tripId && !asked.current) { asked.current = true; void issue(tripId); } }); // samo jednom, pri otvaranju
  const search = async () => {
    setTrips(null);
    setTrips((await ask<{ trips: LateTrip[] }>(`delays?line=${encodeURIComponent(line.trim().toUpperCase())}&day=${day}`))?.trips ?? null);
  };
  const around = minuteOf(time), near = trips?.filter(trip => {
    const from = minuteOf(clock.format(trip.from)) - AROUND, length = (trip.to - trip.from) / 60_000 + 2 * AROUND;
    return (around - from + 2880) % 1440 <= length;
  });

  const url = made && `${isNativeApp() ? 'https://transitly.eu' : window.location.origin}/potvrda/${made.code}`;
  async function share() {
    try {
      if (navigator.share) return await navigator.share({ title: t("Potvrda o kašnjenju"), url: url! });
      await navigator.clipboard.writeText(url!);
      setMessage(t("Link je kopiran. Zalijepi ga u poruku."));
    } catch (error) { if ((error as Error).name !== 'AbortError') setMessage(t("Link: {0}", url!)); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="certificate-title" className="anim-panel fixed inset-0 z-[1500] flex flex-col bg-white text-slate-900">
      <header className="flex items-center justify-between gap-3 bg-slate-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <h1 id="certificate-title" className="text-xl font-bold">{t("Potvrda o kašnjenju")}</h1>
        <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="p-2 hover:bg-white/10"><X size={22} aria-hidden="true" /></button>
      </header>
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4">
        {made ? <div className="space-y-3">
          <p className="text-lg font-bold">{t("Potvrda je spremna: kašnjenje {0} min", made.minutes)}</p>
          <p className="border border-slate-300 bg-slate-50 p-3 text-center font-mono text-2xl font-bold tracking-wider">{made.code}</p>
          <p className="text-sm text-slate-700">{t("Pošalji link školi ili poslodavcu. Na njemu sami mogu provjeriti vožnju i kašnjenje. Vrijedi 120 dana.")}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void share()} className="min-h-11 flex-1 rounded-lg bg-primary px-3 font-semibold text-white">{t("Podijeli")}</button>
            <a href={url!} target="_blank" rel="noreferrer" className="grid min-h-11 flex-1 place-items-center rounded-lg border border-slate-300 px-3 font-semibold">{t("Otvori potvrdu")}</a>
          </div>
        </div> : <>
          <p className="text-sm text-slate-700">{t("Zakasnio si zbog ZET-a? Nađi svoju vožnju i dobit ćeš potvrdu s kodom koju škola ili poslodavac mogu provjeriti. Bilježimo kašnjenja od 5 minuta i više, a čuvamo ih tri dana.")}</p>
          <form className="grid grid-cols-2 gap-3 sm:grid-cols-3" onSubmit={event => { event.preventDefault(); void search(); }}>
            <label className="text-sm font-semibold">{t("Linija")}<input required maxLength={16} pattern="[A-Za-z0-9\-]+" value={line} onChange={event => setLine(event.target.value)} className={field} autoComplete="off" /></label>
            <label className="text-sm font-semibold">{t("Oko koliko sati")}<input required type="time" value={time} onChange={event => setTime(event.target.value)} className={field} /></label>
            <label className="col-span-2 text-sm font-semibold sm:col-span-1">{t("Dan")}<select value={day} onChange={event => setDay(event.target.value)} className={field}>
              {[t("Danas"), t("Jučer"), t("Prekjučer")].map((name, back) => <option key={name} value={zagrebDay(back)}>{name}</option>)}
            </select></label>
            <button disabled={busy} className="col-span-2 min-h-11 rounded-lg bg-primary px-3 font-semibold text-white disabled:opacity-60 sm:col-span-3">{t("Nađi vožnju")}</button>
          </form>
          {near && !near.length && <p role="status" className="text-sm">{t("Oko tog vremena nijedna vožnja linije {0} nije kasnila 5 minuta ili više.", line.trim())}</p>}
          {near && near.length > 0 && <ul className="divide-y divide-slate-200 border border-slate-200">{near.map(trip => <li key={trip.tripId}>
            <button type="button" disabled={busy} onClick={() => void issue(trip.tripId, day)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-60">
              <span className="min-w-0 flex-1"><span className="block font-semibold">→ {trip.direction}</span>
                <span className="block text-sm text-slate-600">{vehicleTypeLabel(trip.type)}{trip.zetId && ` ${trip.zetId}`} · {t("najviše oko {0}", clock.format(trip.at))}</span></span>
              <span className="shrink-0 font-bold text-red-700">+{trip.minutes} min</span>
            </button></li>)}</ul>}
        </>}
        {busy && <p role="status" className="text-sm text-slate-600">{t("Učitavam…")}</p>}
        {message && <p role="alert" className="text-sm text-slate-800">{message}</p>}
      </div>
    </div>
  );
}
