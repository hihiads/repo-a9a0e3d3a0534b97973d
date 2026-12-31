import L from 'leaflet';
import { Vehicle } from '../types';
import { vehicleImagePose } from '../services/vehicleHeading';
import { isPrague, isRijeka, network, timetableCity } from '../services/network';
import { BUS_DRAWING, busLook, busMeters, type BusLook } from '../services/autotrolejBuses';

// Ikone vozila: slika tramvaja/autobusa/trolejbusa mreže (ZET, PID ili Autotrolej) s brojem linije ispod.
// Veličina se ne zapisuje u ikonu nego dolazi iz CSS varijable --vs na karti (vidi VehicleScaleController),
// pa promjena zooma ne traži ponovno građenje stotina ikona.
type ImageType = 'tram' | 'bus' | 'trolleybus';
type VehicleImage = { src: string; width: number; height: number };
/** Piksela po metru: solo bus je na karti velik kao ZET-ov */
const BUS_SCALE = 5;
const drawnImage = (look: BusLook, file = `autotrolej/${look}`): VehicleImage => ({ src: `/vehicle-icons/${file}.webp`, width: busMeters(look) * BUS_SCALE, height: BUS_DRAWING.height * BUS_SCALE });
export const VEHICLE_IMAGES: Partial<Record<ImageType, VehicleImage>> = isPrague ? {
  tram: { src: '/vehicle-icons/pid-tram.webp', width: 82, height: 21 },
  bus: { src: '/vehicle-icons/pid-bus.webp', width: 60, height: 17 },
  // Visina uključuje oduzimače struje iznad krova
  trolleybus: { src: '/vehicle-icons/pid-trolleybus.webp', width: 60, height: 22 },
} : isRijeka ? {
  bus: drawnImage('man12'),
} : timetableCity ? {
  bus: drawnImage('cityBus', `city/${network}`),
  ...(timetableCity.trams && { tram: drawnImage('cityTram', `city/${network}-tram`) }),
} : {
  tram: { src: '/vehicle-icons/zet-tram.webp', width: 78, height: 24 },
  bus: { src: '/vehicle-icons/zet-bus.webp', width: 62, height: 16 },
};
const imageFor = (type: Vehicle['type']) => type === 'unknown' ? undefined : VEHICLE_IMAGES[type];
const UNKNOWN_SIZE = 28;

const SCALE_POINTS: [zoom: number, scale: number][] = [[11, 0.4], [12, 0.5], [13, 0.6], [14, 0.8], [15, 1], [16, 1.15]];

// Što je karta udaljenija, vozila su manja da se ne gomilaju (zoom 15 = osnovna veličina)
export function vehicleScale(zoom: number) {
  if (zoom <= SCALE_POINTS[0][0]) return SCALE_POINTS[0][1];
  for (let i = 1; i < SCALE_POINTS.length; i++) {
    const [z1, s1] = SCALE_POINTS[i];
    if (zoom <= z1) {
      const [z0, s0] = SCALE_POINTS[i - 1];
      return s0 + ((zoom - z0) / (z1 - z0)) * (s1 - s0);
    }
  }
  return SCALE_POINTS[SCALE_POINTS.length - 1][1];
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string
  ));
}

const iconCache = new Map<string, L.DivIcon>();

/**
 * Ikona ovisi samo o tipu i liniji, a u Rijeci i o modelu busa. Veličinu daje CSS (--vs), a smjer se primjenjuje naknadno
 * na postojeći element (applyVehiclePose), pa se promjena smjera može animirati.
 * Okvir ikone je veličine 0 sa sidrom u (0, 0): sve se pozicionira CSS-om oko točke vozila.
 */
export function vehicleIcon({ type, line, rare, model, garageNumber }: Pick<Vehicle, 'type' | 'line' | 'rare' | 'model' | 'garageNumber'>) {
  const look = isRijeka && type === 'bus' ? busLook({ model, garageNumber }) : undefined;
  const key = `${type}|${line}|${rare ? 1 : 0}|${look ?? ''}`;
  const cached = iconCache.get(key);
  if (cached) return cached;

  const image = look ? drawnImage(look) : imageFor(type);
  const { width, height } = image ?? { width: UNKNOWN_SIZE, height: UNKNOWN_SIZE };
  const body = image
    ? `<img class="vehicle-marker-img" src="${image.src}" alt="" draggable="false" />`
    : '<div class="vehicle-marker-img vehicle-marker-unknown">?</div>';

  const icon = L.divIcon({
    className: `vehicle-marker${rare ? ' rare-marker' : ''}`,
    // Isti element nosi oba izgleda (slika i krug); koji se vidi određuje klasa na karti (.vi-circles)
    html: `<div class="vm ${image ? `vm-${type}` : 'vm-unknown'}" style="--iw:${width};--ih:${height}">${body}${image ? '<div class="vehicle-marker-glyph"></div>' : ''}<div class="vehicle-marker-line">${escapeHtml(String(line ?? ''))}</div></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
  iconCache.set(key, icon);
  return icon;
}

/** Okreće sliku vozila prema smjeru vožnje; oznaka linije se spušta ispod rotirane slike. */
export function applyVehiclePose(element: HTMLElement, bearing: number | null) {
  const vm = element.querySelector<HTMLElement>('.vm');
  if (!vm || vm.classList.contains('vm-unknown')) return;
  // Slika se zrcali (zapad) i nagiba; broj linije ostaje uvijek uspravan
  const { flip, rotation } = vehicleImagePose(bearing);
  const width = Number(vm.style.getPropertyValue('--iw')), height = Number(vm.style.getPropertyValue('--ih'));
  const rad = (rotation * Math.PI) / 180;
  // Pola visine rotirane slike pri veličini 1
  const extent = (Math.abs(Math.sin(rad)) * width + Math.abs(Math.cos(rad)) * height) / 2;
  vm.style.setProperty('--rot', `${rotation}deg`);
  vm.style.setProperty('--flip', flip ? '-1' : '1');
  vm.style.setProperty('--ext', String(Math.round(extent * 10) / 10));
}
