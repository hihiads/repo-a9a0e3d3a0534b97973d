// Slaganje ZET-ove trase na mrežu: najvjerojatniji slijed ulica ili tračnica (Viterbi), umjesto najbliže točke za svaku točku.
import { offset as planeOffset, withoutSpikes } from '../../backend/services/routeShapes.js';
import { METERS, project, unproject } from './network.mjs';

const STEP = 12; // razmak uzoraka na trasi, m
const REACH = 30; // koliko ulica smije biti od ZET-ove trase, m
const SIGMA = 4, BETA = 4;
const TURN = 14; // skretanje se isplati tek kad ZET-ova trasa stvarno skreće, a ne kad je samo nacrtana ukoso, m
const JUMP = 25; // prelazak bez spoja u mreži (nedostaje ulica) mora se isplatiti kroz više točaka
const STRAY = 45; // složeni dio dalji od ovoga od ZET-ove trase nije pouzdan, m

const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) * METERS;
const turn = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const offset = (p, a, b) => { const { f, off } = planeOffset(p, a, b); return { f, off: off * METERS }; };
const clean = (points, sharpest) => withoutSpikes(points.map(([x, y]) => [x * METERS, y * METERS]), sharpest).map(([x, y]) => [x / METERS, y / METERS]);

/** Točke svakih STEP metara; treći broj je koliko je do najbliže ZET-ove točke, jer između dalekih točaka ZET crta ravno kroz blokove */
function sample(points) {
  const out = [[...points[0], 0]];
  let left = STEP;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = span(a, b);
    let done = 0;
    while (length - done >= left) { done += left; left = STEP; const f = done / length; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.min(done, length - done)]); }
    left -= length - done;
  }
  out.push([...points.at(-1), 0]);
  return out;
}

export function createMatcher(network, rails) {
  const { edges, out, near } = network, reachable = new Map();
  /** Kamo se od kraja brida može doći unutar `limit` metara: brid -> [udaljenost do njegova početka, kazna, prethodni brid] */
  function from(id, limit) {
    const known = reachable.get(id);
    if (known && known.limit >= limit) return known.found;
    const found = new Map(), queue = [[0, 0, id]];
    const settled = new Set();
    while (queue.length) {
      let best = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i][0] + queue[i][1] < queue[best][0] + queue[best][1]) best = i;
      const [distance, fine, current] = queue.splice(best, 1)[0];
      if (settled.has(current) && current !== id) continue;
      settled.add(current);
      const edge = edges[current];
      for (const next of out.get(edge.to) ?? []) {
        const target = edges[next], angle = turn(edge.last, target.first);
        // Tramvaj ne skreće pod oštrim kutem; bus se smije okrenuti, ali samo ako drukčije ne ide
        if (rails && (next === edge.reverse || angle > 1.2)) continue;
        const cost = fine + (next === edge.reverse ? 40 : angle > 0.9 ? TURN : 0) + (target.wrong ? Math.min(60, 10 + target.length) : 0) + target.cost * Math.min(5, target.length / 10);
        const seen = found.get(next);
        if (seen && seen[0] + seen[1] <= distance + cost) continue;
        found.set(next, [distance, cost, current]);
        if (distance + target.length <= limit) queue.push([distance + target.length, cost, next]);
      }
    }
    reachable.set(id, { limit, found });
    return found;
  }

  function candidates(p) {
    const list = [], reach = REACH + Math.min(50, p[2] / 2);
    for (const id of near(p, reach)) {
      const { points, arcs, length } = edges[id];
      let best = null;
      for (let i = 1; i < points.length; i++) {
        const { f, off } = offset(p, points[i - 1], points[i]);
        if (!best || off < best.off) best = { id, off, arc: arcs[i - 1] + f * (arcs[i] - arcs[i - 1]) };
      }
      if (best.off <= reach) list.push({ ...best, trust: 1 / (1 + p[2] / 25), arc: Math.min(best.arc, length), index: list.length });
    }
    return list.sort((a, b) => a.off - b.off).slice(0, 24);
  }
  const emission = ({ off, id, trust }) => Math.min(off * off / (2 * SIGMA * SIGMA), 1.5 + off / 8) * trust + (edges[id].wrong ? 1 : 0) + edges[id].cost * 0.3;

  /** Vraća složenu trasu i koliko je metara ostalo ZET-ovo jer mreže ondje nema ili nije pouzdana */
  return function match(coordinates) {
    const source = clean(coordinates.map(project)), samples = sample(source), pieces = [];
    let layer = null;
    const finish = () => {
      if (!layer) return;
      let state = layer.reduce((a, b) => (b.score < a.score ? b : a));
      const chain = [];
      for (; state; state = state.previous) chain.push(state);
      chain.reverse();
      let points = [];
      const cut = (edge, a, b) => {
        const { points: line, arcs } = edges[edge];
        const spot = arc => { let i = 1; while (i < arcs.length - 1 && arcs[i] < arc) i++; const f = (arc - arcs[i - 1]) / (arcs[i] - arcs[i - 1]); return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f]; };
        points.push(spot(a), ...line.filter((_, i) => arcs[i] > a && arcs[i] < b), spot(b));
      };
      let { id, arc } = chain[0];
      cut(id, arc, arc);
      pieces.push({ index: chain[0].sample, points });
      for (const state of chain.slice(1)) {
        points = [];
        if (state.jump) cut(state.id, state.arc, state.arc);
        else if (state.via === undefined) cut(id, arc, state.arc);
        else {
          const route = [], found = from(state.via, 120);
          for (let e = found.get(state.id)[2]; e !== state.via; e = found.get(e)[2]) route.unshift(e);
          cut(id, arc, edges[id].length);
          for (const e of route) cut(e, 0, edges[e].length);
          cut(state.id, 0, state.arc);
        }
        pieces.push({ index: state.sample, points });
        ({ id, arc } = state);
      }
      layer = null;
    };
    for (let i = 0; i < samples.length; i++) {
      const options = candidates(samples[i]);
      if (!options.length) {
        finish();
        pieces.push({ index: i, points: null });
        continue;
      }
      if (!layer) { layer = options.map(o => ({ ...o, sample: i, score: emission(o), previous: null })); continue; }
      const along = span(samples[i - 1], samples[i]), limit = along + 90, next = [];
      const cheapest = layer.reduce((a, b) => (b.score < a.score ? b : a));
      for (const option of options) {
        let best = { ...option, sample: i, score: cheapest.score + JUMP, previous: cheapest, jump: true };
        for (const state of layer) {
          let distance, fine = 0, via;
          // GPS točka smije malo natrag po istoj ulici
          if (state.id === option.id && option.arc >= state.arc - 6) distance = Math.max(0, option.arc - state.arc);
          else {
            const rest = edges[state.id].length - state.arc;
            if (rest > limit) continue;
            const hit = from(state.id, 120).get(option.id);
            if (!hit) continue;
            distance = rest + hit[0] + option.arc; fine = hit[1]; via = state.id;
            if (distance > limit) continue;
          }
          const score = state.score + Math.abs(distance - along) / BETA + fine / BETA;
          if (score < best.score) best = { ...option, sample: i, score, previous: state, via, arc: via === undefined ? Math.max(option.arc, state.arc) : option.arc };
        }
        best.score += emission(option);
        next.push(best);
      }
      layer = next;
    }
    finish();
    const result = [];
    let own = 0;
    for (const { index, points } of pieces) {
      const around = samples.slice(Math.max(0, index - 6), index + 7);
      const stray = !points || points.some(p => { let best = Infinity; for (let k = 1; k < around.length; k++) best = Math.min(best, offset(p, around[k - 1], around[k]).off); return best > STRAY + Math.min(60, samples[index][2]); });
      if (stray) { own += STEP; result.push(samples[index].slice(0, 2)); } else result.push(...points);
    }
    // Na ulicama su i cikcak skretanja prava, pa se tu briše samo povratak istim putem
    return { points: clean(result, 2 * Math.PI / 3), source, own };
  };
}

export { span, offset };
export const toCoordinates = points => points.map(unproject);
