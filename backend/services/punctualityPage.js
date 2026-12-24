// Javni indeks točnosti ZET-a (/tocnost, /en/punctuality, /tocnost.csv): tjedni zbroj kašnjenja iz podataka uživo.
import { escapeHtml, page } from './seoPages.js';

/** Linija ulazi u poredak tek s ovoliko mjerenja; ispod toga par vozila odlučuje o rezultatu. */
export const MIN_SAMPLES = 500;
const RANKED = 10;

const round1 = value => Math.round(value * 10) / 10;
const measure = entry => ({
  samples: entry.n, onTimePct: Math.round((entry.n - entry.late - entry.early) / entry.n * 1000) / 10,
  latePct: round1(entry.late / entry.n * 100), earlyPct: round1(entry.early / entry.n * 100), avgDelayMin: round1(entry.sum / entry.n / 60)
});

/** Objavljeni brojevi iz zbrojeva (plusData.readIndex); null kad nema dovoljno podataka. */
export function punctualityIndex(data, lineTypes = new Map()) {
  if (data.total.n < MIN_SAMPLES) return null;
  const lines = [...data.lines].filter(([, entry]) => entry.n >= MIN_SAMPLES)
    .map(([line, entry]) => ({ line, type: lineTypes.get(line) ?? 'unknown', ...measure(entry) }))
    .sort((a, b) => b.onTimePct - a.onTimePct || a.avgDelayMin - b.avgDelayMin);
  return {
    from: data.from, to: data.to, days: data.days, city: measure(data.total), before: data.before?.n >= MIN_SAMPLES ? measure(data.before) : null, lines,
    hours: [...data.hours].filter(([, value]) => value.n >= 100).sort(([a], [b]) => a.localeCompare(b)).map(([hour, value]) => ({ hour, avgDelayMin: round1(value.sum / value.n / 60) }))
  };
}

const text = {
  hr: {
    title: 'Točnost ZET-ovih linija – tjedni indeks', heading: 'Koliko su točni ZET-ovi tramvaji i autobusi?',
    onTime: 'na vrijeme', late: 'kasni više od 3 min', early: 'ide ranije više od 1 min', average: 'prosječno kašnjenje', points: 'postotnih bodova u odnosu na tjedan prije',
    best: 'Najtočnije linije', worst: 'Linije koje najviše kasne', all: 'Sve linije', line: 'Linija', share: 'Na vrijeme', lateColumn: 'Kasni', delay: 'Prosjek', hours: 'Kašnjenje po satu dana',
    hoursNote: 'Prosječno kašnjenje svih linija u minutama, prema satu u kojem je izmjereno.', method: 'Kako mjerimo', empty: 'Indeks se puni. Prvi brojevi objavljuju se kad se skupi dovoljno mjerenja.'
  },
  en: {
    title: 'ZET punctuality – weekly index', heading: 'How punctual are Zagreb trams and buses?',
    onTime: 'on time', late: 'more than 3 min late', early: 'more than 1 min early', average: 'average delay', points: 'percentage points compared with the week before',
    best: 'Most punctual lines', worst: 'Lines with the most delays', all: 'All lines', line: 'Line', share: 'On time', lateColumn: 'Late', delay: 'Average', hours: 'Delay by hour of day',
    hoursNote: 'Average delay of all lines in minutes, by hour of day.', method: 'How we measure', empty: 'The index is filling up. The first figures appear once there are enough measurements.'
  }
};

function hourChart(hours, copy, number) {
  if (hours.length < 6) return '';
  const top = Math.max(1, ...hours.map(item => item.avgDelayMin));
  const width = 26, height = 130;
  const peak = hours.reduce((a, b) => b.avgDelayMin > a.avgDelayMin ? b : a);
  const bars = hours.map((item, index) => {
    const size = Math.max(0, item.avgDelayMin) / top * height, x = index * width + 3, y = 24 + height - size;
    return `<g><title>${item.hour}:00 – ${number(item.avgDelayMin)} min</title><rect x="${index * width}" y="0" width="${width}" height="${height + 44}" fill="transparent"/>
<path d="M${x} ${24 + height}V${(y + Math.min(4, size)).toFixed(1)}q0-${Math.min(4, size).toFixed(1)} 4-${Math.min(4, size).toFixed(1)}h12q4 0 4 ${Math.min(4, size).toFixed(1)}V${24 + height}z" fill="#111"/>
${item === peak ? `<text x="${x + 10}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#111">${number(item.avgDelayMin)}</text>` : ''}
${index % 3 ? '' : `<text x="${x + 10}" y="${height + 41}" text-anchor="middle" font-size="11" fill="#5d5c56">${Number(item.hour)}</text>`}</g>`;
  }).join('');
  return `<h2>${copy.hours}</h2><p class="muted">${copy.hoursNote}</p>
<div class="t"><svg class="hours" viewBox="0 0 ${hours.length * width} ${height + 46}" role="img" aria-label="${escapeHtml(hours.map(item => `${item.hour}h ${number(item.avgDelayMin)} min`).join(', '))}">
<line x1="0" x2="${hours.length * width}" y1="${24.5 + height}" y2="${24.5 + height}" stroke="#d3d0c6"/>${bars}</svg></div>`;
}

export function renderPunctualityPage(index, lang = 'hr') {
  const copy = text[lang], en = lang === 'en';
  const path = en ? '/en/punctuality' : '/tocnost';
  const locale = en ? 'en-GB' : 'hr-HR';
  const number = value => value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const alternates = [{ lang: 'hr', path: '/tocnost' }, { lang: 'en', path: '/en/punctuality' }];
  if (!index) return page({ lang, path, alternates, title: `${copy.title} | Transitly`, description: copy.heading, body: `<h1>${copy.heading}</h1><p>${copy.empty}</p>` });
  const date = day => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day));
  const period = `${date(index.from)} – ${date(index.to)}`;
  const table = lines => `<div class="t"><table><thead><tr><th>${copy.line}</th><th>${copy.share}</th><th>${copy.lateColumn}</th><th>${copy.delay}</th></tr></thead><tbody>${lines.map(item =>
    `<tr><td><a href="${en ? '/en/line/' : '/linija/'}${encodeURIComponent(item.line)}">${escapeHtml(item.line)}</a></td><td class="n">${number(item.onTimePct)} %</td><td class="n">${number(item.latePct)} %</td><td class="n">${number(item.avgDelayMin)} min</td></tr>`).join('')}</tbody></table></div>`;
  const change = index.before ? round1(index.city.onTimePct - index.before.onTimePct) : null;
  const ranked = index.lines.length >= RANKED * 2;
  const body = `<nav class="crumbs"><a href="${en ? '/en/zagreb-trams-live' : '/'}">Transitly</a> › ${en ? 'Punctuality' : 'Točnost'}</nav>
<h1>${copy.heading}</h1>
<p class="muted">${period} · ${index.city.samples.toLocaleString(locale)} ${en ? 'measurements' : 'mjerenja'} · ${index.lines.length} ${en ? 'lines' : 'linija'}</p>
<p class="hero"><strong>${number(index.city.onTimePct)} %</strong> ${copy.onTime}${change === null ? '' : ` <span class="muted">(${change > 0 ? '+' : ''}${number(change)} ${copy.points})</span>`}</p>
<ul class="facts"><li><b>${number(index.city.latePct)} %</b> ${copy.late}</li><li><b>${number(index.city.earlyPct)} %</b> ${copy.early}</li><li><b>${number(index.city.avgDelayMin)} min</b> ${copy.average}</li></ul>
${ranked ? `<h2>${copy.worst}</h2>${table([...index.lines].sort((a, b) => b.latePct - a.latePct).slice(0, RANKED))}<h2>${copy.best}</h2>${table(index.lines.slice(0, RANKED))}` : ''}
${hourChart(index.hours, copy, number)}
<h2>${copy.method}</h2>
${en ? `<p>Once a minute Transitly reads the delay of every vehicle that ZET publishes in its open real-time data (GTFS-Realtime). A vehicle is on time when it runs no more than 1 minute early and no more than 3 minutes late. Lines with fewer than ${MIN_SAMPLES} measurements are left out.</p>
<p>The figures depend on ZET's data: vehicles without a published delay are not counted, and a vehicle that is on the road longer is measured more often. This is not an official ZET statistic.</p>
<p>Free to use with attribution “Transitly.eu” (CC BY 4.0). <a href="/tocnost.csv">Download all lines (CSV)</a>. Press questions: info@transitly.eu.</p>`
    : `<p>Transitly jednom u minuti pročita kašnjenje svakog vozila koje ZET objavi u otvorenim podacima u stvarnom vremenu (GTFS-Realtime). Vozilo je na vrijeme ako ide najviše 1 minutu ranije i najviše 3 minute kasnije od voznog reda. Linije s manje od ${MIN_SAMPLES} mjerenja nisu na popisu.</p>
<p>Brojevi ovise o ZET-ovim podacima: vozila bez objavljenog kašnjenja se ne broje, a vozilo koje je dulje na cesti izmjereno je više puta. Ovo nije službena statistika ZET-a.</p>
<p>Podaci se smiju prenijeti uz navođenje izvora „Transitly.eu” (CC BY 4.0). <a href="/tocnost.csv">Preuzmi sve linije (CSV)</a>. Pitanja medija: info@transitly.eu.</p>`}
<h2>${copy.all}</h2>${table(index.lines)}
<a class="cta" href="${en ? '/?lang=en' : '/'}">${en ? 'Open the live map' : 'Otvori kartu uživo'}</a>`;
  return page({
    lang, path, alternates, body, title: `${copy.title} | Transitly`,
    description: en ? `${number(index.city.onTimePct)} % of ZET vehicles in Zagreb ran on time (${period}). Ranking of all tram and bus lines by punctuality, updated daily.`
      : `${number(index.city.onTimePct)} % ZET-ovih vozila vozilo je na vrijeme (${period}). Poredak svih tramvajskih i autobusnih linija po točnosti, osvježen svaki dan.`,
    jsonLd: { '@context': 'https://schema.org', '@type': 'Dataset', name: copy.title, description: copy.heading, temporalCoverage: `${index.from}/${index.to}`,
      license: 'https://creativecommons.org/licenses/by/4.0/', creator: { '@type': 'Organization', name: 'Transitly', url: 'https://transitly.eu' },
      distribution: { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: 'https://transitly.eu/tocnost.csv' } }
  });
}

export function punctualityCsv(index) {
  return `line,type,on_time_pct,late_pct,early_pct,avg_delay_min,samples,from,to\n${(index?.lines ?? []).map(item =>
    [item.line, item.type, item.onTimePct, item.latePct, item.earlyPct, item.avgDelayMin, item.samples, index.from, index.to].join(',')).join('\n')}\n`;
}
