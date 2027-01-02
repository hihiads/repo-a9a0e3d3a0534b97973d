import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixed, MapPin } from 'lucide-react';
import { CircleMarker, MapContainer, Marker, Polyline, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import BaseLayer from '../../src/components/BaseLayer';
import MapFallback from '../../src/components/city3d/MapFallback';
import { Fleet, fromPlane } from '../../src/components/city3d/fleet';
import { sunPosition } from '../../src/components/city3d/sun';
import { trainSpec, type Train as Model } from '../../src/components/city3d/trainModels';
import { loadBaseTiles } from '../../src/services/baseTiles';
import { devicePrefers3d } from '../../src/services/mapPower';
import { API_ORIGIN } from '../../src/services/platform';
import { getDevicePosition } from '../../src/services/deviceLocation';
import { nearestStation } from '../../src/services/trainStations';
import { t } from '../../src/services/i18n';
import { useBackCloses } from '../../src/services/backButton';
import TrainCard, { Source, StationCard, clock, delayLabel, trainName, type Train } from './TrainCard';

const TrainScene = lazy(async () => { const [module] = await Promise.all([import('./TrainScene'), loadBaseTiles()]); return module; });

const POLL_MS = 30_000; // rijetko, da ne opterećujemo HŽPP Live
const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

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

/** Točku dovodi u kadar; na mobitelu malo više kad kartica prekriva donji dio karte */
function show(map: L.Map, lat: number, lon: number, zoom: number, card: boolean) {
  const size = map.getSize();
  map.setView(map.unproject(map.project([lat, lon], zoom).add([0, card && size.x < 768 ? size.y * 0.22 : 0]), zoom), zoom);
}

function FocusTrain({ train }: { train?: Train }) {
  const map = useMap();
  useEffect(() => {
    if (!train) return;
    show(map, train.lat, train.lon, Math.max(map.getZoom(), 10), true);
    // Samo pri odabiru: kasnije korisnik slobodno pomiče kartu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, train?.id]);
  return null;
}

/** Moja lokacija ili najbliža stanica: karta ode onamo kad se točka promijeni */
export type Spot = { lat: number; lon: number; zoom: number; card: boolean };
function GoTo({ spot }: { spot: Spot | null }) {
  const map = useMap();
  useEffect(() => { if (spot) show(map, spot.lat, spot.lon, spot.zoom, spot.card); }, [map, spot]);
  return null;
}

type Station = { name: string; lat: number; lon: number; meters: number };
async function findStation(lat: number, lon: number): Promise<Station | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}stations.json`);
  if (!response.ok) throw new Error(String(response.status));
  const stations: { stop_name: string; stop_lat: number; stop_lon: number }[] = await response.json();
  return nearestStation(stations.map(station => ({ name: station.stop_name, lat: station.stop_lat, lon: station.stop_lon })), lat, lon);
}

export default function TrainMap({ query, minimal, dark, onDepartures }: { query: string; minimal: boolean; dark: boolean; onDepartures: (station: string) => void }) {
  const [data, setData] = useState<{ updatedAt: number; trains: Train[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [far, setFar] = useState(true);
  const [riding, setRiding] = useState(false);
  const [show3d, setShow3d] = useState(() => { try { const chosen = localStorage.getItem('transit-map-3d'); return chosen ? chosen === '1' : devicePrefers3d(); } catch { return false; } });
  const [failed3d, setFailed3d] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [me, setMe] = useState<[number, number] | null>(null);
  const [station, setStation] = useState<Station | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState('');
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
    setShow3d(next); setFailed3d(false); setRiding(false); setSpot(null);
    try { localStorage.setItem('transit-map-3d', next ? '1' : '0'); } catch { /* vrijedi za ovaj posjet */ }
  };
  const leave3d = () => { setShow3d(false); setRiding(false); setFailed3d(true); setSpot(null); };
  const select = (id: string | null) => { setSelectedId(id); setRiding(false); setStation(null); setNotice(''); };
  useBackCloses(Boolean(selected || station), () => select(null));
  const locate = (nearest: boolean) => {
    setNotice(''); setLocating(true);
    getDevicePosition(async ({ coords: { latitude: lat, longitude: lon } }) => {
      try {
        const found = nearest ? await findStation(lat, lon) : null;
        select(null); setMe([lat, lon]); setStation(found);
        setSpot(found ? { lat: found.lat, lon: found.lon, zoom: 14, card: true } : { lat, lon, zoom: 13, card: false });
      } catch { setNotice(t("Stanice trenutačno nisu dostupne.")); }
      setLocating(false);
    }, error => {
      setLocating(false);
      setNotice(error.code === error.PERMISSION_DENIED ? t("Lokacija nije dopuštena. Možete je uključiti u postavkama uređaja.") : t("Lokacija trenutačno nije dostupna. Pokušajte ponovno."));
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };

  return <section className={`train-map${far ? ' far' : ''}`} aria-label={t("Karta vlakova uživo")}>
    {show3d ? <MapFallback onFail={leave3d}><Suspense fallback={<div className="train-map-canvas" />}>
      <TrainScene key={String(night)} fleet={fleet} trains={models} selectedId={selected ? selectedId : null} route={selected?.path ? paths.get(selected.path) ?? null : null} riding={riding} night={night}
        me={me} station={station} spot={spot} badge={badge} view={view} onSelect={select} onStopRide={() => setRiding(false)} onFail={leave3d} onSlow={leave3d} />
    </Suspense></MapFallback> : <MapContainer center={view.current.center} zoom={Math.min(14, Math.round(view.current.zoom) + 1)} minZoom={6} zoomControl={false} className="train-map-canvas">
      <ZoomControl zoomInTitle={t("Povećaj kartu")} zoomOutTitle={t("Smanji kartu")} />
      <FarView onChange={setFar} />
      <BaseLayer minimal={minimal} />
      <FocusTrain train={selected} />
      <GoTo spot={spot} />
      {me && <CircleMarker center={me} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }} interactive={false} />}
      {station && <CircleMarker center={[station.lat, station.lon]} radius={11} pathOptions={{ color: '#0b4fae', weight: 4, fillColor: '#fff', fillOpacity: 0.6 }} interactive={false} />}
      {selected?.path && paths.has(selected.path) && <Polyline positions={paths.get(selected.path)!} pathOptions={{ color: '#0b4fae', weight: 4, opacity: 0.5 }} interactive={false} />}
      {trains.map(train => <TrainMarker key={train.id} train={train} fleet={fleet} selected={train.id === selectedId} onSelect={select} />)}
    </MapContainer>}
    <p className="train-map-status" role="status">{failed3d ? t("3D karta se na ovom uređaju ne može prikazati. Vraćena je obična karta.") : failed ? t("Položaji vlakova trenutačno nisu dostupni.")
      : !data ? t("Učitavam vlakove…")
      : trains.length ? <>{t("Vlakova na karti: {0} · {1}", trains.length, clock.format(data.updatedAt))} · <a href="https://hzpp.top" target="_blank" rel="noopener">hzpp.top</a></>
      : t("Trenutačno nema vlakova na karti.")}</p>
    <div className="transit-web-locate">
      <button type="button" aria-pressed={show3d} onClick={() => choose3d(!show3d)} aria-label={t("3D karta")} title={t("3D karta")} className="font-extrabold">{show3d ? '2D' : '3D'}</button>
      <button type="button" onClick={() => locate(false)} disabled={locating} aria-label={t("Moja lokacija")} title={t("Moja lokacija")}><LocateFixed size={21} aria-hidden="true" /></button>
      <button type="button" onClick={() => locate(true)} disabled={locating} aria-label={t("Moja najbliža stanica")} title={t("Moja najbliža stanica")}><MapPin size={21} aria-hidden="true" /></button>
    </div>
    <p className="train-map-source"><Source>{" · " + t("procjena, ne GPS")}</Source></p>
    {notice && <p role="status" className="absolute bottom-20 left-3 right-16 z-[999] rounded-xl bg-white p-3 text-sm text-slate-700 shadow-lg">{notice}</p>}
    {selected ? <TrainCard key={selected.id} train={selected} onClose={() => select(null)} riding={riding} onRide={show3d ? () => setRiding(value => !value) : undefined} />
      : station && <StationCard station={station} trains={all ?? []} onSelect={select} onDepartures={() => onDepartures(station.name)} onClose={() => setStation(null)} />}
  </section>;
}
