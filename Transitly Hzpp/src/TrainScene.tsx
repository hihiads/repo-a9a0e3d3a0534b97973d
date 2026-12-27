import { useEffect, useRef } from 'react';
import { AttributionControl, GeoJSONSource, Map as GlMap, NavigationControl, type LayerSpecification } from 'maplibre-gl';
import { baseStyle, LABELS_ABOVE } from '../../src/components/baseStyle';
import { CityLayer } from '../../src/components/city3d/cityLayer';
import type { Fleet } from '../../src/components/city3d/fleet';
import { runCity } from '../../src/components/city3d/runCity';
import { toTile } from '../../src/components/city3d/tile';
import { TrainPainter, type Train } from '../../src/components/city3d/trainModels';
import { LEAN_MAP } from '../../src/components/glSetup';
import { API_ROOT } from '../../src/services/platform';
import { lightDevice } from '../../src/services/mapPower';
import { t } from '../../src/services/i18n';
import type { Spot } from './TrainMap';

/** Zagreb ima vlastite 3D zgrade s krovovima; drugdje ih podižemo iz podloge karte */
const inZagreb = (lat: number, lon: number) => { const { x, y } = toTile(lat, lon); return x >= 17819 && x < 17862 && y >= 11661 && y < 11707; };
/** Širina u metrima na tlu -> pikseli po zoomu */
const meters = (wide: number) => ['interpolate', ['exponential', 2], ['zoom'], 14, wide * 0.3, 20, wide * 19] as never;

/** Pruga izbliza: tucanik, pragovi i dvije tračnice na razmaku od 1435 mm */
function railLayers(night: boolean): LayerSpecification[] {
  const line = (id: string, paint: Record<string, unknown>) => ({
    id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15,
    filter: ['all', ['==', ['get', 'class'], 'rail'], ['!=', ['get', 'brunnel'], 'tunnel']], paint
  }) as LayerSpecification;
  return [
    line('ballast', { 'line-color': night ? '#2a3040' : '#b9b2a6', 'line-width': meters(3.8) }),
    line('sleepers', { 'line-color': night ? '#3a3f4d' : '#8a7f72', 'line-width': meters(2.6), 'line-dasharray': [0.1, 0.13] }),
    line('rails', { 'line-color': night ? '#8f9bb5' : '#6d6a68', 'line-width': meters(0.14), 'line-gap-width': meters(1.5) })
  ];
}

interface TrainSceneProps {
  fleet: Fleet; trains: Train[]; selectedId: string | null; route: [number, number][] | null; riding: boolean; night: boolean;
  me: [number, number] | null; station: { lat: number; lon: number } | null; spot: Spot | null;
  badge: (train: Train) => { text: string; color: string };
  view: { current: { center: [number, number]; zoom: number } };
  onSelect: (id: string) => void; onStopRide: () => void; onFail: () => void; onSlow: () => void;
}

/** 3D karta vlakova. Dan i noć mijenja se izgradnjom nove karte (`key`), uz isti pogled */
export default function TrainScene(props: TrainSceneProps) {
  const { fleet, trains, selectedId, route, riding, night, view, me, station, spot } = props;
  const latest = useRef(props);
  latest.current = props;
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<{ map: GlMap; layer: CityLayer } | null>(null);
  /** Odabrani vlak ostaje u kadru dok korisnik sam ne pomakne kartu */
  const following = useRef(false);

  const showRoute = () => {
    const { route: line } = latest.current;
    (scene.current?.map.getSource('route') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: line ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line.map(([lat, lon]) => [lon, lat]) } }] : [] });
  };
  const showMarks = () => {
    const { me, station } = latest.current;
    const mark = (lat: number, lon: number, own: boolean) => ({ type: 'Feature' as const, properties: { own }, geometry: { type: 'Point' as const, coordinates: [lon, lat] } });
    (scene.current?.map.getSource('marks') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [...(station ? [mark(station.lat, station.lon, false)] : []), ...(me ? [mark(me[0], me[1], true)] : [])] });
  };
  /** Prostor koji prekriva kartica: dolje na mobitelu, desno na računalu */
  const cardPadding = (map: GlMap) => { const { clientWidth, clientHeight } = map.getContainer(), narrow = clientWidth < 768; return { top: 0, left: 0, right: narrow ? 0 : 400, bottom: narrow ? clientHeight * 0.45 : 0 }; };
  const focus = () => {
    const at = scene.current, id = latest.current.selectedId, place = id ? fleet.place(id, performance.now()) : null;
    if (!at || !place || latest.current.riding) return;
    const narrow = at.map.getContainer().clientWidth < 768;
    following.current = true;
    // Kamera stane ukoso uz bok vlaka, na onu stranu do koje se treba manje okrenuti
    const along = (place.heading * 180) / Math.PI + 90, now = at.map.getBearing();
    const [turn] = [50, 130, 230, 310].map(side => ((along + side - now + 540) % 360 + 360) % 360 - 180).sort((a, b) => Math.abs(a) - Math.abs(b));
    at.map.easeTo({ center: at.layer.toLngLat(place.x, place.y), zoom: Math.max(at.map.getZoom(), narrow ? 16.9 : 17.4), pitch: 64, bearing: now + turn, padding: cardPadding(at.map), duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 });
  };

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches, light = lightDevice();
    const layer = new CityLayer({
      tileUrl: tile => `${API_ROOT}/city3d/${tile}.bin`, light, animate: !reduced, onLost: () => latest.current.onFail(),
      trains: { fleet, painter: new TrainPainter(), badge: vehicle => latest.current.badge(vehicle as Train) }
    });
    layer.setTime(new Date(), night);
    const { center, zoom } = view.current;
    let map: GlMap;
    try {
      map = new GlMap({
        container: container.current!, style: baseStyle(night ? 'night' : 'day', { solid: true }), ...LEAN_MAP, center: [center[1], center[0]], zoom, pitch: zoom > 12 ? 60 : 30,
        minZoom: 5.5, maxZoom: 19, maxPitch: 78, maxBounds: [[11, 41], [22, 48]], attributionControl: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, light ? 1.5 : 2), canvasContextAttributes: { antialias: !light, powerPreference: 'high-performance' },
        locale: { 'NavigationControl.ZoomIn': t("Povećaj kartu"), 'NavigationControl.ZoomOut': t("Smanji kartu"), 'NavigationControl.ResetBearing': t("Okreni kartu prema sjeveru"), 'Map.Title': t("Karta vlakova uživo") }
      });
    } catch {
      latest.current.onFail();
      return;
    }
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-left');
    const place = () => {
      const { lat, lng } = map.getCenter();
      view.current = { center: [lat, lng], zoom: map.getZoom() };
      if (map.getLayer('houses')) map.setLayoutProperty('houses', 'visibility', inZagreb(lat, lng) ? 'none' : 'visible');
    };
    map.once('load', () => {
      map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': night ? '#ffd60a' : '#0b4fae', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 16, 7], 'line-opacity': 0.55 } }, 'rail');
      for (const rail of railLayers(night)) map.addLayer(rail, LABELS_ABOVE);
      map.addLayer({ id: 'houses', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: {
        'fill-extrusion-color': night ? '#33405e' : '#e4dccd', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } }, LABELS_ABOVE);
      map.addLayer(layer, LABELS_ABOVE);
      map.addSource('marks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'marks', type: 'circle', source: 'marks', paint: {
        'circle-radius': ['case', ['get', 'own'], 8, 11], 'circle-color': ['case', ['get', 'own'], '#2563eb', 'rgba(255,255,255,0.6)'], 'circle-stroke-width': ['case', ['get', 'own'], 3, 4], 'circle-stroke-color': ['case', ['get', 'own'], '#fff', '#0b4fae'] } });
      scene.current = { map, layer };
      layer.selectedId = latest.current.selectedId;
      layer.riding = latest.current.riding;
      place(); showRoute(); showMarks(); focus();
    });
    map.on('moveend', place);
    map.on('click', event => { const train = scene.current && layer.pick(event.point.x, event.point.y); if (train) latest.current.onSelect(train.id); });
    map.on('mousemove', event => { map.getCanvas().style.cursor = scene.current && layer.pick(event.point.x, event.point.y) ? 'pointer' : ''; });
    map.on('dragstart', () => { following.current = false; });
    for (const name of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) map.on(name, (event: { originalEvent?: unknown }) => { if (event.originalEvent) latest.current.onStopRide(); });
    const stop = runCity(map, layer, { reduced, zoom: 17.2, riding: () => latest.current.riding ? latest.current.selectedId : null, following: () => following.current ? latest.current.selectedId : null, onSlow: () => latest.current.onSlow() });
    return () => { stop(); scene.current = null; map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- karta se gradi jednom; ostalo stiže kroz `latest` i efekte ispod
  }, []);

  useEffect(() => { scene.current?.map.triggerRepaint(); }, [trains]);
  useEffect(() => { showRoute(); }, [route]);
  useEffect(() => { showMarks(); }, [me, station]);
  useEffect(() => {
    if (!spot || !scene.current) return;
    following.current = false;
    scene.current.map.easeTo({ center: [spot.lon, spot.lat], zoom: spot.zoom, padding: spot.card ? cardPadding(scene.current.map) : { top: 0, right: 0, bottom: 0, left: 0 }, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 });
  }, [spot]);
  useEffect(() => {
    if (!scene.current) return;
    scene.current.layer.selectedId = selectedId;
    scene.current.layer.riding = riding;
    scene.current.map.triggerRepaint();
    focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, riding]);

  return <div ref={container} role="region" aria-label={t("3D karta")} className="train-map-canvas" />;
}
