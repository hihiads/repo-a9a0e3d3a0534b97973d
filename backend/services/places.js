// Pretraga odredišta za planer puta: stanice (iz voznog reda), poznata mjesta i ulice (backend/data/places-zagreb.tsv).
import { readFileSync } from 'node:fs';

const file = new URL('../data/places-zagreb.tsv', import.meta.url);
// Kratice kojima ljudi zovu fakultete i ustanove, i ime koje stoji u podacima
const ALIASES = {
  fer: 'fakultet elektrotehnike i racunarstva', ffzg: 'filozofski fakultet', filozofski: 'filozofski fakultet', pmf: 'prirodoslovno matematicki fakultet',
  efzg: 'ekonomski fakultet', fsb: 'fakultet strojarstva i brodogradnje', fpz: 'fakultet prometnih znanosti', tvz: 'tehnicko veleuciliste',
  nsk: 'nacionalna i sveucilisna knjiznica', kbc: 'kbc zagreb', rebro: 'kbc rebro', hnk: 'hrvatsko narodno kazaliste', sc: 'studentski centar',
  glavni: 'glavni kolodvor', bus: 'autobusni kolodvor', centar: 'trg bana j jelacica', trg: 'trg bana j jelacica'
};
// Prednost pri jednakom podudaranju: stanice i velika odredišta prije kafića i trgovina
const WEIGHT = { stop: 0, station: 1, mall: 1, uni: 1, school: 2, health: 2, fun: 2, street: 2, office: 3, church: 3, hotel: 3, sport: 3, shop: 4, food: 4 };

export function normalizeName(value) {
  return value.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\bcent(?:er|re)\b/g, 'centar').replace(/\bul\b/g, 'ulica');
}

let places = null;
function load() {
  places ??= readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => {
    const [name, kind, lat, lon] = line.split('\t');
    return { name, kind, lat: Number(lat) / 1e5, lon: Number(lon) / 1e5, key: normalizeName(name) };
  });
  return places;
}

function score(key, query, words) {
  if (key === query) return 0;
  if (key.startsWith(`${query} `)) return 1;
  if (key.startsWith(query)) return 2;
  if (` ${key}`.includes(` ${query}`)) return 3;
  return words.every(word => ` ${key}`.includes(` ${word}`)) ? 4 : -1;
}

/** Do `limit` odredišta za upit; `stops` su stanice voznog reda (grupiraju se po imenu). */
export function searchPlaces(stops, text, limit = 8) {
  const typed = normalizeName(String(text ?? '').slice(0, 80));
  if (typed.length < 2) return [];
  const queries = [...new Set([typed, ALIASES[typed]].filter(Boolean))];
  const found = new Map();
  const consider = (key, item) => {
    for (const query of queries) {
      const rank = score(key, query, query.split(' '));
      if (rank < 0) continue;
      // Kratica ("FER") vodi na puno ime prije nego na slučajno podudaranje
      const total = (queries.length > 1 && query === typed && rank > 0 ? 10 : 0) + rank * 2 + WEIGHT[item.kind];
      // Ista ulica ima više točaka: razlikuju se po najbližoj stanici
      const id = `${item.kind}:${key}:${item.kind === 'stop' ? '' : `${item.lat},${item.lon}`}`;
      if (!found.has(id) || found.get(id).total > total) found.set(id, { ...item, total, length: key.length });
    }
  };
  for (const stop of stops) consider(stop.key, stop);
  for (const place of load()) consider(place.key, place);
  const sorted = [...found.values()].sort((a, b) => a.total - b.total || a.length - b.length || a.name.localeCompare(b.name, 'hr'));
  // Jedna ulica ne smije istisnuti ostale rezultate
  const perName = new Map();
  return sorted.filter(item => {
    const count = (perName.get(item.name) ?? 0) + 1;
    perName.set(item.name, count);
    return count <= 4;
  }).slice(0, limit).map(({ name, kind, lat, lon }) => {
    const near = kind === 'stop' ? null : nearest(stops, lat, lon);
    return { name, kind, lat, lon, ...(near ? { near } : {}) };
  });
}

function nearest(stops, lat, lon) {
  let best = null, distance = Infinity;
  for (const stop of stops) {
    const value = (stop.lat - lat) ** 2 + ((stop.lon - lon) * 0.7) ** 2;
    if (value < distance) { distance = value; best = stop.name; }
  }
  return best;
}
