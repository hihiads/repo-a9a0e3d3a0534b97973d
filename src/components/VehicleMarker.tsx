import { memo, useEffect, useMemo, useRef } from 'react';
import { vehicleTypeLabel } from '../services/vehicleType';
import { Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { relativeUpdateTime, t } from '../services/i18n';
import { moveMarker, stopMarker } from '../services/markerMotion';
import { pathAlongShape, snapToShape } from '../services/routePath';
import { Vehicle } from '../types';
import { applyVehiclePose, vehicleIcon } from './vehicleIcon';

interface VehicleMarkerProps {
  vehicle: Vehicle;
  bearing: number | null;
  /** Trasa vozila ([lat, lon] točke), da se bus pomiče duž ulica, a ne preko zgrada */
  shape?: [number, number][];
  /** Skočni prozor se stvara samo za odabrano vozilo (ne za svih ~340), jer je izrada skupa */
  showPopup?: boolean;
  onClick: (vehicle: Vehicle) => void;
}

function VehicleMarker({ vehicle, bearing, shape, showPopup = false, onClick }: VehicleMarkerProps) {
  const map = useMap();
  const markerRef = useRef<L.Marker>(null);
  // GPS blizu trase prikazuje se na trasi, pa vozilo ne stoji u travi ili zgradi
  const shown = shape ? snapToShape(shape, { lat: vehicle.lat, lon: vehicle.lon }) : { lat: vehicle.lat, lon: vehicle.lon };
  // Pozicija koju Marker dobiva ostaje ista; dalje je glatko pomičemo sami (markerMotion)
  const initialPosition = useRef<[number, number]>([shown.lat, shown.lon]);
  const icon = useMemo(
    () => vehicleIcon(vehicle.type, String(vehicle.line ?? ''), vehicle.rare),
    [vehicle.type, vehicle.line, vehicle.rare]
  );

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;
    const from = marker.getLatLng();
    // Bez trase, ili ako vozilo nije na njoj, pomak je ravan
    const route = shape ? pathAlongShape(shape, { lat: from.lat, lon: from.lng }, shown) ?? undefined : undefined;
    moveMarker(marker, L.latLng(shown.lat, shown.lon), map.getBounds().pad(0.5), undefined, route);
  }, [shown.lat, shown.lon, map]);

  useEffect(() => () => { if (markerRef.current) stopMarker(markerRef.current); }, []);

  useEffect(() => {
    const element = markerRef.current?.getElement();
    if (!element) return;
    applyVehiclePose(element, vehicle.type, bearing);
    // Animacija smjera uključuje se tek nakon prvog postavljanja, da se nova ikona ne "vrti" od nule
    const frame = requestAnimationFrame(() => element.classList.add('vehicle-marker-ready'));
    return () => cancelAnimationFrame(frame);
  }, [icon, bearing, vehicle.type]);

  // Popup nastaje tek nakon klika, pa ga treba i otvoriti
  useEffect(() => {
    if (!showPopup) return;
    const frame = requestAnimationFrame(() => markerRef.current?.openPopup());
    return () => cancelAnimationFrame(frame);
  }, [showPopup]);

  // Odabrano vozilo ostaje potpuno nacrtano i kad je ostatak karte u gustom prikazu (točkice)
  useEffect(() => {
    const element = markerRef.current?.getElement();
    if (!element) return;
    element.classList.toggle('vehicle-marker-selected', showPopup);
    return () => element.classList.remove('vehicle-marker-selected');
  }, [showPopup, icon]);

  const typeLabel = vehicleTypeLabel(vehicle.type);

  return (
    <Marker
      ref={markerRef}
      position={initialPosition.current}
      icon={icon}
      title={`${typeLabel} linije ${vehicle.line}, smjer ${vehicle.direction}`}
      alt={`${typeLabel} linije ${vehicle.line}`}
      eventHandlers={{ click: () => { onClick(vehicle); markerRef.current?.openPopup(); } }}
    >
      {showPopup && (
        <Popup>
          <div className="p-2">
            <div className="font-bold text-lg">{t("Linija") + " "}{vehicle.line}</div>
            <div className="text-xs font-medium text-gray-500">{vehicleTypeLabel(vehicle.type, t("Tip vozila nije dostupan"))}</div>
            <div className="text-sm text-gray-600">{vehicle.direction}</div>
            {vehicle.rare && <div className="font-semibold text-amber-800">{t("Rijetko vozilo")}</div>}
            {vehicle.garageNumber && (
              <div className="text-xs text-gray-500 mt-1">{t("Vozilo:") + " "}{vehicle.garageNumber}
              </div>
            )}
            <div className="text-xs text-gray-600 mt-1">
              {relativeUpdateTime(vehicle.lastUpdate)}
            </div>
          </div>
        </Popup>
      )}
    </Marker>
  );
}

export default memo(VehicleMarker);
