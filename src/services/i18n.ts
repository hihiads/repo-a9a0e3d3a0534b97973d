import english from './en.json';
import czech from './cs.json';
import { isPrague } from './network';

export type Language = 'hr' | 'en' | 'cs';
export const languageCookie = 'transitly-language';

const languages: Language[] = ['hr', 'en', 'cs'];
const chosen = document.cookie.split(';').map(cookie => cookie.trim())
  .find(cookie => cookie.startsWith(`${languageCookie}=`))?.slice(languageCookie.length + 1) as Language | undefined;
// ?lang=en (npr. s engleskih stranica za pretraživače) ima prednost i pamti se
const fromUrl = (/[?&]lang=(hr|en|cs)(?:&|$)/.exec(window.location.search ?? '')?.[1] ?? null) as Language | null;
// Odabrani jezik; bez odabira češki na /praha/ i hrvatski drugdje
export const language: Language = fromUrl && languages.includes(fromUrl) ? fromUrl : chosen && languages.includes(chosen) ? chosen : isPrague ? 'cs' : 'hr';
if (fromUrl && languages.includes(fromUrl) && fromUrl !== chosen) rememberLanguage(fromUrl);
// Prvi posjet Pragu pamti češki, pa i stranice izvan /praha/ (potvrda emaila, nova lozinka) ostaju na češkom
if (isPrague && !chosen) rememberLanguage('cs');

function rememberLanguage(next: Language) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${languageCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
export const locale = ({ hr: 'hr-HR', en: 'en-GB', cs: 'cs-CZ' } as const)[language];

export function selectLanguage(next: Language) {
  rememberLanguage(next);
  window.location.reload();
}

const own = (table: Record<string, string>, source: string) =>
  Object.prototype.hasOwnProperty.call(table, source) ? table[source] : undefined;

// Izvorni tekst je hrvatski; češki bez prijevoda pada na engleski, ne na hrvatski
export function t(source: string, ...values: (string | number)[]): string {
  const text = language === 'hr' ? source
    : (language === 'cs' ? own(czech, source) : undefined) ?? own(english, source) ?? source;
  return values.length ? text.replace(/\{(\d+)\}/g, (placeholder, index) => String(values[Number(index)] ?? placeholder)) : text;
}

export function localizeDocument() {
  document.documentElement.lang = language;
  document.title = t(document.title);
  const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (description) description.content = t(description.content);
}

const relativeTime = new Intl.RelativeTimeFormat(locale, { style: 'short' });

export function relativeUpdateTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return relativeTime.format(-seconds, 'second');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  return relativeTime.format(-Math.floor(minutes / 60), 'hour');
}
