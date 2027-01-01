import { isPrague, isRijeka, timetableCity } from '../../services/network.ts';

// Zgrade Zagreba (ZG3D 2022, LoD 2.2) i Praga (Budovy 3D, IPR Praha); za ostale hrvatske gradove tlocrti Overture Maps s procijenjenom visinom. Pločica nosi samo krovove; zidove dižemo iz rubova krova.
// Uz njih je popis stabala (Meta/WRI CHMv2). Format opisuje scripts/city3d/pack.py.

export const TILE_ZOOM = 15;
/** `latitude` je vrijednost LAT kojom su pločice izrađene (scripts/city3d) */
export const CITY: { latitude: number; center: [lat: number, lon: number]; bounds: [[number, number], [number, number]] } = isPrague
  ? { latitude: 50.08, center: [50.08, 14.43], bounds: [[13.9, 49.7], [15.1, 50.45]] }
  : isRijeka ? { latitude: 45.33, center: [45.3271, 14.4422], bounds: [[13.9, 45.05], [15.05, 45.6]] }
  : timetableCity ?? { latitude: 45.81, center: [45.813, 15.977], bounds: [[15.5, 45.5], [16.6, 46.1]] };
/** Metara u jednoj pločici */
export const TILE_METERS = 40075016.686 * Math.cos((CITY.latitude * Math.PI) / 180) / 2 ** TILE_ZOOM;

export interface Mesh {
  /** x, y, z u decimetrima i oznaka (bit 15 krov, bit 14 visoka zgrada, bit 13 stara gradska kuća, ostalo sjeme boje ili STYLE + vlastito pročelje) */
  vertices: Int16Array;
  indices: Uint32Array;
  /** Pločica po poljima, da se crtaju samo ona u kadru. U svakom polju: prvi indeks i koliko ih nacrtati za 1/8, 1/3 i sve zgrade pločice (od najveće prema najmanjoj) */
  cells: { first: number; levels: [number, number, number] }[];
  /** x, y i visina stabla u metrima; nasumičnog redoslijeda, pa je i prvi dio popisa ravnomjerno raspoređen */
  trees: Float32Array;
}

export function toTile(lat: number, lon: number) {
  const n = 2 ** TILE_ZOOM;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n };
}

/** Polja po stranici pločice (oko 210 m) */
export const CELLS = 4;

const STYLE = 0x1fdf, SEEDS = 0x1f00;
export interface Place { x: number; y: number; radius: number }
/** Što o gradu treba znati uz samu pločicu; mjesta su u metrima u ravnini karte */
export interface Town {
  /** Stara jezgra: ondje su kuće s vijencima i izlozima, dalje pretežno novogradnja */
  old: Place;
  /** Zgrade koje zamjenjuje vlastiti model */
  hidden: Place[];
  /** Tornjevi iz obzora grada koji imaju vlastito pročelje (brojevi stilova su u BUILDING_FRAGMENT) */
  looks: (Place & { style: number })[];
}
const NOWHERE: Town = { old: { x: 0, y: 0, radius: 1 }, hidden: [], looks: [] };

/** `originX`, `originY`: ishodište pločice u metrima u ravnini karte */
export function buildMesh(buffer: ArrayBuffer, originX = 0, originY = 0, { old: core, hidden, looks }: Town = NOWHERE): Mesh {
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
  let v = 0, i = 0, vertex = 0, triangle = 0;
  const wallAt = new Map<number, number>();
  const edges = new Map<number, number>();
  const placed: { cell: number; level: number; from: number; to: number }[] = [];

  for (let b = 0; b < buildings; b++) {
    const count = perVertex[b], start = v / 4;
    let x = 0, y = 0, z = 0, top = 0, left = Infinity, right = -Infinity, up = Infinity, down = -Infinity;
    for (let k = 0; k < count; k++, vertex++) {
      x = (x + dx[vertex]) << 16 >> 16; y = (y + dy[vertex]) << 16 >> 16; z = (z + dz[vertex]) << 16 >> 16;
      if (z > top) top = z;
      left = Math.min(left, x); right = Math.max(right, x); up = Math.min(up, y); down = Math.max(down, y);
      vertices[v++] = x; vertices[v++] = y; vertices[v++] = z; v++;
    }
    const px = originX + (left + right) / 20, py = originY + (up + down) / 20, near = (place: Place) => Math.hypot(place.x - px, place.y - py) < place.radius;
    if (hidden.length && hidden.some(near)) { v = start * 4; triangle += perTriangle[b]; continue; }
    const number = ((vertices[start * 4] * 31 + vertices[start * 4 + 1] * 17) & 0x3fff) % SEEDS, look = looks.find(near);
    // Kuća pred brojem: iz sjemena, pa ista kuća uvijek izgleda isto
    const old = top < 320 && (number % 100) / 100 < 1.75 - Math.hypot(px - core.x, py - core.y) / core.radius;
    const seed = (look && top > 200 ? STYLE + look.style : number) | (old ? 0x2000 : 0) | (top > 300 ? 0x4000 : 0);
    for (let k = 0; k < count; k++) vertices[(start + k) * 4 + 3] = seed | 0x8000;

    const from = i;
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
    const column = (middle: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((middle / 20 / TILE_METERS) * CELLS)));
    placed.push({ cell: column(up + down) * CELLS + column(left + right), level: b < buildings / 8 ? 0 : b < buildings / 3 ? 1 : 2, from, to: i });
  }
  const sorted = new Uint32Array(i);
  let at = 0;
  const cells = Array.from({ length: CELLS * CELLS }, (_, cell) => {
    const first = at, levels: [number, number, number] = [0, 0, 0];
    // Zgrade su već od najveće prema najmanjoj
    for (const building of placed) if (building.cell === cell) {
      sorted.set(indices.subarray(building.from, building.to), at);
      at += building.to - building.from;
      for (let level = building.level; level < 3; level++) levels[level] = at - first;
    }
    return { first, levels };
  });
  return { vertices: vertices.slice(0, v), indices: sorted, cells, trees };
}
