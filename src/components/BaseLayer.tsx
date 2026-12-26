import { useEffect, useState } from 'react';
import { TileLayer, useMap } from 'react-leaflet';
import { loadBaseTiles, STADIA_ATTRIBUTION, stadiaRasterUrl } from '../services/baseTiles';

/** Podloga 2D karte. Vektorski crtač učitava se zasebno; uređaj koji ga ne može pokrenuti dobiva gotove slike. */
export default function BaseLayer({ minimal }: { minimal: boolean }) {
  const map = useMap();
  const [raster, setRaster] = useState(false);
  useEffect(() => {
    if (raster) return;
    let gone = false, remove = () => {};
    Promise.all([import('./vectorBase'), loadBaseTiles()])
      .then(([module]) => { if (!gone) remove = module.addVectorBase(map, minimal, () => setRaster(true)); })
      .catch(() => { if (!gone) setRaster(true); });
    return () => { gone = true; remove(); };
  }, [map, minimal, raster]);
  return raster ? <TileLayer attribution={STADIA_ATTRIBUTION} url={stadiaRasterUrl(minimal)} maxZoom={20} /> : null;
}
