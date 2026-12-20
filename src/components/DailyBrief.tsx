import { useEffect, useState } from 'react';
import { api } from '../api';
import { dayBrief, type DayBrief } from '../services/dailyBrief';
import { locale, t } from '../services/i18n';
import type { AdminRequest } from './AdminDashboard';

const count = new Intl.NumberFormat(locale);
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50';

function previousDay(day: string) {
  return new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
}

/** Dnevni pregled: aktivnost iz dnevne statistike i brojke vozila iz povijesti vozila, danas i jučer. */
export default function DailyBrief({ request, days }: { request: AdminRequest; days: { activeAccounts: number | null; visitors: number }[] }) {
  const [today, setToday] = useState<DayBrief>();
  const [yesterday, setYesterday] = useState<DayBrief>();
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const [rare, latest] = await Promise.all([
        request<{ _id: string }[]>('/dashboard/rare-vehicles'),
        api.getVehicleHistory('', new AbortController().signal),
      ]);
      const rareIds = new Set(rare.map(vehicle => vehicle._id));
      const earlier = previousDay(latest.today);
      const previous = earlier >= latest.earliest ? await api.getVehicleHistory(earlier, new AbortController().signal) : null;
      setToday(dayBrief(latest.vehicles, rareIds));
      setYesterday(previous ? dayBrief(previous.vehicles, rareIds) : undefined);
      setUnavailable(!latest.available);
    } catch {
      setUnavailable(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void load(); }, [request]);

  const rows: [string, number | undefined, number | undefined][] = [
    [t("Aktivni računi"), days[0]?.activeAccounts ?? undefined, days[1]?.activeAccounts ?? undefined],
    [t("Posjetitelji"), days[0]?.visitors, days[1]?.visitors],
    [t("Vozila viđena"), today?.vehicles, yesterday?.vehicles],
    [t("Autobusi"), today?.buses, yesterday?.buses],
    [t("Tramvaji"), today?.trams, yesterday?.trams],
    [t("Rijetka vozila"), today?.rare, yesterday?.rare],
    [t("Niskopodna vozila"), today?.lowFloor, yesterday?.lowFloor],
    [t("Visokopodna vozila"), today?.highFloor, yesterday?.highFloor],
    [t("Tramvaji nepoznatog modela"), today?.unknownModel, yesterday?.unknownModel],
    [t("Linije"), today?.lines, yesterday?.lines],
  ];
  const show = (value: number | undefined) => (value === undefined ? '—' : count.format(value));

  return <section className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{t("Dnevni pregled")}</h2>
      <button type="button" className={button} disabled={busy} onClick={() => void load()}>{busy ? t("Učitavam…") : t("Osvježi")}</button>
    </div>
    <p className="mt-2 text-sm text-slate-600">{t("Danas i jučer iz dnevne aktivnosti i povijesti vozila.")}</p>
    {unavailable && <p role="status" className="mt-3 text-sm text-slate-600">{t("Povijest vozila trenutačno nije dostupna.")}</p>}
    <table className="mt-3 w-full text-sm">
      <thead>
        <tr className="text-left text-slate-600">
          <th scope="col" className="py-2">{t("Pokazatelj")}</th>
          <th scope="col" className="py-2 text-right">{t("Danas")}</th>
          <th scope="col" className="py-2 text-right">{t("Jučer")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map(([label, now, before]) => <tr key={label}>
          <th scope="row" className="py-2 text-left font-medium">{label}</th>
          <td className="py-2 text-right tabular-nums">{show(now)}</td>
          <td className="py-2 text-right tabular-nums text-slate-600">{show(before)}</td>
        </tr>)}
      </tbody>
    </table>
  </section>;
}
