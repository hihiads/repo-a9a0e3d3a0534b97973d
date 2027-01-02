import { useEffect, useMemo, useRef, useState } from 'react';
import { drawnWithLine } from '../../services/routePath';
import { AttributionControl, GeoJSONSource, Map as GlMap, NavigationControl, Popup, type MapMouseEvent } from 'maplibre-gl';
import { t } from '../../services/i18n';
import { lightDevice, weakDevice } from '../../services/mapPower';
import { API_ROOT } from '../../services/platform';
import { HeadingTracker } from '../../services/vehicleHeading';
import { jamActions, jamLabel, jamTexts } from '../../services/tramJams';
import type { BikeStation, Stop, TramJam } from '../../types';
import { baseStyle, FONT_BOLD, LABELS_ABOVE } from '../baseStyle';
import { LEAN_MAP } from '../glSetup';
import type { MapViewProps } from '../MapView';
import { CityLayer } from './cityLayer';
import { runCity } from './runCity';
import { CITY } from './tile';

type Feature = { type: 'Feature'; geometry: { type: 'Point'; coordinates: number[] } | { type: 'LineString'; coordinates: number[][] }; properties: Record<string, string | number | boolean> };
const collection = (features: Feature[]) => ({ type: 'FeatureCollection' as const, features });
const point = (lat: number, lon: number, properties: Feature['properties'] = {}): Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

const QUALITY_KEY = 'transit-3d-quality';
/** Mobitel koji je nedavno zastajkivao odmah kreće s jednostavnijim crtanjem; nakon dva tjedna pokuša opet sa svime */
function startQuality() {
  try {
    const [quality, at] = (localStorage.getItem(QUALITY_KEY) ?? '').split(':').map(Number);
    if (quality >= 0 && quality < 2 && Date.now() - at < 14 * 86_400_000) return quality;
  } catch { /* bez pohrane */ }
  return weakDevice() ? 1 : 2;
}

const SOURCES = ['route', 'jams', 'stops', 'bikes', 'marks'] as const;

/** Vlastiti slojevi: trasa i stajališta na tlu (zgrade ih zaklanjaju), oznake iznad svega */
function addOverlays(map: GlMap, layer: CityLayer, night: boolean) {
  for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: collection([]) });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': night ? '#ffd60a' : '#0b4fae', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 6], 'line-opacity': 0.6 } }, LABELS_ABOVE);
  map.addLayer({ id: 'jams', type: 'line', source: 'jams', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': 14, 'line-opacity': 0.6 } }, LABELS_ABOVE);
  map.addLayer({ id: 'stops', type: 'circle', source: 'stops', minzoom: 13, paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 8], 'circle-color': '#ffffff', 'circle-stroke-width': 2.5,
    'circle-stroke-color': ['case', ['get', 'route'], '#1d4ed8', '#4b5563'], 'circle-pitch-alignment': 'map' } }, LABELS_ABOVE);
  map.addLayer(layer, LABELS_ABOVE);
  map.addLayer({ id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 16, layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 8 },
    paint: { 'text-color': night ? '#e2e8f0' : '#1f2937', 'text-halo-color': night ? '#0d1322' : '#ffffff', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'bikes', type: 'circle', source: 'bikes', minzoom: 12, paint: { 'circle-radius': 7, 'circle-color': ['case', ['>', ['get', 'bikes'], 0], '#15803d', '#94a3b8'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
  map.addLayer({ id: 'jam-names', type: 'symbol', source: 'jams', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': 14, 'text-allow-overlap': true, 'text-offset': [0, -1.6] },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#b91c1c', 'text-halo-width': 3 } });
  map.addLayer({ id: 'marks', type: 'circle', source: 'marks', paint: { 'circle-radius': ['case', ['get', 'me'], 8, 11], 'circle-color': ['case', ['get', 'me'], '#2563eb', 'rgba(255,255,255,0.6)'], 'circle-stroke-width': ['case', ['get', 'me'], 3, 4], 'circle-stroke-color': ['case', ['get', 'me'], '#ffffff', '#f59e0b'] } });
}

export default function CityMap(props: MapViewProps & { onFail: () => void; /** Korisnik nije sam birao 3D, pa ga smijemo vratiti na običnu kartu */ automatic: boolean }) {
  const { vehicles, stops, shapes, center, zoom, selectedRouteIds, routeStops, darkMode = false, selectedStop, selectedVehicleId = null, followVehicleId = null, selectedShapeId, userLocation, bikeStations, jams, position } = props;
  const latest = useRef(props);
  latest.current = props;
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ map: GlMap; layer: CityLayer } | null>(null);
  const [night, setNight] = useState<boolean | null>(null);
  const [riding, setRiding] = useState(false);
  const ride = useRef(false);
  ride.current = riding && Boolean(selectedVehicleId);
  if (ready) ready.layer.riding = ride.current;
  const headings = useMemo(() => new HeadingTracker(), []);
  const startCenter = useRef<typeof center | null>(null);
  const shown = useRef(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const light = lightDevice(), quality = startQuality();
    const start = position?.current ?? { center, zoom };
    startCenter.current = center;
    let map: GlMap;
    const layer = new CityLayer({ tileUrl: tile => `${API_ROOT}/city3d/${tile}.bin`, light, animate: !reduced, onLost: () => latest.current.onFail() });
    layer.quality = quality;
    const dark = layer.setTime(new Date(), latest.current.darkMode ?? false);
    try {
      map = new GlMap({
        container: container.current!, style: baseStyle(dark ? 'night' : 'day', { solid: true }), ...LEAN_MAP, center: [start.center[1], start.center[0]], zoom: Math.max(start.zoom - 1, 14.8), pitch: 58, bearing: -18,
        minZoom: 9.5, maxZoom: 19.5, maxPitch: 78, maxBounds: CITY.bounds, attributionControl: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, !quality ? 1 : light ? 1.5 : 2), canvasContextAttributes: { antialias: !light, powerPreference: 'high-performance' },
        locale: { 'NavigationControl.ZoomIn': t("Povećaj kartu"), 'NavigationControl.ZoomOut': t("Smanji kartu"), 'NavigationControl.ResetBearing': t("Okreni kartu prema sjeveru"), 'Map.Title': t("3D karta javnog prijevoza") }
      });
    } catch {
      latest.current.onFail();
      return;
    }
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-left');
    map.once('load', () => { addOverlays(map, layer, dark); shown.current = dark; setNight(dark); setReady({ map, layer }); });

    const pick = (event: MapMouseEvent) => latest.current.onPickPoint?.(event.lngLat.lat, event.lngLat.lng);
    map.on('click', event => {
      if (latest.current.picking) return pick(event);
      if (!map.getLayer('stops')) return;
      const vehicle = layer.pick(event.point.x, event.point.y);
      if (vehicle) return latest.current.onVehicleClick(vehicle);
      const around: [[number, number], [number, number]] = [[event.point.x - 12, event.point.y - 12], [event.point.x + 12, event.point.y + 12]];
      const [hit] = map.queryRenderedFeatures(around, { layers: ['jam-names', 'stops', 'bikes', 'jams'] });
      if (!hit) return;
      const id = String(hit.properties.id);
      if (hit.layer.id.startsWith('jam')) {
        const jam = latest.current.jams?.find(item => item.id === id);
        if (jam) {
          const card = infoCard(jamTexts(jam)), popup = new Popup({ offset: 10 }).setLngLat(event.lngLat).setDOMContent(card).addTo(map), hide = latest.current.onHideJam;
          if (hide) for (const [text, always] of jamActions()) {
            const button = document.createElement('button');
            button.type = 'button'; button.textContent = text;
            button.className = 'mt-2 block min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold';
            button.onclick = () => { popup.remove(); hide(jam, always); };
            card.append(button);
          }
        }
      } else if (hit.layer.id === 'stops') {
        const stop = [...latest.current.stops, ...latest.current.routeStops ?? []].find(item => item.id === id);
        if (stop) latest.current.onStopClick(stop);
      } else {
        const station = latest.current.bikeStations?.find(item => String(item.id) === id);
        if (station) new Popup({ offset: 10 }).setLngLat([station.lon, station.lat]).setDOMContent(infoCard(bikeTexts(station))).addTo(map);
      }
    });
    map.on('contextmenu', pick);
    // Dugi pritisak na zaslonu osjetljivom na dodir (contextmenu ga ne javlja na iOS-u)
    let press = 0;
    const cancel = () => window.clearTimeout(press);
    // Praćenje svaki kadar pomiče kartu i time prekida geste, pa staje dok je prst ili miš na karti
    let held = false;
    const hold = () => { held = true; }, letGo = (event: PointerEvent | TouchEvent) => { held = 'touches' in event && event.touches.length > 0; };
    map.getCanvasContainer().addEventListener('pointerdown', hold);
    for (const name of ['pointerup', 'touchend', 'touchcancel'] as const) window.addEventListener(name, letGo);
    map.on('touchstart', event => {
      cancel();
      if (event.points.length === 1) press = window.setTimeout(() => latest.current.onPickPoint?.(event.lngLat.lat, event.lngLat.lng), 650);
    });
    for (const name of ['touchend', 'touchcancel', 'movestart'] as const) map.on(name, cancel);
    const userMoved = (event: { originalEvent?: unknown }) => { if (event.originalEvent) { setRiding(false); latest.current.onUserMove?.(); } };
    for (const name of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) map.on(name, userMoved);
    map.on('mousemove', event => { map.getCanvas().style.cursor = layer.pick(event.point.x, event.point.y) ? 'pointer' : ''; });
    map.on('moveend', () => { if (position) { const { lat, lng } = map.getCenter(); position.current = { center: [lat, lng], zoom: map.getZoom() + 1 }; } });

    const stop = runCity(map, layer, { reduced, zoom: 18.1, riding: () => ride.current ? latest.current.selectedVehicleId ?? null : null, following: () => held ? null : latest.current.followVehicleId ?? null, onQuality: value => { try { localStorage.setItem(QUALITY_KEY, `${value}:${Date.now()}`); } catch { /* vrijedi za ovaj posjet */ } }, onSlow: () => { if (latest.current.automatic) latest.current.onFail(); } });
    return () => {
      stop(); cancel(); map.remove();
      for (const name of ['pointerup', 'touchend', 'touchcancel'] as const) window.removeEventListener(name, letGo);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- karta se gradi jednom; podaci stižu kroz efekte ispod
  }, []);

  // Dan i noć prema stvarnom suncu nad gradom, ili uvijek noć uz tamni način
  useEffect(() => {
    if (!ready) return;
    const { map, layer } = ready;
    const check = () => {
      const next = layer.setTime(new Date(), darkMode);
      if (next === shown.current) return;
      shown.current = next;
      setNight(next);
      map.setStyle(baseStyle(next ? 'night' : 'day', { solid: true }), { diff: false });
      map.once('style.load', () => { addOverlays(map, layer, next); setReady({ map, layer }); });
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.map, darkMode]);

  const put = (id: (typeof SOURCES)[number], features: Feature[]) => { (ready?.map.getSource(id) as GeoJSONSource | undefined)?.setData(collection(features)); };

  useEffect(() => {
    if (!ready) return;
    headings.setShapes(shapes);
    headings.update(vehicles);
    ready.layer.fleet.setShapes(shapes);
    ready.layer.fleet.update(vehicles, id => headings.get(id), performance.now(), !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    ready.map.triggerRepaint();
  }, [ready, vehicles, shapes, headings]);

  // Kartica vozila ili stanice na mobitelu prekriva donji dio karte, pa odabrano držimo iznad nje
  const cardPadding = (map: GlMap) => {
    const { clientWidth, clientHeight } = map.getContainer();
    return { top: 0, left: 0, right: 0, bottom: (selectedVehicleId || selectedStop) && clientWidth < 768 ? clientHeight * (selectedVehicleId ? 0.32 : 0.45) : 0 };
  };

  useEffect(() => {
    if (!ready) return;
    ready.layer.selectedId = selectedVehicleId;
    if (!selectedVehicleId) setRiding(false);
    ready.map.easeTo({ padding: cardPadding(ready.map), duration: 400 });
    ready.map.triggerRepaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedVehicleId, Boolean(selectedStop)]);

  useEffect(() => {
    put('route', shapes.filter(shape => drawnWithLine(shape, selectedRouteIds ?? [], selectedShapeId))
      .map(shape => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: shape.coordinates.map(([lat, lon]) => [lon, lat]) }, properties: {} })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, shapes, selectedRouteIds?.join(), selectedShapeId]);

  useEffect(() => {
    ready?.layer.setStops(stops);
    const feature = (route: boolean) => (stop: Stop) => point(stop.lat, stop.lon, { id: stop.id, name: stop.name, route });
    put('stops', [...stops.map(feature(false)), ...(routeStops ?? []).map(feature(true))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, stops.length ? stops : null, routeStops?.length ? routeStops : null]);

  useEffect(() => {
    put('bikes', (bikeStations ?? []).map(station => point(station.lat, station.lon, { id: String(station.id), bikes: station.bikes })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, bikeStations?.length ? bikeStations : null]);

  useEffect(() => {
    put('jams', (jams ?? []).flatMap((jam: TramJam) => {
      const properties = { id: jam.id, name: jamLabel(jam) }, middle = jam.path[jam.path.length >> 1];
      return [{ type: 'Feature', geometry: { type: 'LineString', coordinates: jam.path.map(([lat, lon]) => [lon, lat]) }, properties }, point(middle[0], middle[1], properties)];
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, jams?.length ? jams : null]);

  useEffect(() => {
    put('marks', [...(selectedStop ? [point(selectedStop.lat, selectedStop.lon, { me: false })] : []), ...(userLocation ? [point(userLocation[0], userLocation[1], { me: true })] : [])]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedStop, userLocation]);

  // Kad kamera jednom dođe do praćenog vozila, dalje je glatko vodi petlja u runCity, a ne nova lokacija svakih 10 s
  const tracked = useRef<string | null>(null);
  useEffect(() => { if (!followVehicleId) tracked.current = null; }, [followVehicleId]);

  // Aplikacija centrira kartu (pretraga, moja lokacija, praćenje); prvi put smo već ondje, osim ako se cilj promijenio dok se karta učitavala
  useEffect(() => {
    if (!ready) return;
    const there = startCenter.current === center;
    startCenter.current = null;
    if (there || (followVehicleId && tracked.current === followVehicleId)) return;
    tracked.current = followVehicleId;
    // Praćenje vozila na mobitelu šalje točku južno od njega (za 2D kartu); ovdje isto radi `padding`, pa ciljamo samo vozilo,
    // i to ondje gdje će biti nacrtano kad kamera stigne
    const place = followVehicleId ? ready.layer.fleet.place(followVehicleId, performance.now() + 800) : null;
    if (!ride.current) ready.map.easeTo({ center: place ? ready.layer.toLngLat(place.x, place.y) : [center[1], center[0]], zoom: Math.max(zoom - 1, 14), padding: cardPadding(ready.map), duration: 800,
      ...(place && { pitch: Math.min(ready.map.getPitch(), 30) }) }); // strmiji pogled, da vozilo ne nestane iza zgrada
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.map, center, zoom]);

  return (
    <div role="region" aria-label={t("3D karta javnog prijevoza")} className="relative h-full w-full">
      {/* className mora ostati isti: karta na ovaj element stavlja svoju klasu, a React bi je promjenom izbrisao */}
      <div ref={container} className="h-full w-full" style={{ background: night ? '#1b2438' : '#eceae3' }} />
      {selectedVehicleId && ready && (
        <button type="button" aria-pressed={riding} onClick={() => setRiding(value => !value)}
          className="absolute left-1/2 top-28 z-[500] lg:top-3 min-h-11 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#ffd60a] px-5 text-sm font-bold text-[#111111] shadow-lg">
          {riding ? t("Zaustavi vožnju") : t("Vozi se s njim")}
        </button>
      )}
    </div>
  );
}

const bikeTexts = (station: BikeStation) => ['Bajs', station.name, `${t("Slobodnih bicikala: {0}", station.bikes)} · ${t("Slobodnih mjesta: {0}", station.docks)}`, t("Podaci: nextbike (CC0)")];

function infoCard(texts: string[]) {
  const card = document.createElement('div');
  for (const text of texts) {
    const line = document.createElement('div');
    line.textContent = text;
    card.append(line);
  }
  card.className = 'text-sm text-slate-900';
  return card;
}
