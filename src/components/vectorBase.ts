import type L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import './glSetup';
import { LEAN_MAP } from './glSetup';
import { baseTiles } from '../services/baseTiles';
import { lightDevice, weakDevice } from '../services/mapPower';
import { baseStyle } from './baseStyle';

/** Vektorska podloga ispod Leaflet slojeva; vraća funkciju koja je uklanja */
export function addVectorBase(map: L.Map, minimal: boolean, onFail: () => void) {
  const plain = weakDevice();
  const layer = maplibreGL({
    style: baseStyle(minimal ? 'minimal' : 'day', { plain }), ...LEAN_MAP, ...(plain && { maxTileCacheSize: 0 }), fadeDuration: 0, pixelRatio: Math.min(window.devicePixelRatio || 1, lightDevice() ? 1.5 : 2),
    canvasContextAttributes: { antialias: false, powerPreference: 'low-power' }
  });
  layer.addTo(map); // baca iznimku kad WebGL ne radi
  map.attributionControl?.addAttribution(baseTiles.attribution);
  const canvas = layer.getCanvas(); // Leaflet pri gašenju karte ukloni sloj prije nas, pa ga kasnije ne pitamo
  canvas.addEventListener('webglcontextlost', onFail);
  return () => {
    canvas.removeEventListener('webglcontextlost', onFail);
    map.attributionControl?.removeAttribution(baseTiles.attribution);
    layer.remove();
  };
}
