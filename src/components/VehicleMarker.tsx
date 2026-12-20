import { memo, useEffect, useMemo, useRef } from 'react';
import { vehicleTypeLabel } from '../services/vehicleType';
import { Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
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
  selected?: boolean;
  onClick: (vehicle: Vehicle) => void;
}

function VehicleMarker({ vehicle, bearing, shape, selected = false, onClick }: VehicleMarkerProps) {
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

  // Odabrano vozilo ostaje potpuno nacrtano i kad je ostatak karte u gustom prikazu (točkice)
  useEffect(() => {
    const element = markerRef.current?.getElement();
    if (!element) return;
    element.classList.toggle('vehicle-marker-selected', selected);
    return () => element.classList.remove('vehicle-marker-selected');
  }, [selected, icon]);

  useEffect(() => {
    const element = markerRef.current?.getElement();
    if (!element) return;
    element.classList.toggle('vehicle-marker-offroute', Boolean(vehicle.offRoute));
    return () => element.classList.remove('vehicle-marker-offroute');
  }, [vehicle.offRoute, icon]);

  const typeLabel = vehicleTypeLabel(vehicle.type);

  return (
    <Marker
      ref={markerRef}
      position={initialPosition.current}
      icon={icon}
      title={`${typeLabel} linije ${vehicle.line}, smjer ${vehicle.direction}`}
      alt={`${typeLabel} linije ${vehicle.line}`}
      eventHandlers={{ click: () => onClick(vehicle) }}
    />
  );
}

export default memo(VehicleMarker);
