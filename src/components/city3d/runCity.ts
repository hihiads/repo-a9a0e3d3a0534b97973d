import type { Map as GlMap } from 'maplibre-gl';
import type { CityLayer } from './cityLayer';
import { toPlane } from './fleet.ts';

/** Kretanje vozila od pola piksela se ne vidi, pa udaljenu kartu crtamo rjeđe: 30 slika u sekundi izbliza, 10 iz daljine */
export const frameMs = (zoom: number) => Math.min(100, Math.max(1000 / 30, 2200 / 2 ** (zoom - 10)));

interface CityRun {
  reduced: boolean;
  /** Zoom kamere u vožnji s vozilom */
  zoom: number;
  /** Id vozila s kojim se vozimo */
  riding: () => string | null;
  /** Id vozila koje ostaje na istom mjestu zaslona, a kut i zoom bira korisnik */
  following?: () => string | null;
  /** Crtanje je pojednostavljeno; uređaj idući put kreće odatle */
  onQuality?: (quality: number) => void;
  /** Ni najjednostavnije crtanje nije glatko */
  onSlow: () => void;
}

/** Jedna petlja za vozila: 30 slika u sekundi je dovoljno, a u vožnji s vozilom crta se svaka. Vraća funkciju za gašenje */
export function runCity(map: GlMap, layer: CityLayer, { reduced, zoom, riding, following, onQuality, onSlow }: CityRun) {
  let followed: { id: string; x: number; y: number } | null = null;
  let frame = 0, drawn = 0, wasMoving = false, last = 0, frames = 0, pace = 16;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // Prosječno trajanje slike; ispod ~22 slike u sekundi crtamo jednostavnije (pauza kartice i učitavanje se ne broje)
    const took = now - last;
    last = now;
    if (took < 400 && map.loaded()) { pace += (took - pace) * 0.05; frames++; }
    if (frames > 45 && pace > 38 && layer.quality > 0) {
      layer.quality--;
      frames = 0; pace = 16;
      if (!layer.quality) map.setPixelRatio(1);
      onQuality?.(layer.quality);
    } else if (frames > 60 && pace > 80) { frames = 0; return onSlow(); }
    const id = riding(), place = id ? layer.fleet.place(id, now) : null;
    if (place) {
      const target = (place.heading * 180) / Math.PI + 90, turn = ((target - map.getBearing() + 540) % 360) - 180;
      const at = layer.toLngLat(place.x + Math.cos(place.heading) * 16, place.y + Math.sin(place.heading) * 16), from = map.getCenter();
      const near = Math.abs(from.lng - at[0]) + Math.abs(from.lat - at[1]) < 0.004 && !reduced ? 0.12 : 1;
      map.jumpTo({ center: [from.lng + (at[0] - from.lng) * near, from.lat + (at[1] - from.lat) * near], bearing: map.getBearing() + turn * (reduced ? 1 : 0.06), zoom: map.getZoom() + (zoom - map.getZoom()) * near, pitch: map.getPitch() + (70 - map.getPitch()) * near });
      return;
    }
    if (now - drawn < frameMs(map.getZoom())) return;
    const watched = following?.() ?? null, spot = watched ? layer.fleet.place(watched, now) : null;
    if (watched && spot) {
      if (followed?.id === watched && !map.isMoving() && (spot.x !== followed.x || spot.y !== followed.y)) {
        const { lat, lng } = map.getCenter(), middle = toPlane(lat, lng);
        map.jumpTo({ center: layer.toLngLat(middle.x + spot.x - followed.x, middle.y + spot.y - followed.y) });
      }
      followed = { id: watched, x: spot.x, y: spot.y };
    } else followed = null;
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
  return () => {
    cancelAnimationFrame(frame); window.clearTimeout(hidden); document.removeEventListener('visibilitychange', visibility);
    // Gašenje karte namjerno gubi WebGL kontekst; bez ovoga bi sloj to prijavio kao kvar uređaja
    if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  };
}
