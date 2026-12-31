import { TIMETABLE_CITIES } from './timetableCities.js';

// index.html je napisan za Zagreb; /praha/ i /rijeka/ dobivaju isti dokument sa svojim naslovom, opisom i početnim zaslonom.
const PRAGUE = {
  cs: {
    title: 'Transitly – tramvaje a autobusy PID živě v Praze',
    description: 'Transitly je bezplatná mapa pražských tramvají, autobusů a trolejbusů PID živě: polohy vozidel, odjezdy ze zastávek a zpoždění.',
    loading: 'Načítám data PID a Transitly…', locale: 'cs_CZ'
  },
  hr: {
    title: 'Transitly – PID tramvaji i autobusi uživo u Pragu',
    description: 'Transitly je besplatna karta praških PID tramvaja, autobusa i trolejbusa uživo: položaji vozila, polasci sa stanica i kašnjenja.',
    loading: 'Učitavam PID i Transitly podatke…', locale: 'hr_HR'
  },
  en: {
    title: 'Transitly – Live PID trams and buses in Prague',
    description: 'Transitly is a free live map of Prague PID trams, buses and trolleybuses: vehicle positions, departures and delays.',
    loading: 'Loading PID and Transitly data…', locale: 'en_GB'
  }
};

const RIJEKA = {
  hr: {
    title: 'Transitly – Autotrolej autobusi uživo u Rijeci',
    description: 'Transitly je besplatna karta riječkih Autotrolej autobusa uživo: položaji vozila, polasci sa stanica i kašnjenja.',
    loading: 'Učitavam Autotrolej i Transitly podatke…', locale: 'hr_HR'
  },
  en: {
    title: 'Transitly – Live Autotrolej buses in Rijeka',
    description: 'Transitly is a free live map of Rijeka Autotrolej buses: vehicle positions, departures and delays.',
    loading: 'Loading Autotrolej and Transitly data…', locale: 'en_GB'
  }
};
const CITIES = {
  praha: { texts: PRAGUE, language: 'cs', icon: 'pid-tram' },
  rijeka: { texts: RIJEKA, language: 'hr', icon: 'autotrolej/man12' },
  ...Object.fromEntries(TIMETABLE_CITIES.map(({ id, operator, trams, in: [where, name] }) => [id, { language: 'hr', icon: `city/${id}`, texts: {
    hr: {
      title: `Transitly – ${operator}: karta i vozni red u ${where}`,
      description: `Transitly je besplatna karta javnog prijevoza u ${where} (${operator}): ${trams ? 'tramvaji i autobusi' : 'autobusi'} po voznom redu, linije, stanice i polasci.`,
      loading: `Učitavam ${operator} i Transitly podatke…`, locale: 'hr_HR'
    },
    en: {
      title: `Transitly – ${operator}: map and timetable for ${name}`,
      description: `Transitly is a free public transport map of ${name} (${operator}): ${trams ? 'trams and buses' : 'buses'} by timetable, lines, stops and departures.`,
      loading: `Loading ${operator} and Transitly data…`, locale: 'en_GB'
    }
  } }]))
};

export function cityHtml(html, city, cookie = '') {
  const { texts, icon, language: usual } = CITIES[city];
  const chosen = /(?:^|;\s*)transitly-language=(hr|en|cs)(?:;|$)/.exec(cookie)?.[1];
  const language = texts[chosen] ? chosen : usual, text = texts[language];
  return html
    .replace(/<html lang="[^"]*"/, `<html lang="${language}"`)
    .replace(/<title>[^<]*<\/title>/, `<title>${text.title}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${text.title}`)
    .replace(/(<meta (?:name|property)="(?:og:)?description" content=")[^"]*/g, `$1${text.description}`)
    .replace(/(<meta property="og:locale" content=")[^"]*/, `$1${text.locale}`)
    .replace(/(<(?:link rel="canonical" href|meta property="og:url" content)=")[^"]*/g, `$1https://transitly.eu/${city}/`)
    .replace(/\s*<link rel="alternate" hreflang[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
    .replaceAll('/vehicle-icons/zet-tram.webp', `/vehicle-icons/${icon}.webp`)
    .replace(/(<span class="transit-loader__label">)[^<]*/, `$1${text.loading}`)
    .replace(/<main class="boot-seo">[\s\S]*?<\/main>/, `<main class="boot-seo"><h1>${text.title}</h1><p>${text.description}</p></main>`);
}
