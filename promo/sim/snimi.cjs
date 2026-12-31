// node snimi.cjs <zet|zet-kartica|rijeka|rijeka-kartica|hzpp|hzpp-3d> [stills]
// Snima pravu stranicu transitly.eu s izmišljenim položajima vozila. Podaci se podmeću samo u ovom pregledniku;
// natpis "Simulirani prikaz" je na svakom kadru. Izlaz: out/<ime>.mp4 (1080x2340, 30 fps).
// Za hzpp treba vlakovi.json (nije u repozitoriju): [{path: [[lat, lon], …] iz /api/trains/paths/<id>, train: {stops: [{name}]}}] za dvije pruge.
const { chromium } = require('playwright'), fs = require('fs'), { spawnSync } = require('child_process');
const [, , name, stills] = process.argv, OUT = `${__dirname}/out`, DIR = `${OUT}/${name}`, wait = ms => new Promise(r => setTimeout(r, ms));
const START = Date.parse('2026-12-31T11:00:00Z'), city = name.startsWith('rijeka') ? 'rijeka' : 'zagreb', rail = name.startsWith('hzpp');
const three = name !== 'hzpp', bare = name === 'zet' || name === 'rijeka';
const VIEW = bare ? { width: 200, height: 434 } : { width: 430, height: 932 }, DENSE = 1080 / VIEW.width; // uži prozor = vozilo veće na slici
const LOAD = 200, SETTLE = bare ? 130 : 110, FILM = { hzpp: 225, 'hzpp-3d': 210 }[name] ?? 210; // koraci od 100 ms, pa kadrovi
const get = async path => { const file = `${__dirname}/.cache/${path.replace(/\W/g, '_')}.json`; if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file));
  const response = await fetch(`https://transitly.eu/${path}`); if (!response.ok) throw Error(`${path} ${response.status}`); const data = await response.json(); fs.mkdirSync(`${__dirname}/.cache`, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); return data; };

// Put po trasi u metrima
const K = 110540, KX = 77600;
function measure(points) { const arcs = [0]; for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot((points[i][0] - points[i - 1][0]) * K, (points[i][1] - points[i - 1][1]) * KX)); return { points, arcs, end: arcs.at(-1) }; }
function at({ points, arcs, end }, arc) { const a = Math.max(0, Math.min(end - 0.1, arc)); let i = 1; while (arcs[i] < a) i++; const f = (a - arcs[i - 1]) / (arcs[i] - arcs[i - 1] || 1), [p, q] = [points[i - 1], points[i]];
  return { lat: p[0] + (q[0] - p[0]) * f, lon: p[1] + (q[1] - p[1]) * f, bearing: (Math.atan2((q[1] - p[1]) * KX, (q[0] - p[0]) * K) * 180 / Math.PI + 360) % 360 }; }
function nearest(path, lat, lon) { let best = { off: 1e9, arc: 0 }; for (let i = 1; i < path.points.length; i++) { const [p, q] = [path.points[i - 1], path.points[i]], bx = (q[1] - p[1]) * KX, by = (q[0] - p[0]) * K, x = (lon - p[1]) * KX, y = (lat - p[0]) * K, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, (x * bx + y * by) / L)) : 0, off = Math.hypot(x - bx * t, y - by * t); if (off < best.off) best = { off, arc: path.arcs[i - 1] + t * Math.sqrt(L) }; } return best; }

async function fleet() {
  const { shapes } = await get(`api/shapes/${city}`), raw = await get(`api/stops/${city}`), stops = raw.stops ?? raw, zet = city === 'zagreb';
  const byId = new Map(shapes.map(shape => [shape.id, { ...shape, path: measure(shape.coordinates) }]));
  const heroShape = byId.get(zet ? '6_2' : 'shp_3_263'), middle = nearest(heroShape.path, ...(zet ? [45.8131, 15.9772] : [45.3262, 14.44])).arc;
  const speed = zet ? 7.5 : 8.5, mid = START + LOAD * 100 + SETTLE * 33.3 + FILM * 16.7;
  const hero = zet ? { id: 'SIM_102256', zetId: '102256', type: 'tram', line: '6', direction: 'Črnomerec', routeId: '6' } : { id: 'SIM_704', zetId: '704', garageNumber: '704', type: 'bus', line: '2', direction: 'Trsat', routeId: '2', depot: 'Školjić' };
  const list = [{ ...hero, shape: heroShape, from: middle, speed }];
  // Ostala vozila: na svakoj trasi redom, dovoljno daleko jedno od drugoga
  const lines = zet ? ['1', '6', '11', '12', '13', '14', '17'] : ['1', '2', '2A', '4', '5', '6', '7', '7A', '8'], ids = zet ? [102201, 102223, 102248, 102263, 102280, 102310, 102424, 102430, 22105, 22131, 101008, 10334, 102236, 102271, 102291, 102412, 102219, 102305, 102244, 102217, 102229, 102233, 102259, 102267] : [701, 702, 703, 705, 706, 660, 661, 662, 732, 733, 768, 769, 770, 118, 119, 120, 121];
  const place = v => at(v.shape.path, v.from), taken = [place(list[0])];
  const main = lines.map(line => [...byId.values()].filter(s => s.routeId === line && !s.depot).sort((a, b) => b.path.end - a.path.end).slice(0, zet ? 2 : 3)).flat();
  for (let arc = 250; arc < 14000 && ids.length; arc += zet ? 700 : 1100) for (const shape of main) {
    if (!ids.length || arc > shape.path.end - 300) continue;
    const spot = at(shape.path, arc); if (Math.hypot((spot.lat - taken[0].lat) * K, (spot.lon - taken[0].lon) * KX) > (zet ? 2600 : 3000) || taken.some(o => Math.hypot((o.lat - spot.lat) * K, (o.lon - spot.lon) * KX) < 140)) continue;
    const id = String(ids.shift()); taken.push(spot);
    list.push({ id: `SIM_${id}`, zetId: id, ...(!zet && { garageNumber: id, depot: 'Školjić' }), type: zet ? 'tram' : 'bus', line: shape.routeId, direction: '', routeId: shape.routeId, shape, from: arc, speed: zet ? 7.5 : 8.5 });
  }
  const arcOf = (v, now) => v.from + v.speed * (now - mid) / 1000;
  const send = (v, now) => { const { shape, from, speed, ...rest } = v, spot = at(shape.path, arcOf(v, now)); return { ...rest, lat: spot.lat, lon: spot.lon, bearing: null, lastUpdate: now - 9000, tripId: v.id === list[0].id ? 'SIM_VOZNJA' : null, shapeId: shape.id, source: 'realtime', delaySeconds: v.id === list[0].id ? 60 : 0, estimated: true, ahead: speed * 10 }; };
  // Stanice glavnog vozila: najbliža svakog naziva, s desne strane trase
  const found = new Map(); for (const stop of stops) { const { off, arc } = nearest(heroShape.path, stop.lat, stop.lon); if (off < 18 && (!found.has(stop.name) || off < found.get(stop.name).off)) found.set(stop.name, { ...stop, off, arc }); }
  const calls = [...found.values()].sort((a, b) => a.arc - b.arc).map((stop, i) => ({ ...stop, sequence: i + 1 }));
  hero.direction = zet ? 'Črnomerec' : calls.at(-1)?.name ?? ''; list[0].direction = hero.direction;
  return { hero: list[0], center: place(list[0]),
    vehicles: now => ({ status: 'live', message: '', vehicles: list.map(v => send(v, now)), staleVehiclesDropped: 0, lastUpdate: now - 9000, source: 'gtfs-realtime' }),
    detail: now => ({ ...send(list[0], now), progressSource: 'estimated', stops: calls.map(stop => { const left = stop.arc - arcOf(list[0], now); return { id: stop.id, name: stop.name, sequence: stop.sequence, status: left < 0 ? 'passed' : 'upcoming', eta: left < 0 ? null : now + left / 5.5 * 1000, etaSource: 'live' }; }) }),
    trip: { stops: calls.map(({ off, arc, ...stop }) => stop) } };
}

async function trains() {
  const live = JSON.parse(fs.readFileSync(`${__dirname}/vlakovi.json`)), stations = await get('hzpp/stations.json').catch(() => []), mid = START + LOAD * 100 + SETTLE * 33.3 + FILM * 16.7;
  const routes = live.map(({ path, train }) => { const track = measure(path); return { path: track, train }; });
  const looks = [['6112/2624/m'], ['7123/713/m'], ['1142/717/l', '1070/7134/w', '2770/2402/w', '2070/696/w'], ['7122/2628/m'], ['1141/716/l', '2070/696/w', '2070/696/w'], ['6111/7328/m']];
  const plan = [[1, 22000, 0, '747', 2], [1, 3500, 0, '8011', 0], [1, 61000, 0, '2113', 5], [1, 104000, 3, '781', 2], [1, 148000, 0, '2041', 0], [1, 201000, 12, '541', 4], [0, -9000, 0, '8024', 0], [0, -31000, 2, '784', 1], [0, -62000, 0, '3012', 3], [0, -98000, 7, '782', 1], [0, -150000, 0, '5104', 3]];
  const coordinates = new Map((stations.stations ?? stations).filter?.(s => s.lat)?.map(s => [s.name.toLocaleLowerCase('hr'), s]) ?? []);
  const list = plan.map(([route, where, delay, number, look], i) => { const { path, train } = routes[route]; return { path, train, from: where < 0 ? path.end + where : where, delay, number, cars: looks[look], id: `run_SIM${i}`, speed: 24, key: `path_SIM${route}` }; });
  const build = (v, now) => { const arc = v.from + v.speed * (now - mid) / 1000, spot = at(v.path, arc), names = v.train.stops;
    const calls = names.map((stop, i) => { const s = coordinates.get(stop.name.toLocaleLowerCase('hr')), where = s ? nearest(v.path, s.lat, s.lon).arc : v.path.end * i / (names.length - 1), at = Math.round((now + (where - arc) / 24 * 1000) / 60000) * 60000, passed = where < arc; return { name: stop.name, at, passed, bus: false, arrival: at, departure: at + 60000, plannedArrival: at - v.delay * 60000, plannedDeparture: at + 60000 - v.delay * 60000, where }; });
    const next = calls.findIndex(c => !c.passed);
    return { id: v.id, number: v.number, category: v.number.length === 3 ? 'B' : 'P', from: names[0].name, to: names.at(-1).name, lat: spot.lat, lon: spot.lon, bearing: spot.bearing, moving: true, ahead: v.speed * 30, path: v.key, cars: v.cars, delay: v.delay, stops: calls.map(({ where, ...c }) => c), state: 'moving', speed: 86, leg: { from: calls[Math.max(0, next - 1)].name, to: calls[next].name, left: Math.round(calls[next].where - arc) }, progress: Math.round(arc / v.path.end * 100), unsure: false, date: '2026-12-31', through: [], station: null, departed: null, finished: null, seen: { delay: now - 20000, position: now, vehicles: now - 3600000, missingSince: null }, vehicles: [], works: [], buses: [] }; };
  return { hero: list[0], feed: now => ({ updatedAt: now, trains: list.map(v => build(v, now)) }), track: key => list.find(v => v.key === key).path.points };
}

(async () => {
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
  const sim = rail ? await trains() : await fleet(); let now = START;
  const b = await chromium.launch({ args: ['--lang=hr-HR', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: VIEW, deviceScaleFactor: DENSE, locale: 'hr-HR', timezoneId: 'Europe/Zagreb', colorScheme: 'light', serviceWorkers: 'block' }), p = await c.newPage();
  p.on('pageerror', e => console.log('GREŠKA', e.message.slice(0, 200)));
  await p.addInitScript(three => { for (const [k, v] of Object.entries({ 'transitly-cookie-notice-v1': 'seen', 'transitly-theme': 'light', 'transit-xmas': '0', 'transit-map-3d': three ? '1' : '0' })) localStorage.setItem(k, v); for (const k of ['hardwareConcurrency', 'deviceMemory']) Object.defineProperty(navigator, k, { get: () => 8 }); }, three && !rail);
  // Karta inače crta najviše u dvostrukoj gustoći; za snimku treba punu. Mijenja se samo oštrina
  await p.route(/\/assets\/.*\.js/, async r => { const a = await r.fetch(), text = await a.text(); await r.fulfill({ response: a, body: text.replace(/(Math\.min\(window\.devicePixelRatio\s*\|\|\s*1,\s*\w+\s*\?\s*1\.5\s*:\s*)2\)/g, (_, start) => { console.log('oštrina'); return `${start}6)`; }) }); });
  await p.route('**/api/**', r => { const u = new URL(r.request().url()), q = decodeURIComponent(u.pathname);
    if (r.request().method() !== 'GET') return r.abort(); // posjet se ne broji
    if (rail) { if (q === '/api/trains') return r.fulfill({ json: sim.feed(now) }); if (q.startsWith('/api/trains/paths/')) return r.fulfill({ json: sim.track(q.split('/').pop()) }); if (q.startsWith('/api/trains/')) return r.fulfill({ status: 404, json: {} }); return r.fallback(); }
    if (/\/api\/vehicles\/\w+$/.test(q)) return r.fulfill({ json: sim.vehicles(now) });
    if (q.includes('SIM_VOZNJA')) return r.fulfill({ json: sim.trip });
    if (q.endsWith('/registration')) return r.fallback({ url: r.request().url().replace('SIM_', 'X_') });
    if (q.startsWith('/api/vehicle/')) return r.fulfill({ json: sim.detail(now) });
    if (/line-status|announcement|plus\/line|rare-vehicles/.test(q)) return r.fulfill({ status: 404, json: {} });
    return r.fallback(); });
  const cdp = await c.newCDPSession(p); await p.clock.install({ time: new Date(START) });
  const step = async ms => { await p.clock.fastForward(ms); now += ms; await p.evaluate(d => { const S = window.__an ??= new WeakSet(); for (const a of document.getAnimations()) { if (!S.has(a)) { S.add(a); a.pause(); a.currentTime = 0; } const e = a.effect?.getComputedTiming().endTime ?? 0, t = (+a.currentTime || 0) + d; if (!isFinite(e)) a.currentTime = t; else if (t >= e) a.finish(); else a.currentTime = t; } }, ms); };
  const shoot = async (file, scale) => { const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 93, clip: { x: 0, y: 0, ...VIEW, scale } }); fs.writeFileSync(file, Buffer.from(data, 'base64')); };
  const url = rail ? '/hzpp/#karta' : `${city === 'rijeka' ? '/rijeka/' : '/'}?vozilo=${sim.hero.zetId}`;
  await p.goto(`https://transitly.eu${url}`, { waitUntil: 'domcontentloaded' });
  const sources = rail ? 'Podaci o pruzi: hzpp.top' : city === 'rijeka' ? 'Trase: Autotrolej, Transitous (CC BY 4.0)' : 'Trase: ZET';
  const label = { bare: 'top:56px;left:20px;zoom:.5', card: rail ? 'top:168px;left:12px' : 'top:252px;left:12px' }[bare ? 'bare' : 'card'];
  await p.evaluate(([css, text, sources]) => { const el = document.createElement('div'); el.id = 'sim-label'; el.style.cssText = `position:fixed;z-index:99999;${css};font:700 15px Inter,sans-serif;color:#fff;background:#102638e6;padding:7px 11px;border-radius:10px;line-height:1.35`; el.innerHTML = `${text}<br><span style="font-size:8.5px;font-weight:500">${sources}<br>Karta: OpenFreeMap © OpenMapTiles © OpenStreetMap${''}</span>`; document.body.append(el); }, [label, 'Simulirani prikaz', sources + (three && !rail ? '<br>Zgrade: Overture Maps, Microsoft (ODbL), Meta/WRI CHMv2' : '')]);
  const press = text => p.evaluate(n => { const x = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === n); x?.click(); return Boolean(x); }, text);
  const began = Date.now(), took = what => console.log(what, Math.round((Date.now() - began) / 1000), 's');
  for (let i = 0; i < LOAD; i++) { if (i % 40 === 0) took(i); await step(100); await wait(three ? 90 : 60);
    if (rail && three && i === 80) await p.locator('.train-marker').first().evaluate(() => document.querySelectorAll('.train-marker').forEach(m => { if (m.title.includes('Vlak B 747')) m.click(); }));
    if (rail && three && i === 100) await p.getByRole('button', { name: '3D karta' }).dispatchEvent('click');
  }
  if (bare) await p.evaluate(() => { const s = new CSSStyleSheet(); s.replaceSync('body *{visibility:hidden!important}.maplibregl-canvas,#sim-label,#sim-label *{visibility:visible!important}[aria-label="3D karta javnog prijevoza"]{position:fixed!important;inset:0!important;height:100vh!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; });
  if (three) console.log('vožnja', await press('Vozi se s njim'));
  if (stills === 'dbg') { await shoot(`${DIR}/dbg.jpg`, 1); }
  for (let i = 0; i < SETTLE; i++) { await step(i % 3 === 2 ? 34 : 33); await wait(25); }
  took('spremno');
  const every = stills ? 70 : 1, t0 = Date.now(); let f = 0;
  for (let i = 0; i < FILM; i++) {
    if (name === 'hzpp' && (i === 45 || i === 51)) { const m = p.locator('.train-marker', { hasText: sim.hero.number }).first(), box = await m.boundingBox();
      if (i === 45) await p.evaluate(({ x, y }) => { const d = document.createElement('div'); d.id = 'sim-dot'; d.style.cssText = `position:fixed;z-index:99998;left:${x - 22}px;top:${y - 22}px;width:44px;height:44px;border-radius:50%;background:#0b4fae55;border:2px solid #0b4fae`; document.body.append(d); }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
      else { await m.dispatchEvent('click'); await p.evaluate(() => document.getElementById('sim-dot').remove()); await wait(500); } }
    await step(i % 3 === 2 ? 34 : 33);
    if (i % every === 0) await shoot(`${DIR}/${String(++f).padStart(4, '0')}.jpg`, stills ? 1 / 1.5 : 1); else await wait(15);
  }
  console.log(name, 'kadrova', f, 's po kadru', ((Date.now() - t0) / 1000 / f).toFixed(2)); await b.close();
  if (!stills) { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${DIR}/%04d.jpg`, '-vf', 'scale=1080:-2', '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${OUT}/${name}.mp4`]); console.log(String(r.stderr) || 'mp4 gotov'); }
})().catch(e => { console.log('PREKID', e.message.slice(0, 400)); process.exit(1); });
