import assert from 'node:assert/strict';
import test from 'node:test';
import { renderEmail } from './email.js';

test('email HTML escapes every text and link, and is in the reader\'s language', () => {
  const html = renderEmail({
    language: 'cs', title: 'Vzácné <script>', intro: 'Model "Tatra" & <img src=x onerror=alert(1)>',
    button: { label: 'Otevřít', url: 'https://transitly.eu/?a=1&b="2"' }, note: "O'Brien"
  });
  assert.match(html, /<html lang="cs">/);
  assert.doesNotMatch(html, /<script>|<img src=x/);
  assert.match(html, /Vzácné &lt;script&gt;/);
  assert.match(html, /Model &quot;Tatra&quot; &amp; &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /href="https:\/\/transitly\.eu\/\?a=1&amp;b=&quot;2&quot;"/);
  assert.match(html, /O&#39;Brien/);
  assert.match(renderEmail({ language: 'de', title: 't', intro: 'i' }), /<html lang="hr">/, 'unknown languages fall back to Croatian');
  assert.doesNotMatch(renderEmail({ title: 't', intro: 'i' }), /<a href="[^"]*" style="display:inline-block/, 'no button without a link');
});
