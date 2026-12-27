import { createHmac } from 'node:crypto';
import { isIP, SocketAddress } from 'node:net';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';

const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short' });
const dayMs = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 30;
const LIVE_WINDOW_MS = 5 * 60 * 1000;
/** Novih uređaja s jedne mreže dnevno; bez toga bi izmišljeni nazivi preglednika mogli napuniti bazu */
const MAX_NEW_PER_NETWORK = 300;
let newDevices = { day: '', byNetwork: new Map() };
const schema = new mongoose.Schema({
  _id: String,
  day: { type: String, required: true, index: true },
  platform: { type: String, enum: ['mobile', 'desktop', 'app'], required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });
// Jedan dokument po uređaju i danu; uređaj = IP (IPv6 po /64) + preglednik, pa se mobiteli iza iste
// mreže operatera (CGNAT) broje zasebno. Oznaka se mijenja svaki dan i ništa se ne sprema na uređaj.
const DailyVisitor = mongoose.model('DailyVisitor', schema);
// Uređaji aktivni u zadnjih 5 minuta (samo u memoriji poslužitelja)
const liveVisitors = new Map();
// Pretraživači, pregledi linkova i automatski alati ne broje se kao posjetitelji
const AUTOMATED_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|python|curl|wget|httpclient|java\/|go-http|axios|node-fetch|scrapy|phantom|selenium|puppeteer|playwright/i;

export function recentZagrebDays(now, count) {
  const today = Date.parse(`${localDate.format(now)}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(today - i * dayMs).toISOString().slice(0, 10));
}

// Jedan korisnik obično ima cijeli /64, pa se IPv6 adrese broje po prefiksu. Inače bi rotiranje adresa unutar
// vlastitog /64 stvaralo neograničen broj dokumenata (po jedan na adresu i dan).
function ipv6Prefix64(address) {
  const [head, tail = ''] = address.split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const groups = address.includes('::') ? [...first, ...Array(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last] : first;
  return `${groups.slice(0, 4).map(group => (parseInt(group, 16) || 0).toString(16)).join(':')}::/64`;
}

export function visitorPlatform(agent, nativeApp) {
  if (nativeApp) return 'app';
  return /Mobi|Android|iPhone|iPad|iPod/i.test(agent) ? 'mobile' : 'desktop';
}

export function isAutomatedAgent(agent) {
  return !agent || AUTOMATED_AGENT.test(agent);
}

function networkOf(ip) {
  const normalized = isIP(ip) === 6 ? SocketAddress.parse(`[${ip}]:0`)?.address : ip;
  const address = normalized?.replace(/^::ffff:/, '');
  if (!isIP(address || '')) return null;
  return isIP(address) === 6 ? ipv6Prefix64(address) : address;
}

export function networkFull(day, ip) {
  return newDevices.day === day && (newDevices.byNetwork.get(networkOf(ip)) ?? 0) >= MAX_NEW_PER_NETWORK;
}

export function countNewDevice(day, ip) {
  if (newDevices.day !== day) newDevices = { day, byNetwork: new Map() };
  const network = networkOf(ip);
  newDevices.byNetwork.set(network, (newDevices.byNetwork.get(network) ?? 0) + 1);
}

export function dailyIpKey(day, ip, secret, agent = '') {
  const address = networkOf(ip);
  if (!address) return null;
  const hash = createHmac('sha256', secret).update(`transitly-activity:${day}:${address}:${agent.slice(0, 300)}`).digest('hex');
  return `${day}:v:${hash}`;
}

export async function recordActivity(ip, session, { agent = '', nativeApp = false } = {}, now = new Date()) {
  const secret = process.env.SESSION_SECRET;
  const day = localDate.format(now);
  if (isAutomatedAgent(agent)) return;
  const visitorKey = secret && dailyIpKey(day, ip, secret, agent);
  if (!process.env.MONGODB_URI || !visitorKey) return;
  liveVisitors.set(visitorKey, now.getTime());
  if (liveVisitors.size > 50_000) liveVisitors.clear();
  await connectDatabase();
  const expiresAt = new Date(Date.parse(`${day}T00:00:00Z`) + HISTORY_DAYS * dayMs);
  if (!networkFull(day, ip)) {
    const saved = await DailyVisitor.updateOne({ _id: visitorKey }, { $setOnInsert: { day, platform: visitorPlatform(agent, nativeApp), expiresAt } }, { upsert: true }).catch(error => {
      if (error.code !== 11000) throw error;
    });
    if (saved?.upsertedCount) countNewDevice(day, ip);
  }
  if (mongoose.isObjectIdOrHexString(session?.userId)) {
    const version = session.sessionVersion || 0;
    await User.updateOne({
      _id: session.userId,
      emailVerified: true,
      sessionVersion: version || { $in: [0, null] },
      activeDays: { $ne: day }
    }, { $push: { activeDays: { $each: [day], $sort: -1, $slice: 7 } } }, { timestamps: false });
  }
}

export function liveVisitorCount(now = Date.now()) {
  for (const [key, seenAt] of liveVisitors) if (now - seenAt > LIVE_WINDOW_MS) liveVisitors.delete(key);
  return liveVisitors.size;
}

export async function usageSummary(now = new Date()) {
  const days = recentZagrebDays(now, HISTORY_DAYS);
  const accountDays = new Set(days.slice(0, 7));
  const [visitors, activeUsers, firstActivity] = await Promise.all([
    DailyVisitor.aggregate([
      { $match: { day: { $in: days } } },
      { $group: { _id: { day: '$day', platform: '$platform' }, count: { $sum: 1 } } }
    ]),
    User.find({ activeDays: { $in: [...accountDays] } }).select('email activeDays -_id').sort('email').lean(),
    DailyVisitor.findOne().sort('day').select('day -_id').lean()
  ]);
  const firstObservedDay = firstActivity?.day || days[0];
  const totals = new Map(days.map(day => [day, 0]));
  const recentAccounts = activeUsers.map(({ email, activeDays }) => {
    const measuredDays = activeDays.filter(day => accountDays.has(day));
    for (const day of measuredDays) totals.set(day, totals.get(day) + 1);
    return { email, days: measuredDays.length, activeToday: measuredDays.includes(days[0]) };
  }).sort((a, b) => b.days - a.days);
  const countFor = (day, platform) => visitors.find(row => row._id.day === day && row._id.platform === platform)?.count || 0;
  return {
    liveNow: liveVisitorCount(now.getTime()),
    days: days.filter(day => day >= firstObservedDay).map(day => {
      const mobile = countFor(day, 'mobile'), desktop = countFor(day, 'desktop'), app = countFor(day, 'app');
      return { day, visitors: mobile + desktop + app, mobile, desktop, app, activeAccounts: accountDays.has(day) ? totals.get(day) : null };
    }),
    recentAccounts
  };
}
