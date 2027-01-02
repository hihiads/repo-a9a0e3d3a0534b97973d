import { stripeDesignWebhook } from './services/designPayments.js';
import { hasStrongAdminPassword, isDev } from './config/env.js';
import express from 'express';
import mongoose from 'mongoose';
import sharp from 'sharp';
// libvips inače drži do 50 MB međurezultata nakon obrade slika; poslužitelj ima samo 512 MB
sharp.cache(false);
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { createReadStream, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { archiveName, fetchFeed, extractFeed } from './services/gtfsArchive.js';
import { readFeedBackup, saveFeedBackup } from './services/feedBackup.js';
import { estimateNextStop, vehicleHasPassedStop } from './services/vehiclePosition.js';
import { parse } from 'csv-parse/sync';
import { parse as parseStream } from 'csv-parse';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import { publicVehiclePhotos } from './routes/vehiclePhotos.js';
import { zetVehicleId, zetVehicleType } from './services/zetFleet.js';
import { cachedServedStopIds, withinHorizon } from './services/servedStops.js';
import { routeDirections } from './services/routeStops.js';
import { sendStaticJson } from './services/staticJson.js';
import { simplifyShape } from './services/simplifyShape.js';
import { staticOptions } from './services/staticAssets.js';
import { buildHzppQuery, createHzppCache, hzppReply, maxHzppResponseBytes } from './services/hzppProxy.js';
import { cancelledTripIds, parseServiceAlerts } from './services/serviceAlerts.js';
import { plausibleDelay, tripDelaySeconds } from './services/tripDelay.js';
import { resolveServiceDay, tripStopEtas } from './services/tripEta.js';
import { MAX_WATCHES_PER_DEVICE, checkArrivalWatches, watchExpiry, validEndpoint, validWatchRequest, vapidPublicKey, watchCollection } from './services/arrivalAlerts.js';
import { getBusFleetEntry, setBusFleetStore } from './services/busRegistrations.js';
import { migrateStoredTramIds } from './services/zetTramIds.js';
import { readVehicleNotices, recordVehicleReport, validateVehicleReport } from './services/vehicleReports.js';
import User from './models/User.js';
import { auditDashboard, cleanText, dashboardCollection, feedbackCollection, listBulletins, listRareVehicles, markRareVehicles, readDashboardSettings, saveDashboardSettings } from './services/dashboard.js';
import { createSiteClosedGate } from './middleware/siteClosed.js';
import { cityHtml } from './services/cityPage.js';
import { createProgressCheck, fromRijeka, rijekaEntities, tripIsCurrent } from './services/rijeka.js';
import { rijekaBus } from './services/rijekaFleet.js';
import { readDelays } from './services/delayFeed.js';
import { createTimetables, TIMETABLE_CITIES, TRIAL_CITIES, TRIAL_HOST } from './services/timetableCities.js';
import { createPlannedPositions } from './services/plannedPositions.js';
import { createTravelTimes } from './services/travelTimes.js';
import { drawShapes } from './services/routeShapes.js';
import { createZetPush, scheduleUrl } from './services/zetPush.js';
import { startOutageWatch } from './services/outageWatch.js';
import { sendOpsAlert } from './services/email.js';
import { alertRareVehicleFollowers } from './services/rareVehicleAlerts.js';
import { createVehicleHistory, historyDates, readVehicleHistory, recordVehicleHistory } from './services/vehicleHistory.js';
import { createPlusRecorder, validDay, validZetId } from './services/plusData.js';
import { createOffRouteTracker } from './services/offRoute.js';
import { createShield } from './middleware/shield.js';
import { createDelayCertificates, parseCode, recentDays, renderCertificate, validTripId } from './services/delayCertificates.js';
import { createTramJams } from './services/tramJams.js';
import { hideJam, visibleJams } from './services/jamPlaces.js';
import { nightRouteIds } from './services/nightLines.js';
import { bikeStations } from './services/bikeShare.js';
import { createTrainDetails } from './services/trainDetails.js';
import { createTrainFeed, createTrainPaths } from './services/trains.js';
import { runSchedule, scheduledTripsNow, tripBounds } from './services/runSchedule.js';
import { buildSeoIndex, byLine, renderEnglishLanding, renderLineIndex, renderLinePage, renderSitemap, renderStopIndex, renderStopPage, routeType, slugify } from './services/seoPages.js';
import { plusFree } from './services/designPayments.js';
import { readAnnouncement } from './services/siteAnnouncement.js';
import { startAnnouncementWorker } from './services/announcements.js';
import { apiLimiter, asyncRoute, heavyLimiter, pageLimiter, planLimiter, redirectToHttps, shapesLimiter, slowLimiter, vehiclesLimiter } from './middleware/security.js';
import { redirectAdminHome, requireAdminAccess } from './middleware/adminAccess.js';
import { attachUser, requireAuth } from './middleware/auth.js';
import { activateAuthentication, getAuthenticationSessionMiddleware } from './services/authRuntime.js';
import { getRuntimeSettings, isAuthenticationEnabled, loadRuntimeSettings, missingAuthenticationEnvironment } from './config/runtimeSettings.js';
import { getAllowedOrigins, isNativeAppOrigin, requireTrustedOrigin } from './config/origins.js';
import { createTrustProxy, visitorFromTunnel } from './config/trustProxy.js';
import { createPlanner, validPlanRequest } from './services/planService.js';
import { normalizeName, searchPlaces } from './services/places.js';
import { renderBusinessPage, renderScreen, screenOptions } from './services/screenPage.js';
import { punctualityCsv, punctualityIndex, renderPunctualityPage } from './services/punctualityPage.js';
import { checkLeaveAlerts, leaveAlertCollection, MAX_ALERTS_PER_DEVICE, newLeaveAlert, validLeaveAlert } from './services/leaveAlerts.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const publicUrl = process.env.RENDER_EXTERNAL_URL || (!isDev ? 'https://transit-atlas.onrender.com' : `http://localhost:${PORT}`);

if (isDev && (process.env.RENDER || process.env.RENDER_EXTERNAL_URL)) {
  throw new Error('NODE_ENV=development nije dopušten na produkcijskom hostingu');
}
await loadRuntimeSettings();
if (!hasStrongAdminPassword()) {
  throw new Error('ADMIN_PANEL_PASSWORD mora biti jedinstvena nasumična lozinka od 24 do 256 znakova');
}
// Trams stored under a bare garage number (482) move to their ZET ID (10482); see services/zetTramIds.js.
if (process.env.MONGODB_URI) migrateStoredTramIds().catch(error => console.error('[Tram IDs] Migration failed:', error.name, error.message));
if (isAuthenticationEnabled()) {
  const missing = missingAuthenticationEnvironment();
  if (missing.length) throw new Error(`Autentifikacija je uključena, ali nedostaju postavke: ${missing.join(', ')}`);
  await activateAuthentication();
}

// Render terminates TLS in front of the app and forwards the client's IP.
if (!isDev) {
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  if (!Number.isSafeInteger(proxyHops) || proxyHops < 0) throw new Error('Invalid TRUST_PROXY_HOPS');
  // Render je izravno ispred aplikacije, a ispred njega Cloudflare (njegove adrese se preskaču; TRUST_CLOUDFLARE=false to isključuje)
  app.set('trust proxy', createTrustProxy(proxyHops, { cloudflare: process.env.TRUST_CLOUDFLARE !== 'false' }));
}

// Izvan Rendera promet dolazi samo kroz Cloudflare Tunnel na istom računalu
const listenHost = process.env.LISTEN_HOST || (isDev || process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
if (listenHost === '127.0.0.1') app.use(visitorFromTunnel);
// Vlastita obrana ako Cloudflare navalu propusti
const shield = createShield({ notify: text => sendOpsAlert('Transitly: obrana od navale', text) });
app.use(shield.guard);
app.use(['/api/plan', '/api/places', '/api/vehicle-history', '/api/plus', '/hzpp-api', '/stanice', '/linije', '/stanica', '/linija', '/tocnost', '/tocnost.csv', '/sitemap-zet.xml', '/en'], shield.spare);

const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", "'sha256-HGd77+R4X9wA1al+gI4oP7Q6i0LwiO+DgUCFkEmQxcM='", 'challenges.cloudflare.com', 'accounts.google.com'],
  styleSrc: ["'self'", 'https://accounts.google.com/gsi/style'],
  styleSrcAttr: ["'unsafe-inline'"],
  // Jedini vanjski izvor slika su rezervne pločice karte (uređaji bez WebGL-a); bilo koji drugi HTTPS izvor ne treba
  imgSrc: ["'self'", 'data:', 'blob:', 'https://tiles.stadiamaps.com'],
  // Podloga karte (OpenFreeMap); Stadia je rezerva
  connectSrc: ["'self'", 'https://tiles.openfreemap.org', 'https://tiles.stadiamaps.com', 'accounts.google.com', 'challenges.cloudflare.com'],
  frameSrc: ["'self'", 'challenges.cloudflare.com', 'accounts.google.com'],
  fontSrc: ["'self'", 'data:'],
};

app.use(helmet({
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  contentSecurityPolicy: { directives: cspDirectives },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(self), payment=(), geolocation=(self)');
  next();
});

const allowedOrigins = getAllowedOrigins();
if (!isDev) app.use(redirectToHttps(host => allowedOrigins.has(`https://${host}`) || (host && host === process.env.ADMIN_HOST?.trim().toLowerCase())));
app.use(['/api', '/hzpp-api'], (req, res, next) => {
  res.vary('Origin');
  next();
}, cors((req, callback) => {
  const origin = req.get('origin');
  const isApi = req.baseUrl.toLowerCase() === '/api';
  // Android/iOS aplikacija zove API s nativnog ishodišta i bez APP_ORIGIN mora moći čitati podatke
  const allow = (allowedOrigins.has(origin) || isNativeAppOrigin(origin)) && !(isApi && /^\/admin(?:\/|$)/i.test(req.path));
  callback(null, { origin: allow ? origin : false, credentials: allow && isApi && /^\/auth(?:\/|$)/i.test(req.path) });
}));

app.post('/api/payments/stripe', express.raw({ type: 'application/json', limit: '256kb' }), stripeDesignWebhook);
const zetPush = createZetPush({ key: process.env.ZET_PUSH_KEY, onSchedule: () => void loadGtfsData() });
app.use('/api/zet-feed', zetPush.router);
app.use('/api/admin', adminRoutes);
// Zatvorena stranica (admin: Održavanje i status) — ispod admin rute, pa admin API ostaje dostupan
app.use(createSiteClosedGate({ readSettings: readDashboardSettings, adminHost: process.env.ADMIN_HOST ?? '' }));

// Pločice 3D zgrada (scripts/city3d): već su gzipane; ruba grada bez zgrada nema među datotekama pa vraćamo prazno
app.use('/api/city3d', express.static(join(import.meta.dirname, 'city3d'), {
  setHeaders: res => res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=2592000' })
}), (req, res) => res.set('Cache-Control', 'public, max-age=86400').sendStatus(204));

// Body parsing s ograničenjima
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// GTFS podatkovni skladište
const emptyFeed = () => ({
  routes: [],
  stops: [],
  trips: [],
  stopTimes: [],
  stopTimesByStop: new Map(),
  stopTimeCount: 0,
  calendar: [],
  calendarDates: [],
  shapes: [],
  agency: []
});
let gtfsData = emptyFeed();
const hzppData = { routes: [], stops: [], trips: [], stopTimes: [], stopTimesByStop: new Map(), stopTimeCount: 0, calendar: [], calendarDates: [] };
let hzppLoaded = false;
let hzppLastUpdate = null;
let hzppSearchLastSuccess = null;
let hzppSearchError = null;
let hzppSearchRequestStarted = 0;
let hzppLoadPromise = null;
let hzppRetryTimer = null;
const beogradData = { routes: [], stops: [], trips: [], stopTimes: [], stopTimesByStop: new Map(), stopTimeCount: 0, calendar: [], calendarDates: [], shapes: [], agency: [] };
let beogradLoaded = false;
let beogradLastUpdate = null;

let lastGtfsUpdate = null;
let lastAutoTimetableRefresh = 0;
let gtfsLoaded = false;
let gtfsLoadError = null;
let gtfsLoadInProgress = false;
let gtfsRetryDelay = 60 * 1000;
let gtfsRetryTimer = null;
let rtFeedStatus = 'unknown';
let rtFeedError = null;
let staleVehiclesDropped = 0;
let realtimeCache = null;
let realtimeCacheTime = 0;
let realtimePushed = null; // podaci s laptopa iz kojih je realtimeCache
let realtimeFetchPromise = null;
let realtimeRetryAfter = 0;

const zetStaticHeaders = {
  'User-Agent': 'Transitly/1.0 (+https://transitly.eu)',
  Referer: 'https://www.zet.hr/gtfs2',
  Accept: 'application/zip, application/octet-stream, */*'
};
const zetRealtimeHeaders = {
  'User-Agent': 'Transitly/1.0 (+https://transitly.eu)',
  Referer: 'https://www.zet.hr/gtfs2',
  Accept: 'application/x-protobuf, application/octet-stream, */*'
};

// Helper funkcija za parsiranje GTFS CSV
function parseGtfsCsv(csvText) {
  try {
    return parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_quotes: true,
      cast: (value, context) => {
        if (context.header) return value;
        if (value === '') return null;
        return value;
      }
    });
  } catch (err) {
    console.error('CSV parse error:', err.message);
    return [];
  }
}

function gtfsTimeSeconds(value) {
  if (!value) return 0;
  const [hour, minute, second] = String(value).split(':').map(Number);
  return [hour, minute, second].every(Number.isFinite) ? hour * 3600 + minute * 60 + second : 0;
}

async function indexGtfsStopTimes(filePath, trips, stops, includeTripTimes = false) {
  const tripIndexes = new Map(trips.map((trip, index) => [String(trip.trip_id), index]));
  const stopIndexes = new Map(stops.map((stop, index) => [String(stop.stop_id), index]));
  const grouped = new Map();
  const groupedByTrip = new Map();
  let count = 0;
  const parser = createReadStream(filePath).pipe(parseStream({
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_quotes: true
  }));

  for await (const row of parser) {
    const tripIndex = tripIndexes.get(String(row.trip_id));
    if (tripIndex === undefined || !row.stop_id) continue;
    const stopIndex = stopIndexes.get(String(row.stop_id));
    const sequence = Number(row.stop_sequence);
    if (stopIndex !== undefined && row.stop_sequence !== '' && Number.isInteger(sequence) && sequence >= 0) {
      let entries = groupedByTrip.get(tripIndex);
      if (!entries) groupedByTrip.set(tripIndex, entries = []);
      if (includeTripTimes) {
        entries.push(stopIndex, sequence, gtfsTimeSeconds(row.arrival_time), gtfsTimeSeconds(row.departure_time));
      } else entries.push(stopIndex, sequence);
    }
    if (!row.departure_time) continue;
    const [hour, minute, second] = String(row.departure_time).split(':').map(Number);
    if (![hour, minute, second].every(Number.isFinite)) continue;
    let entries = grouped.get(String(row.stop_id));
    if (!entries) grouped.set(String(row.stop_id), entries = []);
    entries.push(tripIndex, hour * 3600 + minute * 60 + second, Number(row.stop_sequence) || 0);
    count++;
    if (count % 250000 === 0) console.log(`[GTFS Static] stop_times: indeksirano ${count} redaka`);
  }

  return {
    byStop: new Map([...grouped].map(([stopId, entries]) => [stopId, Uint32Array.from(entries)])),
    byTrip: new Map([...groupedByTrip].map(([index, entries]) => [
      String(trips[index].trip_id), Uint32Array.from(entries)
    ])),
    count
  };
}

function* stopTimesForStop(data, stopId) {
  if (data.stopTimesByStop instanceof Map) {
    const entries = data.stopTimesByStop.get(stopId) || [];
    for (let index = 0; index < entries.length; index += 3) {
      const seconds = entries[index + 1];
      const hour = Math.floor(seconds / 3600);
      const minute = Math.floor((seconds % 3600) / 60);
      const second = seconds % 60;
      yield {
        trip_id: data.trips[entries[index]]?.trip_id,
        departure_time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`,
        stop_sequence: entries[index + 2]
      };
    }
    return;
  }
  for (const row of data.stopTimes) {
    if (String(row.stop_id) === stopId) yield row;
  }
}

function stopTimeCount(data) {
  return data.stopTimesByStop instanceof Map ? data.stopTimeCount : data.stopTimes.length;
}

const zagrebDateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Zagreb', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const zagrebClockFormat = new Intl.DateTimeFormat('hr-HR', {
  timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function zagrebDateParts(date) {
  return Object.fromEntries(zagrebDateTimeFormat.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
}

function zagrebTimeToEpoch({ year, month, day, hour, minute, second }) {
  const wallTime = Date.UTC(year, month - 1, day, hour, minute, second);
  let timestamp = wallTime;
  for (let attempt = 0; attempt < 3; attempt++) {
    const local = zagrebDateParts(new Date(timestamp));
    const displayedWallTime = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    const adjusted = timestamp + wallTime - displayedWallTime;
    if (adjusted === timestamp) break;
    timestamp = adjusted;
  }
  return timestamp;
}

function addCalendarDays({ year, month, day }, amount) {
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function metersBetween(lat1, lon1, lat2, lon2) {
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function dayNumber(date) {
  const [year, month, day] = date.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function dayString(number) {
  return new Date(number * 86400000).toISOString().slice(0, 10);
}

function activeServicesOn(day) {
  const date = dayString(day);
  const dateKey = date.replaceAll('-', '');
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(day * 86400000).getUTCDay()];
  const active = new Set(gtfsData.calendar
    .filter(service => dateKey >= String(service.start_date) && dateKey <= String(service.end_date) && String(service[weekday]) === '1')
    .map(service => String(service.service_id)));
  for (const exception of gtfsData.calendarDates) {
    if (String(exception.date) !== dateKey) continue;
    if (String(exception.exception_type) === '1') active.add(String(exception.service_id));
    else active.delete(String(exception.service_id));
  }
  return active;
}

// Preuzmi i parsiraj GTFS Static podatke
const gtfsFiles = {
  'routes.txt': 'routes',
  'stops.txt': 'stops',
  'trips.txt': 'trips',
  'stop_times.txt': 'stopTimes',
  'calendar.txt': 'calendar',
  'calendar_dates.txt': 'calendarDates',
  'shapes.txt': 'shapes',
  'agency.txt': 'agency'
};
const archiveLimit = 64 * 1024 * 1024;

// Heap je 256 MB: dva feeda preuzeta i parsirana istodobno (ZET + HŽPP pri pokretanju ili dnevnom osvježavanju) ga
// prepune i proces padne s "JavaScript heap out of memory". Zato se preuzimanje i parsiranje svih feedova izvodi jedno po jedno.
let staticFeedQueue = Promise.resolve();
function oneFeedAtATime(task) {
  const run = staticFeedQueue.then(task);
  staticFeedQueue = run.catch(() => {});
  return run;
}

// Isti URL, veličina i datum = isti feed. Bez tih zaglavlja ključ je null pa se feed uvijek učitava.
function feedVersion(response) {
  const headers = ['content-length', 'last-modified', 'etag'].map(name => response.headers.get(name));
  return headers.some(Boolean) ? [response.url, ...headers].join('|') : null;
}
let gtfsFeedVersion = null;

// keepRoute: only these routes and their trips are kept (Prague drops trains and regional buses)
// accept: checked on the small files, before the heavy stop_times index; a rejected feed returns null
// onArchive: gets the path of the zip once the whole feed has proved good
// horizonDays: trips that only run later than this are left out
async function readStaticFeed(response, publishMetadata, includeTripTimes = false, keepRoute = null, accept = null, onArchive = null, horizonDays = null) {
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`HTTP ${response.status}`);
  }
  const directory = await mkdtemp(join(tmpdir(), 'transitly-gtfs-'));
  try {
    await extractFeed(response, directory, Object.keys(gtfsFiles), undefined, Boolean(onArchive));
    const data = {};
    for (const [file, key] of Object.entries(gtfsFiles)) {
      if (key === 'stopTimes' || key === 'shapes') continue;
      const path = join(directory, file);
      data[key] = existsSync(path) ? parseGtfsCsv(readFileSync(path, 'utf8')) : [];
    }
    if (keepRoute) {
      data.routes = data.routes.filter(keepRoute);
      const routeIds = new Set(data.routes.map(route => String(route.route_id)));
      data.trips = data.trips.filter(trip => routeIds.has(String(trip.route_id)));
    }
    if (horizonDays) Object.assign(data, withinHorizon(data, zagrebDateParts(new Date()), horizonDays));
    if (!data.routes.length || !data.stops.length || !data.trips.length) {
      throw new Error('GTFS feed is missing required transit records');
    }
    data.tripsById = new Map(data.trips.map(trip => [String(trip.trip_id), trip]));
    data.routesById = new Map(data.routes.map(route => [String(route.route_id), route]));
    data.stopsById = new Map(data.stops.map(stop => [String(stop.stop_id), stop]));
    if (accept && !accept(data)) return null;
    publishMetadata?.(data);

    const indexed = await indexGtfsStopTimes(join(directory, 'stop_times.txt'), data.trips, data.stops, includeTripTimes);
    if (!indexed.count) throw new Error('GTFS feed has no indexed departures');
    data.stopTimesByStop = indexed.byStop;
    data.stopTimesByTrip = indexed.byTrip;
    data.stopTimesByTripStride = includeTripTimes ? 4 : 2;
    data.stopTimeCount = indexed.count;
    data.shapeResponse = await buildShapeResponse(data, join(directory, 'shapes.txt'));
    await onArchive?.(join(directory, archiveName));
    return data;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// Zipovi s ZET-ove stranice /gtfs2, najnoviji prvi (stranica ih ne mora navoditi po redu)
async function zetListedFeeds(allowedOrigin, options) {
  const listing = await fetchFeed(`${allowedOrigin}/gtfs2`, { ...options, maxBytes: 2 * 1024 * 1024, timeout: 15_000 });
  if (!listing.ok) {
    listing.body?.destroy();
    return [];
  }
  const html = await listing.text();
  const zipKey = href => href.match(/scheduled-(\d{3})-(\d{6})\.zip$/i).slice(1).reverse().join('');
  return [...new Set([...html.matchAll(/href=["']([^"']*scheduled-\d{3}-\d{6}\.zip)["']/gi)].map(match => match[1]))]
    .sort((a, b) => zipKey(b).localeCompare(zipKey(a)))
    .map(href => new URL(href, allowedOrigin).href);
}

// Vikendom ZET kao "latest" objavi vozni red koji vrijedi tek od idućeg tjedna: s njim danas nema polazaka,
// a vožnje uživo nisu u njemu. Takav feed se odbija prije indeksiranja stop_times (ne zauzima memoriju);
// zadrži se učitani ili se traži stariji zip s /gtfs2.
const runsToday = data => activeServicesFor(data, zagrebDateParts(new Date())).size > 0;

async function readZetFeed(...options) {
  const data = await readStaticFeed(...options);
  if (!data) return null;
  const trams = new Set(data.routes.filter(route => Number(route.route_type) === 0).map(route => String(route.route_id)));
  const pending = drawShapes(data.shapeResponse.shapes, data.trips, trams);
  if (pending) console.warn(`[Trase] ${pending} novih ZET-ovih trasa nije složeno na ulice; pokreni scripts/routes/build.mjs`);
  return data;
}

// Pri pokretanju prvo zadnji ispravan vozni red iz baze: stranica ga ima odmah i kad zet.hr ne radi
async function loadGtfsBackup() {
  if (!process.env.MONGODB_URI || gtfsLoaded) return;
  try {
    const backup = await readFeedBackup();
    if (!backup) return;
    const data = await oneFeedAtATime(() => readZetFeed({ ok: true, body: backup.body }, null, false, null, runsToday));
    if (!data) return;
    gtfsData = data;
    gtfsFeedVersion = backup.version;
    lastGtfsUpdate = backup.savedAt;
    gtfsLoaded = true;
    console.log(`[GTFS Static] ✓ Učitana kopija iz baze (${backup.savedAt.toISOString()})`);
  } catch (error) {
    console.error('[GTFS Static] Kopija iz baze:', error.message);
  }
}

async function loadGtfsData() {
  if (gtfsLoadInProgress) return;
  gtfsLoadInProgress = true;
  const allowedOrigin = 'https://www.zet.hr';
  // Rok vrijedi za cijelo preuzimanje (~25 MB); 30 s je prekratko kad zet.hr sporo šalje
  const options = { allowedOrigin, maxBytes: archiveLimit, headers: zetStaticHeaders, timeout: 120_000 };
  const get = url => (url === scheduleUrl && zetPush.schedule()) || fetchFeed(url, options);

  try {
    const loaded = await oneFeedAtATime(async () => {
      if (gtfsLoaded && !runsToday(gtfsData)) gtfsFeedVersion = null;
      // Stari vozni red pušta se prije slaganja novog: oba zajedno ne stanu u 512 MB i server padne.
      // Dok se novi slaže (nekoliko minuta), polasci javljaju "učitava se" kao i nakon pokretanja.
      const publish = metadata => {
        gtfsLoaded = false;
        gtfsData = { ...emptyFeed(), ...metadata };
        realtimeCache = null;
        planZagreb.forget();
      };
      const tried = new Set();
      let listing = null;
      let fallbackUrl = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        let url = scheduleUrl;
        if (attempt > 0) {
          listing ??= await zetListedFeeds(allowedOrigin, options);
          url = listing.find(candidate => !tried.has(candidate));
          if (!url) break;
        }
        tried.add(url);
        const response = await get(url);
        if (!response.ok) {
          response.body?.destroy();
          continue;
        }
        tried.add(response.url);
        const version = feedVersion(response);
        // Isti feed kao učitani (koji danas vozi): ponovno parsiranje samo udvostruči zauzetu memoriju
        if (gtfsLoaded && version && version === gtfsFeedVersion) {
          response.body?.destroy();
          return false;
        }
        fallbackUrl ??= response.url;
        const keepCopy = process.env.MONGODB_URI
          ? path => saveFeedBackup(path, version).catch(error => console.error('[GTFS Static] Kopija nije spremljena:', error.message)) : null;
        const data = await readZetFeed(response, publish, false, null, runsToday, keepCopy);
        if (data) {
          gtfsData = data;
          gtfsFeedVersion = version;
          return true;
        }
        console.warn(`[GTFS Static] ${response.url}: nema vožnji danas, tražim drugi vozni red`);
      }
      // Nijedan feed ne vozi danas: zadrži učitani, a bez njega uzmi prvi (stanice i linije su bolje od ničega)
      if (gtfsLoaded) return false;
      if (!fallbackUrl) throw new Error('ZET vozni red nije dostupan');
      gtfsData = await readZetFeed(await get(fallbackUrl), publish);
      gtfsFeedVersion = null;
      return true;
    });
    if (!loaded) {
      console.log('[GTFS Static] Feed nije promijenjen, zadržavam učitani vozni red');
      gtfsLoadError = null;
      return true;
    }
    realtimeCache = null;
    lastGtfsUpdate = new Date();
    gtfsLoaded = true;
    gtfsLoadError = null;
    gtfsRetryDelay = 60 * 1000;
    if (gtfsRetryTimer) clearTimeout(gtfsRetryTimer);
    gtfsRetryTimer = null;
    console.log(`[GTFS Static] ✓ Podaci uspješno učitani: ${gtfsData.routes.length} linija, ${gtfsData.stops.length} stanica`);

  } catch (error) {
    console.error(`[GTFS Static] ✗ Greška: ${error.message}`);
    gtfsLoadError = 'GTFS_REFRESH_FAILED';
    if (!gtfsRetryTimer) {
      // Bez učitanog voznog reda (npr. nakon deploya) stranica nema polazaka: pokušava se svakih 30 s, a odgoda raste samo za osvježavanje
      const delay = gtfsLoaded ? gtfsRetryDelay : 30_000;
      if (gtfsLoaded) gtfsRetryDelay = Math.min(gtfsRetryDelay * 2, 30 * 60 * 1000);
      gtfsRetryTimer = setTimeout(() => {
        gtfsRetryTimer = null;
        void loadGtfsData();
      }, delay);
      gtfsRetryTimer.unref?.();
    }
  } finally {
    gtfsLoadInProgress = false;
  }
  return gtfsLoadError === null;
}

// Poziva se pri pokretanju, jednom dnevno i iz zahtjeva kad još nije učitano; neuspjeh se ponavlja svakih 5 min
// HŽPP objavi cijelu godinu (46 000 servisa); detalji vožnje trebaju samo za datume koji se stvarno traže
const HZPP_HORIZON_DAYS = 60;
async function loadHzppData() {
  if (hzppLoadPromise) return hzppLoadPromise;
  const url = new URL(process.env.HZPP_GTFS_URL || 'https://www.hzpp.hr/GTFS_files.zip');
  hzppLoadPromise = (async () => {
    try {
      Object.assign(hzppData, await oneFeedAtATime(async () =>
        readStaticFeed(await fetchFeed(url, { allowedOrigin: url.origin, maxBytes: archiveLimit, timeout: 60_000 }),
          undefined, true, null, null, null, HZPP_HORIZON_DAYS)));
      hzppLoaded = true;
      hzppLastUpdate = new Date();
      clearTimeout(hzppRetryTimer);
      hzppRetryTimer = null;
      return true;
    } catch (error) {
      console.error('[HŽPP GTFS] Refresh failed:', error.name);
      if (!hzppLoaded && !hzppRetryTimer) {
        hzppRetryTimer = setTimeout(() => { hzppRetryTimer = null; void loadHzppData(); }, 5 * 60_000);
        hzppRetryTimer.unref?.();
      }
      return false;
    } finally {
      hzppLoadPromise = null;
    }
  })();
  return hzppLoadPromise;
}

async function loadBeogradData() {
  const url = 'https://data.gov.rs/sr/datasets/r/729be9a1-7ed9-453d-9a3d-68fa30f07529';
  try {
    Object.assign(beogradData, await oneFeedAtATime(async () =>
      readStaticFeed(await fetchFeed(url, { allowedOrigin: new URL(url).origin, maxBytes: archiveLimit, timeout: 60_000 }))));
    beogradLoaded = true;
    beogradLastUpdate = new Date();
  } catch (error) {
    console.error('[Beograd GTFS] Refresh failed:', error.name);
  }
}

// Prag (PID): gradski tramvaji, autobusi i trolejbusi; vlakovi, metro i regionalne linije se ne učitavaju
// Prag je ugašen jer nije prioritet; za ponovno paljenje vrati process.env.PRAHA_ENABLED === 'true'
const prahaEnabled = false;
const prahaStaticUrl = process.env.PID_GTFS_URL || 'https://data.pid.cz/PID_GTFS.zip';
const golemioOrigin = new URL(process.env.GOLEMIO_API_URL || 'https://api.golemio.cz').origin;
const prahaRouteTypes = new Map([[0, 'tram'], [3, 'bus'], [11, 'trolleybus']]);
const prahaData = { routes: [], stops: [], trips: [], stopTimesByStop: new Map(), stopTimeCount: 0, calendar: [], calendarDates: [] };
let prahaLoaded = false;
let prahaLastUpdate = null;
let prahaLoadError = null;
let prahaLoading = false;

async function loadPrahaData() {
  if (prahaLoading) return;
  prahaLoading = true;
  try {
    const data = await oneFeedAtATime(async () => readStaticFeed(
      await fetchFeed(prahaStaticUrl, { allowedOrigin: new URL(prahaStaticUrl).origin, maxBytes: archiveLimit, timeout: 120_000 }),
      undefined, false, route => prahaRouteTypes.has(Number(route.route_type)) && String(route.is_regional) !== '1'));
    Object.assign(prahaData, data);
    prahaLoaded = true;
    prahaLastUpdate = new Date();
    prahaLoadError = null;
    prahaRealtime.reset();
    console.log(`[PID Static] ✓ ${data.routes.length} linija, ${data.stops.length} stanica, ${data.trips.length} vožnji`);
  } catch (error) {
    prahaLoadError = error.message;
    console.error(`[PID Static] ✗ ${error.message}`);
  } finally {
    prahaLoading = false;
  }
}

// Rijeka (Autotrolej): vozni red slaže Transitous iz Autotrolejevih podataka (CC BY 4.0), a oznake vožnji iste su kao u podacima uživo
const rijekaStaticUrl = 'https://api.transitous.org/gtfs/hr_rijeka.gtfs.zip';
const rijekaLiveUrl = 'https://api.autotrolej.hr/api/open/v1/voznired/autobusi';
const rijekaData = { routes: [], stops: [], trips: [], stopTimesByStop: new Map(), stopTimeCount: 0, calendar: [], calendarDates: [] };
let rijekaLoaded = false;
let rijekaLastUpdate = null;
let rijekaLoadError = null;
let rijekaTriedAt = 0;
let rijekaTripHours = new Map();

async function loadRijekaData() {
  rijekaTriedAt = Date.now();
  try {
    Object.assign(rijekaData, await oneFeedAtATime(async () => readStaticFeed(
      await fetchFeed(rijekaStaticUrl, { allowedOrigin: new URL(rijekaStaticUrl).origin, maxBytes: archiveLimit, timeout: 60_000 }))));
    const { start, end } = tripBounds(rijekaData.trips.length, rijekaData.stopTimesByStop);
    rijekaTripHours = new Map(rijekaData.trips.map((trip, index) => [String(trip.trip_id), [start[index], end[index]]]));
    rijekaLoaded = true;
    rijekaLastUpdate = new Date();
    rijekaLoadError = null;
    rijekaRealtime.reset();
    console.log(`[Autotrolej Static] ✓ ${rijekaData.routes.length} linija, ${rijekaData.stops.length} stanica, ${rijekaData.trips.length} vožnji`);
  } catch (error) {
    rijekaLoadError = error.message;
    console.error(`[Autotrolej Static] ✗ ${error.message}`);
  }
}

const timetables = createTimetables(({ feed, line }) => oneFeedAtATime(async () => readStaticFeed(
  await fetchFeed(feed, { allowedOrigin: new URL(feed).origin, maxBytes: archiveLimit, timeout: 60_000 }), undefined, false, line ? route => line(route) !== null : null, null, null, 8)));
setInterval(() => timetables.release(), 5 * 60_000).unref();
// Gradovi u probi vide se samo na probnoj adresi (i pri razvoju)
const trialSite = req => isDev || req.hostname === TRIAL_HOST;
const noTimetable = { routes: [], stops: [], trips: [], stopTimesByStop: new Map(), stopTimeCount: 0, calendar: [], calendarDates: [] };

// Vozni red i stanje učitavanja po mreži (gtfsData se pri osvježavanju zamjenjuje, pa se čita pri pozivu)
const knownCity = cityId => timetables.has(cityId) || ['zagreb', 'hzpp', 'beograd', 'rijeka', ...(prahaEnabled ? ['praha'] : [])].includes(cityId);
const cityData = cityId => timetables.has(cityId) ? timetables.get(cityId).data ?? noTimetable : ({ hzpp: hzppData, beograd: beogradData, praha: prahaData, rijeka: rijekaData })[cityId] ?? gtfsData;
const cityLoaded = cityId => timetables.has(cityId) ? Boolean(timetables.get(cityId).data) : ({ hzpp: hzppLoaded, beograd: beogradLoaded, praha: prahaLoaded, rijeka: rijekaLoaded })[cityId] ?? gtfsLoaded;
/** Vozila uživo za mrežu: ZET, Prag i Rijeka; ostale mreže nemaju podatke uživo. */
// Prag i Rijeka dok im se vozni red još učitava nemaju vozila uživo, bez greške u logu za svaki zahtjev
const cityRealtime = cityId => cityId === 'zagreb' ? fetchRealtimeVehicles() : cityId === 'praha' && prahaEnabled && prahaLoaded ? prahaRealtime.get()
  : cityId === 'rijeka' && rijekaLoaded ? rijekaRealtime.get() : liveDelays[cityId] && cityLoaded(cityId) ? delayedVehicles(cityId) : Promise.resolve(null);

/** Zadnji uspješni dohvat vrijedi `freshMs`; dok jedan traje, drugi zahtjevi čekaju isti; nakon greške 10 s pauze uz zadnje dobre podatke. */
function createRealtimeCache(name, freshMs, load) {
  const state = { cache: null, time: 0, pending: null, retryAfter: 0, error: null };
  return {
    state,
    reset() { state.cache = null; },
    /** Zadnje što vrijedi, bez novog dohvata */
    latest: () => state.cache && Date.now() - state.time < 60_000 ? state.cache : null,
    async get() {
      const now = Date.now();
      if (state.cache && now - state.time < freshMs) return state.cache;
      if (state.pending) return state.pending;
      // Kao za ZET: tijekom kratkog prekida vrijede zadnji dobri podaci do 60 s
      const lastGood = () => state.cache && Date.now() - state.time < 60_000 ? state.cache : null;
      if (now < state.retryAfter) return lastGood();
      state.pending = load().then(result => {
        state.error = null;
        Object.assign(state, { cache: result, time: Date.now(), retryAfter: 0 });
        return result;
      }, error => {
        state.error = error.message;
        state.retryAfter = Date.now() + 10_000;
        console.error(`[${name}] ✗ ${error.message}`);
        return lastGood();
      }).finally(() => { state.pending = null; });
      return state.pending;
    }
  };
}

// Gradovi u probi: izvor šalje samo kašnjenja vožnji, a dohvaća se najviše dvaput u minuti i samo dok netko gleda taj grad
const liveDelays = Object.fromEntries(TRIAL_CITIES.map(({ id, name, live }) => [id, createRealtimeCache(`${name} uživo`, 30_000, async () => {
  const response = await fetchFeed(live, { allowedOrigin: new URL(live).origin, timeout: 10_000, maxBytes: 4 * 1024 * 1024, headers: { Accept: 'application/x-protobuf' } });
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`HTTP ${response.status}`);
  }
  const { header, entity } = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(await response.arrayBuffer()));
  const at = header?.timestamp ? Number(header.timestamp) * 1000 : Date.now();
  if (Date.now() - at > 5 * 60_000) throw new Error(`podaci su stari ${Math.round((Date.now() - at) / 60_000)} min`);
  const now = Date.now(), data = cityData(id), today = zagrebDateParts(new Date(now));
  const midnights = new Map([today, addCalendarDays(today, -1)].map(({ year, month, day }) => [`${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`,
    zagrebTimeToEpoch({ year, month, day, hour: 0, minute: 0, second: 0 }) / 1000]));
  const delays = readDelays(entity, tripId => {
    const stops = tripStopsFor(data, tripId), seconds = tripScheduleSeconds(data, tripId, stops);
    return stops.flatMap(stop => seconds.has(stop.sequence) ? [{ id: stop.id, sequence: stop.sequence, seconds: seconds.get(stop.sequence) }] : []);
  }, midnights, now);
  console.log(`[${name} uživo] ${delays.delayByTrip.size} vožnji, ${delays.old} starih, ${delays.unknown} izvan voznog reda`);
  return { ...delays, at: Math.min(at, now) };
})]));
/** Kašnjenja uživo i vozila pomaknuta za njih; null dok izvor ne radi ili mu vožnje nisu u našem voznom redu */
async function delayedVehicles(cityId) {
  const live = await liveDelays[cityId].get();
  const vehicles = live ? plannedVehicles(cityId, live).filter(({ source }) => source === 'realtime') : [];
  return vehicles.length ? { ...live, vehicles, vehiclesByTrip: new Map(vehicles.map(vehicle => [vehicle.tripId, vehicle])), alerts: [], staleVehiclesDropped: 0 } : null;
}

// Golemio GTFS-RT: položaji vozila i ažuriranja vožnji PID-a (ključ u GOLEMIO_API_KEY)
async function fetchGolemioFeed(path) {
  const response = await fetchFeed(golemioOrigin + path, {
    allowedOrigin: golemioOrigin, timeout: 10_000, maxBytes: 16 * 1024 * 1024,
    headers: { 'X-Access-Token': process.env.GOLEMIO_API_KEY, Accept: 'application/x-protobuf' }
  });
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`${path}: HTTP ${response.status}`);
  }
  return GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(await response.arrayBuffer()));
}

// Model, prijevoznik, klima i USB punjači vozila (Golemio); pamti se dan, a neuspjeh 5 minuta
const golemioVehicleCache = new Map();
async function golemioVehicleInfo(vehicleId) {
  if (!process.env.GOLEMIO_API_KEY) return null;
  const cached = golemioVehicleCache.get(vehicleId);
  if (cached && Date.now() - cached.at < (cached.value ? 24 * 60 : 5) * 60_000) return cached.value;
  let value = null;
  try {
    const response = await fetchFeed(`${golemioOrigin}/v2/public/vehiclepositions/${encodeURIComponent(vehicleId)}?scopes=vehicle_descriptor`, {
      allowedOrigin: golemioOrigin, timeout: 8000, maxBytes: 256 * 1024,
      headers: { 'X-Access-Token': process.env.GOLEMIO_API_KEY, Accept: 'application/json' }
    });
    if (response.ok) {
      const info = (await response.json())?.vehicle_descriptor;
      if (info) value = {
        // Proizvođač je kod nekih vozila upisan dvaput ("Škoda-Solaris Škoda-Solaris 24m")
        model: typeof info.vehicle_type === 'string' ? info.vehicle_type.trim().replace(/^(\S+) \1(?= )/, '$1').slice(0, 80) || null : null,
        operator: typeof info.operator === 'string' ? info.operator.slice(0, 60) : null,
        airConditioned: typeof info.is_air_conditioned === 'boolean' ? info.is_air_conditioned : null,
        usbChargers: typeof info.has_usb_chargers === 'boolean' ? info.has_usb_chargers : null
      };
    } else response.body?.destroy();
  } catch (error) {
    console.error('[Golemio vozilo]', error.message);
    return null;
  }
  if (golemioVehicleCache.size > 2000) golemioVehicleCache.clear();
  golemioVehicleCache.set(vehicleId, { at: Date.now(), value });
  return value;
}

const prahaRealtime = createRealtimeCache('Golemio', 5_000, async () => {
  if (!process.env.GOLEMIO_API_KEY) throw new Error('GOLEMIO_API_KEY nije postavljen');
  if (!prahaLoaded) throw new Error('PID vozni red još nije učitan');
  const [positions, updates] = await Promise.all([
    fetchGolemioFeed('/v2/vehiclepositions/gtfsrt/vehicle_positions.pb'),
    fetchGolemioFeed('/v2/vehiclepositions/gtfsrt/trip_updates.pb')
  ]);
  const feedTimestamp = positions.header?.timestamp ? Number(positions.header.timestamp) * 1000 : Date.now();
  const result = readRealtimeEntities([...updates.entity, ...positions.entity], prahaData, feedTimestamp, (entity, vehicle, routeType, route, trip) => {
    const type = prahaRouteTypes.get(routeType);
    // Vozilo na liniji koja nije učitana (vlak, metro, regionalni autobus) ne prikazuje se
    if (!type) return null;
    const fleetNumber = /^\d{1,6}$/.test(vehicle.vehicle?.label ?? '') ? vehicle.vehicle.label : null;
    return { id: `praha-${vehicle.vehicle?.id || entity.id}`.replace(/[^\w.-]/g, '_').slice(0, 100), zetId: null, type,
      garageNumber: fleetNumber, registrationNumber: null,
      // PID označava vožnje koje vozi niskopodno vozilo (wheelchair_accessible 1, 2 = ne)
      lowFloor: ({ 1: true, 2: false })[Number(trip?.wheelchair_accessible)] ?? null };
  });
  const vehiclesByTrip = new Map(result.vehicles.filter(vehicle => vehicle.tripId).map(vehicle => [String(vehicle.tripId), vehicle]));
  return { ...result, vehiclesByTrip, alerts: [], staleVehiclesDropped: result.staleCount };
});

// Autotrolej preporučuje osvježavanje svakih 10–15 s; jedan dohvat vrijedi za sve korisnike
const progresses = createProgressCheck();
const rijekaRealtime = createRealtimeCache('Autotrolej', 10_000, async () => {
  const response = await fetchFeed(rijekaLiveUrl, { allowedOrigin: new URL(rijekaLiveUrl).origin, timeout: 10_000, maxBytes: 1024 * 1024, headers: { Accept: 'application/json' } });
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`HTTP ${response.status}`);
  }
  const entities = rijekaEntities(await response.json()), now = Date.now();
  // Vozilo bez vožnje u voznom redu (garaža, izvanredna vožnja) nema liniju, pa se ne prikazuje
  const result = readRealtimeEntities(entities, rijekaData, now, (entity, vehicle, routeType) => Number.isFinite(routeType)
    ? { id: `rijeka-${entity.id}`, zetId: null, type: 'bus', garageNumber: entity.id, registrationNumber: null } : null);
  if (result.vehicles.length < entities.length / 2 && now - rijekaTriedAt > 60 * 60_000) void loadRijekaData();
  // Izvor šalje samo mjesto vozila: kašnjenje i dolasci računaju se iz mjesta na trasi i voznog reda
  const { compute } = planned.rijeka, clock = serviceClock(rijekaData, now);
  result.vehicles = result.vehicles.filter(vehicle => tripIsCurrent(rijekaTripHours.get(vehicle.tripId), clock[1]))
    .map(vehicle => ({ ...vehicle, ...rijekaBus(vehicle.garageNumber) }));
  for (const vehicle of result.vehicles) {
    const delay = compute.delay(rijekaData, ...clock, vehicle, now);
    if (delay === null || !progresses(vehicle.id, vehicle.tripId, delay, now)) continue;
    vehicle.delaySeconds = delay;
    result.delayByTrip.set(vehicle.tripId, vehicle.delaySeconds);
    for (const [stopId, timestamp] of compute.arrivals(rijekaData, ...clock, vehicle, now)) result.tripUpdatesByStop.set(`${vehicle.tripId}:${stopId}`, { timestamp, delay: null, scheduleRelationship: 0 });
  }
  return { ...result, vehiclesByTrip: new Map(result.vehicles.map(vehicle => [vehicle.tripId, vehicle])), alerts: [], staleVehiclesDropped: 0 };
});

// Učitavaj feedove jedan po jedan kako se veliki stop_times CSV-ovi ne bi parsirali istodobno.
async function loadZagrebData() {
  await loadGtfsBackup();
  await loadGtfsData();
}
// HŽPP vozni red isto učitaj pri pokretanju i osvježi dnevno; inače ga tek prvi zahtjev učita.
// Prag (najveći feed) tek kad su Zagreb i HŽPP učitani, a osvježava se dnevno od tog trenutka.
void Promise.all([loadZagrebData().then(monitorVehicles), loadHzppData()]).then(async () => {
  // Prvi izračun puta slaže mrežu stanica; ovdje se napravi unaprijed da ga prvi putnik ne čeka
  if (gtfsData.stops.length) await planJourney(validPlanRequest({ from: { lat: 45.813, lon: 15.977 }, to: { lat: 45.7709, lon: 15.9399 }, mode: 'now' })).catch(error => console.error('[Planer]', error.message));
  await loadRijekaData();
  // Vožnje svaki dan dobiju nove oznake; nakon neuspjelog učitavanja novi pokušaj je za 10 minuta
  setInterval(() => { if (Date.now() - (rijekaLastUpdate?.getTime() ?? 0) > 12 * 60 * 60_000) void loadRijekaData(); }, 10 * 60_000).unref();
  if (!prahaEnabled) return;
  await loadPrahaData();
  setInterval(() => void loadPrahaData(), 24 * 60 * 60 * 1000).unref();
});
setInterval(() => void loadHzppData(), 24 * 60 * 60 * 1000);

// Osvježi GTFS podatke svakih 24h
setInterval(loadGtfsData, 24 * 60 * 60 * 1000);

// Popis autobusa (registracija, garaža, model) čuva se u bazi, pa restart ili blokiran forum ne brišu podatke
if (process.env.MONGODB_URI) {
  const fleetRecord = () => dashboardCollection('bus_fleet');
  setBusFleetStore({
    load: async () => (await fleetRecord()).findOne({ _id: 'fleet' }),
    save: async record => (await fleetRecord()).replaceOne({ _id: 'fleet' }, { _id: 'fleet', ...record }, { upsert: true })
  });
}

// Prekid ključnih servisa: zapiši u admin panel (Prekidi usluge), a vozila uživo javi i mailom; kritični prekid voznog reda zatvori stranicu dok se ne vrati
if (process.env.MONGODB_URI) {
  void startOutageWatch({
    services: [
      { name: 'ZET vozni red', critical: true, healthy: () => gtfsLoaded },
      { name: 'HŽPP vozni red', healthy: () => hzppLoaded },
      ...(prahaEnabled ? [{ name: 'PID vozni red (Praha)', healthy: () => prahaLoaded }] : []),
      { name: 'Autotrolej vozni red (Rijeka)', healthy: () => rijekaLoaded },
      { name: 'ZET vozila uživo', mail: true, failAfterMs: 5 * 60_000, healthy: () => rtFeedStatus === 'active' || rtFeedStatus === 'unknown' }
    ],
    failAfterMs: 10 * 60_000,
    notify: async (text, service) => {
      console.error(`[Prekid] ${text}`);
      // Bez čekanja: spor mail ne smije zadržati zatvaranje ni otvaranje stranice
      if (service.mail) void sendOpsAlert(`Transitly: ${service.name}`, `${text}\n\nAko podaci ne stižu, prvo provjeri je li laptop upaljen i spojen na internet.`)
        .catch(error => console.error('[Prekid mail]', error.name));
      await auditDashboard('ops.outage', text);
    },
    store: {
      readState: async () => {
        try {
          return (await (await dashboardCollection('service_outage')).findOne({ _id: 'state' }, { maxTimeMS: 2000 }))?.autoClosed === true;
        } catch (error) {
          console.error('[Prekid stanje]', error.name);
          return false;
        }
      },
      writeState: async autoClosed => (await dashboardCollection('service_outage')).replaceOne({ _id: 'state' }, { _id: 'state', autoClosed }, { upsert: true }),
      readSettings: readDashboardSettings,
      saveSettings: saveDashboardSettings,
      audit: auditDashboard
    }
  }).then(check => setInterval(() => void check().catch(error => console.error('[Prekid]', error.name)), 60_000))
    .catch(error => console.error('[Prekid start]', error.name));
}

// Svaka 2 h: ako ZET ili HŽPP vozni red nije učitan (stanice i polasci prazni), javi mailom; inače ništa
setInterval(() => {
  const failed = [!gtfsLoaded && `ZET (${gtfsLoadError ?? 'nije učitan'})`, !hzppLoaded && 'HŽPP'].filter(Boolean);
  if (!failed.length) return;
  sendOpsAlert('Transitly: učitavanje voznog reda nije uspjelo',
    `Na produkciji nisu učitane stanice ni vozni red: ${failed.join(', ')}.\nProvjera: ${new Date().toISOString()}`)
    .then(sent => sent || console.error('[Load alert] SMTP nije postavljen, mail nije poslan'))
    .catch(error => console.error('[Load alert]', error.name));
}, 2 * 60 * 60 * 1000).unref();

// Dohvati GTFS-Realtime vozila
// Kratak prekid ZET feeda (timeout, odbijen zahtjev) ne briše vozila s karte: do 60 s vrijede zadnji dobri podaci
const STALE_REALTIME_MS = 60_000;
const lastGoodRealtime = () => realtimeCache && Date.now() - realtimeCacheTime < STALE_REALTIME_MS ? realtimeCache : null;

async function fetchRealtimeVehicles() {
  const now = Date.now();
  // ZET feed se mijenja svakih ~10 s; češći dohvat ne donosi ništa novo, a ZET ga povremeno odbije
  // Podatke s laptopa čitamo čim stignu, a ne nakon 10 s
  const pushed = zetPush.live();
  if (realtimeCache && (pushed ? pushed === realtimePushed : now - realtimeCacheTime < 10_000)) return realtimeCache;
  // Dok ZET ne odgovara, novi pokušaj traje do 10 s: karta ga ne čeka, nego odmah dobiva što imamo
  const failing = realtimeRetryAfter > 0;
  if (realtimeFetchPromise) return failing ? lastGoodRealtime() : realtimeFetchPromise;
  if (now < realtimeRetryAfter) return lastGoodRealtime();

  realtimeFetchPromise = (async () => {
    const result = await fetchRealtimeVehiclesFromZet();
    if (result) {
      realtimeCache = result;
      realtimeCacheTime = Date.now();
      realtimeRetryAfter = 0;
      return result;
    }
    realtimeRetryAfter = Date.now() + 10_000;
    return lastGoodRealtime();
  })().finally(() => { realtimeFetchPromise = null; });
  return failing ? lastGoodRealtime() : realtimeFetchPromise;
}

// Položaji po voznom redu dok nema podataka uživo; računaju se najviše svakih 5 s za sve korisnike
const travelTimes = createTravelTimes(process.env.MONGODB_URI ? () => dashboardCollection('zet_travel_times') : undefined);
const planned = { zagreb: { compute: createPlannedPositions(travelTimes, zetPush.learned) }, praha: { compute: createPlannedPositions() }, rijeka: { compute: createPlannedPositions() },
  ...Object.fromEntries(TIMETABLE_CITIES.map(({ id }) => [id, { compute: createPlannedPositions() }])) };
function plannedVehicles(cityId, live = liveDelays[cityId]?.latest() ?? null) {
  const data = cityData(cityId), state = planned[cityId], now = Date.now();
  if (!cityLoaded(cityId) || !(data.stopTimesByStop instanceof Map)) return [];
  if (state.trips !== data.trips || now - state.at >= 5000 || state.live !== live) {
    let vehicles = state.compute(data, ...serviceClock(data, now), now, live);
    // Oznake vožnji različitih gradova mogu biti iste
    if (timetables.has(cityId)) vehicles = vehicles.map(vehicle => ({ ...vehicle, id: `${cityId}-${vehicle.id}` }));
    Object.assign(state, { trips: data.trips, at: now, live, vehicles });
  }
  return state.vehicles;
}
/** Usluge koje voze danas i jučer te sekunde od ponoći */
function serviceClock(data, now) {
  const today = zagrebDateParts(new Date(now));
  return [[today, addCalendarDays(today, -1)].map(date => activeServicesFor(data, date)), today.hour * 3600 + today.minute * 60 + today.second];
}
// Koliko dugo karta klizi do novog položaja (MOTION_MS u src/components/city3d/fleet.ts)
const MOTION_SECONDS = 9;
/** ZET-ova vozila tamo gdje su sada, a ne gdje ih je GPS zadnji put vidio */
function currentPositions(vehicles, now = Date.now()) {
  if (!gtfsLoaded || !(gtfsData.stopTimesByStop instanceof Map)) return vehicles;
  return planned.zagreb.compute.advance(gtfsData, ...serviceClock(gtfsData, now), vehicles, now, MOTION_SECONDS);
}

// Stvarna vremena vožnje između stanica: mjeri se samo dok podaci stižu s laptopa, da se ZET-u ne šalje nijedan upit više
setInterval(() => {
  if (!zetPush.live() || !gtfsLoaded || !(gtfsData.stopTimesByStop instanceof Map)) return;
  void fetchRealtimeVehicles().then(realtime => {
    const now = Date.now();
    if (realtime) planned.zagreb.compute.learn(gtfsData, ...serviceClock(gtfsData, now), realtime.vehicles, now);
  }).catch(error => console.error('[Vremena vožnje]', error.message));
}, 10_000).unref();
const syncTravelTimes = () => void travelTimes.sync().catch(error => console.error('[Vremena vožnje]', error.name));
setTimeout(syncTravelTimes, 30_000).unref();
setInterval(syncTravelTimes, 10 * 60_000).unref();

// Prag i Rijeka: vozilo se u povijesti vodi pod evidencijskim (garažnim) brojem
const cityHistory = { praha: createVehicleHistory('praha_vehicle_history'), rijeka: createVehicleHistory('rijeka_vehicle_history') };
async function recordCityHistory(cityId) {
  if (!process.env.MONGODB_URI || !cityLoaded(cityId) || (await readDashboardSettings()).hideLiveVehicles) return;
  const realtime = await cityRealtime(cityId);
  if (realtime) await cityHistory[cityId].record(realtime.vehicles.map(vehicle => ({ ...vehicle, zetId: vehicle.garageNumber })));
}
for (const cityId of Object.keys(cityHistory)) setInterval(() => void recordCityHistory(cityId).catch(error => console.error(`[${cityId} history]`, error.name)), 60_000).unref();

const plusData = createPlusRecorder();
const delayCertificates = createDelayCertificates();
const markOffRoute = createOffRouteTracker();
const findTramJams = createTramJams();
let monitoringVehicles = false;
async function monitorVehicles() {
  if (!process.env.MONGODB_URI || monitoringVehicles) return;
  monitoringVehicles = true;
  try {
    if ((await readDashboardSettings()).hideLiveVehicles) return;
    const realtime = Date.now() - realtimeCacheTime < 55_000 ? realtimeCache : await fetchRealtimeVehicles();
    if (!realtime) return;
    await recordVehicleHistory(realtime.vehicles).catch(error => console.error('[Vehicle history]', error.name));
    await plusData.record(realtime.vehicles).catch(error => console.error('[Plus data]', error.name));
    await delayCertificates.record(realtime.vehicles).catch(error => console.error('[Potvrde]', error.name));
    if (!getRuntimeSettings().loginEnabled) return;
    const catalog = await dashboardCollection('dashboard_rare_vehicles');
    const currentEntries = await catalog.find({ rare: true }, { projection: { type: 1, model: 1 }, maxTimeMS: 2000 }).toArray();
    if (!currentEntries.length) return;
    const byId = new Map(currentEntries.map(entry => [entry._id, entry]));
    const sightings = realtime.vehicles.flatMap(vehicle => {
      const entry = byId.get(vehicle.zetId);
      return entry?.type === vehicle.type ? [{ ...vehicle, rare: true, model: entry.model }] : [];
    });
    if (!(await readDashboardSettings()).hideLiveVehicles) await alertRareVehicleFollowers(sightings);
  } catch (error) {
    console.error('[Vehicle monitor]', error.name);
  } finally {
    monitoringVehicles = false;
  }
}
setInterval(monitorVehicles, 60_000).unref();

/**
 * Vozila, ažuriranja vožnji i kašnjenja iz GTFS-RT entiteta, uz vožnje i linije iz voznog reda `data`.
 * identify(entity, vehicle, routeType, route, trip) daje { id, zetId, type, garageNumber, registrationNumber, lowFloor? } ili null
 * za vozilo koje se ne prikazuje; bez id-a se koristi vožnja ili položaj.
 */
function readRealtimeEntities(entities, data, feedTimestamp, identify) {
  const vehicles = [];
  const tripUpdatesByStop = new Map();
  const cancelledTrips = new Set();
  const delayByTrip = new Map();
  let staleCount = 0;
  const { routesById, tripsById } = data;

  for (const entity of entities) {
    const tripUpdate = entity.tripUpdate;
    const updatedTripId = String(tripUpdate?.trip?.tripId || '').trim();
    if (updatedTripId) {
      if (Number(tripUpdate.trip.scheduleRelationship) === 3) cancelledTrips.add(updatedTripId);
      else {
        const delay = tripDelaySeconds(tripUpdate);
        if (delay !== null) delayByTrip.set(updatedTripId, delay);
      }
      for (const update of tripUpdate.stopTimeUpdate || []) {
        const stopId = String(update.stopId || '').trim();
        if (!stopId) continue;
        // Golemio (Prag) šalje time 0 uz stvarno kašnjenje: nula znači "nema vremena", pa vrijedi delay
        const time = [update.departure?.time, update.arrival?.time].map(Number).find(value => value > 0);
        tripUpdatesByStop.set(`${updatedTripId}:${stopId}`, {
          timestamp: time ? time * 1000 : null,
          delay: update.departure?.delay ?? update.arrival?.delay ?? null,
          scheduleRelationship: Number(update.scheduleRelationship ?? 0)
        });
      }
    }

    if (!entity.vehicle?.position) continue;
    const vehicle = entity.vehicle;
    const pos = vehicle.position;
    if (pos.latitude == null || pos.longitude == null ||
        pos.latitude < -90 || pos.latitude > 90 ||
        pos.longitude < -180 || pos.longitude > 180) {
      continue;
    }

    const trip = tripsById?.get(String(vehicle.trip?.tripId || '').trim());
    const route = routesById?.get(String(vehicle.trip?.routeId || '').trim()) ??
      routesById?.get(String(trip?.route_id || '').trim());
    const identity = identify(entity, vehicle, Number(route?.route_type), route, trip);
    if (!identity) continue;

    let vehicleId = identity.id;
    if (!vehicleId) {
      if (vehicle.trip?.tripId) {
        vehicleId = `rt_trip_${vehicle.trip.tripId}`;
      } else if (vehicle.trip?.routeId) {
        vehicleId = `rt_route_${vehicle.trip.routeId}_${vehicle.currentStopSequence ?? Math.round(pos.latitude * 10000) + '_' + Math.round(pos.longitude * 10000)}`;
      } else {
        vehicleId = `rt_vehicle_${Math.round(pos.latitude * 10000)}_${Math.round(pos.longitude * 10000)}`;
      }
    }

    const lastUpdate = vehicle.timestamp ? Number(vehicle.timestamp) * 1000 : feedTimestamp;
    if (Date.now() - lastUpdate > 10 * 60 * 1000) {
      staleCount++;
      continue;
    }

    vehicles.push({
      id: vehicleId,
      zetId: identity.zetId,
      type: identity.type,
      line: route?.route_short_name || vehicle.trip?.routeId || 'N/A',
      direction: trip?.trip_headsign || route?.route_long_name || 'Nepoznato',
      lat: pos.latitude,
      lon: pos.longitude,
      lastUpdate,
      garageNumber: identity.garageNumber,
      registrationNumber: identity.registrationNumber,
      currentStopSequence: Object.hasOwn(vehicle, 'currentStopSequence') ? vehicle.currentStopSequence : null,
      currentStatus: Object.hasOwn(vehicle, 'currentStatus') ? vehicle.currentStatus : null,
      currentStopId: vehicle.stopId || null,
      speed: pos.speed == null ? null : Number(pos.speed),
      bearing: Object.hasOwn(pos, 'bearing') && Number.isFinite(Number(pos.bearing)) ? ((Number(pos.bearing) % 360) + 360) % 360 : null,
      tripId: vehicle.trip?.tripId || null,
      routeId: vehicle.trip?.routeId || null,
      shapeId: trip?.shape_id ? String(trip.shape_id) : null,
      ...(identity.lowFloor != null && { lowFloor: identity.lowFloor }),
      source: 'realtime'
    });
  }
  // Kašnjenje uživo (sekunde) uz vozilo, ako ga feed za tu vožnju objavljuje
  for (const vehicle of vehicles) vehicle.delaySeconds = vehicle.tripId ? delayByTrip.get(String(vehicle.tripId)) ?? null : null;
  return { vehicles, tripUpdatesByStop, cancelledTrips, delayByTrip, staleCount };
}

const MAX_CORRECTION_MS = 10 * 60_000;
/**
 * Vrijeme dolaska na svaku sljedeću stanicu iz GPS-a. ZET ga ne šalje (samo jedno kašnjenje po vožnji), a ako ga pošalje i
 * previše se razlikuje, vrijedi njegovo.
 */
function correctArrivals(vehicles, tripUpdatesByStop, now = Date.now()) {
  if (!gtfsLoaded || !(gtfsData.stopTimesByStop instanceof Map)) return;
  const clock = serviceClock(gtfsData, now);
  for (const vehicle of vehicles) for (const [stopId, arrival] of planned.zagreb.compute.arrivals(gtfsData, ...clock, vehicle, now)) {
    const key = `${String(vehicle.tripId).trim()}:${stopId}`, update = tripUpdatesByStop.get(key);
    if (!update) tripUpdatesByStop.set(key, { timestamp: arrival, delay: null, scheduleRelationship: 0 });
    else if (Number.isFinite(update.timestamp) && Math.abs(update.timestamp - arrival) <= MAX_CORRECTION_MS) update.timestamp = arrival;
  }
}

async function fetchRealtimeVehiclesFromZet() {
  const rtUrl = 'https://www.zet.hr/gtfs-rt-protobuf';
  staleVehiclesDropped = 0;

  try {
    const pushed = zetPush.live();
    let bytes = pushed;
    if (!bytes) {
      const response = await fetchFeed(rtUrl, { allowedOrigin: new URL(rtUrl).origin, headers: zetRealtimeHeaders, timeout: 10_000, maxBytes: 8 * 1024 * 1024 });
      if (!response.ok) {
        rtFeedStatus = `HTTP ${response.status}`;
        throw new Error(`HTTP ${response.status}`);
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(bytes);
    realtimePushed = pushed;

    rtFeedStatus = 'active';
    rtFeedError = null;
    const feedTimestamp = feed.header?.timestamp ? Number(feed.header.timestamp) * 1000 : Date.now();
    const { routesById, tripsById } = gtfsData;
    const { vehicles, tripUpdatesByStop, cancelledTrips, delayByTrip, staleCount } = readRealtimeEntities(feed.entity, gtfsData, feedTimestamp,
      (entity, vehicle, routeType) => {
        const zetId = zetVehicleId(entity.id || '', vehicle.vehicle);
        const type = zetVehicleType(zetId, routeType);
        return { id: entity.id, zetId, type, garageNumber: vehicle.vehicle?.label || null,
          registrationNumber: type === 'bus' ? vehicle.vehicle?.licensePlate || null : null };
      });

    markOffRoute(vehicles, gtfsData.shapeResponse?.shapes);
    const jams = findTramJams(vehicles, gtfsData.shapeResponse?.shapes);
    correctArrivals(vehicles, tripUpdatesByStop);
    const alerts = parseServiceAlerts(feed.entity, { routesById });
    for (const tripId of cancelledTripIds(feed.entity)) cancelledTrips.add(tripId);

    await markRareVehicles(vehicles).catch(error => console.error('[Rare vehicles]', error.name));
    staleVehiclesDropped = staleCount;
    console.log(`[GTFS-RT] ✓ Učitano ${vehicles.length} vozila`);
    // ZET je objavio novi vozni red: vožnje uživo nisu u učitanom GTFS-u pa vozila nemaju stanice
    const withTrip = vehicles.filter(vehicle => vehicle.tripId);
    const unknownTrips = withTrip.filter(vehicle => !tripsById?.has(String(vehicle.tripId).trim())).length;
    if (gtfsLoaded && unknownTrips > withTrip.length / 2 && Date.now() - lastAutoTimetableRefresh > 30 * 60_000) {
      lastAutoTimetableRefresh = Date.now();
      console.warn(`[GTFS Static] ${unknownTrips}/${withTrip.length} vožnji uživo nema u voznom redu, ponovno učitavam`);
      void loadGtfsData();
    }
    const vehiclesByTrip = new Map(vehicles.filter(vehicle => vehicle.tripId).map(vehicle => [String(vehicle.tripId), vehicle]));
    return { vehicles, vehiclesByTrip, tripUpdatesByStop, cancelledTrips, delayByTrip, alerts, jams, staleVehiclesDropped: staleCount, feedTime: feedTimestamp };
  } catch (error) {
    rtFeedStatus = 'unavailable';
    rtFeedError = error.message;
    console.error(`[GTFS-RT] ✗ ${error.message}`);
    return null;
  }
}

app.get(['/api/health', '/api/system/status'], (req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }));

app.get('/api/vehicle-history', slowLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { today, earliest } = historyDates();
  const date = req.query.date ?? today;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date < earliest || date > today || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) return res.sendStatus(400);
  if (!process.env.MONGODB_URI || (await readDashboardSettings()).hideLiveVehicles) {
    return res.json({ date, today, earliest, available: false, vehicles: [] });
  }
  const read = ['praha', 'rijeka'].includes(req.query.city) ? cityHistory[req.query.city].read : readVehicleHistory;
  res.json({ date, today, earliest, available: true, vehicles: await read(date) });
}));

// Registracija, garaža i model autobusa iz javnog popisa flote; ZET ID autobusa je broj vozila
app.get('/api/vehicle-history/fleet/:zetId', slowLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { zetId } = req.params;
  if (!/^\d{1,8}$/.test(zetId)) return res.sendStatus(400);
  const empty = { registrationNumber: null, depot: null, model: null };
  if ((await readDashboardSettings()).hideLiveVehicles) return res.json(empty);
  if (req.query.city === 'rijeka') return res.json({ ...empty, ...rijekaBus(zetId) });
  const entry = await getBusFleetEntry(zetId);
  res.json(entry ? { registrationNumber: entry.registrationNumber ?? null, depot: entry.depot ?? null, model: entry.model ?? null } : empty);
}));

// Gradovi po voznom redu učitavaju se na prvi zahtjev; grad je dio adrese ili početak oznake vozila
app.use('/api', (req, res, next) => {
  const cityId = req.path.split('/').map(part => part.replace(/-plan-.*$/, '')).find(timetables.has);
  if (!cityId) return next();
  if (!trialSite(req) || !liveDelays[cityId]) return res.status(404).json({ error: 'Mreža nije pronađena' });
  timetables.ready(cityId).then(() => next(), next);
});

app.get('/api/vehicles/:cityId', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, vehiclesLimiter, asyncRoute(async (req, res) => {
  const { cityId } = req.params;

  if (cityId === 'hzpp') return res.json({ status: 'unavailable', message: 'HŽPP objavljuje statički vozni red; live lokacije nisu dostupne.', vehicles: [], lastUpdate: Date.now(), source: 'HŽPP GTFS' });
  if (cityId === 'beograd') return res.json({ status: 'unavailable', message: 'Dostupan je službeni statički GTFS vozni red Beograda. Javni GTFS-Realtime feed vozila nije pronađen.', vehicles: [], lastUpdate: beogradLastUpdate?.getTime() ?? Date.now(), source: 'Beograd GTFS Static' });
  if (!['zagreb', 'rijeka'].includes(cityId) && !timetables.has(cityId) && !(cityId === 'praha' && prahaEnabled)) {
    return res.json({
      status: 'unavailable',
      message: 'Podaci za ovaj grad nisu dostupni',
      vehicles: []
    });
  }

  if ((await readDashboardSettings()).hideLiveVehicles) {
    return res.json({ status: 'unavailable', maintenance: true, vehicles: [], lastUpdate: Date.now() });
  }
  if (cityId !== 'zagreb' && !cityLoaded(cityId)) {
    return res.json({ status: 'unavailable', message: 'Vozni red se još učitava.', vehicles: [], lastUpdate: Date.now() });
  }
  const realtime = await cityRealtime(cityId);

  if (realtime === null) {
    return res.json({
      status: 'unavailable',
      message: timetables.has(cityId) ? 'Položaji su po voznom redu.' : 'GTFS-Realtime feed nije dostupan',
      vehicles: [],
      // Odvojeno od `vehicles`: starije aplikacije ne smiju ih prikazati kao vozila uživo
      predicted: plannedVehicles(cityId),
      lastUpdate: Date.now()
    });
  }

  // Uz kašnjenja uživo ostaju i vožnje za koje ih izvor nema, odvojeno i označeno kao vozni red
  const predicted = liveDelays[cityId] ? plannedVehicles(cityId).filter(({ source }) => source === 'gtfs') : [];
  const jams = realtime.jams?.length ? await visibleJams(realtime.jams) : [];
  res.set({
    'Cache-Control': 'public, max-age=0, s-maxage=5',
    'Cloudflare-CDN-Cache-Control': 'public, max-age=5'
  }).json({
    status: 'live',
    message: `Prikazano ${realtime.vehicles.length} vozila uživo`,
    vehicles: cityId === 'zagreb' ? currentPositions(realtime.vehicles) : realtime.vehicles,
    ...(jams.length && { jams }),
    ...(predicted.length && { predicted }),
    staleVehiclesDropped: realtime.staleVehiclesDropped,
    lastUpdate: { praha: prahaRealtime, rijeka: rijekaRealtime, ...liveDelays }[cityId]?.state.time ?? realtimeCacheTime,
    // Kad je ZET složio podatke; razlika do lastUpdate je put do nas
    ...(realtime.feedTime && { feedTime: realtime.feedTime }),
    source: 'gtfs-realtime'
  });
}));

app.use('/api', apiLimiter);
app.use('/api/vehicle-photos', publicVehiclePhotos);
function useAuthSession(req, res, next) {
  const middleware = getAuthenticationSessionMiddleware();
  return middleware ? middleware(req, res, next) : next();
}

const reportLimit = {
  windowMs: 10 * 60 * 1000,
  message: { error: 'Previše prijava. Pokušajte kasnije.' },
  standardHeaders: true,
  legacyHeaders: false
};
// Transitly Plus: otključava se jednokratnom kupnjom (designPayments.js) na potvrđenom računu
async function requirePlus(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (plusFree()) return next();
  try {
    const user = await User.findById(req.session.userId).select('emailVerified +premiumDesignPurchasedAt').lean();
    if (!user?.emailVerified || !user.premiumDesignPurchasedAt) return res.status(403).json({ error: 'Transitly Plus nije otključan.' });
    next();
  } catch (error) { next(error); }
}

// Dok je Plus besplatan, rute ne traže prijavu
const plusAccess = [useAuthSession, (req, res, next) => plusFree() ? next() : requireAuth(req, res, next), requirePlus];

app.get('/api/plus/punctuality', ...plusAccess, asyncRoute(async (req, res) => {
  res.json(await plusData.readPunctuality());
}));

// Potvrda o kašnjenju: popis vožnji koje su kasnile i izdavanje koda (stranica /potvrda/:kod)
app.get('/api/zagreb/delays', slowLimiter, asyncRoute(async (req, res) => {
  const { line, day } = req.query;
  if (typeof line !== 'string' || !/^[A-Za-z0-9-]{1,16}$/.test(line) || !recentDays().includes(day)) return res.sendStatus(400);
  if (!process.env.MONGODB_URI) return res.status(503).json({ error: 'Potvrde trenutačno nisu dostupne.' });
  res.set('Cache-Control', 'no-store').json({ trips: await delayCertificates.list(line, day) });
}));
app.post('/api/zagreb/delay-certificates', requireTrustedOrigin, rateLimit({ ...reportLimit, limit: 30 }), asyncRoute(async (req, res) => {
  const { day, tripId } = req.body ?? {};
  if (day !== undefined && !recentDays().includes(day) || !validTripId(tripId)) return res.sendStatus(400);
  if (!process.env.MONGODB_URI) return res.status(503).json({ error: 'Potvrde trenutačno nisu dostupne.' });
  const certificate = await delayCertificates.issue(day, tripId, id => {
    const stops = tripStopsFor(gtfsData, id), seconds = tripScheduleSeconds(gtfsData, id, stops);
    return stops.flatMap(stop => seconds.has(stop.sequence) ? [{ name: gtfsData.stopsById.get(stop.id)?.stop_name ?? '', seconds: seconds.get(stop.sequence) }] : []);
  });
  if (!certificate) return res.status(404).json({ error: 'Za ovu vožnju još nije zabilježeno kašnjenje od barem 5 minuta. Pokušaj ponovno za minutu.' });
  res.set('Cache-Control', 'no-store').status(201).json(certificate);
}));

// Bajs (javni bicikli Zagreb): stanice i slobodni bicikli, osvježeno najviše jednom u minuti
app.get('/api/bikes/zagreb', asyncRoute(async (req, res) => {
  const payload = await bikeStations();
  if (!payload) return res.status(503).json({ error: 'Podaci o biciklima trenutačno nisu dostupni.' });
  res.set('Cache-Control', 'public, max-age=60').json(payload);
}));

const liveTrains = createTrainFeed();
const trainPaths = createTrainPaths(join(homedir(), 'transitly-cache', 'train-paths')); // izvan aplikacije: objava nove verzije briše njezinu mapu
app.get('/api/trains', vehiclesLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if ((await readDashboardSettings()).hideLiveVehicles) return res.status(503).json({ error: 'Prikaz vozila uživo trenutačno je isključen.' });
  const payload = await liveTrains();
  if (!payload) return res.status(503).json({ error: 'Položaji vlakova trenutačno nisu dostupni.' });
  void trainPaths.want(payload.trains);
  // `path` šaljemo tek kad je putanja spremna, da je karta ne traži uzalud
  res.json({ ...payload, trains: payload.trains.map(train => ({ ...train, path: trainPaths.has(train.path) ? train.path : null })) });
}));
// Detalji samo za vlakove i vozila koji upravo voze, pa posjetitelj ne može slati proizvoljne upite izvoru
const trainDetails = createTrainDetails();
const trainDetailRoute = (find, load) => asyncRoute(async (req, res) => {
  const hidden = (await readDashboardSettings()).hideLiveVehicles;
  const found = hidden ? null : find((await liveTrains())?.trains ?? [], req.params.id);
  if (!found) return res.status(404).json({ error: 'Vlak trenutačno nije na karti.' });
  res.set('Cache-Control', 'private, max-age=60').json(await load(found));
});
app.get('/api/trains/details/:id', vehiclesLimiter, trainDetailRoute((trains, id) => trains.find(train => train.id === id), trainDetails.train));
app.get('/api/trains/vehicles/:id', vehiclesLimiter, trainDetailRoute((trains, id) => trains.flatMap(train => train.vehicles).find(vehicle => vehicle.number && vehicle.number === id), trainDetails.vehicle));
app.get('/api/trains/paths/:id', (req, res) => {
  if (!trainPaths.has(req.params.id)) return res.status(404).json({ error: 'Putanja nije dostupna.' });
  res.sendFile(trainPaths.file(req.params.id), { immutable: true, maxAge: '30d' });
});

// Javni popis rijetkih vozila (za kolekciju): samo ZET ID, vrsta i model
app.get('/api/rare-vehicles', asyncRoute(async (req, res) => {
  const rows = await listRareVehicles().catch(() => []);
  res.set('Cache-Control', 'public, max-age=300').json(rows.filter(row => row.rare !== false)
    .map(row => ({ zetId: String(row._id), type: row.type, model: row.model || null })));
}));

// Zagreb u 24 sata: tragovi svih vozila za dan; završeni dani se ne mijenjaju, današnji se osvježava svakih 10 min
const dayReplayCache = new Map();
app.get('/api/plus/day', heavyLimiter, ...plusAccess, asyncRoute(async (req, res) => {
  const day = String(req.query.day ?? '');
  if (!validDay(day)) return res.status(400).json({ error: 'Neispravan datum.' });
  const today = zagrebDateParts(new Date());
  const isToday = day === `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
  let cached = dayReplayCache.get(day);
  if (!cached || (isToday && Date.now() - cached.at > 10 * 60_000)) {
    cached = { at: Date.now(), json: JSON.stringify({ day, vehicles: await plusData.readDay(day) }) };
    if (dayReplayCache.size >= 2) dayReplayCache.delete(dayReplayCache.keys().next().value);
    dayReplayCache.set(day, cached);
  }
  res.type('application/json').send(cached.json);
}));

app.get('/api/plus/line/:line', ...plusAccess, asyncRoute(async (req, res) => {
  const { line } = req.params;
  if (!/^[A-Za-z0-9-]{1,16}$/.test(line)) return res.status(400).json({ error: 'Neispravna linija.' });
  res.json(await plusData.readLine(line));
}));

app.get('/api/plus/track/:zetId', ...plusAccess, asyncRoute(async (req, res) => {
  const { zetId } = req.params;
  const day = String(req.query.day ?? '');
  if (!validZetId(zetId) || !validDay(day)) return res.status(400).json({ error: 'Neispravan ZET ID ili datum.' });
  res.json(await plusData.readTrack(zetId, day));
}));

app.post('/api/auth/vehicle-reports', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, requireTrustedOrigin, rateLimit({ ...reportLimit, limit: 30 }), useAuthSession, requireAuth,
rateLimit({ ...reportLimit, limit: 6, keyGenerator: req => req.session.userId }), asyncRoute(async (req, res) => {
  const report = req.is('application/json') && validateVehicleReport(req.body);
  if (!report) return res.status(400).json({ error: 'Odaberite vozilo i razlog prijave.' });
  if (!isAuthenticationEnabled() || (await readDashboardSettings()).hideLiveVehicles) return res.status(403).json({ error: 'Ova značajka trenutačno nije dostupna.' });
  if (await User.exists({ _id: req.session.userId, vehicleReportsBlockedUntil: { $gt: new Date() } })) {
    return res.status(403).json({ error: 'Slanje dojava privremeno je ograničeno za ovaj račun.' });
  }
  // Dojave se prikazuju po broju linije korisnicima ZET-a, pa se vozila drugih gradova ne mogu prijaviti
  if (/^(praha|rijeka)-|-plan-/.test(report.vehicleId)) return res.status(404).json({ error: 'Prijava za ovo vozilo nije moguća.' });
  const { realtime, vehicle: found } = await findLiveVehicle(report.vehicleId);
  if (!realtime) return res.status(503).json({ error: 'Podaci uživo trenutačno nisu dostupni.' });
  const vehicle = found?.tripId === report.tripId ? found : null;
  if (!vehicle || !['bus', 'tram', 'trolleybus'].includes(vehicle.type) || !/^[A-Za-z0-9-]{1,16}$/.test(vehicle.line)) {
    return res.status(404).json({ error: 'Vozilo više nije u podacima uživo.' });
  }
  if (!await recordVehicleReport(vehicle, req.session.userId, report.reason)) {
    return res.status(409).json({ error: 'Već ste prijavili ovu vožnju.' });
  }
  res.status(201).json({ message: 'Prijava je zaprimljena.' });
}));

// Moderator kojeg je odredio admin miče s karte zastoj koji to nije, npr. kolonu na ulazu u spremište
app.post('/api/auth/hidden-jams', requireTrustedOrigin, rateLimit({ ...reportLimit, limit: 60 }), useAuthSession, requireAuth, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { id, always } = req.body ?? {};
  if (typeof id !== 'string' || id.length > 100 || typeof always !== 'boolean') return res.sendStatus(400);
  if (!await User.exists({ _id: req.session.userId, jamModerator: true, emailVerified: true })) return res.status(403).json({ error: 'Nemate pravo moderirati zastoje.' });
  const jam = (await fetchRealtimeVehicles())?.jams?.find(item => item.id === id);
  if (!jam) return res.status(404).json({ error: 'Zastoja više nema.' });
  await hideJam(jam, always);
  await auditDashboard(always ? 'jam.hide_always' : 'jam.hide', jam.lines.join(', '));
  res.sendStatus(204);
}));

app.use('/api/auth', useAuthSession, attachUser, authRoutes);

// Obavijesti "vozilo stiže" (Web Push, vidi services/arrivalAlerts.js). Uređaj je određen svojim push
// endpointom, pa popis i brisanje traže endpoint u tijelu zahtjeva (ne u URL-u, da ne završi u logovima).
const pushLimit = { windowMs: 15 * 60 * 1000, standardHeaders: true, legacyHeaders: false };
const publicWatch = watch => ({
  id: String(watch._id), stopId: watch.stopId, stopName: watch.stopName, route: watch.route, tripId: watch.tripId,
  direction: watch.direction, minutes: watch.minutes, expiresAt: watch.expiresAt.getTime()
});

app.get('/api/push/public-key', asyncRoute(async (req, res) => {
  const key = await vapidPublicKey().catch(() => null);
  if (!key) return res.status(503).json({ error: 'Obavijesti trenutačno nisu dostupne.' });
  res.set('Cache-Control', 'no-cache').json({ publicKey: key });
}));

app.post('/api/push/watches', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 30 }), asyncRoute(async (req, res) => {
  const request = validWatchRequest(req.body);
  if (!request) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  if (!(await vapidPublicKey().catch(() => null))) return res.status(503).json({ error: 'Obavijesti trenutačno nisu dostupne.' });
  const result = await computeStopDepartures('zagreb', request.stopId);
  if (result.error) return res.status(result.status).json({ error: result.error });
  const now = Date.now();
  const departure = result.body.departures.find(item => item.tripId === request.tripId && item.route === request.route && !item.cancelled);
  if (!departure || departure.timestamp > now + 2 * 60 * 60 * 1000) return res.status(422).json({ error: 'Ovaj polazak više nije u voznom redu stanice.' });
  if (departure.timestamp - now <= request.minutes * 60_000) return res.status(422).json({ error: 'Vozilo je već bliže od odabranog vremena.' });

  const collection = await watchCollection();
  const { endpoint, keys } = request.subscription;
  const key = { endpoint, stopId: request.stopId, tripId: request.tripId };
  const existing = await collection.findOne(key);
  if (!existing && await collection.countDocuments({ endpoint, expiresAt: { $gt: new Date(now) } }) >= MAX_WATCHES_PER_DEVICE) {
    return res.status(409).json({ error: `Najviše ${MAX_WATCHES_PER_DEVICE} praćenja odjednom. Ukloni neko od postojećih.` });
  }
  const watch = await collection.findOneAndUpdate(key, {
    $set: {
      keys, minutes: request.minutes, stopName: request.stopName || result.body.stop.name, route: request.route,
      direction: request.direction, type: request.type, language: request.language, expiresAt: watchExpiry(departure.timestamp, now)
    },
    $setOnInsert: { createdAt: new Date(now) }
  }, { upsert: true, returnDocument: 'after' });
  res.status(existing ? 200 : 201).json({ watch: publicWatch(watch) });
}));

app.post('/api/push/watches/list', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 120 }), asyncRoute(async (req, res) => {
  const endpoint = validEndpoint(req.body?.endpoint);
  if (!endpoint) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  if (!process.env.MONGODB_URI) return res.json({ watches: [] });
  const collection = await watchCollection();
  const watches = await collection.find({ endpoint, expiresAt: { $gt: new Date() } }).limit(MAX_WATCHES_PER_DEVICE * 2).toArray();
  res.set('Cache-Control', 'no-store').json({ watches: watches.map(publicWatch) });
}));

app.post('/api/push/watches/delete', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 60 }), asyncRoute(async (req, res) => {
  const endpoint = validEndpoint(req.body?.endpoint);
  const id = req.body?.id;
  if (!endpoint || (id !== undefined && (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)))) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  const collection = await watchCollection();
  // Bez id-a brišu se sva praćenja uređaja (npr. kad korisnik ukine dozvolu za obavijesti)
  await (id ? collection.deleteOne({ _id: new mongoose.Types.ObjectId(id), endpoint }) : collection.deleteMany({ endpoint }));
  res.sendStatus(204);
}));

setInterval(() => {
  if (!gtfsLoaded) return;
  void checkArrivalWatches(async stopId => {
    const result = await computeStopDepartures('zagreb', stopId);
    return result.error ? null : result.body.departures.filter(departure => !departure.cancelled);
  }).catch(error => console.error('[Arrival alerts]', error.name));
}, 30_000).unref();

// "Javi mi kad trebam krenuti" (services/leaveAlerts.js)
const publicLeaveAlert = alert => ({ id: String(alert._id), name: alert.name, arriveBy: alert.arriveBy, days: alert.days, date: alert.date });
app.post('/api/push/leave-alerts', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 20 }), rateLimit({ ...pushLimit, windowMs: 86_400_000, limit: 60 }), asyncRoute(async (req, res) => {
  const request = validLeaveAlert(req.body);
  if (!request) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  if (!process.env.MONGODB_URI || !(await vapidPublicKey().catch(() => null))) return res.status(503).json({ error: 'Obavijesti trenutačno nisu dostupne.' });
  const alert = newLeaveAlert(request, Date.now(), zagrebCalendar);
  if (!alert) return res.status(422).json({ error: 'Odabrano vrijeme je već prošlo.' });
  const collection = await leaveAlertCollection();
  if (await collection.countDocuments({ endpoint: alert.endpoint }) >= MAX_ALERTS_PER_DEVICE) {
    return res.status(409).json({ error: `Najviše ${MAX_ALERTS_PER_DEVICE} podsjetnika za polazak. Ukloni neki od postojećih.` });
  }
  const { insertedId } = await collection.insertOne(alert);
  res.status(201).json({ alert: publicLeaveAlert({ ...alert, _id: insertedId }) });
}));
app.post('/api/push/leave-alerts/list', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 120 }), asyncRoute(async (req, res) => {
  const endpoint = validEndpoint(req.body?.endpoint);
  if (!endpoint) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  if (!process.env.MONGODB_URI) return res.json({ alerts: [] });
  res.set('Cache-Control', 'no-store').json({ alerts: (await (await leaveAlertCollection()).find({ endpoint }).limit(10).toArray()).map(publicLeaveAlert) });
}));
app.post('/api/push/leave-alerts/delete', requireTrustedOrigin, rateLimit({ ...pushLimit, limit: 60 }), asyncRoute(async (req, res) => {
  const endpoint = validEndpoint(req.body?.endpoint), id = req.body?.id;
  if (!endpoint || typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  await (await leaveAlertCollection()).deleteOne({ _id: new mongoose.Types.ObjectId(id), endpoint });
  res.sendStatus(204);
}));
setInterval(() => {
  if (gtfsLoaded) void checkLeaveAlerts(planJourney, zagrebCalendar).catch(error => console.error('[Leave alerts]', error.name));
}, 30_000).unref();

// ZET-ove obavijesti s njegove stranice; stižu s laptopa svakih 10 minuta
app.get('/api/zagreb/news', (req, res) => {
  const items = zetPush.news();
  res.set('Cache-Control', items ? 'public, max-age=120' : 'no-store').json({ available: items !== null, items: items ?? [] });
});

app.get('/api/announcement', asyncRoute(async (req, res) => {
  const audience = ['hzpp', 'praha', 'rijeka', ...TIMETABLE_CITIES.map(({ id }) => id)].includes(req.query.audience) ? req.query.audience : 'zet';
  const options = await readDashboardSettings();
  const [announcement, vehicleNotices, bulletins] = await Promise.all([
    audience === 'zet' ? readAnnouncement() : null,
    audience === 'zet' && !options.pauseReports ? readVehicleNotices().catch(() => []) : [],
    listBulletins(audience).catch(() => [])
  ]);
  // Obavijesti o smetnjama iz ZET-ova feeda (iz zadnjeg čitanja; ne pokreću novo dohvaćanje)
  const feedAlerts = audience === 'zet' && realtimeCache?.alerts ? realtimeCache.alerts.filter(alert => alert.expiresAt > new Date()) : [];
  res.set('Cache-Control', 'no-store').json({ announcement, vehicleNotices, bulletins: [...feedAlerts, ...bulletins] });
}));

const feedbackLimit = { windowMs: 60 * 60 * 1000, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Previše prijava. Pokušajte kasnije.' } };
// Prijave grešaka i kvarova šalju samo prijavljeni korisnici s potvrđenim emailom; admin vidi tko je prijavio
async function verifiedReporter(req, res) {
  const user = await User.findById(req.session.userId).select('email emailVerified').lean();
  if (!user?.emailVerified) { res.status(403).json({ error: 'Potvrdite email adresu prije prijave.' }); return null; }
  return user;
}

app.post('/api/feedback', requireTrustedOrigin, useAuthSession, requireAuth, rateLimit({ ...feedbackLimit, limit: 5, keyGenerator: req => req.session.userId }),
  rateLimit({ ...feedbackLimit, limit: 100, keyGenerator: () => 'feedback' }), asyncRoute(async (req, res) => {
    const { category, area } = req.body ?? {};
    const text = cleanText(req.body?.text, 600);
    const vehicleId = category === 'vehicle' && /^\d{1,8}$/.test(String(req.body?.vehicleId ?? '')) ? String(req.body.vehicleId) : null;
    if (!req.is('application/json') || !['map', 'search', 'data', 'vehicle', 'other'].includes(category) ||
      !['zet', 'hzpp', 'other'].includes(area) || !text || text.length < 10) {
      return res.status(400).json({ error: 'Opišite problem u 10 do 600 znakova.' });
    }
    const user = await verifiedReporter(req, res);
    if (!user) return;
    const now = new Date();
    const { insertedId } = await (await feedbackCollection()).insertOne({
      category, area, text, vehicleId, userId: String(user._id), email: user.email,
      state: 'open', createdAt: now, expiresAt: new Date(+now + 30 * 86400_000)
    });
    res.set('Cache-Control', 'no-store').status(201).json({ id: String(insertedId), message: 'Prijava je zaprimljena.' });
  }));

// Jedna fotografija uz vlastitu prijavu, unutar 15 minuta; sprema se smanjena (do 1280 px, WebP) i briše s prijavom
app.post('/api/feedback/:id/photo', requireTrustedOrigin, useAuthSession, requireAuth, rateLimit({ ...feedbackLimit, limit: 5, keyGenerator: req => req.session.userId }),
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }), asyncRoute(async (req, res) => {
    if (!/^[a-f0-9]{24}$/.test(req.params.id) || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Pošaljite fotografiju (JPEG, PNG ili WebP).' });
    const feedback = await feedbackCollection();
    const filter = { _id: new mongoose.Types.ObjectId(req.params.id), userId: String(req.session.userId), photoBytes: { $exists: false },
      createdAt: { $gt: new Date(Date.now() - 15 * 60_000) } };
    if (!await feedback.countDocuments(filter, { limit: 1 })) return res.status(404).json({ error: 'Prijava nije pronađena.' });
    let photo;
    try {
      // Preglednik šalje najviše 1600 px; manja granica čuva memoriju poslužitelja (512 MB) pri dekodiranju
      photo = await sharp(req.body, { limitInputPixels: 4_000_000, failOn: 'warning' }).timeout({ seconds: 20 }).autoOrient()
        .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    } catch { return res.status(400).json({ error: 'Fotografiju nije moguće pročitati.' }); }
    await feedback.updateOne(filter, { $set: { photo, photoBytes: photo.length } });
    res.set('Cache-Control', 'no-store').status(201).json({ message: 'Fotografija je dodana.' });
  }));

function publicStatus(options) {
  return {
    message: options.statusMessage,
    siteClosed: options.siteClosed === true,
    services: {
      zetLive: { state: options.hideLiveVehicles ? 'maintenance' : rtFeedStatus === 'unknown' ? 'unknown' : rtFeedStatus === 'active' ? 'available' : 'unavailable', updatedAt: realtimeCacheTime || null },
      zetTimetable: { state: gtfsLoaded ? (gtfsLoadError ? 'degraded' : 'available') : gtfsLoadError ? 'unavailable' : 'unknown', updatedAt: lastGtfsUpdate },
      hzppSearch: { state: hzppSearchError ? 'unavailable' : hzppSearchLastSuccess ? 'available' : 'unknown', updatedAt: hzppSearchLastSuccess }
    }
  };
}
app.get('/api/transit-status', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store').json(publicStatus(await readDashboardSettings()));
}));

// Gradovi
app.get('/api/cities', (req, res) => {
  res.json([{
    id: 'zagreb',
    name: 'Zagreb',
    operator: 'ZET',
    center: [45.8150, 15.9819],
    zoom: 12,
    status: 'active',
    hasRealtime: true,
    supportedTypes: ['bus', 'tram']
  }, {
    id: 'rijeka',
    name: 'Rijeka',
    operator: 'Autotrolej',
    center: [45.3335, 14.4350],
    zoom: 13,
    status: 'active',
    hasRealtime: true,
    supportedTypes: ['bus']
  }, ...(trialSite(req) ? TRIAL_CITIES : []).map(({ id, name, operator, center, trams }) => ({
    id, name, operator, center, zoom: 13, status: 'active', hasRealtime: true, supportedTypes: trams ? ['bus', 'tram'] : ['bus']
  })), ...(!prahaEnabled ? [] : [{
    id: 'praha',
    name: 'Praha',
    operator: 'PID',
    center: [50.0833, 14.4244],
    zoom: 12,
    status: 'active',
    hasRealtime: true,
    supportedTypes: ['bus', 'tram', 'trolleybus']
  }])]);
});

// Stajališta s barem jednim polaskom u voznom redu u idućih 14 dana; ostala se ne prikazuju.
function servedStopIds(data) {
  return cachedServedStopIds(data, zagrebDateParts(new Date()));
}

const stopsPayloadCache = new WeakMap();
const routesPayloadCache = new WeakMap();

// Stanice
app.get('/api/stops/:cityId', (req, res) => {
  const { cityId } = req.params;

  const data = cityData(cityId);
  if (!knownCity(cityId) || !data.stops.length) {
    return res.json({ stops: [], status: 'unavailable' });
  }

  const served = servedStopIds(data);
  const stops = served.size ? data.stops.filter(stop => served.has(String(stop.stop_id))) : data.stops;
  // Isti objekt dok se podaci ne promijene, pa se serijalizira i gzipa samo jednom
  const cacheKey = served.size ? served : data.stops;
  let payload = stopsPayloadCache.get(cacheKey);
  if (!payload) {
    payload = {
      stops: stops.map(stop => ({
        id: stop.stop_id,
        name: stop.stop_name,
        lat: parseFloat(stop.stop_lat),
        lon: parseFloat(stop.stop_lon),
        code: stop.stop_code == null ? null : String(stop.stop_code),
        wheelchairAccessible: stop.wheelchair_boarding === '1'
      })),
      status: 'loaded',
      count: stops.length
    };
    stopsPayloadCache.set(cacheKey, payload);
  }
  sendStaticJson(req, res, payload);
});

// Linije
app.get('/api/routes/:cityId', (req, res) => {
  const { cityId } = req.params;

  const data = cityData(cityId);
  if (!knownCity(cityId) || !data.routes.length) {
    return res.json({ routes: [], status: 'unavailable' });
  }

  let payload = routesPayloadCache.get(data.routes);
  if (!payload) {
    // Noćne linije tek kad je vozni red potpuno učitan, inače se odgovor ne sprema
    const ready = cityLoaded(cityId) && data.stopTimesByStop instanceof Map && data.stopTimesByStop.size > 0;
    const night = ready ? nightRouteIds(data.trips, data.stopTimesByStop) : new Set();
    payload = {
      routes: data.routes.map(route => ({
        ...(night.has(String(route.route_id)) && { night: true }),
        id: String(route.route_id),
        shortName: String(route.route_short_name ?? ''),
        longName: String(route.route_long_name ?? ''),
        type: cityId === 'hzpp' ? 'train' : ({ 0: 'tram', 11: 'trolleybus' })[Number(route.route_type)] ?? 'bus',
        color: route.route_color || null,
        textColor: route.route_text_color || null
      })),
      status: 'loaded',
      count: data.routes.length
    };
    if (ready) routesPayloadCache.set(data.routes, payload);
  }
  sendStaticJson(req, res, payload);
});

// GTFS trase
app.get('/api/shapes/:cityId', shapesLimiter, (req, res) => {
  const { cityId } = req.params;
  const data = cityData(cityId);
  const loaded = cityLoaded(cityId);
  if (!knownCity(cityId) || !loaded) {
    return res.json({ shapes: [], status: 'unavailable' });
  }

  // Trase se mijenjaju najviše jednom dnevno; privremeni odgovori se ne keširaju
  if (data.shapeResponse?.status === 'loaded') return sendStaticJson(req, res, data.shapeResponse);
  res.json(data.shapeResponse);
});

async function buildShapeResponse(data, filePath) {
  const routeByShape = new Map();
  for (const trip of data.trips) {
    if (trip.shape_id && !routeByShape.has(String(trip.shape_id))) routeByShape.set(String(trip.shape_id), String(trip.route_id));
  }
  const grouped = new Map();
  if (existsSync(filePath)) {
    const parser = parseStream({ bom: true, columns: true, skip_empty_lines: true, trim: true, relax_quotes: true });
    const input = createReadStream(filePath);
    input.on('error', error => parser.destroy(error));
    input.pipe(parser);
    for await (const point of parser) {
      const lat = Number(point.shape_pt_lat);
      const lon = Number(point.shape_pt_lon);
      if (!point.shape_id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      // Trase koje nijedna učitana vožnja ne koristi ne drže se u memoriji
      if (!routeByShape.has(point.shape_id)) continue;
      let coordinates = grouped.get(point.shape_id);
      if (!coordinates) grouped.set(point.shape_id, coordinates = []);
      coordinates.push([lat, lon, Number(point.shape_pt_sequence)]);
    }
  }
  const shapes = [...grouped].map(([id, points]) => {
    points.sort((a, b) => a[2] - b[2]);
    for (const point of points) point.pop();
    const routeId = routeByShape.get(id) || '';
    return {
      id,
      routeId,
      color: data.routesById.get(routeId)?.route_color || null,
      // Pojednostavljeno (do 1,5 m odstupanja): vozila ostaju na cesti i tračnicama i kad je karta blizu, a odgovor je znatno manji
      coordinates: simplifyShape(points, { toleranceMeters: 1.5 })
    };
  });
  if (!shapes.length) console.warn(`[GTFS Static] shapes.txt: nema trasa (datoteka ${existsSync(filePath) ? 'postoji' : 'nedostaje u arhivi'})`);
  return { shapes, status: 'loaded', count: shapes.length };
}

function tripStopsFor(data, tripId) {
  const entries = data.stopTimesByTrip?.get(String(tripId).trim()) ?? [];
  const stride = data.stopTimesByTripStride || 2;
  const stops = [];
  for (let index = 0; index + stride <= entries.length; index += stride) {
    const stop = data.stops[entries[index]];
    if (stop) stops.push({ id: String(stop.stop_id), sequence: entries[index + 1], lat: Number(stop.stop_lat), lon: Number(stop.stop_lon) });
  }
  return stops.sort((a, b) => a.sequence - b.sequence);
}

// Vozni red linije: stanice po smjeru (najduža vožnja smjera u idućim danima)
const routeStopsCache = new WeakMap();
app.get('/api/:cityId/route/:routeId/stops', (req, res) => {
  const { cityId, routeId } = req.params;
  if (!knownCity(cityId)) return res.status(404).json({ error: 'Mreža nije pronađena' });
  const data = cityData(cityId);
  // Izmišljene linije ne smiju ući u predmemoriju, inače bi je netko mogao puniti bez kraja
  if (!data.trips.length || !data.routesById?.has(routeId)) return res.json({ directions: [], status: 'unavailable' });
  const today = zagrebDateParts(new Date());
  const key = `${today.year}-${today.month}-${today.day}:${routeId}`;
  let cache = routeStopsCache.get(data.trips);
  if (!cache) routeStopsCache.set(data.trips, cache = new Map());
  if (!cache.has(key)) {
    cache.set(key, routeDirections(data, String(routeId), today).map(({ headsign, tripId }) => ({
      headsign,
      stops: tripStopsFor(data, tripId).map(entry => ({ id: entry.id, name: data.stopsById.get(entry.id)?.stop_name ?? '' }))
    })));
  }
  const directions = cache.get(key);
  res.json({ directions, status: directions.length ? 'loaded' : 'unavailable' });
});

// Koliko vozila po liniji vozi uživo u odnosu na vožnje koje po voznom redu upravo traju
let lineStatusCache = { at: 0, body: null };
app.get('/api/zagreb/line-status', asyncRoute(async (req, res) => {
  const data = cityData('zagreb');
  if (!cityLoaded('zagreb') || !(data.stopTimesByStop instanceof Map)) return res.status(503).json({ error: 'Vozni red se učitava.' });
  if (!lineStatusCache.body || Date.now() - lineStatusCache.at > 60_000) {
    let bounds = tripBoundsCache.get(data.trips);
    if (!bounds) tripBoundsCache.set(data.trips, bounds = tripBounds(data.trips.length, data.stopTimesByStop));
    const now = zagrebDateParts(new Date());
    const scheduled = scheduledTripsNow({ trips: data.trips, routesById: data.routesById, bounds,
      servicesToday: activeServicesFor(data, now), servicesYesterday: activeServicesFor(data, addCalendarDays(now, -1)),
      nowSeconds: now.hour * 3600 + now.minute * 60 + now.second });
    const realtime = await cityRealtime('zagreb').catch(() => null);
    const live = new Map();
    for (const vehicle of realtime?.vehicles ?? []) live.set(vehicle.line, (live.get(vehicle.line) ?? 0) + 1);
    const lines = {};
    for (const line of new Set([...scheduled.keys(), ...live.keys()])) lines[line] = { scheduled: scheduled.get(line) ?? 0, live: live.get(line) ?? 0 };
    lineStatusCache = { at: Date.now(), body: { lines, realtime: Boolean(realtime) } };
  }
  res.set('Cache-Control', 'public, max-age=60').json(lineStatusCache.body);
}));

// Dnevni raspored voznog reda (npr. 161/1 = 16101): sve današnje vožnje tog voznog reda, i na drugim linijama
const tripBoundsCache = new WeakMap();
const runScheduleCache = new Map();
app.get('/api/zagreb/run/:run', (req, res) => {
  const { run } = req.params;
  if (!/^\d{3,7}$/.test(run)) return res.status(400).json({ error: 'Neispravan vozni red.' });
  const data = cityData('zagreb');
  if (!cityLoaded('zagreb') || !(data.stopTimesByStop instanceof Map)) return res.status(503).json({ error: 'Vozni red se učitava.' });
  const today = zagrebDateParts(new Date());
  const key = `${today.year}-${today.month}-${today.day}:${run}`;
  let trips = runScheduleCache.get(key);
  if (!trips) {
    let bounds = tripBoundsCache.get(data.trips);
    if (!bounds) tripBoundsCache.set(data.trips, bounds = tripBounds(data.trips.length, data.stopTimesByStop));
    trips = runSchedule({ trips: data.trips, routesById: data.routesById, stopsById: data.stopsById, bounds, activeServices: activeServicesFor(data, today), run });
    if (runScheduleCache.size > 500) runScheduleCache.clear();
    runScheduleCache.set(key, trips);
  }
  res.set('Cache-Control', 'public, max-age=600').json({ run, trips });
});

/** Vozilo uživo po id-u, s vožnjama njegove mreže: id-jevi praških i riječkih vozila počinju oznakom grada. */
async function findLiveVehicle(vehicleId) {
  if (String(vehicleId).startsWith('plan-')) {
    for (const cityId of ['zagreb', 'rijeka', ...(prahaEnabled ? ['praha'] : [])]) {
      const vehicle = plannedVehicles(cityId).find(item => item.id === vehicleId);
      if (vehicle) return { realtime: { tripUpdatesByStop: new Map(), delayByTrip: new Map() }, data: cityData(cityId), vehicle };
    }
    return { realtime: {} };
  }
  const [, timetableCity] = /^([a-z]+)-plan-/.exec(vehicleId) ?? [];
  if (timetables.has(timetableCity)) {
    const realtime = await cityRealtime(timetableCity) ?? { tripUpdatesByStop: new Map(), delayByTrip: new Map() };
    return { realtime, data: cityData(timetableCity), vehicle: plannedVehicles(timetableCity).find(item => item.id === vehicleId) };
  }
  const cityId = /^(praha|rijeka)-/.exec(vehicleId)?.[1] ?? 'zagreb';
  const realtime = await cityRealtime(cityId);
  return { realtime, data: cityData(cityId), vehicle: realtime?.vehicles.find(item => item.id === vehicleId) };
}

app.get('/api/vehicle/:vehicleId/registration', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { vehicleId } = req.params;
  if (!/^[\w.-]{1,100}$/.test(vehicleId)) return res.sendStatus(400);
  const empty = { registrationNumber: null, source: null, depot: null, model: null };
  if ((await readDashboardSettings()).hideLiveVehicles) return res.json(empty);
  if (vehicleId.startsWith('praha-')) {
    const { vehicle } = await findLiveVehicle(vehicleId);
    const info = vehicle ? await golemioVehicleInfo(vehicleId.slice('praha-'.length)) : null;
    return res.json({ ...empty, model: info?.model ?? null, operator: info?.operator ?? null, airConditioned: info?.airConditioned ?? null, usbChargers: info?.usbChargers ?? null });
  }
  const realtime = await fetchRealtimeVehicles();
  const vehicle = realtime?.vehicles.find(item => item.id === vehicleId);
  if (!vehicle || vehicle.type !== 'bus') return res.json(empty);
  const fleetEntry = vehicle.zetId ? await getBusFleetEntry(vehicle.zetId) : null;
  const registrationNumber = vehicle.registrationNumber || fleetEntry?.registrationNumber || null;
  res.json({
    registrationNumber,
    source: vehicle.registrationNumber ? 'zet' : registrationNumber ? 'autobusi.org' : null,
    depot: fleetEntry?.depot ?? null,
    model: fleetEntry?.model ?? null
  });
}));

app.get('/api/vehicle/:vehicleId', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if ((await readDashboardSettings()).hideLiveVehicles) return res.status(503).json({ error: 'Lokacije vozila privremeno su skrivene.' });
  const { realtime, data, vehicle } = await findLiveVehicle(req.params.vehicleId);
  if (!realtime) return res.status(503).json({ error: 'Podaci uživo trenutačno nisu dostupni.' });
  if (!vehicle) return res.status(404).json({ error: 'Vozilo više nije u podacima uživo.' });

  const entries = data.stopTimesByTrip?.get(String(vehicle.tripId ?? '').trim()) ?? [];
  const stops = [];
  for (let index = 0; index < entries.length; index += 2) {
    const stop = data.stops[entries[index]];
    stops.push({ id: String(stop.stop_id), name: stop.stop_name, sequence: entries[index + 1], lat: Number(stop.stop_lat), lon: Number(stop.stop_lon) });
  }
  stops.sort((a, b) => a.sequence - b.sequence);

  let currentSequence = stops.some(stop => stop.sequence === vehicle.currentStopSequence)
    ? vehicle.currentStopSequence : null;
  if (currentSequence === null && vehicle.currentStopId) {
    const matchingStops = stops.filter(stop => stop.id === vehicle.currentStopId);
    if (matchingStops.length === 1) currentSequence = matchingStops[0].sequence;
  }
  const reportedSequence = currentSequence;
  currentSequence ??= estimateNextStop(stops, vehicle.source === 'realtime' && data === gtfsData ? currentPositions([vehicle])[0] : vehicle);
  const atStop = reportedSequence !== null &&
    vehicle.currentStatus === GtfsRealtimeBindings.transit_realtime.VehiclePosition.VehicleStopStatus.STOPPED_AT;
  const withStatus = stops.map(({ id, name, sequence }) => ({
    id, name, sequence,
    status: currentSequence === null ? 'unknown' :
      sequence < currentSequence ? 'passed' :
        atStop && sequence === currentSequence ? 'current' : 'upcoming'
  }));
  res.json({
    ...vehicle,
    progressSource: vehicle.source === 'gtfs' ? 'scheduled' : reportedSequence !== null ? 'live' : currentSequence !== null ? 'estimated' : 'unavailable',
    stops: currentSequence === null ? withStatus : tripEtas(vehicle, withStatus, realtime, data),
    // Zašto vožnja nema stanica: vidljivo u prozoru vozila, bez pristupa logu servera
    ...(stops.length ? {} : { timetableDiagnostic: {
      tripId: vehicle.tripId ?? null,
      tripInTimetable: data.tripsById?.has(String(vehicle.tripId ?? '').trim()) ?? false,
      indexedTrips: data.stopTimesByTrip?.size ?? 0,
      timetableLoadedAt: data === prahaData ? prahaLastUpdate : data === rijekaData ? rijekaLastUpdate : lastGtfsUpdate,
      timetableError: data === prahaData ? prahaLoadError : data === rijekaData ? rijekaLoadError : gtfsLoadError
    } })
  });
}));

// Procjena dolaska na stanice koje vozilo još nije prošlo (vidi services/tripEta.js)
const tripIndexCache = new WeakMap();
function tripScheduleSeconds(data, tripId, stops) {
  let indexes = tripIndexCache.get(data.trips);
  if (!indexes) tripIndexCache.set(data.trips, indexes = new Map(data.trips.map((trip, index) => [String(trip.trip_id), index])));
  const tripIndex = indexes.get(String(tripId));
  const seconds = new Map();
  if (tripIndex === undefined || !(data.stopTimesByStop instanceof Map)) return seconds;
  for (const stop of stops) {
    const entries = data.stopTimesByStop.get(stop.id);
    if (!entries) continue;
    for (let index = 0; index < entries.length; index += 3) {
      if (entries[index] === tripIndex && entries[index + 2] === stop.sequence) { seconds.set(stop.sequence, entries[index + 1]); break; }
    }
  }
  return seconds;
}

function tripEtas(vehicle, stops, realtime, data) {
  const tripId = String(vehicle.tripId ?? '').trim();
  const upcoming = stops.filter(stop => stop.status !== 'passed');
  const seconds = tripScheduleSeconds(data, tripId, upcoming);
  const reference = seconds.get(upcoming[0]?.sequence);
  if (reference === undefined) return stops.map(stop => ({ ...stop, eta: null, etaSource: null }));
  const now = Date.now();
  const today = zagrebDateParts(new Date(now));
  const dayResolvers = [today, addCalendarDays(today, -1)].map(date => daySeconds => {
    const wall = new Date(Date.UTC(date.year, date.month - 1, date.day) + daySeconds * 1000);
    return zagrebTimeToEpoch({
      year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate(),
      hour: wall.getUTCHours(), minute: wall.getUTCMinutes(), second: wall.getUTCSeconds()
    });
  });
  return tripStopEtas({
    stops,
    scheduled: resolveServiceDay(seconds, reference, dayResolvers, now),
    stopUpdate: stopId => realtime.tripUpdatesByStop.get(`${tripId}:${stopId}`),
    tripDelay: realtime.delayByTrip.get(tripId) ?? vehicle.delaySeconds ?? null,
    now
  });
}

// Stanice na kojima staje putovanje
app.get('/api/:cityId/trip/:tripId/stops', (req, res) => {
  const { cityId, tripId } = req.params;
  if (!knownCity(cityId)) return res.status(404).json({ error: 'Mreža nije pronađena' });
  const data = cityData(cityId);
  const stops = tripStopsFor(data, tripId).map(entry => {
    const stop = data.stopsById.get(entry.id);
    return {
      id: entry.id,
      name: stop?.stop_name ?? '',
      lat: entry.lat,
      lon: entry.lon,
      code: stop?.stop_code == null ? null : String(stop.stop_code),
      wheelchairAccessible: stop?.wheelchair_boarding === '1',
      sequence: entry.sequence
    };
  }).filter(stop => Number.isFinite(stop.lat) && Number.isFinite(stop.lon));
  res.json({ stops, status: stops.length ? 'loaded' : 'unavailable' });
});

const activeServiceCache = new WeakMap();
function activeServicesFor(data, date) {
  const ymd = `${date.year}${String(date.month).padStart(2, '0')}${String(date.day).padStart(2, '0')}`;
  let byDate = activeServiceCache.get(data.calendar);
  if (!byDate) activeServiceCache.set(data.calendar, byDate = new Map());
  const cached = byDate.get(ymd);
  if (cached) return cached;
  const weekday = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()];
  const active = new Set(data.calendar.filter(x => ymd >= String(x.start_date) && ymd <= String(x.end_date) && String(x[weekday]) === '1').map(x => String(x.service_id)));
  for (const row of data.calendarDates.filter(x => String(x.date) === ymd)) {
    if (String(row.exception_type) === '1') active.add(String(row.service_id));
    else active.delete(String(row.service_id));
  }
  if (byDate.size >= 8) byDate.delete(byDate.keys().next().value);
  byDate.set(ymd, active);
  return active;
}

// Polasci sa stanice
app.get('/api/:cityId/stop/:stopId/departures', asyncRoute(async (req, res) => {
  const result = await recentDepartures(req.params.cityId, req.params.stopId);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result.body);
}));

// Navala na istu stanicu računa polaske jednom u 5 s, a ne za svaki zahtjev
const departuresCache = new Map();
function recentDepartures(cityId, stopId) {
  if (!knownCity(cityId) || !cityData(cityId).stopsById?.has(stopId)) return computeStopDepartures(cityId, stopId);
  const key = `${cityId}:${stopId}`, kept = departuresCache.get(key);
  if (kept && Date.now() - kept.at < (shield.overloaded() ? 60_000 : 5000)) return kept.result;
  const entry = { at: Date.now(), result: computeStopDepartures(cityId, stopId) };
  entry.result.then(result => { if (result.error) departuresCache.delete(key); }, () => departuresCache.delete(key));
  departuresCache.delete(key); departuresCache.set(key, entry);
  if (departuresCache.size > 200) departuresCache.delete(departuresCache.keys().next().value);
  return entry.result;
}

const LIVE_MATCH_WINDOW_MS = 3 * 60 * 60 * 1000;

/** Polasci sa stanice (vozni red, uživo i procjena); koriste ga API i obavijesti o dolasku vozila. */
async function computeStopDepartures(cityId, stopId) {
  const data = cityData(cityId);
  const loaded = cityLoaded(cityId);

  if (!knownCity(cityId)) return { status: 404, error: 'Mreža nije pronađena' };
  if (!loaded) return { status: 503, error: 'GTFS podaci nisu učitani' };

  const stop = data.stopsById.get(stopId);
  if (!stop) return { status: 404, error: 'Stanica nije pronađena' };

  const now = Date.now();
  const dateKey = date => `${date.year}${String(date.month).padStart(2, '0')}${String(date.day).padStart(2, '0')}`;
  const activeServicesOn = date => activeServicesFor(data, date);
  const today = zagrebDateParts(new Date(now));
  const serviceDays = [today, addCalendarDays(today, -1)].map(date => ({ date, active: activeServicesOn(date) }));
  const { tripsById, routesById } = data;
  const realtime = !(await readDashboardSettings()).hideLiveVehicles ? await cityRealtime(cityId) : null;
  const stopLat = Number(stop.stop_lat);
  const stopLon = Number(stop.stop_lon);
  const departures = [];
  for (const st of stopTimesForStop(data, stopId)) {
    if (!st.departure_time) continue;
    const trip = tripsById.get(String(st.trip_id));
    if (!trip) continue;
    const [rawHour, minute, second] = String(st.departure_time).split(':').map(Number);
    if (![rawHour, minute, second].every(Number.isFinite)) continue;
    for (const serviceDay of serviceDays) {
      if (!serviceDay.active.has(String(trip.service_id))) continue;
      const wallTime = new Date(Date.UTC(serviceDay.date.year, serviceDay.date.month - 1, serviceDay.date.day) + (rawHour * 3600 + minute * 60 + second) * 1000);
      const scheduledAt = zagrebTimeToEpoch({
        year: wallTime.getUTCFullYear(), month: wallTime.getUTCMonth() + 1, day: wallTime.getUTCDate(),
        hour: wallTime.getUTCHours(), minute: wallTime.getUTCMinutes(), second: wallTime.getUTCSeconds()
      });
      if (scheduledAt > now + 24 * 60 * 60 * 1000) continue;
      const tripId = String(st.trip_id);
      const cancelled = Boolean(realtime?.cancelledTrips.has(tripId));
      const route = routesById.get(String(trip.route_id));
      const routeType = Number(route?.route_type);
      const type = ({ 0: 'tram', 3: 'bus', 11: 'trolleybus' })[routeType] ?? 'unknown';
      const stopUpdate = realtime?.tripUpdatesByStop.get(`${tripId}:${stopId}`);
      if (stopUpdate?.scheduleRelationship === 6) continue;

      let timestamp = scheduledAt;
      let source = 'scheduled';
      // Ista vožnja može biti u voznom redu i danas i jučer (isti trip_id); podatak uživo pripada samo
      // primjerku čije je planirano vrijeme blizu predviđenog, inače bi jučerašnji primjerak dobio "kašnjenje" od 24 h
      if (!cancelled && stopUpdate && stopUpdate.scheduleRelationship !== 7) {
        if (stopUpdate.timestamp !== null && Number.isFinite(stopUpdate.timestamp)) {
          if (Math.abs(stopUpdate.timestamp - scheduledAt) <= LIVE_MATCH_WINDOW_MS) {
            timestamp = stopUpdate.timestamp;
            source = 'live';
          }
        } else if (stopUpdate.delay !== null && Number.isFinite(Number(stopUpdate.delay)) && Math.abs(Number(stopUpdate.delay)) * 1000 <= LIVE_MATCH_WINDOW_MS) {
          timestamp = scheduledAt + Number(stopUpdate.delay) * 1000;
          source = 'live';
        }
      }

      const vehicle = source === 'scheduled' && !cancelled ? realtime?.vehiclesByTrip.get(tripId) : null;
      const stopSequence = Number(st.stop_sequence);
      if (vehicle && stopSequence > 0 && scheduledAt >= now - 3 * 60 * 1000 && scheduledAt <= now + 12 * 60 * 1000 &&
          Date.now() - vehicle.lastUpdate <= 2 * 60 * 1000 &&
          !vehicleHasPassedStop(vehicle, stopSequence, () => tripStopsFor(data, tripId))) {
        const distance = metersBetween(vehicle.lat, vehicle.lon, stopLat, stopLon);
        if (distance <= 12000) {
          const measuredSpeed = Number(vehicle.speed);
          const speed = measuredSpeed > 2 ? measuredSpeed : type === 'tram' ? 5.5 : 4.2;
          const estimate = now + Math.max(45, distance * 1.35 / speed) * 1000;
          if (estimate <= now + 60 * 60 * 1000) {
            timestamp = estimate;
            source = 'estimated';
          }
        }
      }

      if (timestamp <= now) continue;
      departures.push({
        time: zagrebClockFormat.format(new Date(timestamp)),
        // Vrijeme po voznom redu i razlika uživo (sekunde); kašnjenje se računa samo kad postoji podatak uživo ili procjena
        scheduledTime: zagrebClockFormat.format(new Date(scheduledAt)),
        delaySeconds: source === 'scheduled' ? null : plausibleDelay((timestamp - scheduledAt) / 1000),
        timestamp,
        source,
        type,
        route: route?.route_short_name || 'N/A',
        direction: trip.trip_headsign || 'Nepoznato',
        tripId,
        // Otkazana vožnja ostaje na popisu da putnik vidi da neće doći
        ...(cancelled ? { cancelled: true } : {})
      });
    }
  }
  departures.sort((a, b) => a.timestamp - b.timestamp);
  const ymd = dateKey(today);
  return { body: {
    stop: {
      id: stop.stop_id,
      name: stop.stop_name,
      lat: parseFloat(stop.stop_lat),
      lon: parseFloat(stop.stop_lon)
    },
    departures: departures.slice(0, 50),
    serviceDate: ymd,
    realtime: realtime?.tripUpdatesByStop.size ? 'trip_updates' : realtime ? 'vehicle_positions' : 'unavailable',
    message: cityId === 'rijeka' && realtime
      ? 'Dolasci s oznakom Uživo procijenjeni su iz položaja autobusa.'
      : realtime?.tripUpdatesByStop.size
      ? 'Polasci s oznakom Uživo koriste ZET-ove GTFS-Realtime podatke; Procjena uživo koristi lokaciju vozila.'
      : realtime
        ? 'ZET ne šalje predviđanje za svako stajalište; Procjena uživo koristi lokaciju vozila, ostalo je po rasporedu.'
        : timetables.has(cityId) ? 'Polasci su po voznom redu, bez podataka uživo.' : 'Prikazan je službeni vozni red.'
  } };
}

// Planer puta (services/journeyPlanner.js): POST da koordinate polazišta i odredišta ne ostanu u zapisima adresa
const zagrebCalendar = {
  dateParts: time => zagrebDateParts(new Date(time)),
  addDays: addCalendarDays,
  epoch: (date, seconds) => {
    const wall = new Date(Date.UTC(date.year, date.month - 1, date.day) + seconds * 1000);
    return zagrebTimeToEpoch({ year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate(),
      hour: wall.getUTCHours(), minute: wall.getUTCMinutes(), second: wall.getUTCSeconds() });
  }
};
const planZagreb = createPlanner({
  // Vlakovi HŽPP-a u okolici Zagreba: iz Sesveta, Zaprešića ili Velike Gorice često su brži od autobusa
  feeds: () => hzppLoaded ? [gtfsData, hzppData] : [gtfsData],
  servicesOn: activeServicesFor,
  ...zagrebCalendar
});
let usualDelays = { at: 0, map: null };
async function usualDelayMap() {
  if (!process.env.MONGODB_URI) return null;
  if (Date.now() - usualDelays.at > 60 * 60_000) {
    usualDelays.at = Date.now();
    usualDelays.map = await plusData.readUsual().catch(() => usualDelays.map);
  }
  return usualDelays.map;
}
async function planJourney(request) {
  const [realtime, usual] = await Promise.all([
    readDashboardSettings().then(settings => settings.hideLiveVehicles ? null : cityRealtime('zagreb')).catch(() => null), usualDelayMap()
  ]);
  return { ...planZagreb(request, { realtime, usual }), live: Boolean(realtime) };
}
app.post('/api/plan', planLimiter, asyncRoute(async (req, res) => {
  const request = validPlanRequest(req.body);
  if (!request) return res.status(400).json({ error: 'Neispravan zahtjev.' });
  if (!gtfsLoaded) return res.status(503).json({ error: 'Vozni red se učitava. Pokušaj za minutu.' });
  res.set('Cache-Control', 'no-store').json(await planJourney(request));
}));

// Stanice po imenu za pretragu odredišta; slaže se jednom po učitanom voznom redu
const placeStopCache = new WeakMap();
function placeStops() {
  let list = placeStopCache.get(gtfsData.stops);
  if (!list) {
    const groups = new Map();
    for (const stop of gtfsData.stops) {
      const name = String(stop.stop_name ?? ''), key = normalizeName(name), lat = Number(stop.stop_lat), lon = Number(stop.stop_lon);
      if (key && !groups.has(key) && gtfsData.stopTimesByStop.has?.(String(stop.stop_id))) groups.set(key, { name, kind: 'stop', key, lat, lon });
    }
    placeStopCache.set(gtfsData.stops, list = [...groups.values()]);
  }
  return list;
}
app.get('/api/places', (req, res) => {
  if (!gtfsLoaded) return res.status(503).json({ error: 'Vozni red se učitava. Pokušaj za minutu.' });
  res.set('Cache-Control', 'no-store').json({ places: searchPlaces(placeStops(), typeof req.query.q === 'string' ? req.query.q : '') });
});

const journeyStopsCache = new Map();
app.get('/hzpp-api/journey-stops', heavyLimiter, asyncRoute(async (req, res) => {
  const { number, start, end, date, departure } = req.query;
  if (typeof number !== 'string' || typeof start !== 'string' || typeof end !== 'string' || typeof date !== 'string' ||
      [number, start, end].some(value => !value || value.length > 200) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || (departure !== undefined && (typeof departure !== 'string' || departure.length > 10))) {
    return res.status(400).json({ error: 'Neispravan zahtjev za detalje vlaka.' });
  }
  if (!hzppLoaded && !await loadHzppData()) return res.status(502).json({ error: 'Vozni red HŽPP-a trenutačno nije dostupan.' });
  const key = JSON.stringify([number, start, end, date, departure]);
  const cached = journeyStopsCache.get(key);
  if (cached?.expiresAt > Date.now()) return res.json(cached.result);
  journeyStopsCache.delete(key);
  const norm = value => String(value || '').toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\bkol\.?(?=\s|$)/g, 'kolodvor').replace(/\s+/g, ' ').trim();
  const [year, month, day] = date.split('-').map(Number);
  const weekday = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const ymd = `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
  const services = new Set(hzppData.calendar.filter(row => ymd >= String(row.start_date) && ymd <= String(row.end_date) && String(row[weekday]) === '1').map(row => String(row.service_id)));
  for (const row of hzppData.calendarDates.filter(item => String(item.date) === ymd)) {
    if (String(row.exception_type) === '1') services.add(String(row.service_id)); else services.delete(String(row.service_id));
  }
  const stops = hzppData.stops;
  const stopName = stop => norm(stop.stop_name);
  const matches = [];
  for (let tripIndex = 0; tripIndex < hzppData.trips.length; tripIndex++) {
    const trip = hzppData.trips[tripIndex];
    if (String(trip.trip_short_name || trip.trip_id) !== number || !services.has(String(trip.service_id))) continue;
    const values = hzppData.stopTimesByTrip?.get(String(trip.trip_id));
    if (!values) continue;
    const stride = hzppData.stopTimesByTripStride || 2;
    const stopsOnTrip = [];
    for (let i = 0; i + stride <= values.length; i += stride) {
      const stop = stops[values[i]];
      if (!stop) continue;
      stopsOnTrip.push({ name: stop.stop_name, sequence: values[i + 1], arrival: stride === 4 ? values[i + 2] : 0, departure: stride === 4 ? values[i + 3] : 0 });
    }
    stopsOnTrip.sort((a, b) => a.sequence - b.sequence);
    const fromIndex = stopsOnTrip.findIndex(stop => stopName({ stop_name: stop.name }) === norm(start));
    const toIndex = stopsOnTrip.findIndex((stop, index) => index > fromIndex && stopName({ stop_name: stop.name }) === norm(end));
    if (fromIndex < 0 || toIndex < 0) continue;
    const routeStops = stopsOnTrip.slice(fromIndex, toIndex + 1).map(stop => ({
      name: stop.name,
      arrival: stop.arrival ? `${String(Math.floor(stop.arrival / 3600)).padStart(2, '0')}:${String(Math.floor(stop.arrival % 3600 / 60)).padStart(2, '0')}` : null,
      departure: stop.departure ? `${String(Math.floor(stop.departure / 3600)).padStart(2, '0')}:${String(Math.floor(stop.departure % 3600 / 60)).padStart(2, '0')}` : null
    }));
    const startDeparture = stopsOnTrip[fromIndex].departure;
    const expected = typeof departure === 'string' && /^\d{2}:\d{2}$/.test(departure)
      ? Number(departure.slice(0, 2)) * 3600 + Number(departure.slice(3)) * 60
      : null;
    const route = { from: stopsOnTrip[0].name, to: stopsOnTrip.at(-1).name };
    matches.push({ stops: routeStops, route, distance: expected === null ? 0 : Math.abs(startDeparture - expected) });
  }
  matches.sort((a, b) => a.distance - b.distance);
  const result = { source: 'GTFS raspored', journeys: matches.slice(0, 1).map(({ stops, route }) => ({ stops, route })) };
  if (journeyStopsCache.size >= 256) journeyStopsCache.delete(journeyStopsCache.keys().next().value);
  journeyStopsCache.set(key, { result, expiresAt: Date.now() + 60_000 });
  res.json(result);
}));

let lastManualTimetableRefresh = 0;
adminRoutes.post('/system/refresh-timetable', asyncRoute(async (req, res) => {
  if (gtfsLoadInProgress) return res.status(409).json({ error: 'Vozni red se već učitava.' });
  if (Date.now() - lastManualTimetableRefresh < 5 * 60_000) {
    return res.status(429).json({ error: 'Pričekajte pet minuta između ručnih osvježavanja.' });
  }
  lastManualTimetableRefresh = Date.now();
  if (!await loadGtfsData()) return res.status(502).json({ error: 'Osvježavanje voznog reda nije uspjelo.' });
  await auditDashboard('timetable.refresh');
  res.json({ lastGtfsUpdate });
}));

adminRoutes.post('/system/refresh-live', asyncRoute(async (req, res) => {
  const result = await fetchRealtimeVehicles();
  if (!result) return res.status(502).json({ error: 'ZET podatke nije moguće osvježiti.' });
  await auditDashboard('realtime.refresh');
  res.json({ count: result.vehicles.length });
}));

adminRoutes.get('/system/status', asyncRoute(async (req, res) => {
  res.json({
    ...publicStatus(await readDashboardSettings()),
    vehicles: realtimeCache?.vehicles.length ?? 0,
    feedAlerts: realtimeCache?.alerts?.length ?? 0,
    learned: zetPush.learned()?.report ?? null,
    shield: shield.status(),
    hzppSearchError,
    rtFeedError,
    gtfsLoaded,
    gtfsLoadError,
    hzppLoaded,
    hzppLastUpdate,
    beogradLoaded,
    beogradLastUpdate,
    lastGtfsUpdate,
    rtFeedStatus,
    staleVehiclesDropped,
    stats: {
      routes: gtfsData.routes.length,
      stops: gtfsData.stops.length,
      trips: gtfsData.trips.length,
      stopTimes: stopTimeCount(gtfsData)
    },
    statsBeograd: { routes: beogradData.routes.length, stops: beogradData.stops.length, trips: beogradData.trips.length, stopTimes: stopTimeCount(beogradData) },
    sources: {
      static: 'https://www.zet.hr/gtfs-scheduled/latest',
      realtime: 'https://www.zet.hr/gtfs-rt-protobuf',
      beogradStatic: 'https://data.gov.rs/sr/datasets/r/729be9a1-7ed9-453d-9a3d-68fa30f07529'
    }
  });
}));

// Frontend - statički serviranje
const frontendDist = join(process.cwd(), 'dist');
const hzppDist = join(frontendDist, 'hzpp');
const hzppApiBase = 'https://prodaja.hzpp.hr/hzpp-sales-middleware-web';
const askHzpp = createHzppCache(async path => {
  const upstream = await fetchFeed(`${hzppApiBase}${path}`, {
    allowedOrigin: 'https://prodaja.hzpp.hr', maxBytes: maxHzppResponseBytes, timeout: 12_000,
    headers: { 'X-device-type': 'PORTAL', deviceType: 'WEB', Language: new URLSearchParams(path.split('?')[1]).get('lang') || 'hr' }
  });
  const contentType = upstream.headers.get('content-type');
  // Klijentu se prosljeđuje samo JSON; drugi sadržaj (npr. HTML stranica s greškom) ne izlazi s našeg origina
  return { ...hzppReply(upstream.status, contentType, await upstream.text()), upstream: { ok: upstream.ok, status: upstream.status, json: Boolean(contentType?.includes('json')) } };
});
async function proxyHzpp(req, res) {
  const endpoint = req.path.endsWith('/stations') ? '/stations' : '/journeys-with-details/busInfo';
  const { query, error } = buildHzppQuery(req.query, endpoint);
  if (error) return res.status(400).json({ error });
  const searchStarted = endpoint.includes('busInfo') ? Date.now() : 0;
  function recordSearch(error) {
    if (!searchStarted || searchStarted < hzppSearchRequestStarted) return;
    hzppSearchRequestStarted = searchStarted;
    hzppSearchError = error;
    if (!error) hzppSearchLastSuccess = new Date();
  }
  try {
    const answer = askHzpp(`${endpoint}?${query}`, searchStarted ? 30_000 : 60 * 60_000);
    if (!answer) return res.status(503).set('Retry-After', '60').json({ error: 'Previše pretraga odjednom. Pokušajte za minutu.' });
    const reply = await answer;
    if (reply.upstream.ok && reply.upstream.json) recordSearch(null);
    else if (reply.upstream.ok) recordSearch('HŽPP je vratio neispravan odgovor.');
    else if (reply.upstream.status >= 500) recordSearch(`HTTP ${reply.upstream.status}`);
    if (reply.json) return res.status(reply.status).json(reply.json);
    res.status(reply.status).type('application/json').send(reply.body);
  } catch {
    recordSearch('HŽPP nije odgovorio.');
    res.status(502).json({ error: 'HŽPP trenutačno nije dostupan.' });
  }
}
app.get('/hzpp-api/stations', slowLimiter, proxyHzpp);
app.get('/hzpp-api/journeys-with-details/busInfo', slowLimiter, proxyHzpp);
// Stranice za pretraživače (stanice i linije ZET-a), složene na poslužitelju
const seoIndexCache = new WeakMap();
function seoIndex() {
  const data = cityData('zagreb');
  if (!cityLoaded('zagreb') || !data.stops.length) return null;
  let index = seoIndexCache.get(data.stops);
  if (!index) {
    const served = servedStopIds(data);
    index = buildSeoIndex(served.size ? data.stops.filter(stop => served.has(String(stop.stop_id))) : data.stops, data.routes);
    index.lineByRouteId = new Map([...index.lines.values()].map(line => [line.routeId, line]));
    seoIndexCache.set(data.stops, index);
  }
  return { data, index };
}
function seoUnavailable(res) {
  return res.status(503).set('Retry-After', '120').type('text/plain; charset=utf-8').send('Vozni red se učitava. Pokušajte za minutu.');
}
const seoCache = (res, seconds) => res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}`);

app.use(['/stanice', '/linije', '/stanica', '/linija', '/zaslon', '/za-firme', '/tocnost', '/tocnost.csv', '/sitemap-zet.xml', '/en', '/potvrda'], pageLimiter);
app.get(['/potvrda', '/potvrda/:code'], asyncRoute(async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  const given = req.params.code ?? req.query.kod, code = parseCode(given);
  if (!req.params.code && code) return res.redirect(302, `/potvrda/${code}`);
  if (given === undefined) return res.send(renderCertificate());
  const certificate = code && process.env.MONGODB_URI ? await delayCertificates.read(code) : null;
  res.status(certificate ? 200 : 404).send(renderCertificate(certificate));
}));
app.get('/stanice', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  seoCache(res, 3600).type('html').send(renderStopIndex([...seo.index.groups.values()]));
});

app.get('/linije', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  seoCache(res, 3600).type('html').send(renderLineIndex([...seo.index.lines.values()]));
});

app.get('/sitemap-zet.xml', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  const today = zagrebDateParts(new Date());
  const lastmod = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
  seoCache(res, 3600).type('application/xml').send(renderSitemap([...seo.index.groups.values()], [...seo.index.lines.values()], lastmod));
});

async function groupDepartures(group) {
  const results = await Promise.all(group.stopIds.slice(0, 12).map(stopId => recentDepartures('zagreb', stopId).catch(() => null)));
  // Vozila kojima je ova stanica zadnja (smjer = ime stanice) ovdje ne kreću dalje
  return results.flatMap(result => result?.body?.departures ?? []).filter(departure => slugify(departure.direction) !== group.slug)
    .sort((a, b) => a.timestamp - b.timestamp);
}

app.get('/stanica/:slug', asyncRoute(async (req, res, next) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  const group = seo.index.groups.get(String(req.params.slug));
  if (!group) return next();
  const { data, index } = seo;
  const lines = new Map();
  for (const stopId of group.stopIds) {
    const entries = data.stopTimesByStop instanceof Map ? data.stopTimesByStop.get(stopId) ?? [] : [];
    for (let i = 0; i < entries.length; i += 3) {
      const line = index.lineByRouteId.get(String(data.trips[entries[i]]?.route_id));
      if (line) lines.set(line.short, line);
    }
  }
  const departures = (await groupDepartures(group)).slice(0, 15);
  seoCache(res, 60).type('html').send(renderStopPage({ group, lines: [...lines.values()].sort((a, b) => byLine(a.short, b.short)), departures, now: Date.now() }));
}));

// Zaslon polazaka smije se ugraditi na tuđe stranice; na njemu nema prijave ni osobnih podataka
app.get('/zaslon/:slug', helmet.contentSecurityPolicy({ directives: { ...cspDirectives, frameAncestors: ['*'] } }), asyncRoute(async (req, res, next) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  const group = seo.index.groups.get(String(req.params.slug));
  if (!group) return next();
  res.removeHeader('X-Frame-Options');
  seoCache(res, 15).type('html').send(renderScreen({ group, departures: await groupDepartures(group), options: screenOptions(req.query), now: Date.now() }));
}));
app.get('/za-firme', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  seoCache(res, 3600).type('html').send(renderBusinessPage(seo.index.groups.values()));
});

// Javni indeks točnosti (services/punctualityPage.js): brojevi se mijenjaju jednom dnevno, pa se drže u memoriji
let punctualityCache = { at: 0, value: null };
async function readPunctualityIndex() {
  if (Date.now() - punctualityCache.at > 30 * 60_000) {
    const types = new Map(gtfsData.routes.map(route => [String(route.route_short_name), routeType(route.route_type)]));
    punctualityCache = { at: Date.now(), value: punctualityIndex(await plusData.readIndex(), types) };
  }
  return punctualityCache.value;
}
app.get(['/tocnost', '/en/punctuality'], asyncRoute(async (req, res) => {
  const index = await readPunctualityIndex().catch(() => null);
  seoCache(res, index ? 3600 : 60).type('html').send(renderPunctualityPage(index, req.path.startsWith('/en/') ? 'en' : 'hr'));
}));
app.get('/tocnost.csv', asyncRoute(async (req, res) => {
  const index = await readPunctualityIndex().catch(() => null);
  if (!index) return res.status(503).type('text/plain').send('Indeks trenutačno nije dostupan.');
  seoCache(res, 3600).type('text/csv').attachment(`transitly-tocnost-${index.to}.csv`).send(punctualityCsv(index));
}));

app.get('/en/zagreb-trams-live', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  seoCache(res, 300).type('html').send(renderEnglishLanding({ lineCount: seo.index.lines.size, stopCount: seo.index.groups.size,
    liveVehicles: Date.now() - realtimeCacheTime < 120_000 ? realtimeCache?.vehicles?.length ?? 0 : 0 }));
});

app.get('/en/lines', (req, res) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  seoCache(res, 3600).type('html').send(renderLineIndex([...seo.index.lines.values()], 'en'));
});

app.get(['/linija/:short', '/en/line/:short'], (req, res, next) => {
  const seo = seoIndex();
  if (!seo) return seoUnavailable(res);
  const line = seo.index.lines.get(String(req.params.short));
  if (!line) return next();
  const { data } = seo;
  const directions = routeDirections(data, line.routeId, zagrebDateParts(new Date())).map(({ headsign, tripId }) => ({
    headsign,
    stops: tripStopsFor(data, tripId).map(entry => {
      const name = data.stopsById.get(entry.id)?.stop_name ?? '';
      return { name, slug: slugify(name) };
    })
  }));
  seoCache(res, 3600).type('html').send(renderLinePage({ line, directions, lang: req.path.startsWith('/en/') ? 'en' : 'hr' }));
});

app.use('/hzpp', express.static(hzppDist, staticOptions));
app.get('/hzpp/*', (req, res) => {
  const indexPath = join(hzppDist, 'index.html');
  if (!existsSync(indexPath)) return res.status(503).send('HŽPP prikaz nije izgrađen. Pokrenite npm run build.');
  res.sendFile(indexPath);
});
app.get('/admin', requireAdminAccess, (req, res) => {
  const indexPath = join(frontendDist, 'index.html');
  if (!existsSync(indexPath)) return res.status(503).send('Frontend nije izgrađen. Pokrenite npm run build.');
  res.sendFile(indexPath);
});
app.get('/auth/turnstile', helmet.contentSecurityPolicy({
  directives: { ...cspDirectives, frameAncestors: ['https://localhost', 'capacitor://localhost'] }
}), (req, res) => {
  const indexPath = join(frontendDist, 'index.html');
  if (!existsSync(indexPath)) return res.status(503).send('Frontend nije izgrađen. Pokrenite npm run build.');
  res.removeHeader('X-Frame-Options');
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
  res.sendFile(indexPath);
});
app.get(['/', '/index.html'], redirectAdminHome);
// Posjetitelj iz Češke (Cloudflareova zemlja ili češki preglednik) dobiva praško izdanje,
// a posjetitelj iz Rijeke i okolice riječko, osim ako je u izborniku sam odabrao mrežu (kolačić transitly-network)
app.get(['/', '/index.html'], (req, res, next) => {
  if (/(?:^|;\s*)transitly-network=/.test(req.get('cookie') ?? '')) return next();
  if (fromRijeka(name => req.get(name))) return res.set({ 'Cache-Control': 'no-store', Vary: 'Accept-Language, Cookie' }).redirect(302, '/rijeka/');
  if (!prahaEnabled) return next();
  if (req.get('cf-ipcountry') !== 'CZ' && !/^cs(?:[-;,]|$)/i.test(req.get('accept-language') ?? '')) return next();
  res.set({ 'Cache-Control': 'no-store', Vary: 'Accept-Language, Cookie' }).redirect(302, '/praha/');
});
app.use(express.static(frontendDist, staticOptions));
app.get('/', (req, res) => {
  const indexPath = join(frontendDist, 'index.html');
  if (!existsSync(indexPath)) {
    return res.status(503).send('Frontend nije izgrađen. Pokrenite npm run build.');
  }
  res.sendFile(indexPath);
});
// Dok Prag nije uključen, njegove stranice vode na Zagreb
app.get(['/praha', '/praha/', '/praha/vehicle-history', '/rijeka', '/rijeka/', '/rijeka/vehicle-history', ...TRIAL_CITIES.flatMap(({ id }) => [`/${id}`, `/${id}/`])], (req, res) => {
  const city = req.path.toLowerCase().split('/')[1];
  if (liveDelays[city] && !trialSite(req)) return res.redirect(302, '/');
  if (city === 'praha' && !prahaEnabled) return res.redirect(302, '/');
  const indexPath = join(frontendDist, 'index.html');
  if (!existsSync(indexPath)) return res.status(503).send('Frontend nije izgrađen. Pokrenite npm run build.');
  res.set({ 'Cache-Control': 'no-cache', Vary: 'Cookie' }).type('html').send(cityHtml(readFileSync(indexPath, 'utf8'), city, req.get('cookie')));
});
app.get(['/verify-email', '/reset-password', '/confirm-parent', '/privacy', '/terms', '/cookies', '/delete-account', '/status', '/feedback', '/vehicle-history'], (req, res) => {
  const indexPath = join(frontendDist, 'index.html');
  if (!existsSync(indexPath)) return res.status(503).send('Frontend nije izgrađen. Pokrenite npm run build.');
  if (['/verify-email', '/reset-password', '/confirm-parent'].includes(req.path.replace(/\/$/, '').toLowerCase())) {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  }
  res.sendFile(indexPath);
});
// Error handler
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Neispravan format zahtjeva.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Zahtjev je prevelik.' });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'Neispravan zahtjev.' });
  console.error('Request failed:', err.name);
  res.status(500).json({ error: 'Interna greška servera' });
});

const server = app.listen(PORT, listenHost, () => {
  startAnnouncementWorker();
  console.log('');
  console.log('═══════════════════════════════════════════════════════════');
  console.log('  Transitly Backend');
  console.log('═══════════════════════════════════════════════════════════');
  console.log('');
  console.log(`  Server: ${publicUrl}`);
  console.log(`  Environment: ${process.env.NODE_ENV || 'unset (restricted)'}`);
  console.log('');
  console.log('  GTFS Izvori:');
  console.log('  • Static:   https://www.zet.hr/gtfs-scheduled/latest');
  console.log('  • Realtime: https://www.zet.hr/gtfs-rt-protobuf');
  console.log('');
  console.log('═══════════════════════════════════════════════════════════');
  console.log('');
});
// Duže od 90 s koliko cloudflared čuva vezu, inače je ponekad iskoristi baš dok je server zatvara (posjetitelj vidi 502)
server.keepAliveTimeout = 95_000;
