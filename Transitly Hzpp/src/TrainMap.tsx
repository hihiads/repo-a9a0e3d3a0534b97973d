import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import BaseLayer from '../../src/components/BaseLayer';
import MapFallback from '../../src/components/city3d/MapFallback';
import { Fleet, fromPlane } from '../../src/components/city3d/fleet';
import { sunPosition } from '../../src/components/city3d/sun';
import { trainSpec, type Train as Model } from '../../src/components/city3d/trainModels';
import { loadBaseTiles } from '../../src/services/baseTiles';
import { devicePrefers3d } from '../../src/services/mapPower';
import { API_ORIGIN } from '../../src/services/platform';
import { locale, t } from '../../src/services/i18n';

const TrainScene = lazy(async () => { const [module] = await Promise.all([import('./TrainScene'), loadBaseTiles()]); return module; });

type Train = {
  id: string; number: string; category: string; from: string; to: string;
  lat: number; lon: number; bearing: number | null; moving: boolean; delay: number | null;
  ahead: number; path: string | null; cars: string[];
  stops: { name: string; at: number | null; passed: boolean; bus: boolean }[];
};

const POLL_MS = 30_000; // rijetko, da ne opterećujemo HŽPP Live
const clock = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const trainName = (train: Train) => `${train.category === 'P' ? '' : `${train.category} `}${train.number}`.trim();
const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

function delayLabel(delay: number | null) {
  return delay === null ? t("Kašnjenje nije poznato") : delay > 0 ? t("Kasni {0} min", delay) : t("Na vrijeme");
}

const TONES = { unknown: '#475569', ok: '#17603f', minor: '#8a4b00', late: '#a3241c' };
const toneOf = (delay: number | null) => delay === null ? 'unknown' : delay >= 10 ? 'late' : delay > 0 ? 'minor' : 'ok';
const toModel = (train: Train): Model => ({
  id: train.id, type: 'unknown', line: train.number, direction: train.to, lat: train.lat, lon: train.lon, lastUpdate: 0, source: 'realtime',
  shapeId: train.path, routeId: train.path, delaySeconds: train.delay, ahead: train.ahead ?? 0, cars: train.cars ?? [], category: train.category
});
const badge = ({ line, delaySeconds: delay }: Model) => ({ text: `${line}${delay ? ` +${delay}` : ''}`, color: TONES[toneOf(delay ?? null)] });

/** Putanje po pruzi za vlakove na karti; svaka se preuzima jednom i dalje je čuva preglednik */
function usePaths(trains: Train[]) {
  const [paths, setPaths] = useState<ReadonlyMap<string, [number, number][]>>(new Map());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const missing = [...new Set(trains.flatMap(train => train.path && !asked.current.has(train.path) ? [train.path] : []))];
    if (!missing.length) return;
    for (const id of missing) asked.current.add(id);
    void Promise.all(missing.map(async id => {
      try {
        const response = await fetch(`${API_ORIGIN}/api/trains/paths/${id}`);
        if (response.ok) return [id, await response.json()] as const;
      } catch { /* bez putanje vlak klizi ravno; tražimo je ponovno idući krug */ }
      asked.current.delete(id);
      return null;
    })).then(found => setPaths(old => new Map([...old, ...found.filter(item => item !== null)])));
  }, [trains]);
  return paths;
}

function trainIcon(train: Train, selected: boolean) {
  const tone = toneOf(train.delay);
  const arrow = train.bearing === null ? '' : `<svg viewBox="0 0 10 10" width="10" height="10" style="transform:rotate(${Math.round(train.bearing)}deg)" aria-hidden="true"><path d="M5 0 9 9 5 7 1 9Z" fill="currentColor"/></svg>`;
  return L.divIcon({
    className: `train-marker ${tone}${selected ? ' selected' : ''}`, iconSize: [40, 32],
    html: `<span>${arrow}<b>${escape(trainName(train))}</b>${train.delay ? `<i>+${train.delay}</i>` : ''}</span>`
  });
}

function TrainMarker({ train, fleet, selected, onSelect }: { train: Train; fleet: Fleet; selected: boolean; onSelect: (id: string) => void }) {
  const marker = useRef<L.Marker>(null);
  const [start] = useState<[number, number]>([train.lat, train.lon]);
  const { bearing, category, delay, number } = train;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icon = useMemo(() => trainIcon(train, selected), [bearing && Math.round(bearing), category, delay, number, selected]);

  // Vlak klizi po pruzi; jednom u sekundi je na ovoj udaljenosti dovoljno glatko
  useEffect(() => {
    const move = () => {
      const place = fleet.place(train.id, performance.now());
      if (place) { const { lat, lon } = fromPlane(place.x, place.y); marker.current?.setLatLng([lat, lon]); }
    };
    move();
    const timer = window.setInterval(move, 1000);
    return () => window.clearInterval(timer);
  }, [fleet, train.id]);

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

export default function TrainMap({ query, minimal, dark }: { query: string; minimal: boolean; dark: boolean }) {
  const [data, setData] = useState<{ updatedAt: number; trains: Train[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [far, setFar] = useState(true);
  const [riding, setRiding] = useState(false);
  const [show3d, setShow3d] = useState(() => { try { const chosen = localStorage.getItem('transit-map-3d'); return chosen ? chosen === '1' : devicePrefers3d(); } catch { return false; } });
  const [failed3d, setFailed3d] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const view = useRef<{ center: [number, number]; zoom: number }>({ center: [45.1, 16.4], zoom: window.innerWidth < 700 ? 6 : 7 });
  const fleet = useMemo(() => new Fleet({ motionMs: POLL_MS, snapMeters: 4000, jitterMeters: 800, spec: trainSpec }), []);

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

  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);

  const all = data?.trains;
  const trains = useMemo(() => (all ?? []).filter(train => train.number.toUpperCase().startsWith(query)), [all, query]);
  const paths = usePaths(trains);
  const models = useMemo(() => {
    const next = trains.map(toModel);
    fleet.setShapes([...paths].map(([id, coordinates]) => ({ id, routeId: id, coordinates })));
    fleet.update(next, id => trains.find(train => train.id === id)?.bearing ?? null, performance.now(), !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    return next;
  }, [fleet, paths, trains]);
  const selected = trains.find(train => train.id === selectedId);
  const night = dark || sunPosition(now, 45.8, 16).altitude < -0.06;
  const choose3d = (next: boolean) => {
    setShow3d(next); setFailed3d(false); setRiding(false);
    try { localStorage.setItem('transit-map-3d', next ? '1' : '0'); } catch { /* vrijedi za ovaj posjet */ }
  };
  const leave3d = () => { setShow3d(false); setRiding(false); setFailed3d(true); };
  const select = (id: string | null) => { setSelectedId(id); setRiding(false); };
  const ahead = selected?.stops.filter(stop => !stop.passed) ?? [];

  return <section className={`train-map${far ? ' far' : ''}`} aria-label={t("Karta vlakova uživo")}>
    {show3d ? <MapFallback onFail={leave3d}><Suspense fallback={<div className="train-map-canvas" />}>
      <TrainScene key={String(night)} fleet={fleet} trains={models} selectedId={selected ? selectedId : null} route={selected?.path ? paths.get(selected.path) ?? null : null} riding={riding} night={night}
        badge={badge} view={view} onSelect={select} onStopRide={() => setRiding(false)} onFail={leave3d} onSlow={leave3d} />
    </Suspense></MapFallback> : <MapContainer center={view.current.center} zoom={Math.min(14, Math.round(view.current.zoom) + 1)} minZoom={6} zoomControl={false} className="train-map-canvas">
      <ZoomControl zoomInTitle={t("Povećaj kartu")} zoomOutTitle={t("Smanji kartu")} />
      <FarView onChange={setFar} />
      <BaseLayer minimal={minimal} />
      <FocusTrain train={selected} />
      {selected?.path && paths.has(selected.path) && <Polyline positions={paths.get(selected.path)!} pathOptions={{ color: '#0b4fae', weight: 4, opacity: 0.5 }} interactive={false} />}
      {trains.map(train => <TrainMarker key={train.id} train={train} fleet={fleet} selected={train.id === selectedId} onSelect={select} />)}
    </MapContainer>}
    <button type="button" className="train-map-3d" aria-pressed={show3d} aria-label={t("3D karta")} title={t("3D karta")} onClick={() => choose3d(!show3d)}>{show3d ? '2D' : '3D'}</button>
    <p className="train-map-status" role="status">{failed3d ? t("3D karta se na ovom uređaju ne može prikazati. Vraćena je obična karta.") : failed ? t("Položaji vlakova trenutačno nisu dostupni.")
      : !data ? t("Učitavam vlakove…")
      : trains.length ? t("Vlakova na karti: {0} · {1}", trains.length, clock.format(data.updatedAt))
      : t("Trenutačno nema vlakova na karti.")}</p>
    {selected && <article className="train-card" aria-label={`${t("Vlak")} ${trainName(selected)}`}>
      <button type="button" className="train-card-close" aria-label={t("Zatvori")} onClick={() => select(null)}>×</button>
      <h2>{t("Vlak") + " "}{trainName(selected)}</h2>
      <p>{selected.from} → {selected.to}</p>
      <p className={`train-delay ${selected.delay ? 'late' : ''}`}>{delayLabel(selected.delay)}{!selected.moving && ` · ${t("Stoji")}`}</p>
      {show3d && <button type="button" className="train-ride" aria-pressed={riding} onClick={() => setRiding(value => !value)}>{riding ? t("Zaustavi vožnju") : t("Vozi se s njim")}</button>}
      <ol>{ahead.map((stop, index) => <li key={`${stop.name}-${index}`}><span>{stop.name}{stop.bus && ` (${t("autobus")})`}</span><b>{stop.at ? clock.format(stop.at) : '—'}</b></li>)}</ol>
    </article>}
    <p className="train-map-source">{t("Izvor položaja:") + " "}<a href="https://hzpp.top" target="_blank" rel="noopener">HŽPP Live (hzpp.top)</a>. {t("Položaj je procjena iz voznog reda i prijavljenog kašnjenja, ne GPS.")}</p>
  </section>;
}
