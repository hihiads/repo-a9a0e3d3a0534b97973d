// "Javi mi kad trebam krenuti": putnik spremi put i vrijeme do kojeg mora stići (jednom ili određenim danima).
// Poslužitelj prije polaska ponovno izračuna put s kašnjenjima uživo i pošalje jednu Web Push obavijest dnevno.
// Koordinate se spremaju zaokružene na ~100 m; prijava nije potrebna, uređaj je određen push endpointom.
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { sendArrivalPush, validSubscription } from './arrivalAlerts.js';

export const MAX_ALERTS_PER_DEVICE = 3;
export const LEAD_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
/** Put se ne počinje računati ranije od ovoga prije željenog dolaska. */
const HORIZON_MS = 3 * 60 * 60_000;
const LIFETIME_MS = 120 * DAY_MS;

const rounded = value => {
  const lat = Number(value?.lat), lon = Number(value?.lon);
  return lat > 45.5 && lat < 46.05 && lon > 15.6 && lon < 16.45 ? { lat: Number(lat.toFixed(3)), lon: Number(lon.toFixed(3)) } : null;
};
const label = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80) : '';
const pad = value => String(value).padStart(2, '0');
export const dayKey = date => `${date.year}-${pad(date.month)}-${pad(date.day)}`;

/** Provjerava i čisti zahtjev; vraća null za neispravan unos. `days` su dani u tjednu (1 = ponedjeljak), prazno = jednom (`date`). */
export function validLeaveAlert(body) {
  const subscription = validSubscription(body?.subscription);
  const from = rounded(body?.from), to = rounded(body?.to);
  const name = label(body?.name);
  if (!subscription || !from || !to || !name) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.arriveBy ?? '')) return null;
  const days = Array.isArray(body.days) ? [...new Set(body.days)] : [];
  if (days.length > 7 || days.some(day => !Number.isInteger(day) || day < 1 || day > 7)) return null;
  if (!days.length && !/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '')) return null;
  return { subscription, from, to, name, arriveBy: body.arriveBy, days: days.sort(), date: days.length ? null : body.date, language: body.language === 'en' ? 'en' : 'hr' };
}

/**
 * Sljedeći željeni dolazak koji još nije obavljen: { key, date, seconds, at } ili null.
 * @param {{ dateParts: (time: number) => object, addDays: (date: object, days: number) => object, epoch: (date: object, seconds: number) => number }} calendar
 */
export function nextArrival(alert, now, calendar) {
  const [hour, minute] = alert.arriveBy.split(':').map(Number);
  const seconds = hour * 3600 + minute * 60;
  const today = calendar.dateParts(now);
  for (let offset = 0; offset <= 8; offset++) {
    const date = calendar.addDays(today, offset);
    const key = dayKey(date);
    const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay() || 7;
    if (alert.days.length ? !alert.days.includes(weekday) : alert.date !== key) continue;
    const at = calendar.epoch(date, seconds);
    if (key !== alert.doneDay && at > now) return { key, date, seconds, at };
  }
  return null;
}

/** Kad sljedeći put izračunati put: rijetko dok je polazak daleko, svaku minutu pred polazak. */
export function nextCheck(leaveAt, now) {
  const left = leaveAt - LEAD_MS - now;
  if (left > 40 * 60_000) return leaveAt - LEAD_MS - 30 * 60_000;
  if (left > 10 * 60_000) return now + 5 * 60_000;
  return now + Math.max(30_000, Math.min(left, 60_000));
}

const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const texts = {
  hr: {
    leave: minutes => minutes > 0 ? `Kreni za ${minutes} min` : 'Kreni sada', late: 'Nećeš stići na vrijeme',
    vehicle: { tram: 'tramvaj', bus: 'autobus', train: 'vlak', trolleybus: 'trolejbus' }, at: 'u', from: 'sa stanice', arrive: 'dolazak', delayed: minutes => `kasni ${minutes} min`
  },
  en: {
    leave: minutes => minutes > 0 ? `Leave in ${minutes} min` : 'Leave now', late: 'You will be late',
    vehicle: { tram: 'tram', bus: 'bus', train: 'train', trolleybus: 'trolleybus' }, at: 'at', from: 'from', arrive: 'arrival', delayed: minutes => `${minutes} min late`
  }
};

export function leaveMessage(alert, journey, now, late = false) {
  const text = texts[alert.language] ?? texts.hr;
  const ride = journey.legs.find(leg => leg.kind === 'ride');
  const minutes = Math.max(0, Math.round((journey.leaveAt - now) / 60_000));
  const delay = Math.round((ride.delaySeconds ?? 0) / 60);
  return {
    title: `${text.leave(minutes)}: ${text.vehicle[ride.type] ?? ''} ${ride.line} ${text.at} ${clock.format(ride.departAt)}`.replace(/\s+/g, ' '),
    body: [late ? text.late : '', `${text.from} ${ride.from.name}`, delay >= 1 ? text.delayed(delay) : '', `${alert.name}, ${text.arrive} ${clock.format(journey.arriveAt)}`].filter(Boolean).join(' · '),
    tag: `leave:${alert._id}`,
    url: '/?put=1'
  };
}

/** Odluka za jedno upozorenje: { message } za slanje, { checkAt, leaveAt } za kasnije ili { skip } kad za taj dan nema puta. */
export async function decide(alert, arrival, plan, now) {
  if (arrival.at - now > HORIZON_MS) return { checkAt: arrival.at - HORIZON_MS };
  const request = { from: alert.from, to: alert.to };
  const best = (await plan({ ...request, mode: 'arrive', date: arrival.date, seconds: arrival.seconds })).journeys.at(-1);
  if (best) return best.leaveAt - now <= LEAD_MS ? { message: leaveMessage(alert, best, now) } : { checkAt: nextCheck(best.leaveAt, now), leaveAt: best.leaveAt };
  // Do tada se više ne može stići: ako je polazak već bio blizu, javi najraniji mogući put
  if (alert.leaveAt && now >= alert.leaveAt - LEAD_MS - 60_000) {
    const soonest = (await plan({ ...request, mode: 'now' })).journeys[0];
    if (soonest) return { message: leaveMessage(alert, soonest, now, true) };
  }
  return arrival.at - now < 20 * 60_000 ? { skip: true } : { checkAt: now + 5 * 60_000 };
}

export async function leaveAlertCollection() {
  await connectDatabase();
  const collection = mongoose.connection.db.collection('leave_alerts');
  leaveAlertCollection.indexed ??= Promise.all([
    collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }), collection.createIndex({ endpoint: 1 }), collection.createIndex({ checkAt: 1 })
  ]).catch(error => { leaveAlertCollection.indexed = undefined; throw error; });
  await leaveAlertCollection.indexed;
  return collection;
}

/** Zapis za novo upozorenje; null ako je jednokratni termin već prošao. */
export function newLeaveAlert(request, now, calendar) {
  const { subscription, ...rest } = request;
  const arrival = nextArrival({ ...rest, doneDay: null }, now, calendar);
  return arrival && { endpoint: subscription.endpoint, keys: subscription.keys, ...rest, doneDay: null, leaveAt: null,
    checkAt: new Date(now), createdAt: new Date(now), expiresAt: new Date(rest.days.length ? now + LIFETIME_MS : arrival.at + DAY_MS) };
}

let checking = false;
/** Jedan prolaz: obrađuje najviše 10 upozorenja da izračuni putova ne zauzmu poslužitelj. */
export async function checkLeaveAlerts(plan, calendar, { now = Date.now(), collection = null, send = sendArrivalPush } = {}) {
  if (checking || (!collection && !process.env.MONGODB_URI)) return;
  checking = true;
  try {
    collection ??= await leaveAlertCollection();
    for (const alert of await collection.find({ checkAt: { $lte: new Date(now) } }).sort({ checkAt: 1 }).limit(10).toArray()) {
      const arrival = nextArrival(alert, now, calendar);
      if (!arrival) { await collection.deleteOne({ _id: alert._id }); continue; }
      const result = await decide(alert, arrival, plan, now);
      if (!result.message && !result.skip) {
        await collection.updateOne({ _id: alert._id }, { $set: { checkAt: new Date(result.checkAt), leaveAt: result.leaveAt ?? alert.leaveAt } });
        continue;
      }
      // Dan se označi obavljenim prije slanja: ista obavijest ne smije otići dvaput
      const claimed = await collection.updateOne({ _id: alert._id, doneDay: { $ne: arrival.key } },
        { $set: { doneDay: arrival.key, leaveAt: null, checkAt: new Date(arrival.at + 60_000), ...(alert.days.length ? { expiresAt: new Date(now + LIFETIME_MS) } : {}) } });
      if (!claimed.modifiedCount || !result.message) continue;
      try {
        if (await send(alert, result.message) === 'gone') await collection.deleteMany({ endpoint: alert.endpoint });
      } catch (error) {
        console.error('[Leave alerts] slanje nije uspjelo:', error.statusCode ?? error.name);
      }
    }
  } finally {
    checking = false;
  }
}
