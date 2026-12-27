import { useEffect, useMemo, useRef, useState } from 'react';
import { AttributionControl, GeoJSONSource, Map as GlMap, NavigationControl, Popup, type MapMouseEvent } from 'maplibre-gl';
import { t } from '../../services/i18n';
import { lightDevice } from '../../services/mapPower';
import { API_ROOT } from '../../services/platform';
import { HeadingTracker } from '../../services/vehicleHeading';
import type { BikeStation, Stop } from '../../types';
import { baseStyle, FONT_BOLD, LABELS_ABOVE } from '../baseStyle';
import { LEAN_MAP } from '../glSetup';
import type { MapViewProps } from '../MapView';
import { CityLayer } from './cityLayer';

type Feature = { type: 'Feature'; geometry: { type: 'Point'; coordinates: number[] } | { type: 'LineString'; coordinates: number[][] }; properties: Record<string, string | number | boolean> };
const collection = (features: Feature[]) => ({ type: 'FeatureCollection' as const, features });
const point = (lat: number, lon: number, properties: Feature['properties'] = {}): Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

const SOURCES = ['route', 'stops', 'bikes', 'marks'] as const;
const FRAME_MS = 1000 / 30;

/** Vlastiti slojevi: trasa i stajališta na tlu (zgrade ih zaklanjaju), oznake iznad svega */
function addOverlays(map: GlMap, layer: CityLayer, night: boolean) {
  for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: collection([]) });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': night ? '#ffd60a' : '#0b4fae', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 6], 'line-opacity': 0.6 } }, LABELS_ABOVE);
  map.addLayer({ id: 'stops', type: 'circle', source: 'stops', minzoom: 13, paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 8], 'circle-color': '#ffffff', 'circle-stroke-width': 2.5,
    'circle-stroke-color': ['case', ['get', 'route'], '#1d4ed8', '#4b5563'], 'circle-pitch-alignment': 'map' } }, LABELS_ABOVE);
  map.addLayer(layer, LABELS_ABOVE);
  map.addLayer({ id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 16, layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 8 },
    paint: { 'text-color': night ? '#e2e8f0' : '#1f2937', 'text-halo-color': night ? '#0d1322' : '#ffffff', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'bikes', type: 'circle', source: 'bikes', minzoom: 12, paint: { 'circle-radius': 7, 'circle-color': ['case', ['>', ['get', 'bikes'], 0], '#15803d', '#94a3b8'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
  map.addLayer({ id: 'marks', type: 'circle', source: 'marks', paint: { 'circle-radius': ['case', ['get', 'me'], 8, 11], 'circle-color': ['case', ['get', 'me'], '#2563eb', 'rgba(255,255,255,0.6)'], 'circle-stroke-width': ['case', ['get', 'me'], 3, 4], 'circle-stroke-color': ['case', ['get', 'me'], '#ffffff', '#f59e0b'] } });
}

export default function CityMap(props: MapViewProps & { onFail: () => void; /** Korisnik nije sam birao 3D, pa ga smijemo vratiti na običnu kartu */ automatic: boolean }) {
  const { vehicles, stops, shapes, center, zoom, selectedRouteIds, routeStops, darkMode = false, selectedStop, selectedVehicleId = null, userLocation, bikeStations, position } = props;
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
    const light = lightDevice();
    const start = position?.current ?? { center, zoom };
    startCenter.current = center;
    let map: GlMap;
    const layer = new CityLayer({ tileUrl: tile => `${API_ROOT}/city3d/${tile}.bin`, light, animate: !reduced, onLost: () => latest.current.onFail() });
    const dark = layer.setTime(new Date(), latest.current.darkMode ?? false);
    try {
      map = new GlMap({
        container: container.current!, style: baseStyle(dark ? 'night' : 'day', { solid: true }), ...LEAN_MAP, center: [start.center[1], start.center[0]], zoom: Math.max(start.zoom - 1, 14.8), pitch: 58, bearing: -18,
        minZoom: 9.5, maxZoom: 19.5, maxPitch: 78, maxBounds: [[15.5, 45.5], [16.6, 46.1]], attributionControl: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, light ? 1.5 : 2), canvasContextAttributes: { antialias: !light, powerPreference: 'high-performance' },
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
      const [hit] = map.queryRenderedFeatures(around, { layers: ['stops', 'bikes'] });
      if (!hit) return;
      const id = String(hit.properties.id);
      if (hit.layer.id === 'stops') {
        const stop = [...latest.current.stops, ...latest.current.routeStops ?? []].find(item => item.id === id);
        if (stop) latest.current.onStopClick(stop);
      } else {
        const station = latest.current.bikeStations?.find(item => String(item.id) === id);
        if (station) new Popup({ offset: 10 }).setLngLat([station.lon, station.lat]).setDOMContent(bikeCard(station)).addTo(map);
      }
    });
    map.on('contextmenu', pick);
    // Dugi pritisak na zaslonu osjetljivom na dodir (contextmenu ga ne javlja na iOS-u)
    let press = 0;
    const cancel = () => window.clearTimeout(press);
    map.on('touchstart', event => {
      cancel();
      if (event.points.length === 1) press = window.setTimeout(() => latest.current.onPickPoint?.(event.lngLat.lat, event.lngLat.lng), 650);
    });
    for (const name of ['touchend', 'touchcancel', 'movestart'] as const) map.on(name, cancel);
    const userMoved = (event: { originalEvent?: unknown }) => { if (event.originalEvent) { setRiding(false); latest.current.onUserMove?.(); } };
    for (const name of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) map.on(name, userMoved);
    map.on('mousemove', event => { map.getCanvas().style.cursor = layer.pick(event.point.x, event.point.y) ? 'pointer' : ''; });
    map.on('moveend', () => { if (position) { const { lat, lng } = map.getCenter(); position.current = { center: [lat, lng], zoom: map.getZoom() + 1 }; } });

    // Jedna petlja za vozila: 30 slika u sekundi je dovoljno, a u vožnji s vozilom crta se svaka
    let frame = 0, drawn = 0, wasMoving = false, last = 0, frames = 0, pace = 16;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      // Prosječno trajanje slike; ispod ~22 slike u sekundi crtamo jednostavnije (pauza kartice i učitavanje se ne broje)
      const took = now - last;
      last = now;
      if (took < 400 && map.loaded()) { pace += (took - pace) * 0.05; frames++; }
      if (frames > 60 && pace > 45 && layer.quality > 0) {
        layer.quality--;
        frames = 0; pace = 16;
        if (!layer.quality) map.setPixelRatio(1);
      } else if (frames > 60 && pace > 80 && latest.current.automatic) return latest.current.onFail(); // ni najjednostavnije nije glatko
      const id = latest.current.selectedVehicleId;
      const place = ride.current && id ? layer.fleet.place(id, now) : null;
      if (place) {
        const target = (place.heading * 180) / Math.PI + 90, turn = ((target - map.getBearing() + 540) % 360) - 180;
        const at = layer.toLngLat(place.x + Math.cos(place.heading) * 16, place.y + Math.sin(place.heading) * 16), from = map.getCenter();
        const near = Math.abs(from.lng - at[0]) + Math.abs(from.lat - at[1]) < 0.004 && !reduced ? 0.12 : 1;
        map.jumpTo({ center: [from.lng + (at[0] - from.lng) * near, from.lat + (at[1] - from.lat) * near], bearing: map.getBearing() + turn * (reduced ? 1 : 0.06), zoom: map.getZoom() + (18.1 - map.getZoom()) * near, pitch: map.getPitch() + (70 - map.getPitch()) * near });
        return;
      }
      if (now - drawn < FRAME_MS) return;
      const moving = layer.fleet.moving(now);
      if (moving || wasMoving) { drawn = now; map.triggerRepaint(); }
      wasMoving = moving;
    };
    frame = requestAnimationFrame(loop);
    let hidden = 0;
    const visibility = () => {
      window.clearTimeout(hidden);
      if (document.hidden) hidden = window.setTimeout(() => layer.release(), 20_000); else map.triggerRepaint();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { cancelAnimationFrame(frame); cancel(); window.clearTimeout(hidden); document.removeEventListener('visibilitychange', visibility); map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- karta se gradi jednom; podaci stižu kroz efekte ispod
  }, []);

  // Dan i noć prema stvarnom suncu nad Zagrebom, ili uvijek noć uz tamni način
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
    put('route', shapes.filter(shape => selectedRouteIds?.includes(shape.routeId) && shape.coordinates.length > 1)
      .map(shape => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: shape.coordinates.map(([lat, lon]) => [lon, lat]) }, properties: {} })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, shapes, selectedRouteIds?.join()]);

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
    put('marks', [...(selectedStop ? [point(selectedStop.lat, selectedStop.lon, { me: false })] : []), ...(userLocation ? [point(userLocation[0], userLocation[1], { me: true })] : [])]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedStop, userLocation]);

  // Aplikacija centrira kartu (pretraga, moja lokacija, praćenje); prvi put smo već ondje, osim ako se cilj promijenio dok se karta učitavala
  useEffect(() => {
    if (!ready) return;
    const there = startCenter.current === center;
    startCenter.current = null;
    if (there) return;
    // Praćenje vozila na mobitelu šalje točku južno od njega (za 2D kartu); ovdje isto radi `padding`, pa ciljamo samo vozilo
    const followed = vehicles.find(vehicle => vehicle.id === selectedVehicleId && vehicle.lon === center[1]);
    if (!ride.current) ready.map.easeTo({ center: [center[1], followed?.lat ?? center[0]], zoom: Math.max(zoom - 1, 14), padding: cardPadding(ready.map), duration: 800 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.map, center, zoom]);

  return (
    <div role="region" aria-label={t("3D karta javnog prijevoza")} className="relative h-full w-full">
      <div ref={container} className={`h-full w-full ${night ? 'bg-[#1b2438]' : 'bg-[#eceae3]'}`} />
      {selectedVehicleId && ready && (
        <button type="button" aria-pressed={riding} onClick={() => setRiding(value => !value)}
          className="absolute left-1/2 top-28 z-[500] lg:top-3 min-h-11 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#ffd60a] px-5 text-sm font-bold text-[#111111] shadow-lg">
          {riding ? t("Zaustavi vožnju") : t("Vozi se s njim")}
        </button>
      )}
    </div>
  );
}

function bikeCard(station: BikeStation) {
  const card = document.createElement('div');
  for (const text of ['Bajs', station.name, `${t("Slobodnih bicikala: {0}", station.bikes)} · ${t("Slobodnih mjesta: {0}", station.docks)}`, t("Podaci: nextbike (CC0)")]) {
    const line = document.createElement('div');
    line.textContent = text;
    card.append(line);
  }
  card.className = 'text-sm text-slate-900';
  return card;
}
