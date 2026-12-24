// Zaslon polazaka za lokale, škole i hotele (/zaslon/:stanica) i stranica za postavljanje (/za-firme).
import { escapeHtml, page } from './seoPages.js';

const ROWS = 8;

/** Postavke iz adrese: hod (minute do stanice), linije, naslov, tema i jezik; sve neispravno se zanemaruje. */
export function screenOptions(query) {
  const text = value => typeof value === 'string' ? value : '';
  const walk = Number(text(query.hod));
  return {
    walk: Number.isInteger(walk) && walk >= 0 && walk <= 30 ? walk : 0,
    lines: text(query.linije).split(',').map(line => line.trim()).filter(line => /^[A-Za-z0-9-]{1,16}$/.test(line)).slice(0, 20),
    title: text(query.naslov).replace(/\s+/g, ' ').trim().slice(0, 60),
    light: query.tema === 'svijetla', lang: query.lang === 'en' ? 'en' : 'hr'
  };
}

/** Polasci koje gost još stiže uhvatiti ako odmah krene, po odabranim linijama. */
export function screenRows(departures, options, now) {
  return departures.filter(departure => (!options.lines.length || options.lines.includes(departure.route)) && departure.timestamp - now >= options.walk * 60_000)
    .slice(0, ROWS).map(departure => ({ ...departure, minutes: Math.max(0, Math.floor((departure.timestamp - now) / 60_000)) }));
}

export function renderScreen({ group, departures, options, now }) {
  const en = options.lang === 'en';
  const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const rows = screenRows(departures, options, now).map(departure => {
    const live = departure.source !== 'scheduled';
    const status = departure.cancelled ? (en ? 'cancelled' : 'neće doći') : live ? (en ? 'live' : 'uživo') : (en ? 'scheduled' : 'po rasporedu');
    return `<li${departure.cancelled ? ' class="off"' : ''}><b class="line">${escapeHtml(departure.route)}</b><span class="to">${escapeHtml(departure.direction)}</span>
<span class="at">${escapeHtml(departure.time)}<small${live && !departure.cancelled ? ' class="live"' : ''}>${status}</small></span><b class="min">${departure.cancelled ? '–' : departure.minutes < 1 ? (en ? 'now' : 'sada') : `${departure.minutes} min`}</b></li>`;
  }).join('');
  return `<!doctype html>
<html lang="${options.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(group.name)} – ${en ? 'departures' : 'polasci'} | Transitly</title>
<link rel="icon" href="/favicon.png" type="image/png">
<link rel="stylesheet" href="/screen.css">
<script src="/screen.js" defer></script>
</head>
<body${options.light ? ' class="light"' : ''}>
<main id="screen">
<header><div><h1>${escapeHtml(options.title || group.name)}</h1><p>${options.title ? `${en ? 'Stop' : 'Stanica'} ${escapeHtml(group.name)}` : (en ? 'Next departures' : 'Idući polasci')}${options.walk ? ` · ${en ? `${options.walk} min walk` : `${options.walk} min hoda`}` : ''}</p></div><time>${clock}</time></header>
${rows ? `<ol>${rows}</ol>` : `<p class="empty">${en ? 'No departures in the next few hours.' : 'U idućih nekoliko sati nema polazaka.'}</p>`}
</main>
<footer><span>Transitly.eu</span><span>${en ? 'Data: ZET. Independent project.' : 'Podaci: ZET. Neovisan projekt.'}</span><span id="offline" hidden>${en ? 'No connection, showing the last known times.' : 'Nema veze, prikazani su zadnji poznati polasci.'}</span></footer>
</body>
</html>`;
}

export function renderBusinessPage(groups) {
  const names = [...groups].sort((a, b) => a.name.localeCompare(b.name, 'hr'));
  const body = `<nav class="crumbs"><a href="/">Transitly</a> › Za firme</nav>
<h1>Polasci uživo na tvom ekranu</h1>
<p>Kafić, škola, hotel, ordinacija ili ured: gosti vide kad im stiže tramvaj ili bus i kad moraju krenuti. Treba ti samo TV ili tablet s internetom i preglednikom. Bez instalacije i računa, trenutačno besplatno.</p>
<form id="setup" class="setup">
<label>Stanica<select name="stanica" required><option value="">Odaberi stanicu</option>${names.map(group => `<option value="${escapeHtml(group.slug)}">${escapeHtml(group.name)}</option>`).join('')}</select></label>
<label>Minuta hoda do stanice<input name="hod" type="number" min="0" max="30" value="3" inputmode="numeric"></label>
<label>Naslov (npr. ime lokala)<input name="naslov" maxlength="60"></label>
<label>Samo ove linije (npr. 6, 11)<input name="linije" maxlength="120"></label>
<label>Izgled<select name="tema"><option value="">Tamni</option><option value="svijetla">Svijetli</option></select></label>
<label>Jezik<select name="lang"><option value="">Hrvatski</option><option value="en">Engleski</option></select></label>
</form>
<div id="result" hidden>
<h2>Pregled</h2><iframe id="preview" title="Pregled zaslona" loading="lazy"></iframe>
<a id="open" class="cta" target="_blank" rel="noopener">Otvori zaslon</a>
<h2>Poveznica za TV</h2><p>Upiši je u preglednik televizora ili tableta i uključi prikaz preko cijelog zaslona.</p><textarea id="link" readonly rows="2" aria-label="Poveznica za TV"></textarea>
<h2>Za web-stranicu</h2><p>Zalijepi ovaj kod na svoju stranicu, npr. uz „Kako doći”.</p><textarea id="embed" readonly rows="4" aria-label="Kod za web-stranicu"></textarea>
</div>
<h2>Kako radi</h2>
<ul><li>Prikazuju se samo polasci koje gost još stiže uhvatiti, prema minutama hoda koje upišeš.</li><li>Vremena se osvježavaju dvaput u minuti i uključuju kašnjenja i otkazane polaske.</li><li>Ako internet nestane, zaslon zadrži zadnje podatke i to jasno napiše.</li></ul>
<p>Trebaš više stanica, svoj logo ili pomoć oko postavljanja? Piši na info@transitly.eu.</p>
<p class="muted">Podaci su ZET-ovi, a Transitly je neovisan projekt. Vremena su informativna.</p>
<script src="/business.js" defer></script>`;
  return page({ title: 'Zaslon polazaka za kafiće, škole i hotele u Zagrebu | Transitly', path: '/za-firme', body,
    description: 'Besplatan zaslon s polascima ZET-a uživo za TV u kafiću, školi, hotelu ili uredu i widget za web-stranicu. Bez instalacije.' });
}
