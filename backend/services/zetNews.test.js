import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeZetNews, parseZetNews } from './zetNews.js';

const rss = items => Buffer.from(`<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>ZET</title>${items}</channel></rss>`);

test('čita naslov, vrijeme i poveznicu, a HTML pretvara u običan tekst', () => {
  const [a, b] = parseZetNews(rss(`
    <item><title>Radovi &amp; obilazak</title><link>http://www.zet.hr/default.aspx?id=1&amp;x=2</link><pubDate>Tue, 29 Dec 2026 09:00:00 GMT</pubDate>
      <description><![CDATA[<p>Linija&nbsp;6 <b>ne vozi</b>.</p><ul><li>Črnomerec</li></ul><script>alert(1)</script>]]></description></item>
    <item><title><![CDATA[Druga]]></title><link>javascript:alert(1)</link><description>&lt;br&gt;Tekst &lt;img src=x onerror=alert(1)&gt;</description></item>`));
  assert.deepEqual(a, { title: 'Radovi & obilazak', text: 'Linija 6 ne vozi.\n\n• Črnomerec', at: Date.UTC(2026, 11, 29, 9), url: 'https://www.zet.hr/default.aspx?id=1&x=2' });
  assert.deepEqual(b, { title: 'Druga', text: 'Tekst', at: null, url: null });
});

test('razumije stariji zapis hrvatskih slova i odbija ono što nije RSS', () => {
  const head = Buffer.from('<?xml version="1.0" encoding="windows-1250"?><rss><channel><item><title>');
  assert.equal(parseZetNews(Buffer.concat([head, Buffer.from([0xE8, 0x9A]), Buffer.from('</title></item></channel></rss>')]))[0].title, 'čš');
  assert.throws(() => parseZetNews(Buffer.from('<html><body>Greška</body></html>')));
});

test('spaja popise bez duplikata, najnovije prvo', () => {
  const item = (url, at) => ({ title: 't', text: '', at, url });
  assert.deepEqual(mergeZetNews([[item('a', 1), item('b', 3)], [item('b', 3), item('c', 2)]]).map(({ url }) => url), ['b', 'c', 'a']);
});
