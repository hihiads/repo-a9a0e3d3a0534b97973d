import { setWorkerCount, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);
// Svaki radnik drži svoju kopiju pročitanih pločica; za jednu kartu je jedan dovoljan
setWorkerCount(1);

/** Postavke koje drže memoriju karte malom (uobičajeno MapLibre čuva pločice za pet zumova) */
export const LEAN_MAP = { maxTileCacheSize: 6, refreshExpiredTiles: false, renderWorldCopies: false } as const;
