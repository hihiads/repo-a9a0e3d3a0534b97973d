// Koliko brzo vozila inače prolaze kojim dijelom ulice i koliko stoje na kojoj stanici, po vrsti dana i dobu dana.
// Tablicu svake noći složi računalo koje ionako prima ZET-ove podatke (deploy/laptop-learn.mjs), a server je samo čita.

export const ROAD_BIN = 40; // metara
const PARTS = [0, 6, 9, 14, 18]; // sat od kojeg počinje doba dana
export const CLASSES = PARTS.length * 3; // radni dan, subota, nedjelja i blagdan
const MAX_ROADS = 12_000;

const FIXED = new Set(['01-01', '01-06', '05-01', '05-30', '06-22', '08-05', '08-15', '11-01', '11-18', '12-25', '12-26']);
/** Uskrsna nedjelja (gregorijanski kalendar) kao UTC ponoć */
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((8 * b + 13) / 25) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1);
}

const zagreb = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short', timeStyle: 'short' });
/** Redni broj vrste dana i doba dana, 0 do CLASSES - 1 */
export function classOf(time) {
  const [day, clock] = zagreb.format(time).split(' '), date = Date.parse(day), weekday = new Date(date).getUTCDay();
  const moved = (date - easter(Number(day.slice(0, 4)))) / 86_400_000; // Uskrsni ponedjeljak i Tijelovo
  const kind = weekday === 0 || FIXED.has(day.slice(5)) || moved === 1 || moved === 60 ? 2 : weekday === 6 ? 1 : 0;
  return kind * PARTS.length + PARTS.findLastIndex(hour => Number(clock.slice(0, 2)) >= hour);
}

/**
 * Za svaki par susjednih stanica "od>do" CLASSES redaka bajtova: brzina na svakih ROAD_BIN metara (u 0,1 m/s), a zadnji bajt
 * retka je stajanje na stanici "do" u sekundama. 0 znači da se ne zna. Baca iznimku ako tablica nije ispravna.
 */
export function readLearned(body) {
  const { trust, roads, report } = body ?? {}, entries = Object.entries(roads ?? {});
  if (!(trust >= 0 && trust <= 1) || !roads || entries.length > MAX_ROADS) throw new Error('Naučena tablica nije ispravna');
  const { day, before, after, samples } = report ?? {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || ![before, after, samples].every(Number.isFinite)) throw new Error('Naučena tablica nema izvještaj');
  return { trust, report: { day, before, after, samples }, roads: new Map(entries.map(([key, text]) => {
    const bytes = typeof text === 'string' && text.length <= 20_000 ? Buffer.from(text, 'base64') : [];
    if (key.length > 80 || !bytes.length || bytes.length % CLASSES) throw new Error('Naučena tablica nije ispravna');
    return [key, new Uint8Array(bytes)]; // kopija, da mali zapisi ne drže cijeli Bufferov spremnik
  })) };
}

/** Jedan redak tablice: brzina (m/s) na dijelu ulice i stajanje na kraju; null kad se ne zna */
export function learnedRoad(learned, key, kind) {
  const bytes = learned?.trust ? learned.roads.get(key) : null;
  if (!bytes) return null;
  const width = bytes.length / CLASSES, at = kind * width;
  return { pass: bin => bin < width - 1 ? bytes[at + bin] / 10 : 0, dwell: bytes[at + width - 1], trust: learned.trust };
}
