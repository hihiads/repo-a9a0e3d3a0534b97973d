// Potvrda o kašnjenju: vožnje ZET-a koje kasne bilježe se jednom u minuti, a iz zapisa se izdaje potvrda s kodom
// koju škola ili poslodavac otvori na transitly.eu. Nema podataka o putniku: potvrđuje se vožnja, a ne tko je u njoj bio.
import { MAX_DELAY_SECONDS } from './tripDelay.js';
import { randomInt } from 'node:crypto';
import { dashboardCollection } from './dashboard.js';
import { dayOf } from './plusData.js';
import { escapeHtml, page } from './seoPages.js';

const DAY_MS = 86_400_000;
const START_SECONDS = 180, CHANGE_SECONDS = 45, REPEAT_SECONDS = 300;
/** Potvrda se izdaje od ovolikog kašnjenja */
export const MIN_SECONDS = 300;
const KEEP_DAYS = 3, CERTIFICATE_DAYS = 120;
const TYPES = { tram: 'Tramvaj', bus: 'Autobus', trolleybus: 'Trolejbus' };
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const clockSeconds = epoch => clockFormat.format(epoch * 1000).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
const clock = seconds => `${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}`;
const minutes = seconds => Math.floor(seconds / 60);

export const validTripId = id => typeof id === 'string' && /^[\w.:-]{1,80}$/.test(id);
// Oduzima se od datuma, a ne od trenutka: dan pomicanja sata ima 23 ili 25 sati
export const recentDays = (now = Date.now()) => Array.from({ length: KEEP_DAYS }, (_, back) => new Date(Date.parse(dayOf(now)) - back * DAY_MS).toISOString().slice(0, 10));
export const parseCode = text => {
  const code = String(text ?? '').toUpperCase().replace(/[\s-]/g, '');
  return code.length === 10 && [...code].every(char => ALPHABET.includes(char)) ? code : null;
};
const shownCode = code => `${code.slice(0, 5)}-${code.slice(5)}`;

/** Novi zapisi [sekunda, kašnjenje]; kašnjenje vrijedi tek kad ga potvrde dva očitanja zaredom, da jedan krivi podatak ZET-a ne postane potvrda */
export function delaySamples(vehicles, last, now) {
  const samples = [];
  for (const { tripId, line, type, zetId, direction, delaySeconds: delay, lastUpdate } of vehicles) {
    if (!validTripId(tripId) || !TYPES[type] || !/^[A-Za-z0-9-]{1,16}$/.test(line ?? '') || !Number.isFinite(delay) || Math.abs(delay) > 3 * 3600 ||
        !(lastUpdate <= now && now - lastUpdate <= 180_000)) continue;
    const at = Math.round(lastUpdate / 1000), known = last.get(tripId);
    if (!known) {
      if (delay >= START_SECONDS) last.set(tripId, { at, raw: delay, day: dayOf(lastUpdate) });
      continue;
    }
    if (at <= known.at) continue;
    const sure = Math.round(Math.min(delay, known.raw)), { saved, day } = known;
    Object.assign(known, { at, raw: delay });
    if (!saved ? sure < START_SECONDS : Math.abs(sure - saved[1]) < CHANGE_SECONDS && at - saved[0] < REPEAT_SECONDS) continue;
    known.saved = [at, sure];
    samples.push({ day, tripId, line, type, zetId: zetId ?? null, direction: direction ?? '', point: known.saved });
  }
  for (const [tripId, { at }] of last) if (now / 1000 - at > 3 * 3600) last.delete(tripId);
  return samples;
}

/** Kad je vozilo stvarno bilo na stanici: prvi zapis u kojem je (vrijeme - kašnjenje) prošlo vrijeme iz voznog reda */
export function stopDelays(stops, points) {
  if (!stops.length || !points.length) return [];
  const start = stops[0].seconds, at = points.map(([epoch, delay]) => {
    let seconds = clockSeconds(epoch);
    while (seconds < start - DAY_MS / 2000) seconds += DAY_MS / 1000; // vožnje iza ponoći imaju vremena 24:xx
    return { seconds, delay };
  });
  return stops.flatMap(({ name, seconds }) => {
    if (seconds < at[0].seconds - at[0].delay) return []; // prije prvog zapisa
    const last = at.at(-1);
    const match = at.find(point => point.seconds - point.delay >= seconds) ?? (last.seconds + REPEAT_SECONDS - last.delay >= seconds ? last : null);
    return match ? [{ name, scheduled: clock(seconds), actual: clock(seconds + match.delay), delay: match.delay }] : [];
  });
}

const worst = points => points.reduce((best, point) => point[1] > best[1] ? point : best);

export function createDelayCertificates() {
  const last = new Map();
  let indexes;
  async function collections() {
    const [trips, certificates] = await Promise.all([dashboardCollection('zet_trip_delays'), dashboardCollection('delay_certificates')]);
    indexes ??= Promise.all([
      trips.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }), trips.createIndex({ day: 1, line: 1 }),
      certificates.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }), certificates.createIndex({ trip: 1 }, { unique: true })
    ]).catch(error => { indexes = undefined; throw error; });
    await indexes;
    return { trips, certificates };
  }

  return {
    async record(vehicles, now = Date.now()) {
      const samples = delaySamples(vehicles, last, now);
      if (!samples.length) return;
      const { trips } = await collections();
      await trips.bulkWrite(samples.map(({ day, tripId, point, ...vehicle }) => ({ updateOne: {
        filter: { _id: `${day}:${tripId}` },
        update: { $setOnInsert: { day, tripId, ...vehicle, expiresAt: new Date(Date.parse(day) + (KEEP_DAYS + 1) * DAY_MS) }, $max: { max: point[1] }, $push: { points: point } },
        upsert: true
      } })), { ordered: false });
    },

    /** Vožnje linije koje su tog dana kasnile dovoljno za potvrdu, po vremenu najvećeg kašnjenja */
    async list(line, day) {
      const { trips } = await collections();
      const found = await trips.find({ day, line, max: { $gte: MIN_SECONDS, $lte: MAX_DELAY_SECONDS } }, { maxTimeMS: 3000 }).limit(300).toArray();
      return found.map(({ tripId, type, zetId, direction, points }) => {
        const [at, delay] = worst(points);
        return { tripId, type, zetId, direction, from: points[0][0] * 1000, to: points.at(-1)[0] * 1000, at: at * 1000, minutes: minutes(delay) };
      }).sort((a, b) => a.at - b.at);
    },

    /** Jedna vožnja ima jednu potvrdu, pa ih nitko ne može gomilati; ponovni zahtjev je dopuni novim zapisima. null = nema dovoljnog kašnjenja */
    async issue(givenDay, tripId, stopsOf, now = Date.now()) {
      // Iz kartice vozila dan nije zadan: vožnja koja je počela prije ponoći pripada jučerašnjem danu
      const day = givenDay ?? last.get(tripId)?.day ?? dayOf(now);
      const { trips, certificates } = await collections();
      const trip = await trips.findOne({ _id: `${day}:${tripId}` }, { maxTimeMS: 3000 });
      if (!trip || !(trip.max >= MIN_SECONDS && trip.max <= MAX_DELAY_SECONDS)) return null;
      const [at, delay] = worst(trip.points), { line, type, zetId, direction } = trip;
      const facts = { day, line, type, zetId, direction, delay, at: clock(clockSeconds(at)) };
      // Novi vozni red nema jučerašnje vožnje: ranije izračunate stanice tada ostaju
      const stops = stopDelays(stopsOf(tripId), trip.points);
      if (stops.length) facts.stops = stops;
      const save = () => certificates.findOneAndUpdate({ trip: trip._id }, {
        $set: facts, $setOnInsert: { _id: Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''), issuedAt: new Date(now), expiresAt: new Date(now + CERTIFICATE_DAYS * DAY_MS) }
      }, { upsert: true, returnDocument: 'after' });
      // Dva istodobna prva zahtjeva: drugi nađe potvrdu koju je napravio prvi
      const saved = await save().catch(error => { if (error.code === 11000) return save(); throw error; });
      return { code: shownCode(saved._id), minutes: minutes(saved.delay) };
    },

    async read(code) {
      return (await collections()).certificates.findOne({ _id: code, expiresAt: { $gt: new Date() } }, { maxTimeMS: 3000 });
    }
  };
}

const longDate = value => new Intl.DateTimeFormat('hr-HR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Zagreb' }).format(value);

/** certificate: zapis, null (kod ne postoji) ili undefined (kod još nije upisan) */
export function renderCertificate(certificate) {
  const form = `<form class="setup" action="/potvrda" method="get"><label>Kod potvrde<input name="kod" required maxlength="20" autocomplete="off" autocapitalize="characters" placeholder="ABCDE-23456"></label><button class="cta" type="submit">Provjeri potvrdu</button></form>`;
  const base = { path: '/potvrda', title: 'Provjera potvrde o kašnjenju | Transitly', description: 'Provjeri potvrdu o kašnjenju ZET-ova tramvaja ili autobusa prema kodu.' };
  if (!certificate) return page({ ...base, body: `<h1>${certificate === null ? 'Potvrda ne postoji' : 'Provjera potvrde o kašnjenju'}</h1>
<p>${certificate === null ? `Ovaj kod nije valjan ili je potvrda starija od ${CERTIFICATE_DAYS} dana. Provjeri jesu li svi znakovi točno prepisani.` : 'Upiši kod s potvrde koju si dobio. Ako je ispravna, prikazat će se vožnja i kašnjenje.'}</p>${form}` });
  const { _id, day, line, type, zetId, direction, delay, at, stops = [], issuedAt } = certificate, what = `${TYPES[type]} ${escapeHtml(line)}`, code = shownCode(_id);
  return page({
    path: `/potvrda/${code}`, title: `Potvrda o kašnjenju ${code} | Transitly`, description: `${TYPES[type]} ${line} kasnio je ${minutes(delay)} min.`,
    body: `<article class="certificate"><p class="muted">POTVRDA O KAŠNJENJU · valjana</p>
<h1>${what} kasnio je ${minutes(delay)} min</h1>
<p class="hero">${escapeHtml(longDate(Date.parse(`${day}T12:00:00Z`)))}</p>
<ul class="facts"><li>Smjer: <b>${escapeHtml(direction)}</b></li><li>Najveće kašnjenje: <b>${minutes(delay)} min</b> oko <b>${at}</b></li>${zetId ? `<li>Vozilo: <b>ZET ${escapeHtml(zetId)}</b></li>` : ''}</ul>
${stops.length ? `<h2>Po stanicama</h2><div class="t"><table><thead><tr><th>Stanica</th><th>Vozni red</th><th>Stvarno oko</th><th>Kašnjenje</th></tr></thead><tbody>${stops.map(stop =>
    `<tr><td>${escapeHtml(stop.name)}</td><td class="n">${stop.scheduled}</td><td class="n">${stop.actual}</td><td class="n">${stop.delay < 60 ? '–' : `${minutes(stop.delay)} min`}</td></tr>`).join('')}</tbody></table></div>` : ''}
<h2>Kod za provjeru</h2><p class="code">${code}</p>
<p>Potvrda vrijedi samo ako se ova stranica otvori na adresi <b>transitly.eu/potvrda</b> i prikaže isti kod. Slika ili ispis bez provjere ne dokazuju ništa.</p>
<p class="muted">Izdano: ${escapeHtml(longDate(issuedAt))} Kašnjenje je zabilježio Transitly iz ZET-ovih otvorenih podataka u stvarnom vremenu; vremena po stanicama su procjena iz tih podataka. Potvrda govori o vožnji, a ne o tome tko je bio u vozilu. Ovo nije službeni dokument ZET-a.</p></article>`
  });
}
