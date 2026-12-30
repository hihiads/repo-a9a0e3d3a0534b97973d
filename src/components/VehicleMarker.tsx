import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { vehicleTypeLabel } from '../services/vehicleType';
import { Marker } from 'react-leaflet';
import type L from 'leaflet';
import { followVehicle } from '../services/markerMotion';
import { Vehicle } from '../types';
import { fromPlane, type Fleet } from './city3d/fleet';
import { vehicleIcon } from './vehicleIcon';

interface VehicleMarkerProps {
  vehicle: Vehicle;
  /** Kretanje vozila po trasama; marker ga prati sam, bez React prikaza */
  fleet: Fleet;
  /** Skočni prozor se stvara samo za odabrano vozilo (ne za svih ~340), jer je izrada skupa */
  selected?: boolean;
  onClick: (vehicle: Vehicle) => void;
}

function VehicleMarker({ vehicle, fleet, selected = false, onClick }: VehicleMarkerProps) {
  const markerRef = useRef<L.Marker>(null);
  // Pozicija koju Marker dobiva ostaje ista; dalje ga pomiče markerMotion
  const [initialPosition] = useState<[number, number]>(() => {
    const place = fleet.place(vehicle.id, performance.now());
    if (!place) return [vehicle.lat, vehicle.lon];
    const { lat, lon } = fromPlane(place.x, place.y);
    return [lat, lon];
  });
  const icon = useMemo(
    () => vehicleIcon(vehicle),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ikona ovisi samo o ovim podacima, a vozilo se mijenja svakih 10 s
    [vehicle.type, vehicle.line, vehicle.rare, vehicle.model, vehicle.garageNumber]
  );

  useEffect(() => {
    if (markerRef.current) return followVehicle(vehicle.id, markerRef.current, fleet);
  }, [icon, vehicle.id, fleet]);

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

  useEffect(() => {
    markerRef.current?.getElement()?.classList.toggle('vehicle-marker-predicted', vehicle.source === 'gtfs');
  }, [vehicle.source, icon]);

  const typeLabel = vehicleTypeLabel(vehicle.type);

  return (
    <Marker
      ref={markerRef}
      position={initialPosition}
      icon={icon}
      title={`${typeLabel} linije ${vehicle.line}, smjer ${vehicle.direction}`}
      alt={`${typeLabel} linije ${vehicle.line}`}
      eventHandlers={{ click: () => onClick(vehicle) }}
    />
  );
}

export default memo(VehicleMarker);
