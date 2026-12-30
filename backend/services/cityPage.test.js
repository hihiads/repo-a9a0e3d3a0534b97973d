import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cityHtml } from './cityPage.js';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('the Prague page says nothing about ZET or Zagreb in any language', () => {
  for (const [cookie, language] of [['', 'cs'], ['a=1; transitly-language=hr', 'hr'], ['transitly-language=en', 'en'], ['transitly-language=xx', 'cs']]) {
    const page = cityHtml(html, 'praha', cookie);
    assert.doesNotMatch(page, /ZET|Zagreb|zagreb|zet-/);
    assert.match(page, new RegExp(`<html lang="${language}"`));
    assert.match(page, /<title>Transitly – [^<]*PID/);
    assert.match(page, /rel="canonical" href="https:\/\/transitly\.eu\/praha\/"/);
    assert.match(page, /<script type="module"/);
    assert.match(page, /<script src="\/early\.js"/);
  }
});

test('the Rijeka page is Croatian unless English is chosen and says nothing about ZET or Zagreb', () => {
  for (const [cookie, language] of [['', 'hr'], ['transitly-language=en', 'en'], ['transitly-language=cs', 'hr']]) {
    const page = cityHtml(html, 'rijeka', cookie);
    assert.doesNotMatch(page, /ZET|Zagreb|zagreb|zet-/);
    assert.match(page, new RegExp(`<html lang="${language}"`));
    assert.match(page, /<title>Transitly – [^<]*Autotrolej/);
    assert.match(page, /rel="canonical" href="https:\/\/transitly\.eu\/rijeka\/"/);
    assert.match(page, /autotrolej\/man12\.webp/);
  }
});
