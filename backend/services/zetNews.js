// ZET-ove obavijesti iz njegova RSS-a: naslov, tekst bez HTML-a, vrijeme i poveznica na zet.hr.
const MAX_ITEMS = 30;
const MAX_TEXT = 3000;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', bull: '•', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”' };

const decode = text => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (whole, decimal, hex, name) => {
  const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : null;
  if (code === null) return ENTITIES[name.toLowerCase()] ?? whole;
  return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : '';
});

/** Sadržaj prve oznake `name`, iz CDATA bloka ili s dekodiranim znakovima */
function field(xml, name) {
  const start = xml.search(new RegExp(`<${name}[\\s>]`, 'i'));
  if (start < 0) return '';
  const open = xml.indexOf('>', start), end = xml.toLowerCase().indexOf(`</${name.toLowerCase()}>`, open);
  if (open < 0 || end < 0) return '';
  const raw = xml.slice(open + 1, end).trim();
  return raw.startsWith('<![CDATA[') ? raw.slice(9, raw.lastIndexOf(']]>')) : decode(raw);
}

function plain(html) {
  const text = html.replace(/<(script|style)\b[^]*?<\/\1>/gi, '').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<br\b[^>]*>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]*>/g, '');
  return decode(text).replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function zetUrl(value) {
  if (!value.trim()) return null;
  try {
    const url = new URL(value.trim(), 'https://www.zet.hr/');
    if (!/^(www\.)?zet\.hr$/.test(url.hostname) || !/^https?:$/.test(url.protocol)) return null;
    url.protocol = 'https:';
    return url.href;
  } catch { return null; }
}

/** @param {Buffer} bytes RSS dokument; baca grešku ako to nije RSS */
export function parseZetNews(bytes) {
  const charset = /encoding=["']([\w-]+)/i.exec(bytes.subarray(0, 200).toString('latin1'))?.[1] ?? 'utf-8';
  const xml = new TextDecoder(charset).decode(bytes);
  if (!/<(rss|rdf:RDF)[\s>]/i.test(xml.slice(0, 2000))) throw new Error('nije RSS');
  return xml.split(/<item[\s>]/i).slice(1, MAX_ITEMS + 1).flatMap(item => {
    const title = plain(field(item, 'title')).slice(0, 300), at = Date.parse(field(item, 'pubDate')), text = plain(field(item, 'description')).slice(0, MAX_TEXT);
    return title ? [{ title, text: text === title ? '' : text, at: Number.isFinite(at) ? at : null, url: zetUrl(field(item, 'link') || field(item, 'guid')) }] : [];
  });
}

/** Spojeni popis svih ZET-ovih RSS-ova: najnovije prvo, ista obavijest samo jednom */
export function mergeZetNews(lists) {
  const seen = new Set();
  return lists.flat().sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .filter(({ url, title, at }) => { const key = url ?? `${title}|${at}`; return !seen.has(key) && seen.add(key); }).slice(0, MAX_ITEMS);
}
