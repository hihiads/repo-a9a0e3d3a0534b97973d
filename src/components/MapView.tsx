import { t } from '../services/i18n';
import { isPrague, isRijeka, timetableCity } from '../services/network';
import { useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import { MapContainer, Popup, useMap, useMapEvents, CircleMarker, Polyline, Tooltip, ZoomControl } from 'react-leaflet';
import { Vehicle, Stop, TransitShape, BikeStation, TramJam } from '../types';
import { drawnWithLine } from '../services/routePath';
import { HeadingTracker } from '../services/vehicleHeading';
import VehicleMarker from './VehicleMarker';
import { vehicleScale } from './vehicleIcon';
import { followFleet, setMotionPaused } from '../services/markerMotion';
import { Fleet } from './city3d/fleet';
import { VehicleIconStyle } from '../services/vehicleIconStyle';
import BaseLayer from './BaseLayer';
import { jamActions, jamLabel, jamTexts } from '../services/tramJams';

/** Zadnji pogled na kartu (Leaflet zoom); prenosi se između 2D i 3D karte */
export interface MapPosition { center: [number, number]; zoom: number }

export interface MapViewProps {
  vehicles: Vehicle[];
  stops: Stop[];
  shapes: TransitShape[];
  center: [number, number];
  zoom: number;
  showStops: boolean;
  selectedRouteIds?: string[];
  routeStops?: Stop[];
  darkMode?: boolean;
  minimalDesign?: boolean;
  vehicleIconStyle?: VehicleIconStyle;
  selectedStop?: Stop | null;
  selectedVehicleId?: string | null;
  /** Vozilo koje karta prati dok je korisnik ne pomakne */
  followVehicleId?: string | null;
  selectedShapeId?: string | null;
  userLocation?: [number, number];
  onVehicleClick: (vehicle: Vehicle) => void;
  onStopClick: (stop: Stop) => void;
  /** Korisnik je sam pomaknuo ili zumirao kartu */
  onUserMove?: () => void;
  /** Bajs stanice; prazno = sloj isključen */
  bikeStations?: BikeStation[];
  /** Zastoji tramvaja */
  jams?: TramJam[];
  /** Samo moderator zastoja */
  onHideJam?: (jam: TramJam, always: boolean) => void;
  /** Dugi pritisak (ili desni klik) na kartu; uz `picking` i običan dodir */
  onPickPoint?: (lat: number, lon: number) => void;
  picking?: boolean;
  position?: React.MutableRefObject<MapPosition | null>;
}

function PointPicker({ onPick, picking }: { onPick: (lat: number, lon: number) => void; picking: boolean }) {
  useMapEvents({
    contextmenu: event => onPick(event.latlng.lat, event.latlng.lng),
    click: event => { if (picking) onPick(event.latlng.lat, event.latlng.lng); }
  });
  return null;
}

function MapController({ center, zoom, onUserMove, position }: Pick<MapViewProps, 'center' | 'zoom' | 'onUserMove' | 'position'>) {
  const map = useMap();
  // Povratak iz 3D karte: ostajemo gdje je korisnik gledao
  const restored = useRef(Boolean(position?.current));
  // Pomak koji pokrene aplikacija (centriranje, praćenje vozila) nije korisnikov pomak karte
  const programmatic = useRef(false);

  useEffect(() => {
    if (restored.current) { restored.current = false; return; }
    programmatic.current = true;
    const done = () => { programmatic.current = false; };
    map.once('moveend', done);
    map.setView(center, zoom);
    return () => { map.off('moveend', done); };
  }, [center, zoom, map]);

  useMapEvents({
    dragstart: () => onUserMove?.(),
    zoomstart: () => { if (!programmatic.current) onUserMove?.(); },
    moveend: () => { if (position) { const { lat, lng } = map.getCenter(); position.current = { center: [lat, lng], zoom: map.getZoom() }; } }
  });

  return null;
}

/**
 * Veličina vozila ide preko CSS varijable na karti, pa promjena zooma ne uzrokuje
 * ni React render ni ponovno građenje ikona. Animacija pomaka staje dok traje zoom.
 */
function VehicleScaleController() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const apply = (zoom: number) => {
      const scale = vehicleScale(zoom);
      container.style.setProperty('--vs', String(Math.round(scale * 100) / 100));
      container.classList.toggle('vs-small', scale < 0.7);
    };
    apply(map.getZoom());
    const onZoomAnim = (event: L.ZoomAnimEvent) => apply(event.zoom);
    let revealTimer = 0;
    const onZoomStart = () => {
      setMotionPaused(true);
      // Pri gustom prikazu markeri se tijekom zumiranja sakrivaju: Leaflet inače svaki od ~300 markera
      // preračunava u svakom kadru, a to na slabijim Androidima daje 3-5 kadrova u sekundi
      window.clearTimeout(revealTimer);
      container.classList.remove('vm-reveal');
      if (container.classList.contains('vm-dense')) container.classList.add('vm-zooming');
    };
    const onZoomEnd = () => {
      apply(map.getZoom());
      setMotionPaused(false);
      if (container.classList.contains('vm-zooming')) {
        container.classList.remove('vm-zooming');
        container.classList.add('vm-reveal');
        revealTimer = window.setTimeout(() => container.classList.remove('vm-reveal'), 260);
      }
    };
    map.on('zoomanim', onZoomAnim);
    map.on('zoomstart', onZoomStart);
    map.on('zoomend', onZoomEnd);
    return () => {
      map.off('zoomanim', onZoomAnim);
      map.off('zoomstart', onZoomStart);
      map.off('zoomend', onZoomEnd);
      window.clearTimeout(revealTimer);
      container.classList.remove('vm-zooming', 'vm-reveal');
      setMotionPaused(false);
    };
  }, [map]);
  return null;
}

/** Izgled vozila (slike ili krugovi) prebacuje se klasom na karti; ikone se pritom ne grade ponovno. */
function VehicleStyleController({ style }: { style: VehicleIconStyle }) {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    container.classList.add(`vi-${style}`);
    return () => container.classList.remove(`vi-${style}`);
  }, [map, style]);
  return null;
}

// Najmanji zoom na kojem se crtaju stajališta; dalje od toga ih je previše za crtanje
const MIN_STOP_ZOOM = 14;

/** Bajs stanice (javni bicikli): zeleno kad ima bicikala, sivo kad nema; od zooma 13 */
function BikeMarkers({ stations }: { stations: BikeStation[] }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  if (zoom < 13) return null;
  return <>{stations.map(station => <CircleMarker key={station.id} center={[station.lat, station.lon]} radius={7}
    pathOptions={{ color: '#ffffff', weight: 2, fillColor: station.bikes > 0 ? '#15803d' : '#94a3b8', fillOpacity: 1 }}>
    <Popup>
      <div className="p-1">
        <div className="text-xs font-semibold uppercase text-slate-500">Bajs</div>
        <div className="font-bold">{station.name}</div>
        <div className="text-sm">{t("Slobodnih bicikala: {0}", station.bikes)} · {t("Slobodnih mjesta: {0}", station.docks)}</div>
        <div className="mt-1 text-[11px] text-slate-500">{t("Podaci: nextbike (CC0)")}</div>
      </div>
    </Popup>
  </CircleMarker>)}</>;
}

function JamInfo({ jam, onHide }: { jam: TramJam; onHide?: MapViewProps['onHideJam'] }) {
  const [title, lines, trams, minutes, note] = jamTexts(jam);
  return <div className="p-1">
    <div className="font-bold">{title}</div>
    <div className="text-sm font-semibold">{lines}</div>
    <div className="text-sm">{trams} · {minutes}</div>
    <div className="mt-1 text-[11px] text-slate-500">{note}</div>
    {onHide && jamActions().map(([text, always]) => <button key={text} type="button" onClick={() => onHide(jam, always)}
      className="mt-2 block min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-900">{text}</button>)}
  </div>;
}

/** Crta samo stajališta u vidnom polju (uz rezervu), umjesto svih nekoliko tisuća. */
function StopMarkers({ stops, onStopClick }: { stops: Stop[]; onStopClick: (stop: Stop) => void }) {
  const map = useMap();
  const [view, setView] = useState(() => ({ bounds: map.getBounds().pad(0.3), zoom: map.getZoom() }));
  useMapEvents({
    moveend: () => setView({ bounds: map.getBounds().pad(0.3), zoom: map.getZoom() }),
    zoomend: () => setView({ bounds: map.getBounds().pad(0.3), zoom: map.getZoom() }),
  });
  const visible = useMemo(
    () => view.zoom < MIN_STOP_ZOOM ? [] : stops.filter(stop => view.bounds.contains([stop.lat, stop.lon])),
    [stops, view]
  );
  return (
    <>
      {view.zoom < MIN_STOP_ZOOM && (
        <div role="status" className="pointer-events-none absolute bottom-9 left-1/2 z-[500] -translate-x-1/2 whitespace-nowrap rounded-full bg-[#071a2b]/90 px-3 py-1.5 text-xs font-semibold text-white">{t("Približi kartu da se vide stanice")}</div>
      )}
      {visible.map((stop) => (
        <CircleMarker
          key={stop.id}
          center={[stop.lat, stop.lon]}
          radius={5}
          pathOptions={{
            color: '#4b5563',
            fillColor: '#9ca3af',
            fillOpacity: 0.7,
            weight: 2
          }}
          eventHandlers={{
            click: () => onStopClick(stop),
            add: (event) => {
              const path = event.target.getElement() as SVGElement;
              path.setAttribute('tabindex', '0');
              path.setAttribute('role', 'button');
              path.setAttribute('aria-label', t("Otvori stajalište {0}", stop.name));
              path.addEventListener('keydown', (keyEvent) => {
                if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                  keyEvent.preventDefault();
                  onStopClick(stop);
                }
              });
            }
          }}
        >
          <Popup>
            <div className="p-2">
              <div className="font-bold text-sm">{stop.name}</div>
              <div className="text-xs text-gray-500">{isPrague ? t("Stanica PID-a") : isRijeka ? t("Stanica Autotroleja") : timetableCity ? `${t("Stanica")} · ${timetableCity.operator}` : t("Stanica ZET-a")}</div>
              {stop.code && (
                <div className="text-xs text-gray-500">{t("Kod:") + " "}{stop.code}</div>
              )}
              {stop.wheelchairAccessible && (
                <div className="text-xs text-green-700 mt-1">{t("♿ Pristupačno")}</div>
              )}
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </>
  );
}

/**
 * Crta samo vozila u vidnom polju (uz rezervu). Pri udaljenom prikazu su vidljiva sva vozila, ali pri
 * zumiranju DOM i React rade s dijelom od ~340 markera, što je glavni trošak prvog crtanja karte.
 */
// Iznad ove količine markera u (proširenom) vidnom polju prikaz je "gust": vozila su točkice bez sjene i oznake linije.
// Dva praga (histereza) sprječavaju treperenje kad broj vozila oscilira oko granice.
const DENSE_ENTER = 200;
const DENSE_EXIT = 150;

function VehicleMarkers({ vehicles, fleet, selectedId, onClick }: {
  vehicles: Vehicle[];
  fleet: Fleet;
  selectedId: string | null;
  onClick: (vehicle: Vehicle) => void;
}) {
  const map = useMap();
  const [bounds, setBounds] = useState(() => map.getBounds().pad(0.6));
  useMapEvents({ moveend: () => setBounds(map.getBounds().pad(0.6)) });
  const visible = useMemo(
    () => vehicles.filter(vehicle => vehicle.id === selectedId || bounds.contains([vehicle.lat, vehicle.lon])),
    [vehicles, bounds, selectedId]
  );
  useEffect(() => followFleet(fleet), [vehicles, fleet]);
  const count = visible.length;
  useEffect(() => {
    const container = map.getContainer();
    container.classList.toggle('vm-dense', count > (container.classList.contains('vm-dense') ? DENSE_EXIT : DENSE_ENTER));
  }, [map, count]);
  useEffect(() => () => map.getContainer().classList.remove('vm-dense'), [map]);
  return (
    <>
      {visible.map(vehicle => (
        <VehicleMarker
          key={vehicle.id}
          vehicle={vehicle}
          fleet={fleet}
          selected={vehicle.id === selectedId}
          onClick={onClick}
        />
      ))}
    </>
  );
}

export default function MapView({
  vehicles,
  stops,
  shapes,
  center,
  zoom,
  showStops,
  selectedRouteIds = [],
  routeStops = [],
  darkMode = false,
  minimalDesign = false,
  vehicleIconStyle = 'basic',
  selectedStop = null,
  selectedVehicleId = null,
  selectedShapeId,
  userLocation,
  onVehicleClick,
  onStopClick,
  onUserMove,
  bikeStations = [],
  jams = [],
  onHideJam,
  onPickPoint,
  picking = false,
  position,
}: MapViewProps) {
  const [{ headings, fleet }] = useState(() => ({ headings: new HeadingTracker(), fleet: new Fleet() }));
  useMemo(() => {
    headings.setShapes(shapes);
    headings.update(vehicles);
    fleet.setShapes(shapes);
    fleet.update(vehicles, id => headings.get(id), performance.now(), !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [vehicles, shapes, headings, fleet]);

  return (
    <div role="region" aria-label={t("Interaktivna karta javnog prijevoza. Koristite kontrole za zumiranje i pomicanje karte.")} className="h-full w-full">
    <MapContainer
      center={position?.current?.center ?? center}
      zoom={position?.current ? Math.round(position.current.zoom) : zoom}
      className="w-full h-full"
      zoomControl={false}
    >
      <ZoomControl zoomInTitle={t("Povećaj kartu")} zoomOutTitle={t("Smanji kartu")} />
      <MapController center={center} zoom={zoom} onUserMove={onUserMove} position={position} />
      {onPickPoint && <PointPicker onPick={onPickPoint} picking={picking} />}
      <VehicleScaleController />
      <VehicleStyleController style={vehicleIconStyle} />
      <BaseLayer minimal={minimalDesign} />

      {userLocation && <CircleMarker center={userLocation} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}><Popup>{t("Vaša lokacija")}</Popup></CircleMarker>}

      {shapes.filter(shape => drawnWithLine(shape, selectedRouteIds, selectedShapeId)).map(shape => (
        <Polyline
          key={`selected-${shape.id}`}
          positions={shape.coordinates}
          pathOptions={{ color: darkMode ? '#ffffff' : '#000000', weight: 5, opacity: 0.9 }}
        />
      ))}

      {routeStops.map(stop => (
        <CircleMarker
          key={`route-stop-${stop.id}`}
          center={[stop.lat, stop.lon]}
          radius={6}
          pathOptions={{ color: '#1d4ed8', fillColor: '#ffffff', fillOpacity: 1, weight: 3 }}
          eventHandlers={{
            click: () => onStopClick(stop),
            add: (event) => {
              const path = event.target.getElement() as SVGElement;
              path.setAttribute('tabindex', '0');
              path.setAttribute('role', 'button');
              path.setAttribute('aria-label', t("Otvori stajalište {0}", stop.name));
              path.addEventListener('keydown', (keyEvent) => {
                if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                  keyEvent.preventDefault();
                  onStopClick(stop);
                }
              });
            }
          }}
        />
      ))}

      {/* Odabrano stajalište (npr. iz pretrage) istaknuto je i kad su stanice sakrivene */}
      {selectedStop && (
        <CircleMarker
          key={`selected-stop-${selectedStop.id}`}
          center={[selectedStop.lat, selectedStop.lon]}
          radius={11}
          interactive={false}
          pathOptions={{ color: '#f59e0b', weight: 4, fillColor: '#ffffff', fillOpacity: 0.9 }}
        />
      )}

      {/* Stanice */}
      {showStops && <StopMarkers stops={stops} onStopClick={onStopClick} />}
      {bikeStations.length > 0 && <BikeMarkers stations={bikeStations} />}

      {jams.map(jam => (
        <Polyline key={`jam-${jam.id}`} positions={jam.path} pathOptions={{ color: '#dc2626', weight: 14, opacity: 0.55 }}>
          <Tooltip permanent interactive direction="top" className="jam-label">{jamLabel(jam)}</Tooltip>
          <Popup><JamInfo jam={jam} onHide={onHideJam} /></Popup>
        </Polyline>
      ))}

      {/* Vozila */}
      <VehicleMarkers vehicles={vehicles} fleet={fleet} selectedId={selectedVehicleId} onClick={onVehicleClick} />
    </MapContainer>
    </div>
  );
}
