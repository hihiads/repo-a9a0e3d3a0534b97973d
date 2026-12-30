// Crta sličice Autotrolejevih buseva iz istih modela kao 3D karta: node scripts/busIcons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
const { chromium } = createRequire(import.meta.url)('playwright');

const { outputFiles: [bundle] } = await build({ bundle: true, write: false, format: 'iife', globalName: 'buses', stdin: { resolveDir: '.', loader: 'ts',
  contents: "export { drawBus } from './src/components/city3d/busModels.ts'; export * from './src/services/autotrolejBuses.ts';" } });
const browser = await chromium.launch(), page = await browser.newPage();
await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '' }));
await page.goto('http://localhost/rijeka/');
await page.addScriptTag({ content: bundle.text });
const icons = await page.evaluate(() => Object.keys(buses.BUS_LOOKS).map(look => {
  // Crta se veće pa smanjuje, da tanke crte ostanu glatke
  const scale = 15, fine = 4, big = document.createElement('canvas'), small = document.createElement('canvas');
  small.width = Math.round(buses.busMeters(look) * scale); small.height = Math.round(buses.BUS_DRAWING.height * scale);
  big.width = small.width * fine; big.height = small.height * fine;
  buses.drawBus(big.getContext('2d'), look, scale * fine);
  const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, small.width, small.height);
  return [look, small.toDataURL('image/webp', 0.9)];
}));
await browser.close();
mkdirSync('public/vehicle-icons/autotrolej', { recursive: true });
for (const [look, url] of icons) writeFileSync(`public/vehicle-icons/autotrolej/${look}.webp`, Buffer.from(url.split(',')[1], 'base64'));
