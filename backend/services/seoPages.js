// Stranice za pretraživače: po stanici i liniji ZET-a, s polascima u trenutku otvaranja.
// Poslužitelj ih sastavlja kao običan HTML (bez JavaScripta), pa ih Google i AI pretraživači mogu pročitati.

const SITE = 'https://transitly.eu';
const TYPE_NAMES = { tram: 'Tramvaj', bus: 'Autobus', trolleybus: 'Trolejbus', unknown: 'Linija' };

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


function page({ title, description, path, body, jsonLd }) {
  return `<!doctype html>
<html lang="hr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${SITE}${escapeHtml(path)}">
<link rel="icon" href="/favicon.png" type="image/png">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${SITE}${escapeHtml(path)}">
<link rel="stylesheet" href="/seo.css">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<header><a class="brand" href="/">TRANSITLY</a><a href="/">Karta uživo</a></header>
<main>
${body}
</main>
<footer>Transitly je neovisan projekt i nije službena aplikacija ZET-a. Podaci: ZET (GTFS i GTFS-Realtime). <a href="/stanice">Sve stanice</a> · <a href="/linije">Sve linije</a> · <a href="/about/">O Transitlyju</a></footer>
</body>
</html>`;
}

function lineChips(lines) {
  return `<ul class="lines">${lines.map(line => `<li><a class="${line.type}" href="/linija/${encodeURIComponent(line.short)}" title="${escapeHtml(TYPE_NAMES[line.type])} ${escapeHtml(line.short)}">${escapeHtml(line.short)}</a></li>`).join('')}</ul>`;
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
export function renderLinePage({ line, directions }) {
  const typeName = TYPE_NAMES[line.type];
  const body = `<nav class="crumbs"><a href="/">Transitly</a> › <a href="/linije">Linije</a> › ${escapeHtml(line.short)}</nav>
<h1>${escapeHtml(typeName)} ${escapeHtml(line.short)}${line.longName ? `: ${escapeHtml(line.longName)}` : ''}</h1>
<p>Linija ZET-a u Zagrebu. Na karti Transitlyja vidiš gdje su vozila linije ${escapeHtml(line.short)} upravo sada, koliko kasne i kada stižu na svaku stanicu.</p>
<a class="cta" href="/?linija=${encodeURIComponent(line.short)}">Prati liniju ${escapeHtml(line.short)} na karti uživo</a>
${directions.map(direction => `<h2>Smjer ${escapeHtml(direction.headsign || '')}</h2>
<ol class="stops">${direction.stops.map(stop => `<li><a href="/stanica/${escapeHtml(stop.slug)}">${escapeHtml(stop.name)}</a></li>`).join('')}</ol>`).join('') || '<p>Linija danas ne vozi prema voznom redu.</p>'}`;
  const ends = directions[0]?.stops ?? [];
  return page({
    title: `${typeName} ${line.short}${line.longName ? ` ${line.longName}` : ''} – stanice i vozila uživo | Transitly`,
    description: `${typeName} ${line.short}${ends.length ? ` (${ends[0].name} – ${ends.at(-1).name})` : ''}: sve stanice po smjeru, vozila na karti uživo i kašnjenja prema ZET-ovim podacima.`,
    path: `/linija/${encodeURIComponent(line.short)}`,
    body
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

export function renderLineIndex(lines) {
  const sections = [['tram', 'Tramvaji'], ['bus', 'Autobusi'], ['trolleybus', 'Trolejbusi'], ['unknown', 'Ostale linije']].map(([type, title]) => {
    const items = lines.filter(line => line.type === type).sort((a, b) => byLine(a.short, b.short));
    return items.length ? `<h2>${title}</h2>${lineChips(items)}` : '';
  }).join('');
  const body = `<nav class="crumbs"><a href="/">Transitly</a> › Linije</nav>
<h1>Sve linije ZET-a</h1>
<p>Tramvajske i autobusne linije u Zagrebu. Otvori liniju za popis stanica i vozila uživo.</p>${sections}`;
  return page({ title: 'Sve ZET linije u Zagrebu – tramvaji i autobusi uživo | Transitly', description: 'Popis svih tramvajskih i autobusnih linija ZET-a u Zagrebu sa stanicama i vozilima uživo.', path: '/linije', body });
}

export function renderSitemap(groups, lines, lastmod) {
  const urls = ['/stanice', '/linije', ...lines.map(line => `/linija/${encodeURIComponent(line.short)}`), ...groups.map(group => `/stanica/${group.slug}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url><loc>${SITE}${escapeHtml(url)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
}

export { byLine };
