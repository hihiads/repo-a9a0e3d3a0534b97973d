import { isPrague } from '../../services/network.ts';

// Zgrade Zagreba (ZG3D 2022, LoD 2.2) i Praga (Budovy 3D, IPR Praha). Pločica nosi samo krovove; zidove dižemo iz rubova krova.
// Uz njih je popis stabala (Meta/WRI CHMv2). Format opisuje scripts/city3d/pack.py.

export const TILE_ZOOM = 15;
/** `latitude` je vrijednost LAT kojom su pločice izrađene (scripts/city3d) */
export const CITY: { latitude: number; center: [lat: number, lon: number]; bounds: [[number, number], [number, number]] } = isPrague
  ? { latitude: 50.08, center: [50.08, 14.43], bounds: [[13.9, 49.7], [15.1, 50.45]] }
  : { latitude: 45.81, center: [45.813, 15.977], bounds: [[15.5, 45.5], [16.6, 46.1]] };
/** Metara u jednoj pločici */
export const TILE_METERS = 40075016.686 * Math.cos((CITY.latitude * Math.PI) / 180) / 2 ** TILE_ZOOM;

export interface Mesh {
  /** x, y, z u decimetrima i oznaka (bit 15 krov, bit 14 visoka zgrada, ostalo sjeme boje) */
  vertices: Int16Array;
  indices: Uint32Array;
  /** Koliko indeksa nacrtati za 1/8, 1/3 i sve zgrade (od najveće prema najmanjoj) */
  levels: [number, number, number];
  /** x, y i visina stabla u metrima; nasumičnog redoslijeda, pa je i prvi dio popisa ravnomjerno raspoređen */
  trees: Float32Array;
}

export function toTile(lat: number, lon: number) {
  const n = 2 ** TILE_ZOOM;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n };
}

export function buildMesh(buffer: ArrayBuffer): Mesh {
  const [buildings, vertexCount, triangleCount, treeCount] = new Uint32Array(buffer, 0, 4);
  let offset = 16;
  const u16 = (length: number) => { const part = new Uint16Array(buffer, offset, length); offset += length * 2; return part; };
  const perVertex = u16(buildings), perTriangle = u16(buildings);
  const dx = u16(vertexCount), dy = u16(vertexCount), dz = u16(vertexCount);
  const da = u16(triangleCount), db = u16(triangleCount), dc = u16(triangleCount);
  const treeX = u16(treeCount), treeY = u16(treeCount), treeHeight = u16(treeCount);
  const trees = new Float32Array(treeCount * 3);
  for (let k = 0; k < treeCount; k++) trees.set([treeX[k] * 0.4, treeY[k] * 0.4, treeHeight[k] / 5], k * 3);

  // Najgori slučaj: svaki brid krova je rubni i svaki vrh dobije zid (gornji i donji vrh)
  const vertices = new Int16Array((vertexCount + triangleCount * 6) * 4);
  const indices = new Uint32Array(triangleCount * 3 + triangleCount * 3 * 6);
  const levels: [number, number, number] = [0, 0, 0];
  let v = 0, i = 0, vertex = 0, triangle = 0;
  const wallAt = new Map<number, number>();
  const edges = new Map<number, number>();

  for (let b = 0; b < buildings; b++) {
    const count = perVertex[b], start = v / 4;
    let x = 0, y = 0, z = 0, top = 0;
    for (let k = 0; k < count; k++, vertex++) {
      x = (x + dx[vertex]) << 16 >> 16; y = (y + dy[vertex]) << 16 >> 16; z = (z + dz[vertex]) << 16 >> 16;
      if (z > top) top = z;
      vertices[v++] = x; vertices[v++] = y; vertices[v++] = z; v++;
    }
    const seed = ((vertices[start * 4] * 31 + vertices[start * 4 + 1] * 17) & 0x3fff) | (top > 300 ? 0x4000 : 0);
    for (let k = 0; k < count; k++) vertices[(start + k) * 4 + 3] = seed | 0x8000;

    edges.clear(); wallAt.clear();
    let a = 0;
    for (let k = 0; k < perTriangle[b]; k++, triangle++) {
      a = (a + da[triangle]) & 0xffff;
      const p = a, q = (a + db[triangle]) & 0xffff, r = (a + dc[triangle]) & 0xffff;
      indices[i++] = start + p; indices[i++] = start + q; indices[i++] = start + r;
      for (const [from, to] of [[p, q], [q, r], [r, p]]) {
        const key = from < to ? from * 65536 + to : to * 65536 + from;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    const wall = (corner: number) => {
      let at = wallAt.get(corner);
      if (at === undefined) {
        at = v / 4;
        wallAt.set(corner, at);
        const source = (start + corner) * 4;
        for (const height of [vertices[source + 2], 0]) {
          vertices[v++] = vertices[source]; vertices[v++] = vertices[source + 1]; vertices[v++] = height; vertices[v++] = seed;
        }
      }
      return at;
    };
    for (const [key, uses] of edges) {
      if (uses !== 1) continue;
      const m = wall(Math.floor(key / 65536)), n = wall(key % 65536);
      indices[i++] = m; indices[i++] = m + 1; indices[i++] = n;
      indices[i++] = n; indices[i++] = m + 1; indices[i++] = n + 1;
    }
    if (b + 1 === Math.ceil(buildings / 8)) levels[0] = i;
    if (b + 1 === Math.ceil(buildings / 3)) levels[1] = i;
  }
  levels[2] = i;
  return { vertices: vertices.slice(0, v), indices: indices.slice(0, i), levels, trees };
}
