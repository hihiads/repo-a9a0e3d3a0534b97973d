// Oba dizajna, svijetla i tamna: tipka „natrag”, izbornik prijevoznika, čitljivost i 3D karta.
// Stranica dolazi iz dist, a API je izmišljen, pa ne treba ni server ni mreža:
//   npm run build && node --test e2e/designs.e2e.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const ORIGIN = 'http://localhost:3001';
let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* nije instaliran: preskoči */ }
const skip = !chromium ? 'playwright nije instaliran' : !existsSync(join(DIST, 'hzpp/index.html')) && 'prvo pokreni npm run build';

const LOOKS = [['classic', 'light'], ['classic', 'dark'], ['minimal', 'light'], ['minimal', 'dark']];
const PHONE = { width: 390, height: 800 }, DESKTOP = { width: 1366, height: 768 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };

const bus = (id, line, lat, lon) => ({ id, zetId: '1', garageNumber: '799', tripId: 'T', type: 'bus', line, direction: 'Test', lat, lon, source: 'realtime', delaySeconds: 60, lastUpdate: Date.now() });
const train = {
  id: 'vlak-1', number: '6014', category: 'P', lat: 45.56, lon: 18.68, bearing: 90, moving: false, ahead: 0, speed: null, delay: 0, progress: 2, path: null, cars: [], state: 'station', leg: { from: null, to: null, left: null }, unsure: false, date: '2027-01-02',
  from: 'Osijek', to: 'Virovitica', stops: [], through: [], vehicles: [], works: [], buses: [], station: 'Osijek', departed: null, finished: null,
  seen: { delay: null, position: null, vehicles: null, missingSince: null },
};
const city = (id, name, operator, center) => ({ id, name, operator, center, zoom: 13, status: 'active' });

function api(path) {
  const rijeka = path.includes('rijeka');
  if (path === '/api/cities') return [city('zagreb', 'Zagreb', 'ZET', [45.81, 15.97]), city('rijeka', 'Rijeka', 'Autotrolej', [45.327, 14.442])];
  if (path === '/api/auth/design-access') return { unlocked: true, free: true, checkoutEnabled: false, checkoutStatus: null };
  if (path === '/api/auth/status') return { loginEnabled: true, registrationEnabled: true, authenticationActive: true };
  if (path.startsWith('/api/vehicles/')) return { status: 'live', message: '', jams: [], lastUpdate: Date.now(), vehicles: [rijeka ? bus('rijeka-1', '35', 45.327, 14.442) : bus('bus-1', '268', 45.81, 15.97)] };
  if (path.includes('/stops')) return { stops: [] };
  if (path.includes('/routes')) return { routes: [] };
  if (path.includes('/shapes')) return { shapes: [], status: 'loaded' };
  if (path === '/api/trains') return { updatedAt: Date.now(), trains: [train] };
  if (path === '/hzpp-api/stations') return [];
  return null;
}

function answer(route) {
  const url = new URL(route.request().url());
  if (url.origin !== ORIGIN) return route.abort(); // pločice i ostalo izvana
  if (/^\/(api|hzpp-api)\//.test(url.pathname)) {
    const body = api(url.pathname);
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: {} });
  }
  let file = join(DIST, url.pathname);
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, url.pathname.startsWith('/hzpp') ? 'hzpp/index.html' : 'index.html');
  return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
}

/** Tekst slabijeg kontrasta od WCAG AA prema podlozi na kojoj stoji; slike i karta se preskaču */
function faintText() {
  const color = value => { const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number); return [r, g, b, a]; };
  const light = ([r, g, b]) => [r, g, b].map(part => part / 255).map(part => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4).reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]));
  const faint = [];
  for (const element of document.querySelectorAll('body *')) {
    const text = [...element.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent.trim()).join(' ').trim();
    if (!text || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || element.closest('svg, option, .leaflet-container, [disabled], [aria-hidden=true]')) continue;
    const layers = [];
    let picture = false;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node), background = color(style.backgroundColor);
      if (style.backgroundImage !== 'none') { picture = true; break; }
      if (background[3]) layers.push(background);
      if (background[3] === 1) break;
    }
    if (picture) continue;
    const under = layers.reduceRight((below, layer) => over(layer, below), [255, 255, 255]), style = getComputedStyle(element);
    const [a, b] = [light(over(color(style.color), under)), light(under)], size = parseFloat(style.fontSize);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < (size >= 24 || size >= 18.6 && Number(style.fontWeight) >= 700 ? 3 : 4.5)) faint.push(`${text.slice(0, 40)}: ${ratio.toFixed(1)}`);
  }
  return faint;
}

describe('dizajni', { skip, concurrency: 4 }, () => {
  let browser;
  before(async () => { browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }); });
  after(() => browser?.close());

  async function visit([design, theme], path, run, { viewport = PHONE, map3d = false } = {}) {
    const context = await browser.newContext({ viewport, locale: 'hr-HR', timezoneId: 'Europe/Zagreb', serviceWorkers: 'block' });
    try {
      await context.addInitScript(([look, mode, flat]) => {
        if (location.protocol === 'about:') return; // prazna stranica nema pohranu
        localStorage.setItem('transitly-design:guest', look);
        localStorage.setItem('transitly-theme', mode);
        localStorage.setItem('transit-map-3d', flat);
      }, [design, theme, map3d ? '1' : '0']);
      await context.route('**/*', answer);
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(15_000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(ORIGIN + path);
      await page.locator('#transit-provider, #hzpp-provider, h1').first().waitFor();
      await page.waitForFunction(minimal => document.documentElement.classList.contains('ui-min') === minimal, design === 'minimal');
      await page.getByText('U redu', { exact: true }).click({ timeout: 3000 }).catch(() => {});
      await run(page);
      assert.deepEqual(errors, [], 'greške na stranici');
    } finally { await context.close(); }
  }
  const at = (page, path) => page.waitForURL(url => url.pathname === path);
  const provider = (page, value) => page.waitForFunction(expected => document.querySelector('#transit-provider')?.value === expected, value);
  const gone = locator => locator.first().waitFor({ state: 'detached' });
  /** „Natrag” mora zatvoriti prozor, a ostaviti stranicu */
  async function backCloses(page, open, panel, path) {
    await open();
    await panel.first().waitFor();
    await page.goBack();
    await gone(panel);
    await page.waitForTimeout(300); // prelazak na drugu stranicu počeo bi tek sada
    assert.equal(new URL(page.url()).pathname, path);
  }

  for (const look of LOOKS) {
    const name = look.join(' ');
    for (const [size, viewport] of [['mobitel', PHONE], ['računalo', DESKTOP]]) {
      test(`${name}, ${size}: natrag na karti Rijeke zatvara prozore i nikad ne vodi na ZET`, () => visit(look, '/', async page => {
        await page.selectOption('#transit-provider', 'rijeka');
        await at(page, '/rijeka/');
        await provider(page, 'rijeka');
        const marker = page.locator('.leaflet-marker-icon').first(), card = page.getByRole('button', { name: 'Otvori puni profil' });
        await marker.waitFor({ state: 'attached' });
        const openCard = () => marker.dispatchEvent('click');
        await backCloses(page, openCard, card, '/rijeka/');
        await backCloses(page, () => page.locator('[aria-controls=site-menu], [aria-label=Izbornik]').first().click(), page.locator('.transit-menu-row', { hasText: 'Postavke' }), '/rijeka/');
        await backCloses(page, () => page.locator('[aria-controls=vehicle-search]').first().click(), page.locator('#vehicle-search'), '/rijeka/');
        if (viewport === PHONE) await backCloses(page, () => page.getByRole('button', { name: /^Linije/ }).filter({ visible: true }).first().click(), page.locator('[aria-expanded=true]', { hasText: 'Linije' }), '/rijeka/');
        await provider(page, 'rijeka');
        await openCard();
        await card.waitFor();
        await page.getByRole('button', { name: 'Zatvori' }).last().click();
        await gone(card);
        await page.goBack();
        await page.waitForURL('about:blank'); // ono prije Transitlyja, ne karta ZET-a
      }, { viewport }));
    }

    test(`${name}: natrag na stranici vlakova zatvara prozore i ne vodi na Rijeku`, () => visit(look, '/rijeka/', async page => {
      await page.selectOption('#transit-provider', 'hzpp');
      await at(page, '/hzpp/');
      const menu = page.locator('.menu-button'), dialog = page.locator('dialog[open]'), card = page.getByText('Vlak 6014').first();
      await backCloses(page, () => menu.click(), page.locator('#hzpp-site-menu'), '/hzpp/');
      await backCloses(page, () => page.locator('[aria-controls=train-search]').click(), page.locator('#train-search'), '/hzpp/');
      await backCloses(page, async () => { await menu.click(); await page.locator('#hzpp-site-menu .transit-menu-row').first().click(); }, dialog, '/hzpp/');
      await page.getByRole('button', { name: 'Karta uživo' }).click();
      const marker = page.locator('.leaflet-marker-icon').first();
      await marker.waitFor({ state: 'attached' });
      await backCloses(page, () => marker.dispatchEvent('click'), card, '/hzpp/');
      await marker.dispatchEvent('click');
      await card.waitFor();
      await page.getByRole('button', { name: 'Zatvori' }).first().click();
      await gone(card);
      await page.goBack();
      await page.waitForURL('about:blank');
    }));

    test(`${name}: prijevoznik promijenjen uz otvoren prozor ne ostavlja staru kartu iza sebe`, () => visit(look, '/', async page => {
      await page.locator('[aria-controls=vehicle-search]').first().click();
      await page.locator('#vehicle-search').waitFor();
      await page.selectOption('#transit-provider', 'rijeka');
      await at(page, '/rijeka/');
      await provider(page, 'rijeka');
      await page.goBack();
      await page.waitForURL('about:blank');
    }));

    for (const path of ['/', '/rijeka/', '/hzpp/', '/vehicle-history', '/feedback', '/privacy']) {
      test(`${name}: ${path} je čitljiva i stane na mobitel`, () => visit(look, path, async page => {
        await page.waitForTimeout(600); // ulazne animacije
        assert.deepEqual(await page.evaluate(faintText), []);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'izlazi preko ruba');
      }));
    }

    test(`${name}: gumb za vlakove ističe se, a polja su u boji dizajna`, () => visit(look, '/hzpp/', async page => {
      await page.waitForTimeout(600); // boje gumba mijenjaju se postupno
      const [main, other, field, surface] = await page.evaluate(() => {
        const sample = document.body.appendChild(document.createElement('i'));
        sample.style.background = 'var(--surface)';
        return [...['.search-button', '.nearest-button', 'input[type=date]'].map(name => document.querySelector(name)), sample].map(element => getComputedStyle(element).backgroundColor);
      });
      assert.notEqual(main, other);
      if (look[0] === 'minimal') assert.equal(field, surface);
    }));

    test(`${name}: 3D karta zadrži svoj izgled kad padne mrak`, () => visit(look, '/rijeka/', async page => {
      const sources = page.locator('.maplibregl-ctrl-attrib');
      await sources.waitFor({ state: 'attached' });
      await page.waitForTimeout(500);
      assert.equal(await sources.evaluate(element => getComputedStyle(element).fontSize), '12px');
    }, { map3d: true }));
  }
});
