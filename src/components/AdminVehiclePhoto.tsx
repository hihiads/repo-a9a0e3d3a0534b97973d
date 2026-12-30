import { useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '../services/i18n';
import { API_ROOT } from '../services/platform';
import { AdminSection, type AdminRequest } from './AdminDashboard';
import { lookupRijekaBus, pickVehicle, useVehicleAutofill } from './adminVehicleLookup';

const endpoint = '/vehicle-photo-uploads';
type PhotoNetwork = 'zet' | 'praha' | 'rijeka';
/** Brojevi vozila se preklapaju sa ZET-ovima, pa se praška spremaju pod "cz", a riječka pod "ri" + broj */
const PREFIX = { zet: '', praha: 'cz', rijeka: 'ri' };
const input = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

/** `admin` adds up to six photos per vehicle and removes them; a contributor only adds a vehicle's first photo. */
export default function AdminVehiclePhoto({ request, admin = false }: { request: AdminRequest; admin?: boolean }) {
  const [id, setId] = useState('');
  const [network, setNetwork] = useState<PhotoNetwork>('zet');
  const [model, setModel] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<number>();
  const [current, setCurrent] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController>();

  const [autofill, notFound] = useVehicleAutofill(request, found => pickVehicle(found),
    fill => setModel(current => fill({ garageNumber: '', model: current, source: '' }).model ?? current));

  useEffect(() => () => active.current?.abort(), []);

  const vehicleId = PREFIX[network] + id.trim();
  const photosUrl = `${API_ROOT}/vehicle-photos/${vehicleId}`;
  useEffect(() => {
    setSaved([]);
    if (!admin || !/^(?:cz|ri)?\d{1,8}$/.test(vehicleId)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(photosUrl, { signal: controller.signal })
        .then(response => response.ok ? response.json() as Promise<{ revision: string; revisions?: string[] }> : undefined)
        .then(photo => setSaved(photo ? photo.revisions ?? [photo.revision] : []))
        .catch(() => {});
    }, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [admin, photosUrl, vehicleId, reload]);

  async function remove(revision: string) {
    setMessage('');
    try {
      await request(`${endpoint}/photos/${vehicleId}/${revision}`, { method: 'DELETE' });
      setMessage(t("Fotografija je uklonjena."));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("Zahtjev nije uspio."));
    }
    setReload(value => value + 1);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!files.length || active.current) return;
    if (files.some(file => !file.size || file.size > 1_000_000_000)) {
      setMessage(t("Fotografija smije imati najviše 1 GB."));
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setMessage('');
    let done = 0;
    try {
      for (const file of files) {
        setCurrent(done + 1);
        await uploadOne(file, controller.signal);
        done++;
      }
      setFiles([]);
      if (fileInput.current) fileInput.current.value = '';
      setMessage(done > 1 ? t("Fotografije su spremljene.") : t("Fotografija je spremljena."));
    } catch (error) {
      const reason = controller.signal.aborted ? t("Učitavanje je prekinuto.") : error instanceof Error ? error.message : t("Zahtjev nije uspio.");
      setMessage(done ? `${t("Spremljeno fotografija:")} ${done}. ${reason}` : reason);
      setFiles(remaining => remaining.slice(done));
    } finally {
      active.current = undefined;
      setProgress(undefined);
      setReload(value => value + 1);
    }
  }

  async function uploadOne(file: File, signal: AbortSignal) {
    setProgress(0);
    let path;
    try {
      const { token, chunkBytes } = await request<{ token: string; chunkBytes: number }>(endpoint, {
        method: 'POST', signal, body: JSON.stringify({ id: vehicleId, model: model.trim(), bytes: file.size })
      });
      path = `${endpoint}/${token}`;
      for (let offset = 0; offset < file.size; offset += chunkBytes) {
        const end = Math.min(file.size, offset + chunkBytes);
        await request(`${path}/${offset}`, {
          method: 'PUT', signal, headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(offset, end)
        });
        setProgress(Math.floor(end * 100 / file.size));
      }
      await request(`${path}/finish`, { method: 'POST', signal });
      path = undefined;
    } finally {
      if (path) void request(path, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  }

  return <AdminSection title="Fotografija vozila" open>
    <form className="space-y-3" onSubmit={upload}>
      <fieldset className="grid gap-3 sm:grid-cols-2" disabled={progress !== undefined}>
        <label className="text-sm">{t("Mreža")}<select className={input} value={network} onChange={event => { setNetwork(event.target.value as PhotoNetwork); setId(''); autofill(''); }}>
          <option value="zet">ZET (Zagreb)</option><option value="praha">PID (Praha)</option><option value="rijeka">Autotrolej (Rijeka)</option>
        </select></label>
        <label className="text-sm">{network === 'praha' ? t("Evidencijski broj") : network === 'rijeka' ? t("Garažni broj") : t("ZET ID")}<input className={input} inputMode="numeric" pattern="[0-9]{1,8}" required value={id} onChange={event => { setId(event.target.value); if (network !== 'praha') autofill(event.target.value.trim(), network === 'rijeka' ? lookupRijekaBus : undefined); }} />{network !== 'praha' && notFound && <span role="status" className="mt-1 block text-xs font-semibold text-red-700">{t("Vozilo nije pronađeno.")}</span>}</label>
        <label className="text-sm">{t("Model")}<input className={input} maxLength={80} required value={model} onChange={event => setModel(event.target.value)} /></label>
        <label className="text-sm sm:col-span-2">{admin ? t("Fotografije vozila") : t("Fotografija vozila")}
          <input ref={fileInput} className={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={admin} required onChange={event => setFiles([...event.target.files ?? []])} />
        </label>
        <p className="text-xs text-slate-600 sm:col-span-2">{admin ? t("JPG, PNG ili WebP do 1 GB i 50 megapiksela, najviše 6 po vozilu.") : t("JPG, PNG ili WebP do 1 GB i 50 megapiksela.")}</p>
        <button className="w-fit rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{files.length > 1 ? t("Učitaj fotografije") : t("Učitaj fotografiju")}</button>
      </fieldset>
      {saved.length > 0 && <ul className="grid grid-cols-3 gap-2" aria-label={t("Spremljene fotografije")}>
        {saved.map(revision => <li key={revision} className="space-y-1">
          <img src={`${photosUrl}/${revision}.webp`} alt="" loading="lazy" className="aspect-[4/3] w-full rounded bg-slate-100 object-cover" />
          <button type="button" className="min-h-11 w-full rounded border border-slate-300 px-2 py-1 text-xs" disabled={progress !== undefined} onClick={() => void remove(revision)}>{t("Ukloni")}</button>
        </li>)}
      </ul>}
      {progress !== undefined && <div className="flex flex-wrap items-center gap-3 text-sm">
        <progress value={progress} max={100} aria-label={t("Napredak učitavanja")} />
        <span role="status">{files.length > 1 && `${current}/${files.length} · `}{progress === 100 ? t("Obrađujem fotografiju…") : `${progress}%`}</span>
        {progress < 100 && <button type="button" className="rounded border border-slate-300 px-2 py-1" onClick={() => active.current?.abort()}>{t("Odustani")}</button>}
      </div>}
      {message && <p className="text-sm text-slate-700" role="status">{message}</p>}
    </form>
  </AdminSection>;
}
