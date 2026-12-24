// Stranice za pretraživače: po stanici i liniji ZET-a, s polascima u trenutku otvaranja.
// Poslužitelj ih sastavlja kao običan HTML (bez JavaScripta), pa ih Google i AI pretraživači mogu pročitati.

const SITE = 'https://transitly.eu';
const TYPE_NAMES = { tram: 'Tramvaj', bus: 'Autobus', trolleybus: 'Trolejbus', unknown: 'Linija' };
const TYPE_NAMES_EN = { tram: 'Tram', bus: 'Bus', trolleybus: 'Trolleybus', unknown: 'Line' };
const typeName = (type, lang) => (lang === 'en' ? TYPE_NAMES_EN : TYPE_NAMES)[type];

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

/** "Trg bana Jelačića" -> "trg-bana-jelacica" */
export function slugify(name) {
  return String(name ?? '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function routeType(routeTypeValue) {
  return ({ 0: 'tram', 3: 'bus', 11: 'trolleybus' })[Number(routeTypeValue)] ?? 'unknown';
}

const byLine = (a, b) => String(a).localeCompare(String(b), 'hr', { numeric: true });

/** Stanice grupirane po imenu (perone iste stanice spaja jedna stranica) i linije, iz GTFS podataka. */
export function buildSeoIndex(stops, routes) {
  const groups = new Map();
  for (const stop of stops) {
    const slug = slugify(stop.stop_name);
    if (!slug) continue;
    const group = groups.get(slug) ?? { slug, name: stop.stop_name, stopIds: [], lat: Number(stop.stop_lat), lon: Number(stop.stop_lon) };
    group.stopIds.push(String(stop.stop_id));
    groups.set(slug, group);
  }
  const lines = new Map();
  for (const route of routes) {
    const short = String(route.route_short_name ?? '').trim();
    if (!/^[A-Za-z0-9-]{1,16}$/.test(short) || lines.has(short)) continue;
    lines.set(short, { short, routeId: String(route.route_id), longName: route.route_long_name || '', type: routeType(route.route_type) });
  }
  return { groups, lines };
}


export function page({ title, description, path, body, jsonLd, lang = 'hr', alternates = [] }) {
  const en = lang === 'en';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${SITE}${escapeHtml(path)}">
${alternates.map(alternate => `<link rel="alternate" hreflang="${alternate.lang}" href="${SITE}${escapeHtml(alternate.path)}">`).join('\n')}
<link rel="icon" href="/favicon.png" type="image/png">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${SITE}${escapeHtml(path)}">
<link rel="stylesheet" href="/seo.css">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<header><a class="brand" href="${en ? '/?lang=en' : '/'}">TRANSITLY</a><a href="${en ? '/?lang=en' : '/'}">${en ? 'Live map' : 'Karta uživo'}</a></header>
<main>
${body}
</main>
${en ? `<footer>Transitly is an independent project, not an official ZET app. Data: ZET (GTFS and GTFS-Realtime). <a href="/en/zagreb-trams-live">Zagreb trams live</a> · <a href="/en/lines">All lines</a> · <a href="/about/en/">About Transitly</a></footer>`
  : `<footer>Transitly je neovisan projekt i nije službena aplikacija ZET-a. Podaci: ZET (GTFS i GTFS-Realtime). <a href="/stanice">Sve stanice</a> · <a href="/linije">Sve linije</a> · <a href="/tocnost">Točnost linija</a> · <a href="/za-firme">Za firme</a> · <a href="/about/">O Transitlyju</a></footer>`}
</body>
</html>`;
}

function lineChips(lines, lang = 'hr') {
  const base = lang === 'en' ? '/en/line/' : '/linija/';
  return `<ul class="lines">${lines.map(line => `<li><a class="${line.type}" href="${base}${encodeURIComponent(line.short)}" title="${escapeHtml(typeName(line.type, lang))} ${escapeHtml(line.short)}">${escapeHtml(line.short)}</a></li>`).join('')}</ul>`;
}

/**
 * @param group { slug, name, stopIds, lat, lon }
 * @param lines linije koje staju na stanici [{ short, type }]
 * @param departures sljedeći polasci [{ route, direction, time, timestamp, source, cancelled }]
 */
export function renderStopPage({ group, lines, departures, now }) {
  const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const lineList = lines.map(line => line.short).join(', ');
  const hasTram = lines.some(line => line.type === 'tram');
  const rows = departures.map(departure => {
    const minutes = Math.max(0, Math.ceil((departure.timestamp - now) / 60000));
    const status = departure.cancelled ? '<span class="cancelled">Neće doći</span>' : departure.source === 'scheduled' ? 'Po rasporedu' : 'Uživo';
    return `<tr><td><a href="/linija/${encodeURIComponent(departure.route)}">${escapeHtml(departure.route)}</a></td><td>${escapeHtml(departure.direction)}</td><td class="n">${escapeHtml(departure.time)}</td><td class="n">${departure.cancelled ? '–' : minutes === 0 ? 'sada' : `${minutes} min`}</td><td>${status}</td></tr>`;
  }).join('');
  const body = `<nav class="crumbs"><a href="/">Transitly</a> › <a href="/stanice">Stanice</a> › ${escapeHtml(group.name)}</nav>
<h1>${escapeHtml(group.name)}</h1>
<p>Stanica ZET-a u Zagrebu${lines.length ? `. Ovdje staju ${hasTram ? 'tramvaji i autobusi' : 'linije'}: ${escapeHtml(lineList)}` : ''}.</p>
${lines.length ? `<h2>Linije</h2>${lineChips(lines)}` : ''}
<h2>Idući polasci</h2>
${rows ? `<div class="t"><table><thead><tr><th>Linija</th><th>Smjer</th><th>Polazak</th><th>Za</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="muted">Stanje u ${clock}. „Uživo” koristi ZET-ove podatke u stvarnom vremenu; ostalo je po voznom redu.</p>` : '<p>Trenutačno nema polazaka u voznom redu.</p>'}
<a class="cta" href="/?stop=${encodeURIComponent(group.stopIds[0])}">Otvori stanicu na karti uživo</a>`;
  return page({
    title: `${group.name} – polasci ZET uživo | Transitly`,
    description: `Idući polasci sa stanice ${group.name} u Zagrebu${lineList ? ` (linije ${lineList})` : ''}: vrijeme dolaska uživo, kašnjenja i otkazani polasci prema ZET-ovim podacima.`,
    path: `/stanica/${group.slug}`,
    body,
    jsonLd: {
      '@context': 'https://schema.org', '@type': hasTram ? 'LightRailStation' : 'BusStop', name: group.name,
      geo: { '@type': 'GeoCoordinates', latitude: group.lat, longitude: group.lon },
      address: { '@type': 'PostalAddress', addressLocality: 'Zagreb', addressCountry: 'HR' },
      url: `${SITE}/stanica/${group.slug}`
    }
  });
}

/** @param directions [{ headsign, stops: [{ name, slug }] }] */
export function renderLinePage({ line, directions, lang = 'hr' }) {
  const en = lang === 'en';
  const name = typeName(line.type, lang);
  const short = escapeHtml(line.short);
  const mapLink = `/?linija=${encodeURIComponent(line.short)}${en ? '&lang=en' : ''}`;
  const body = `<nav class="crumbs"><a href="${en ? '/en/zagreb-trams-live' : '/'}">Transitly</a> › <a href="${en ? '/en/lines' : '/linije'}">${en ? 'Lines' : 'Linije'}</a> › ${short}</nav>
<h1>${escapeHtml(name)} ${short}${line.longName ? `: ${escapeHtml(line.longName)}` : ''}</h1>
<p>${en ? `Zagreb ZET public transport line, Croatia. On the Transitly map you can see where every ${escapeHtml(name.toLowerCase())} ${short} is right now, how late it is and when it reaches each stop.`
    : `Linija ZET-a u Zagrebu. Na karti Transitlyja vidiš gdje su vozila linije ${short} upravo sada, koliko kasne i kada stižu na svaku stanicu.`}</p>
<a class="cta" href="${mapLink}">${en ? `Track line ${short} live on the map` : `Prati liniju ${short} na karti uživo`}</a>
${directions.map(direction => `<h2>${en ? 'Towards' : 'Smjer'} ${escapeHtml(direction.headsign || '')}</h2>
<ol class="stops">${direction.stops.map(stop => `<li><a href="/stanica/${escapeHtml(stop.slug)}">${escapeHtml(stop.name)}</a></li>`).join('')}</ol>`).join('') || `<p>${en ? 'The line does not run today according to the timetable.' : 'Linija danas ne vozi prema voznom redu.'}</p>`}`;
  const ends = directions[0]?.stops ?? [];
  const route = ends.length ? ` (${ends[0].name} – ${ends.at(-1).name})` : '';
  const hrPath = `/linija/${encodeURIComponent(line.short)}`, enPath = `/en/line/${encodeURIComponent(line.short)}`;
  return page({
    lang, body, path: en ? enPath : hrPath, alternates: [{ lang: 'hr', path: hrPath }, { lang: 'en', path: enPath }],
    title: en ? `Zagreb ${name.toLowerCase()} ${line.short}${line.longName ? ` ${line.longName}` : ''} – live map and stops | Transitly`
      : `${name} ${line.short}${line.longName ? ` ${line.longName}` : ''} – stanice i vozila uživo | Transitly`,
    description: en ? `Zagreb ZET ${name.toLowerCase()} ${line.short}${route}: all stops in each direction, vehicles live on the map and delays from ZET's real-time data.`
      : `${name} ${line.short}${route}: sve stanice po smjeru, vozila na karti uživo i kašnjenja prema ZET-ovim podacima.`
  });
}

export function renderStopIndex(groups) {
  const sorted = [...groups].sort((a, b) => a.name.localeCompare(b.name, 'hr'));
  const body = `<nav class="crumbs"><a href="/">Transitly</a> › Stanice</nav>
<h1>Sve stanice ZET-a</h1>
<p>${sorted.length} tramvajskih i autobusnih stanica u Zagrebu. Otvori stanicu za iduće polaske uživo.</p>
<ul class="az">${sorted.map(group => `<li><a href="/stanica/${escapeHtml(group.slug)}">${escapeHtml(group.name)}</a></li>`).join('')}</ul>`;
  return page({ title: 'Sve ZET stanice u Zagrebu – polasci uživo | Transitly', description: 'Popis svih tramvajskih i autobusnih stanica ZET-a u Zagrebu s polascima uživo.', path: '/stanice', body });
}

export function renderLineIndex(lines, lang = 'hr') {
  const en = lang === 'en';
  const groups = en ? [['tram', 'Trams'], ['bus', 'Buses'], ['trolleybus', 'Trolleybuses'], ['unknown', 'Other lines']]
    : [['tram', 'Tramvaji'], ['bus', 'Autobusi'], ['trolleybus', 'Trolejbusi'], ['unknown', 'Ostale linije']];
  const sections = groups.map(([type, title]) => {
    const items = lines.filter(line => line.type === type).sort((a, b) => byLine(a.short, b.short));
    return items.length ? `<h2>${title}</h2>${lineChips(items, lang)}` : '';
  }).join('');
  const body = en ? `<nav class="crumbs"><a href="/en/zagreb-trams-live">Transitly</a> › Lines</nav>
<h1>All Zagreb tram and bus lines (ZET)</h1>
<p>Every ZET tram and bus line in Zagreb, Croatia. Open a line for its stops and its vehicles live on the map.</p>${sections}`
    : `<nav class="crumbs"><a href="/">Transitly</a> › Linije</nav>
<h1>Sve linije ZET-a</h1>
<p>Tramvajske i autobusne linije u Zagrebu. Otvori liniju za popis stanica i vozila uživo.</p>${sections}`;
  return page({
    lang, body, path: en ? '/en/lines' : '/linije', alternates: [{ lang: 'hr', path: '/linije' }, { lang: 'en', path: '/en/lines' }],
    title: en ? 'All Zagreb tram and bus lines – live map | Transitly' : 'Sve ZET linije u Zagrebu – tramvaji i autobusi uživo | Transitly',
    description: en ? 'Every ZET tram and bus line in Zagreb, Croatia, with stops and vehicles live on the map.' : 'Popis svih tramvajskih i autobusnih linija ZET-a u Zagrebu sa stanicama i vozilima uživo.'
  });
}

/** Engleska stranica za turiste i AI pretraživače: izravni odgovori na najčešća pitanja o prijevozu u Zagrebu */
export function renderEnglishLanding({ lineCount, stopCount, liveVehicles }) {
  const faq = [
    ['How can I see Zagreb trams in real time?', 'Open transitly.eu. The map shows every ZET tram and bus in Zagreb at its live position, updated every few seconds from ZET\'s official real-time feed. Tap a vehicle to see its next stops and delay.'],
    ['Is there a live map of ZET buses and trams?', `Yes. Transitly is a free live map of all ZET trams and buses in Zagreb, Croatia: about ${lineCount} lines and ${stopCount} stops. It works in any browser, on phones and computers, without an account.`],
    ['How do I check if my Zagreb tram is running late?', 'Open your stop on Transitly. Each departure shows the live arrival time, how many minutes late or early the vehicle is, and “cancelled” when ZET has cancelled the trip.'],
    ['What is the best app to track Zagreb public transport live?', 'Transitly is built only for Zagreb: live ZET tram and bus positions, departures from every stop, delays, cancelled trips, detours and the HŽPP train timetable, in English and Croatian, free and without ads.'],
    ['Does Transitly work for tourists?', 'Yes. The site is available in English. Search for a stop such as Trg bana Jelačića or Glavni kolodvor (main railway station) to see the next trams and buses, or open a line to see all its stops.'],
    ['Is Transitly the official ZET app?', 'No. Transitly is an independent project that uses ZET\'s public timetable (GTFS) and real-time (GTFS-Realtime) data. Tickets are sold by ZET.']
  ];
  const body = `<h1>Zagreb trams and buses live</h1>
<p><strong>Transitly</strong> is a free live map of ZET public transport in Zagreb, Croatia: real-time tram and bus positions, departures from every stop, delays and cancelled trips${liveVehicles ? `. Right now ${liveVehicles} ZET vehicles are on the map` : ''}.</p>
<a class="cta" href="/?lang=en">Open the live map</a>
${faq.map(([question, answer]) => `<h2>${escapeHtml(question)}</h2><p>${escapeHtml(answer)}</p>`).join('\n')}
<h2>Browse</h2>
<p><a href="/en/lines">All ${lineCount} tram and bus lines</a> · <a href="/stanice">All stops</a> · <a href="/hzpp/">HŽPP trains</a> · <a href="/about/en/">About Transitly</a></p>`;
  return page({
    lang: 'en', body, path: '/en/zagreb-trams-live', alternates: [{ lang: 'en', path: '/en/zagreb-trams-live' }, { lang: 'hr', path: '/' }],
    title: 'Zagreb trams and buses live – real-time ZET map | Transitly',
    description: 'Free live map of Zagreb public transport (ZET): real-time tram and bus positions, departures from every stop, delays and cancelled trips. In English.',
    jsonLd: { '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: 'en',
      mainEntity: faq.map(([question, answer]) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })) }
  });
}

export function renderSitemap(groups, lines, lastmod) {
  const urls = ['/en/zagreb-trams-live', '/tocnost', '/en/punctuality', '/za-firme', '/stanice', '/linije', '/en/lines', ...lines.flatMap(line => [`/linija/${encodeURIComponent(line.short)}`, `/en/line/${encodeURIComponent(line.short)}`]),
    ...groups.map(group => `/stanica/${group.slug}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url><loc>${SITE}${escapeHtml(url)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
}

export { byLine };
