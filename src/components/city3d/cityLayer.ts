import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from 'maplibre-gl';
import type { Stop, Vehicle } from '../../types';
import { Fleet, fromPlane, ORIGIN_TILE, toPlane, type Point } from './fleet';
import { crowd, PERSON_FLOATS, personMesh } from './people';
import { BADGE_FRAGMENT, BADGE_VERTEX, BUILDING_FRAGMENT, BUILDING_VERTEX, PERSON_FRAGMENT, PERSON_VERTEX, TREE_FRAGMENT, TREE_VERTEX, VEHICLE_FRAGMENT, VEHICLE_VERTEX } from './shaders';
import { sunPosition } from './sun';
import { CELLS, CITY, TILE_METERS, TILE_ZOOM, toTile, type Mesh } from './tile';
import type { ModelPainter } from './modelPainter';
import { tramPainter, tramSpec } from './tramModels';
import { LandmarkPainter } from './landmarkPainter';
import { planStreet } from './street';
import { TOWN } from './places';
import { isPrague, isRijeka, timetableCity } from '../../services/network';
import { busPainter, busSpec } from './busModels';

/** Busevi imaju vlastite modele; u Zagrebu ih imaju tramvaji */
const drawnBuses = isRijeka || Boolean(timetableCity);

const COLUMNS = 10, ROWS = 20, CELL_WIDTH = 96, CELL_HEIGHT = 48;
const MAX_SECTIONS = 2500, SECTION_FLOATS = 8;
/** Zgrade se crtaju tek od ovog zooma; dalje su manje od nekoliko piksela */
const MIN_BUILDING_ZOOM = 13.3;
const GROW_MS = 700;
/** Ljudi se vide tek izbliza; raspored se slaže ponovno kad se pogled dovoljno odmakne */
const MIN_PEOPLE_ZOOM = 16, PEOPLE_RADIUS = 380, PEOPLE_STEP = 120, MAX_PEOPLE = 420;

interface TileState { x: number; y: number; vao: WebGLVertexArrayObject | null; buffers: WebGLBuffer[]; cells: Mesh['cells']; treeVao: WebGLVertexArrayObject | null; trees: number; shown: number; used: number; loading: boolean }
type Program = { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };

export interface CityOptions {
  tileUrl: (tile: string) => string;
  /** Slabiji uređaj: manje pločica i jednostavnije zgrade */
  light: boolean;
  animate: boolean;
  onLost: () => void;
  /** Karta vlakova: vlastito gibanje, modeli i oznake umjesto tramvaja i buseva */
  trains?: { fleet: Fleet; painter: ModelPainter; badge: (vehicle: Vehicle) => { text: string; color: string } };
}

/** a * b, stupčasto kao u WebGL-u; u dvostrukoj preciznosti jer su koordinate karte mnogo sitnije od metra */
export function multiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array | Float32Array = new Float64Array(16)) {
  for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
    out[column * 4 + row] = sum;
  }
  return out;
}

function toSegment(x: number, y: number, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * f - x, a.y + dy * f - y);
}

const shift = (x: number, y: number, scale: number) => [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, x, y, 0, 1];

/** Karoserija: presjek provučen kroz četiri prstena, klima na krovu i čepovi na krajevima */
function vehicleMesh() {
  const profile: [number, number][] = [[-1.2, 0.28], [-1.23, 1.1], [-1.2, 2.5], [-1.08, 3.05], [-0.8, 3.2], [0.8, 3.2], [1.08, 3.05], [1.2, 2.5], [1.23, 1.1], [1.2, 0.28]];
  const out: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  const rings = [-1, -0.5, 0.5, 1];
  for (let r = 1; r < rings.length; r++) for (let i = 1; i < profile.length; i++)
    quad([rings[r - 1], ...profile[i - 1]], [rings[r], ...profile[i - 1]], [rings[r], ...profile[i]], [rings[r - 1], ...profile[i]]);
  for (const end of [-1, 1]) for (let i = 1; i < profile.length / 2; i++) {
    const other = profile.length - 1 - i;
    quad([end, ...profile[i - 1]], [end, ...profile[i]], [end, ...profile[other]], [end, ...profile[other + 1]]);
  }
  const unit: [number, number][] = [[-0.72, 3.2], [-0.66, 3.52], [0.66, 3.52], [0.72, 3.2]];
  for (let i = 1; i < unit.length; i++) quad([-0.25, ...unit[i - 1]], [0.25, ...unit[i - 1]], [0.25, ...unit[i]], [-0.25, ...unit[i]]);
  for (const end of [-0.25, 0.25]) quad([end, ...unit[0]], [end, ...unit[1]], [end, ...unit[2]], [end, ...unit[3]]);
  return new Float32Array(out);
}

/** Krošnja od dva prstena po pet vrhova i trokutasto deblo */
function treeMesh() {
  const out: number[] = [], sides = 5;
  const ring = (radius: number, z: number, i: number, shift = 0) => [Math.cos(((i + shift) / sides) * 2 * Math.PI) * radius, Math.sin(((i + shift) / sides) * 2 * Math.PI) * radius, z];
  for (let i = 0; i < sides; i++) {
    out.push(0, 0, 0.2, ...ring(0.95, 0.42, i), ...ring(0.95, 0.42, i + 1));
    out.push(...ring(0.95, 0.42, i), ...ring(0.95, 0.42, i + 1), ...ring(0.72, 0.8, i, 0.5));
    out.push(...ring(0.95, 0.42, i + 1), ...ring(0.72, 0.8, i, 0.5), ...ring(0.72, 0.8, i + 1, 0.5));
    out.push(...ring(0.72, 0.8, i, 0.5), ...ring(0.72, 0.8, i + 1, 0.5), 0, 0, 1);
  }
  for (let i = 0; i < 3; i++) out.push(...ring(0.09, 0, i * 5 / 3), ...ring(0.09, 0, (i + 1) * 5 / 3), 0, 0, 0.29);
  return new Float32Array(out);
}

export class CityLayer implements CustomLayerInterface {
  readonly id = 'city';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  readonly fleet: Fleet;
  night = false;
  selectedId: string | null = null;
  riding = false;
  /** 2 sve, 1 bez sjena zgrada i s manje stabala, 0 samo veće zgrade; spušta se kad uređaj ne stiže crtati */
  quality = 2;

  private map!: GlMap;
  private gl!: WebGL2RenderingContext;
  private worker: Worker | null = null;
  private idle = 0;
  private tiles = new Map<string, TileState>();
  private building!: Program;
  private vehicle!: Program;
  private badge!: Program;
  private tree!: Program;
  private treeBuffer!: WebGLBuffer;
  private treeVertices = 0;
  private buffers: WebGLBuffer[] = [];
  private person!: Program;
  private personVao!: WebGLVertexArrayObject;
  private personBuffer!: WebGLBuffer;
  private personVertices = 0;
  private people = 0;
  private peopleAt: (Point & { night: boolean }) | null = null;
  private peopleChecked = 0;
  private stops: Point[] = [];
  /** Sat za hod teče samo dok se karta crta, pa ljudi nakon stanke nastave gdje su stali */
  private clock = 0;
  private lastRender = 0;
  private vehicleVao!: WebGLVertexArrayObject;
  private badgeVao!: WebGLVertexArrayObject;
  private sectionBuffer!: WebGLBuffer;
  private badgeBuffer!: WebGLBuffer;
  private atlas!: WebGLTexture;
  private atlasContext!: CanvasRenderingContext2D;
  private atlasCells = new Map<string, number>();
  private atlasDirty = false;
  private vehicleVertices = 0;
  private sections = new Float32Array(MAX_SECTIONS * SECTION_FLOATS);
  private trams: ModelPainter | null;
  private landmarks = new LandmarkPainter();
  private tramSections = new Float32Array(MAX_SECTIONS * SECTION_FLOATS);
  private badges = new Float32Array(1000 * 6);
  private matrix = new Float64Array(16);
  private scratch = new Float32Array(16);
  private ride = [0, 0, 0, 0];
  private sun = { x: 0, y: 0.6, z: 0.8 };

  constructor(private options: CityOptions) {
    // Praški tramvaji nemaju vlastite modele, pa ostaju na zajedničkoj karoseriji
    this.trams = options.trains || isPrague ? null : drawnBuses ? busPainter() : tramPainter();
    this.fleet = options.trains?.fleet ?? new Fleet(this.trams ? { spec: drawnBuses ? busSpec : tramSpec } : {});
  }

  onAdd(map: GlMap, context: WebGL2RenderingContext | WebGLRenderingContext) {
    this.map = map;
    const gl = this.gl = context as WebGL2RenderingContext;
    this.building = this.link(BUILDING_VERTEX, BUILDING_FRAGMENT);
    this.vehicle = this.link(VEHICLE_VERTEX, VEHICLE_FRAGMENT);
    this.badge = this.link(BADGE_VERTEX.replace('ATLAS_COLUMNS', `${COLUMNS}.0`).replace('ATLAS_ROWS', `${ROWS}.0`), BADGE_FRAGMENT);

    const buffer = (data: BufferSource | number) => {
      const made = gl.createBuffer()!;
      this.buffers.push(made);
      gl.bindBuffer(gl.ARRAY_BUFFER, made);
      if (typeof data === 'number') gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); else gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return made;
    };
    const attribute = (location: number, size: number, stride: number, offset: number, instanced: boolean) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride * 4, offset * 4);
      gl.vertexAttribDivisor(location, instanced ? 1 : 0);
    };
    this.tree = this.link(TREE_VERTEX, TREE_FRAGMENT);
    const tree = treeMesh();
    this.treeVertices = tree.length / 3;
    this.treeBuffer = buffer(tree);
    const mesh = vehicleMesh();
    this.vehicleVertices = mesh.length / 3;
    this.vehicleVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vehicleVao);
    buffer(mesh); attribute(0, 3, 3, 0, false);
    this.sectionBuffer = buffer(this.sections.byteLength); attribute(1, 4, 8, 0, true); attribute(2, 4, 8, 4, true);
    this.person = this.link(PERSON_VERTEX, PERSON_FRAGMENT);
    const person = personMesh();
    this.personVertices = person.length / 4;
    this.personVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.personVao);
    buffer(person); attribute(0, 4, 4, 0, false);
    this.personBuffer = buffer(MAX_PEOPLE * PERSON_FLOATS * 4); attribute(1, 4, PERSON_FLOATS, 0, true); attribute(2, 2, PERSON_FLOATS, 4, true);
    this.people = 0; this.peopleAt = null;
    this.badgeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.badgeVao);
    buffer(new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5])); attribute(0, 2, 2, 0, false);
    this.badgeBuffer = buffer(this.badges.byteLength); attribute(1, 4, 6, 0, true); attribute(2, 2, 6, 4, true);
    gl.bindVertexArray(null);

    (this.options.trains?.painter ?? this.trams)?.attach(gl, (vertex, fragment) => this.link(vertex, fragment));

    this.landmarks.attach(gl, (vertex, fragment) => this.link(vertex, fragment));

    const canvas = document.createElement('canvas');
    canvas.width = COLUMNS * CELL_WIDTH; canvas.height = ROWS * CELL_HEIGHT;
    this.atlasContext = canvas.getContext('2d')!;
    this.atlas = gl.createTexture()!;
    this.atlasCells.clear();
    this.atlasDirty = true;

    map.getCanvas().addEventListener('webglcontextlost', this.options.onLost);
  }

  onRemove() {
    const { gl } = this;
    this.stopWorker();
    this.map.getCanvas().removeEventListener('webglcontextlost', this.options.onLost);
    this.release();
    (this.options.trains?.painter ?? this.trams)?.detach();
    this.landmarks.detach();
    for (const buffer of this.buffers) gl.deleteBuffer(buffer);
    this.buffers = [];
    gl.deleteVertexArray(this.vehicleVao); gl.deleteVertexArray(this.badgeVao); gl.deleteVertexArray(this.personVao); gl.deleteTexture(this.atlas);
    for (const { program } of [this.tree, this.building, this.vehicle, this.badge, this.person]) gl.deleteProgram(program);
  }

  private link(vertex: string, fragment: string): Program {
    const { gl } = this, program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
    const at: Program['at'] = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(program, i)!; at[name] = gl.getUniformLocation(program, name); }
    return { program, at };
  }

  /** Sunce je tamo gdje je stvarno, ali ne niže od 24° da sjene ne prekriju cijele ulice */
  setTime(date: Date, forceNight: boolean) {
    const { altitude, azimuth } = sunPosition(date, ...CITY.center);
    this.night = forceNight || altitude < -0.06;
    const height = Math.max(altitude, 0.42);
    this.sun = { x: Math.sin(azimuth) * Math.cos(height), y: -Math.cos(azimuth) * Math.cos(height), z: Math.sin(height) };
    return this.night;
  }

  /** Radnik živi samo dok ima posla: ugašen vraća svu memoriju koju je potrošio na raspakiravanje */
  private request(id: string) {
    window.clearTimeout(this.idle);
    if (!this.worker) {
      this.worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<{ id: string; mesh: Mesh | null }>) => {
        this.receive(event.data.id, event.data.mesh);
        window.clearTimeout(this.idle);
        this.idle = window.setTimeout(() => this.stopWorker(), 4000);
      };
    }
    const [x, y] = id.split('-').map(Number);
    this.worker.postMessage({ id, url: this.options.tileUrl(id), x: (x - ORIGIN_TILE.x) * TILE_METERS, y: (y - ORIGIN_TILE.y) * TILE_METERS, town: TOWN });
  }

  private stopWorker() {
    window.clearTimeout(this.idle);
    this.worker?.terminate();
    this.worker = null;
    for (const [key, tile] of this.tiles) if (tile.loading) this.drop(key);
  }

  private receive(id: string, mesh: Mesh | null) {
    const tile = this.tiles.get(id), { gl } = this;
    if (!tile) return;
    tile.loading = false;
    if (!mesh) return;
    tile.vao = gl.createVertexArray();
    gl.bindVertexArray(tile.vao);
    const vertices = gl.createBuffer()!, indices = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices); gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices as BufferSource, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 8, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices as BufferSource, gl.STATIC_DRAW);
    const trees = gl.createBuffer()!;
    tile.treeVao = gl.createVertexArray();
    tile.trees = mesh.trees.length / 3;
    gl.bindVertexArray(tile.treeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.treeBuffer); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, trees); gl.bufferData(gl.ARRAY_BUFFER, mesh.trees as BufferSource, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    tile.buffers = [vertices, indices, trees]; tile.cells = mesh.cells; tile.shown = performance.now();
    this.map.triggerRepaint();
  }

  /** Kartica u pozadini: oslobađa zgrade iz grafičke memorije, a povratak ih opet učita */
  release() { for (const key of [...this.tiles.keys()]) this.drop(key); }

  private drop(key: string) {
    const tile = this.tiles.get(key);
    if (!tile) return;
    for (const buffer of tile.buffers) this.gl.deleteBuffer(buffer);
    if (tile.vao) this.gl.deleteVertexArray(tile.vao);
    if (tile.treeVao) this.gl.deleteVertexArray(tile.treeVao);
    this.tiles.delete(key);
  }

  /** Metri u ravnini karte -> zaslon; null iza kamere */
  project(x: number, y: number, z: number) {
    const m = this.matrix, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w <= 0) return null;
    const canvas = this.map.getCanvas();
    return { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * canvas.clientWidth / 2, y: (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * canvas.clientHeight / 2 };
  }

  /** Metri u ravnini karte -> [lon, lat] */
  toLngLat(x: number, y: number): [number, number] {
    const { lat, lon } = fromPlane(x, y);
    return [lon, lat];
  }

  /** Kvadrat sa stranicom `size` pločice i `pad` metara ruba (zgrada može viriti iz svojeg polja) */
  private inView(x: number, y: number, size = 1, pad = 0) {
    const m = this.matrix;
    let left = 0, right = 0, up = 0, down = 0, behind = 0;
    for (const [dx, dy, z] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 60], [1, 0, 60], [0, 1, 60], [1, 1, 60]]) {
      const px = (x - ORIGIN_TILE.x + dx * size) * TILE_METERS + (dx * 2 - 1) * pad, py = (y - ORIGIN_TILE.y + dy * size) * TILE_METERS + (dy * 2 - 1) * pad;
      const w = m[3] * px + m[7] * py + m[11] * z + m[15], cx = m[0] * px + m[4] * py + m[8] * z + m[12], cy = m[1] * px + m[5] * py + m[9] * z + m[13];
      if (w <= 0) behind++;
      if (cx < -w) left++; if (cx > w) right++; if (cy < -w) down++; if (cy > w) up++;
    }
    return left < 8 && right < 8 && up < 8 && down < 8 && behind < 8;
  }

  /** Vidljive pločice, najbliže prve; one koje nedostaju traži od radnika */
  private visibleTiles(now: number) {
    if (this.map.getZoom() < MIN_BUILDING_ZOOM) return [];
    const center = this.map.getCenter(), at = toTile(center.lat, center.lng), reach = this.options.light ? 2 : 3;
    const found: { key: string; x: number; y: number; far: number }[] = [];
    for (let x = Math.floor(at.x - reach); x <= at.x + reach; x++) for (let y = Math.floor(at.y - reach); y <= at.y + reach; y++) {
      const far = Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y);
      if (far < reach + 0.4 && this.inView(x, y)) found.push({ key: `${x}-${y}`, x, y, far });
    }
    found.sort((a, b) => a.far - b.far);
    let loading = 0;
    for (const tile of this.tiles.values()) if (tile.loading) loading++;
    for (const { key, x, y } of found) {
      const tile = this.tiles.get(key);
      if (tile) { tile.used = now; continue; }
      if (loading >= 6) continue;
      loading++;
      this.tiles.set(key, { x, y, vao: null, buffers: [], cells: [], treeVao: null, trees: 0, shown: 0, used: now, loading: true });
      this.request(key);
    }
    // Uz vidljive čuvamo samo nekoliko susjednih; ostale vraća predmemorija preglednika
    const limit = found.length + (this.options.light ? 3 : 8);
    if (this.tiles.size > limit) {
      const old = [...this.tiles].filter(([, tile]) => !tile.loading && tile.used < now).sort((a, b) => a[1].used - b[1].used);
      for (const [key] of old.slice(0, this.tiles.size - limit)) this.drop(key);
    }
    return found;
  }

  private cell(vehicle: Vehicle) {
    const badge = this.options.trains?.badge(vehicle) ?? { text: vehicle.line.slice(0, 5), color: vehicle.type === 'tram' ? (isPrague ? '#b3121d' : '#0b4fae') : vehicle.type === 'bus' ? '#0f172a' : vehicle.type === 'trolleybus' ? '#047857' : '#64748b' };
    const key = `${badge.color}|${badge.text}`;
    let index = this.atlasCells.get(key);
    if (index === undefined) {
      if (this.atlasCells.size >= COLUMNS * ROWS) this.atlasCells.clear(); // pun: oznake se crtaju ispočetka
      index = this.atlasCells.size;
      this.atlasCells.set(key, index);
      const g = this.atlasContext, x = (index % COLUMNS) * CELL_WIDTH, y = Math.floor(index / COLUMNS) * CELL_HEIGHT;
      const { text } = badge, size = text.length > 6 ? 18 : text.length > 4 ? 24 : 30;
      g.clearRect(x, y, CELL_WIDTH, CELL_HEIGHT);
      g.font = `800 ${size}px system-ui, sans-serif`;
      const wide = Math.min(CELL_WIDTH - 6, Math.max(44, g.measureText(text).width + 22)), left = x + (CELL_WIDTH - wide) / 2;
      g.beginPath(); g.roundRect(left, y + 4, wide, CELL_HEIGHT - 8, 13);
      g.fillStyle = badge.color;
      g.fill(); g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.stroke();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x + CELL_WIDTH / 2, y + CELL_HEIGHT / 2 + 1);
      this.atlasDirty = true;
    }
    return index;
  }

  setStops(stops: Stop[]) { this.stops = stops.map(stop => toPlane(stop.lat, stop.lon)); this.peopleAt = null; }

  /** Najviše jednom u sekundi provjeri treba li ljude posložiti oko novog pogleda; pločnici dolaze iz pločica podloge */
  private gather(now: number) {
    const { map, gl, night } = this;
    if (now - this.peopleChecked < 1000) return;
    this.peopleChecked = now;
    const middle = map.getCenter(), eye = toPlane(middle.lat, middle.lng), old = this.peopleAt;
    if (old && old.night === night && Math.hypot(eye.x - old.x, eye.y - old.y) < PEOPLE_STEP) return;
    const paths = map.querySourceFeatures('omt', { sourceLayer: 'transportation', filter: ['all', ['==', ['get', 'class'], 'path'], ['in', ['get', 'subclass'], ['literal', ['footway', 'pedestrian', 'path']]], ['!=', ['get', 'brunnel'], 'tunnel']] })
      .flatMap(({ geometry }) => geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [])
      .map(line => line.map(([lon, lat]) => toPlane(lat, lon)));
    const limit = Math.round(MAX_PEOPLE * (this.options.light ? 0.4 : 1) * (night ? 0.4 : 1));
    const people = crowd(eye, PEOPLE_RADIUS, limit, this.stops, paths, this.fleet.lanes(eye, PEOPLE_RADIUS + 60));
    this.people = people.length / PERSON_FLOATS;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.personBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, people);
    if (!this.options.trains) this.equip(eye);
    this.peopleAt = map.isSourceLoaded('omt') ? { ...eye, night } : null;
  }

  /** Lampe, kontaktna mreža i peroni oko pogleda, iz istih pločica podloge */
  private equip(eye: Point) {
    const { map } = this, plane = (line: number[][]) => line.map(([lon, lat]) => toPlane(lat, lon));
    const query = (sourceLayer: string, filter?: unknown[]) => map.querySourceFeatures('omt', { sourceLayer, filter: filter as never });
    const lines = (filter: unknown[]) => query('transportation', filter).flatMap(({ geometry, properties }) => (geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : []).map(line => ({ line: plane(line), kind: String(properties.class) })));
    const areas = (layer: string, filter?: unknown[]) => query(layer, filter).flatMap(({ geometry }) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []).map(rings => rings.map(plane)));
    const open = ['!=', ['get', 'brunnel'], 'tunnel'], walk = ['all', ['==', ['get', 'class'], 'path'], ['==', ['get', 'subclass'], 'pedestrian'], open], light = this.options.light;
    this.landmarks.setStreet(planStreet({
      eye, radius: light ? 220 : PEOPLE_RADIUS, limit: light ? 90 : 260, stops: this.stops,
      tracks: lines(['all', ['==', ['get', 'class'], 'transit'], ['==', ['get', 'subclass'], 'tram'], open]).map(({ line }) => line),
      roads: lines(['any', walk, ['all', ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor']]], open]]).map(({ line, kind }) => ({ line, side: kind === 'path' ? 1.5 : kind === 'minor' ? 4 : 7.5 })),
      squares: areas('transportation', walk), buildings: areas('building')
    }));
  }

  /** Na udaljenoj karti vozila su veća nego u stvarnosti, inače bi bila točkice */
  vehicleScale() { return Math.min(7, Math.max(1.15, 2 ** ((16.4 - this.map.getZoom()) * 0.85))); }

  render(_: unknown, input: CustomRenderMethodInput) {
    const { gl, map } = this, now = performance.now(), scale = this.vehicleScale();
    const unit = 1 / (TILE_METERS * 2 ** TILE_ZOOM);
    multiply(input.defaultProjectionData.mainMatrix, shift(ORIGIN_TILE.x / 2 ** TILE_ZOOM, ORIGIN_TILE.y / 2 ** TILE_ZOOM, unit), this.matrix);
    const tiles = this.visibleTiles(now), cast = [-this.sun.x / this.sun.z, -this.sun.y / this.sun.z];
    const canvas = map.getCanvas(), reach = canvas.clientHeight * 1.5;
    const fog = this.night ? [0.114, 0.153, 0.251] : [0.89, 0.93, 0.96];

    const { trains } = this.options, roof = trains ? 5.4 : 3.7;
    let used = 0, tramsUsed = 0;
    let badges = 0;
    for (const id of this.fleet.ids()) {
      const place = this.fleet.place(id, now, scale);
      if (!place || badges >= 1000) continue;
      const spot = this.project(place.x, place.y, 0);
      if (!spot || spot.x < -200 || spot.y < -200 || spot.x > canvas.clientWidth + 200 || spot.y > canvas.clientHeight + 200) continue;
      if (this.trams && (drawnBuses && place.vehicle.type === 'bus' || !isRijeka && place.vehicle.type === 'tram')) tramsUsed = this.fleet.write(id, now, scale, this.tramSections, tramsUsed);
      else used = this.fleet.write(id, now, scale, this.sections, used);
      const cell = this.cell(place.vehicle), size = (id === this.selectedId ? 1.3 : 1) * Math.min(1, Math.max(0.62, (map.getZoom() - 8) / 6));
      this.badges.set([place.x, place.y, roof * scale, size, cell % COLUMNS, Math.floor(cell / COLUMNS)], badges++ * 6);
    }
    this.trams?.prepare(this.tramSections, tramsUsed);
    if (trains) trains.painter.prepare(this.sections, used);
    else { gl.bindBuffer(gl.ARRAY_BUFFER, this.sectionBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sections, 0, used); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.badgeBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.badges, 0, badges * 6);
    if (this.atlasDirty) {
      this.atlasDirty = false;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlasContext.canvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    if (this.options.animate) this.clock += Math.min(100, now - this.lastRender) / 1000;
    this.lastRender = now;
    const crowded = map.getZoom() >= MIN_PEOPLE_ZOOM && this.quality > 0;
    if (crowded) this.gather(now);

    const rider = this.riding && this.selectedId ? this.fleet.place(this.selectedId, now, scale) : null;
    const ahead = rider && this.project(rider.x, rider.y, 2);
    const ratio = canvas.width / canvas.clientWidth, m = this.matrix;
    this.ride = ahead && rider ? [ahead.x * ratio, canvas.height - ahead.y * ratio, m[3] * rider.x + m[7] * rider.y + m[11] * 2 + m[15], canvas.height * 0.3] : [0, 0, 0, 0];

    let growing = false;
    const middle = map.getCenter(), eye = toTile(middle.lat, middle.lng);
    // Do koje udaljenosti (u pločicama) crtamo i najmanje zgrade
    const near = this.quality < 1 ? 0.35 : this.options.light ? 0.55 : map.getZoom() > 15 ? 1.3 : 0.9;
    const drawBuildings = (shadow: boolean) => {
      const { program, at } = this.building;
      gl.useProgram(program);
      this.scene(at, shadow, cast, fog, reach);
      for (const { key, far } of tiles) {
        const tile = this.tiles.get(key);
        if (!tile?.vao || (shadow && far > 1.6)) continue;
        const age = this.options.animate ? Math.min(1, (now - tile.shown) / GROW_MS) : 1;
        if (age < 1) growing = true;
        gl.uniform1f(at.u_grow, 1 - (1 - age) ** 3);
        gl.uniformMatrix4fv(at.u_matrix, false, this.tileMatrix(tile));
        gl.uniform2f(at.u_eye, Math.round((eye.x - tile.x) * TILE_METERS), Math.round((eye.y - tile.y) * TILE_METERS));
        gl.bindVertexArray(tile.vao);
        for (let index = 0; index < tile.cells.length; index++) {
          const { first, levels } = tile.cells[index], x = tile.x + (index % CELLS) / CELLS, y = tile.y + Math.floor(index / CELLS) / CELLS;
          const away = Math.hypot(x + 0.5 / CELLS - eye.x, y + 0.5 / CELLS - eye.y);
          const count = levels[away < near ? 2 : away < near * 2 ? 1 : 0];
          // Sjena pada u kadar i s polja odmah izvan njega
          if (!count || shadow && away > near * 1.5 || !this.inView(x, y, 1 / CELLS, shadow ? 150 : 60)) continue;
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
        }
      }
    };
    const drawLandmarks = (shadow: boolean) => {
      if (tiles.length) this.landmarks.draw(this.flatMatrix(), at => this.scene(at, shadow, cast, fog, reach), toPlane(middle.lat, middle.lng), this.clock, this.options.light || this.quality < 1 ? 0.6 : 1, crowded);
    };
    const drawTrees = (shadow: boolean) => {
      if (map.getZoom() < 14.3 || this.quality < 1) return;
      const { program, at } = this.tree;
      gl.useProgram(program);
      this.scene(at, shadow, cast, fog, reach);
      for (const { key, far } of tiles) {
        const tile = this.tiles.get(key);
        if (!tile?.treeVao || !tile.trees || far > (shadow ? 1.1 : 2.4)) continue;
        const age = this.options.animate ? Math.min(1, (now - tile.shown) / GROW_MS) : 1;
        gl.uniform1f(at.u_grow, 1 - (1 - age) ** 3);
        gl.uniformMatrix4fv(at.u_matrix, false, this.tileMatrix(tile));
        gl.bindVertexArray(tile.treeVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, this.treeVertices, Math.ceil(tile.trees * (far > 1.2 ? 0.5 : 1) * (this.options.light || this.quality < 2 ? 0.6 : 1)));
      }
    };
    const drawVehicles = (shadow: boolean) => {
      if (tramsUsed) this.trams?.draw(this.flatMatrix(), at => this.scene(at, shadow, cast, fog, reach));
      if (!used) return;
      if (trains) return trains.painter.draw(this.flatMatrix(), at => this.scene(at, shadow, cast, fog, reach));
      const { program, at } = this.vehicle;
      gl.useProgram(program);
      this.scene(at, shadow, cast, fog, reach);
      gl.uniformMatrix4fv(at.u_matrix, false, this.flatMatrix());
      gl.bindVertexArray(this.vehicleVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vehicleVertices, used / SECTION_FLOATS);
    };

    const drawPeople = (shadow: boolean) => {
      if (!crowded || !this.people) return;
      const { program, at } = this.person;
      gl.useProgram(program);
      this.scene(at, shadow, cast, fog, reach);
      gl.uniform1f(at.u_clock, this.clock);
      gl.uniform1f(at.u_scale, scale * 1.15);
      gl.uniformMatrix4fv(at.u_matrix, false, this.flatMatrix());
      gl.bindVertexArray(this.personVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.personVertices, this.people);
    };

    gl.disable(gl.CULL_FACE);
    if (!this.night) {
      // Sjena je ista geometrija položena na tlo; stencil sprječava da se preklopljene sjene dvaput zatamne
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.STENCIL_TEST); gl.stencilMask(0xff); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      if (this.quality > 1) { drawBuildings(true); drawLandmarks(true); drawTrees(true); }
      drawVehicles(true); drawPeople(true);
      gl.disable(gl.STENCIL_TEST);
    }
    else if (crowded) {
      // Krugovi svjetla na tlu prije zgrada, da ih zidovi zaklone
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
      this.landmarks.drawGlow(this.flatMatrix(), true, 1, 1);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    drawBuildings(false);
    drawLandmarks(false);
    drawTrees(false);
    drawVehicles(false);
    drawPeople(false);
    if (crowded) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      this.landmarks.drawWires(this.flatMatrix(), this.night, reach);
      // Sjaj od 2,8 m: koliko metar iznosi na dubini 1 zna se iz visine zaslona i kuta kamere
      if (this.night) { gl.blendFunc(gl.ONE, gl.ONE); this.landmarks.drawGlow(this.flatMatrix(), false, canvas.width / canvas.height, 2.8 * Math.hypot(m[1], m[5], m[9])); }
      gl.depthMask(true);
    }

    if (badges) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.badge.program);
      gl.uniformMatrix4fv(this.badge.at.u_matrix, false, this.flatMatrix());
      gl.uniform2f(this.badge.at.u_viewport, canvas.clientWidth, canvas.clientHeight);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(this.badge.at.u_atlas, 0);
      gl.bindVertexArray(this.badgeVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, badges);
    }
    gl.bindVertexArray(null);
    if (growing) map.triggerRepaint();
  }

  private flatMatrix() { this.scratch.set(this.matrix); return this.scratch; }

  private tileMatrix(tile: TileState) {
    return multiply(this.matrix, shift((tile.x - ORIGIN_TILE.x) * TILE_METERS, (tile.y - ORIGIN_TILE.y) * TILE_METERS, 1), this.scratch) as Float32Array;
  }

  private scene(at: Program['at'], shadow: boolean, cast: number[], fog: number[], reach: number) {
    const { gl, sun } = this;
    gl.uniform1f(at.u_shadow, shadow ? 1 : 0);
    gl.uniform2f(at.u_cast, cast[0], cast[1]);
    gl.uniform3f(at.u_sun, sun.x, sun.y, sun.z);
    gl.uniform4f(at.u_ride, this.ride[0], this.ride[1], this.ride[2], this.ride[3]);
    gl.uniform1f(at.u_night, this.night ? 1 : 0);
    gl.uniform3f(at.u_fog, fog[0], fog[1], fog[2]);
    // Vlak je dug i po 150 m, pa magla na karti vlakova počinje dalje
    const far = this.options.trains ? 1.8 : 1.1;
    gl.uniform2f(at.u_range, reach * far, reach * (far + 2.1));
  }

  /** Vozilo pod prstom: najbliža oznaka ili bilo koji dio karoserije do 30 px */
  pick(x: number, y: number) {
    const now = performance.now(), scale = this.vehicleScale();
    const top = this.options.trains ? 5.4 : 3.7;
    let best: Vehicle | null = null, least = 30;
    for (const id of this.fleet.ids()) {
      const place = this.fleet.place(id, now, scale);
      if (!place) continue;
      const roof = this.project(place.x, place.y, top * scale), dx = Math.cos(place.heading) * place.length / 2, dy = Math.sin(place.heading) * place.length / 2;
      const front = this.project(place.x + dx, place.y + dy, 1.5 * scale), rear = this.project(place.x - dx, place.y - dy, 1.5 * scale);
      const distance = Math.min(roof ? Math.hypot(roof.x - x, roof.y - 15 - y) : Infinity, front && rear ? toSegment(x, y, front, rear) : Infinity);
      if (distance < least) { least = distance; best = place.vehicle; }
    }
    return best;
  }
}
