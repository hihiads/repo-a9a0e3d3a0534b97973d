// Crta sličice Autotrolejevih buseva i neutralnih vozila gradova po voznom redu iz istih modela kao 3D karta: node scripts/busIcons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
const { chromium } = createRequire(import.meta.url)('playwright');

const { outputFiles: [bundle] } = await build({ bundle: true, write: false, format: 'iife', globalName: 'buses', stdin: { resolveDir: '.', loader: 'ts',
  contents: "export { drawBus } from './src/components/city3d/busModels.ts'; export * from './src/services/autotrolejBuses.ts'; export { TIMETABLE_CITIES } from './src/services/cities.ts';" } });
const browser = await chromium.launch(), page = await browser.newPage(), save = (file, url) => writeFileSync(`public/vehicle-icons/${file}.webp`, Buffer.from(url.split(',')[1], 'base64'));
for (const folder of ['autotrolej', 'city']) mkdirSync(`public/vehicle-icons/${folder}`, { recursive: true });
await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '' }));
/** Mreža se čita iz adrese, pa se stranica za svaki grad otvara iznova */
async function draw(city, wanted) {
  await page.goto(`http://localhost/${city}/`);
  await page.addScriptTag({ content: bundle.text });
  return page.evaluate(wanted => Object.keys(buses.BUS_LOOKS).filter(look => wanted ? wanted.includes(look) : !look.startsWith('city')).map(look => {
  // Crta se veće pa smanjuje, da tanke crte ostanu glatke
  const scale = 15, fine = 4, big = document.createElement('canvas'), small = document.createElement('canvas');
  small.width = Math.round(buses.busMeters(look) * scale); small.height = Math.round(buses.BUS_DRAWING.height * scale);
  big.width = small.width * fine; big.height = small.height * fine;
  buses.drawBus(big.getContext('2d'), look, scale * fine);
  const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, small.width, small.height);
    return [look, small.toDataURL('image/webp', 0.9)];
  }), wanted);
}
for (const [look, url] of await draw('rijeka')) save(`autotrolej/${look}`, url);
const cities = await page.evaluate(() => Object.entries(buses.TIMETABLE_CITIES).map(([id, { trams }]) => [id, trams]));
for (const [id, trams] of cities) for (const [look, url] of await draw(id, trams ? ['cityBus', 'cityTram'] : ['cityBus'])) save(`city/${id}${look === 'cityTram' ? '-tram' : ''}`, url);
await browser.close();
