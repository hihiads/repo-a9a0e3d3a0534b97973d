import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import BaseLayer from '../../src/components/BaseLayer';
import { API_ORIGIN } from '../../src/services/platform';
import { locale, t } from '../../src/services/i18n';

type Train = {
  id: string; number: string; category: string; from: string; to: string;
  lat: number; lon: number; bearing: number | null; moving: boolean; delay: number | null;
  stops: { name: string; at: number | null; passed: boolean; bus: boolean }[];
};

const POLL_MS = 30_000; // rijetko, da ne opterećujemo HŽPP Live
const clock = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const trainName = (train: Train) => `${train.category === 'P' ? '' : `${train.category} `}${train.number}`.trim();
const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

function delayLabel(delay: number | null) {
  return delay === null ? t("Kašnjenje nije poznato") : delay > 0 ? t("Kasni {0} min", delay) : t("Na vrijeme");
}

function trainIcon(train: Train, selected: boolean) {
  const tone = train.delay === null ? 'unknown' : train.delay >= 10 ? 'late' : train.delay > 0 ? 'minor' : 'ok';
  const arrow = train.bearing === null ? '' : `<svg viewBox="0 0 10 10" width="10" height="10" style="transform:rotate(${Math.round(train.bearing)}deg)" aria-hidden="true"><path d="M5 0 9 9 5 7 1 9Z" fill="currentColor"/></svg>`;
  return L.divIcon({
    className: `train-marker ${tone}${selected ? ' selected' : ''}`, iconSize: [40, 32],
    html: `<span>${arrow}<b>${escape(trainName(train))}</b>${train.delay ? `<i>+${train.delay}</i>` : ''}</span>`
  });
}

function TrainMarker({ train, selected, onSelect }: { train: Train; selected: boolean; onSelect: (id: string) => void }) {
  const marker = useRef<L.Marker>(null);
  const [start] = useState<[number, number]>([train.lat, train.lon]);
  const { bearing, category, delay, number } = train;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icon = useMemo(() => trainIcon(train, selected), [bearing && Math.round(bearing), category, delay, number, selected]);

  // Između dva osvježavanja vlak ravnomjerno klizi do novog položaja; jednom u sekundi je na ovoj udaljenosti dovoljno glatko
  useEffect(() => {
    const layer = marker.current;
    if (!layer) return;
    const from = layer.getLatLng(), to = L.latLng(train.lat, train.lon), begun = Date.now();
    if (from.distanceTo(to) > 5000 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { layer.setLatLng(to); return; }
    const timer = window.setInterval(() => {
      const part = Math.min(1, (Date.now() - begun) / POLL_MS);
      layer.setLatLng([from.lat + (to.lat - from.lat) * part, from.lng + (to.lng - from.lng) * part]);
      if (part === 1) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [train.lat, train.lon]);

  const label = `${t("Vlak")} ${trainName(train)}, ${train.from} – ${train.to}, ${delayLabel(delay)}`;
  return <Marker ref={marker} position={start} icon={icon} title={label} alt={label} zIndexOffset={selected ? 1000 : 0} eventHandlers={{ click: () => onSelect(train.id) }} />;
}

/** Izdaleka su natpisi preklopljeni, pa vlak tada prikazujemo samo točkom */
function FarView({ onChange }: { onChange: (far: boolean) => void }) {
  const map = useMapEvents({ zoomend: () => onChange(map.getZoom() < 9) });
  return null;
}

/** Odabrani vlak dovodi u kadar; na mobitelu malo više, jer kartica prekriva donji dio karte */
function FocusTrain({ train }: { train?: Train }) {
  const map = useMap();
  useEffect(() => {
    if (!train) return;
    const zoom = Math.max(map.getZoom(), 10), size = map.getSize();
    const center = map.project([train.lat, train.lon], zoom).add([0, size.x < 600 ? size.y * 0.22 : 0]);
    map.setView(map.unproject(center, zoom), zoom);
    // Samo pri odabiru: kasnije korisnik slobodno pomiče kartu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, train?.id]);
  return null;
}

export default function TrainMap({ query, minimal }: { query: string; minimal: boolean }) {
  const [data, setData] = useState<{ updatedAt: number; trains: Train[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [far, setFar] = useState(true);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch(`${API_ORIGIN}/api/trains`, { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        const next = await response.json();
        if (!gone) { setData(next); setFailed(false); }
      } catch { if (!gone) { setFailed(true); setData(null); } }
    };
    void load();
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => { gone = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, []);

  const trains = (data?.trains ?? []).filter(train => train.number.toUpperCase().startsWith(query));
  const selected = trains.find(train => train.id === selectedId);
  const ahead = selected?.stops.filter(stop => !stop.passed) ?? [];

  return <section className={`train-map${far ? ' far' : ''}`} aria-label={t("Karta vlakova uživo")}>
    <MapContainer center={[45.1, 16.4]} zoom={window.innerWidth < 700 ? 7 : 8} minZoom={6} zoomControl={false} className="train-map-canvas">
      <ZoomControl zoomInTitle={t("Povećaj kartu")} zoomOutTitle={t("Smanji kartu")} />
      <FarView onChange={setFar} />
      <BaseLayer minimal={minimal} />
      <FocusTrain train={selected} />
      {trains.map(train => <TrainMarker key={train.id} train={train} selected={train.id === selectedId} onSelect={setSelectedId} />)}
    </MapContainer>
    <p className="train-map-status" role="status">{failed ? t("Položaji vlakova trenutačno nisu dostupni.")
      : !data ? t("Učitavam vlakove…")
      : trains.length ? t("Vlakova na karti: {0} · {1}", trains.length, clock.format(data.updatedAt))
      : t("Trenutačno nema vlakova na karti.")}</p>
    {selected && <article className="train-card" aria-label={`${t("Vlak")} ${trainName(selected)}`}>
      <button type="button" className="train-card-close" aria-label={t("Zatvori")} onClick={() => setSelectedId(null)}>×</button>
      <h2>{t("Vlak") + " "}{trainName(selected)}</h2>
      <p>{selected.from} → {selected.to}</p>
      <p className={`train-delay ${selected.delay ? 'late' : ''}`}>{delayLabel(selected.delay)}{!selected.moving && ` · ${t("Stoji")}`}</p>
      <ol>{ahead.map((stop, index) => <li key={`${stop.name}-${index}`}><span>{stop.name}{stop.bus && ` (${t("autobus")})`}</span><b>{stop.at ? clock.format(stop.at) : '—'}</b></li>)}</ol>
    </article>}
    <p className="train-map-source">{t("Izvor položaja:") + " "}<a href="https://hzpp.top" target="_blank" rel="noopener">HŽPP Live (hzpp.top)</a>. {t("Položaj je procjena iz voznog reda i prijavljenog kašnjenja, ne GPS.")}</p>
  </section>;
}
