import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

/** Odgovor service workera na otvaranje stranice; undefined = zahtjev je prepušten pregledniku */
function open(fetch, { mode = 'navigate', language = 'hr-HR' } = {}) {
  const listeners = {}, self = { addEventListener: (name, run) => { listeners[name] = run; }, navigator: { language } };
  vm.runInNewContext(code, { self, fetch, Response, URL });
  let answer;
  listeners.fetch({ request: { mode }, respondWith: promise => { answer = promise; } });
  return answer;
}
const status = value => async () => new Response('server', { status: value });

test('a page that works is passed on unchanged', async () => assert.equal(await (await open(status(200))).text(), 'server'));
test('our own 404 and 500 pages are passed on', async () => {
  for (const value of [404, 500, 503]) assert.equal(await (await open(status(value))).text(), 'server');
});
test('when Cloudflare cannot reach the server, our page appears', async () => {
  for (const value of [502, 504, 522, 530]) assert.match(await (await open(status(value))).text(), /Transitly se ne može otvoriti/);
});
test('without internet our page appears in the language of the browser', async () => {
  const offline = async () => { throw new TypeError('offline'); };
  assert.match(await (await open(offline)).text(), /Nema interneta/);
  assert.match(await (await open(offline, { language: 'en-GB' })).text(), /There is no internet/);
});
test('data and pictures never go through the worker', () => assert.equal(open(status(522), { mode: 'cors' }), undefined));
