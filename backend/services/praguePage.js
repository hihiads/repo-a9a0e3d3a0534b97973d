// index.html je napisan za Zagreb; /praha/ dobiva isti dokument s praškim naslovom, opisom i početnim zaslonom.
const TEXTS = {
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

export function pragueHtml(html, cookie = '') {
  const language = /(?:^|;\s*)transitly-language=(hr|en|cs)(?:;|$)/.exec(cookie)?.[1] ?? 'cs', text = TEXTS[language];
  return html
    .replace(/<html lang="[^"]*"/, `<html lang="${language}"`)
    .replace(/<title>[^<]*<\/title>/, `<title>${text.title}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${text.title}`)
    .replace(/(<meta (?:name|property)="(?:og:)?description" content=")[^"]*/g, `$1${text.description}`)
    .replace(/(<meta property="og:locale" content=")[^"]*/, `$1${text.locale}`)
    .replace(/(<(?:link rel="canonical" href|meta property="og:url" content)=")[^"]*/g, '$1https://transitly.eu/praha/')
    .replace(/\s*<link rel="alternate" hreflang[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
    .replaceAll('/vehicle-icons/zet-tram.webp', '/vehicle-icons/pid-tram.webp')
    .replace(/(<span class="transit-loader__label">)[^<]*/, `$1${text.loading}`)
    .replace(/<main class="boot-seo">[\s\S]*?<\/main>/, `<main class="boot-seo"><h1>${text.title}</h1><p>${text.description}</p></main>`);
}
