import mongoose from 'mongoose';
import express from 'express';
import { body, validationResult } from 'express-validator';
import { asyncRoute } from '../middleware/security.js';
import User from '../models/User.js';
import { addBulletin, auditDashboard, cleanText, dashboardCollection, feedbackCollection, listBulletins, listRareVehicles,
  parseBulletin, readDashboardSettings, saveDashboardSettings } from '../services/dashboard.js';
import { sendOpsAlert } from '../services/email.js';
import { busFleetStatus, importBusFleet } from '../services/busRegistrations.js';
import { listJamPlaces, showJamPlace } from '../services/jamPlaces.js';
import { moderateVehicleNotice, readVehicleNotices } from '../services/vehicleReports.js';
import { isZetTramId, zetTramIdFor } from '../services/zetTramIds.js';

const router = express.Router();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const zetId = /^\d{1,8}$/;
// Registracija sprema Gmail adrese bez točaka i dodatka iza "+" (normalizeEmail), pa se traže oba oblika
const accountEmails = email => {
  const [local, domain] = email.split('@');
  return [email, ['gmail.com', 'googlemail.com'].includes(domain) ? `${local.split('+')[0].replace(/\./g, '')}@gmail.com` : email];
};
const settingsKeys = ['hideLiveVehicles', 'pauseReports', 'statusMessage', 'siteClosed'];

router.get('/controls', asyncRoute(async (req, res) => {
  const values = await readDashboardSettings();
  res.json(Object.fromEntries(settingsKeys.map(key => [key, values[key]])));
}));
router.put('/controls', asyncRoute(async (req, res) => {
  const { hideLiveVehicles, pauseReports } = req.body ?? {};
  const statusMessage = cleanText(req.body?.statusMessage, 220);
  // Ako klijent ne pošalje siteClosed, zadržava se trenutna vrijednost (inače bi uređivanje poruke slučajno otvorilo stranicu)
  const siteClosed = req.body?.siteClosed ?? (await readDashboardSettings()).siteClosed;
  if (typeof hideLiveVehicles !== 'boolean' || typeof pauseReports !== 'boolean' || statusMessage === null || typeof siteClosed !== 'boolean') return res.sendStatus(400);
  const next = { hideLiveVehicles, pauseReports, statusMessage, siteClosed };
  await saveDashboardSettings(next);
  await auditDashboard('controls.save', [hideLiveVehicles ? 'maintenance.on' : 'maintenance.off', pauseReports ? 'reports.paused' : 'reports.active', siteClosed ? 'site.closed' : 'site.open'].join(' · '));
  res.json(next);
}));

// Probna obavijest o prekidu: provjerava SMTP i adresu bez stvarnog prekida
router.post('/ops-alert-test', asyncRoute(async (req, res) => {
  try {
    const sent = await sendOpsAlert('Transitly: test obavijesti', 'Test iz admin panela. Ako ovo vidiš, obavijesti o prekidu rade.');
    await auditDashboard('ops.test-alert', sent ? 'sent' : 'smtp-missing');
    res.json({ sent });
  } catch (error) {
    res.status(502).json({ sent: false, error: error.name });
  }
}));

router.get('/bulletins', asyncRoute(async (req, res) => res.json(await listBulletins())));
router.post('/bulletins', asyncRoute(async (req, res) => {
  const entry = parseBulletin(req.body);
  if (!entry) return res.status(400).json({ error: 'Provjerite poruku, liniju i vrijeme objave i isteka.' });
  await addBulletin(entry);
  await auditDashboard('bulletin.publish', entry.line || entry.audience);
  res.sendStatus(201);
}));
router.delete('/bulletins/:id', asyncRoute(async (req, res) => {
  if (!uuid.test(req.params.id)) return res.sendStatus(400);
  const result = await (await dashboardCollection('dashboard_bulletins')).deleteOne({ _id: req.params.id });
  if (!result.deletedCount) return res.sendStatus(404);
  await auditDashboard('bulletin.withdraw', req.params.id);
  res.sendStatus(204);
}));

export function readRareVehicle(req, res, id, isRare) {
  const { type } = req.body ?? {};
  const model = cleanText(req.body?.model, 80);
  const garageNumber = cleanText(req.body?.garageNumber ?? '', 16);
  const source = cleanText(req.body?.source ?? '', 400);
  if (source === null || (source && !URL.canParse(source))) {
    res.status(400).json({ error: 'Unesite HTTPS poveznicu na izvor.' });
    return;
  }
  const url = source ? new URL(source) : null;
  // A tram's ZET ID is "10" + its garage number; a bare number such as 482 is the bus 482.
  if (typeof id === 'string' && zetId.test(id) && ['bus', 'tram'].includes(type) && (type === 'tram') !== isZetTramId(id)) {
    const tramId = zetTramIdFor(id);
    res.status(400).json({ error: type === 'bus' ? 'Taj ZET ID pripada tramvaju. Za autobus upišite garažni broj bez 10 ispred.'
      : tramId ? `ZET ID tramvaja počinje s 10: za tramvaj ${id} upišite ${tramId}.` : 'ZET ID tramvaja počinje s 10, npr. 10482 za tramvaj 482.' });
    return;
  }
  if (typeof id !== 'string' || !zetId.test(id) || typeof isRare !== 'boolean' || !['bus', 'tram'].includes(type) || !model || garageNumber === null ||
      (garageNumber && !/^[a-z0-9-]+$/i.test(garageNumber)) || (url && (url.protocol !== 'https:' || url.username || url.password))) {
    res.sendStatus(400);
    return;
  }
  return { _id: id, type, model, garageNumber, source: url?.href ?? '', rare: isRare };
}

export const addRareVehicle = asyncRoute(async (req, res) => {
  const entry = readRareVehicle(req, res, req.body?.id, true);
  if (!entry) return;
  const rare = await dashboardCollection('dashboard_rare_vehicles');
  try {
    await rare.insertOne(entry);
  } catch (error) {
    if (error.code !== 11000) throw error;
    return res.status(409).json({ error: 'Vozilo s tim ZET ID-om već je u katalogu.' });
  }
  await auditDashboard('rare.add', entry._id);
  res.sendStatus(201);
});

router.get('/rare-vehicles', asyncRoute(async (req, res) => res.json(await listRareVehicles())));
router.put('/rare-vehicles/:id', asyncRoute(async (req, res) => {
  const entry = readRareVehicle(req, res, req.params.id, req.body?.rare);
  if (!entry) return;
  const { type, model, garageNumber, source, rare: isRare } = entry;
  const rare = await dashboardCollection('dashboard_rare_vehicles');
  await rare.updateOne({ _id: req.params.id }, [{ $set: {
    previous: { $cond: [{ $eq: [{ $type: '$model' }, 'missing'] }, '$$REMOVE',
      { type: '$type', model: '$model', garageNumber: '$garageNumber', source: '$source', rare: '$rare' }] },
    type: { $literal: type }, model: { $literal: model }, garageNumber: { $literal: garageNumber },
    source: { $literal: source }, rare: isRare
  } }], { upsert: true });
  await auditDashboard('rare.save', req.params.id);
  res.sendStatus(204);
}));
router.post('/rare-vehicles/:id/restore', asyncRoute(async (req, res) => {
  if (!zetId.test(req.params.id)) return res.sendStatus(400);
  const fields = ['type', 'model', 'garageNumber', 'source', 'rare'];
  const result = await (await dashboardCollection('dashboard_rare_vehicles')).updateOne(
    { _id: req.params.id, previous: { $exists: true } },
    [{ $set: Object.fromEntries(fields.map(field => [field, '$previous.' + field])) }, { $unset: 'previous' }]
  );
  if (!result.matchedCount) return res.sendStatus(404);
  await auditDashboard('rare.restore', req.params.id);
  res.sendStatus(204);
}));

router.delete('/rare-vehicles/:id', asyncRoute(async (req, res) => {
  if (!zetId.test(req.params.id)) return res.sendStatus(400);
  await (await dashboardCollection('dashboard_rare_vehicles')).deleteOne({ _id: req.params.id });
  await auditDashboard('rare.delete', req.params.id);
  res.sendStatus(204);
}));

router.get('/reports', asyncRoute(async (req, res) => res.json(await readVehicleNotices(true))));
router.patch('/reports', asyncRoute(async (req, res) => {
  const { id, state } = req.body ?? {};
  if (typeof id !== 'string' || !/^[a-f0-9]{64}\/(?:breakdown|delay)$/.test(id) || !['hidden', 'resolved', 'visible'].includes(state)) return res.sendStatus(400);
  if (!(await readVehicleNotices(true)).some(report => report.id === id)) return res.sendStatus(404);
  await moderateVehicleNotice(id, state);
  await auditDashboard(`report.${state}`, id.slice(0, 12));
  res.sendStatus(204);
}));
router.put('/report-restriction',
  body('email').isString().bail().isLength({ max: 254 }).isEmail().bail().normalizeEmail(),
  body('days').isInt({ min: 0, max: 30 }),
  asyncRoute(async (req, res) => {
    if (!validationResult(req).isEmpty() || !Number.isInteger(req.body.days)) return res.sendStatus(400);
    const until = req.body.days ? new Date(Date.now() + req.body.days * 86400_000) : null;
    const updated = await User.updateOne({ email: req.body.email }, until ? { $set: { vehicleReportsBlockedUntil: until } } :
      { $unset: { vehicleReportsBlockedUntil: '' } });
    if (!updated.matchedCount) return res.status(404).json({ error: 'Račun nije pronađen.' });
    await auditDashboard(until ? 'restriction.set' : 'restriction.clear');
    res.json({ until });
  }));

// Pokloni Transitly Plus (npr. korisnicima koji šalju prijedloge): isto kao kupnja, ali s oznakom "gift"
router.get('/plus-gifts', asyncRoute(async (req, res) => {
  const users = await User.find({ premiumDesignPaymentId: /^gift:/ }).select('email +premiumDesignPurchasedAt').sort('email').limit(500).lean();
  res.json(users.map(user => ({ email: user.email, since: user.premiumDesignPurchasedAt })));
}));
router.put('/plus-gift',
  body('email').isString().bail().trim().toLowerCase().isLength({ max: 254 }).isEmail(),
  body('active').isBoolean(),
  asyncRoute(async (req, res) => {
    if (!validationResult(req).isEmpty() || typeof req.body.active !== 'boolean') return res.sendStatus(400);
    const user = await User.findOne({ email: { $in: accountEmails(req.body.email) } }).select('email emailVerified +premiumDesignPurchasedAt +premiumDesignPaymentId').lean();
    if (!user) return res.status(404).json({ error: 'Račun nije pronađen.' });
    const gift = typeof user.premiumDesignPaymentId === 'string' && user.premiumDesignPaymentId.startsWith('gift:');
    if (req.body.active) {
      if (user.premiumDesignPurchasedAt && !gift) return res.status(409).json({ error: 'Račun već ima kupljen Transitly Plus.' });
      await User.updateOne({ _id: user._id }, { $set: { premiumDesignPurchasedAt: user.premiumDesignPurchasedAt ?? new Date(), premiumDesignPaymentId: `gift:${new Date().toISOString().slice(0, 10)}` } });
    } else {
      // Ukida se samo poklon, nikad plaćena kupnja
      if (!gift) return res.status(409).json({ error: 'Ovaj račun nema poklonjen Plus.' });
      await User.updateOne({ _id: user._id }, { $set: { premiumDesignPurchasedAt: null, premiumDesignPaymentId: null } });
    }
    await auditDashboard(req.body.active ? 'plus.gift' : 'plus.ungift');
    res.json({ email: user.email, active: req.body.active, emailVerified: Boolean(user.emailVerified) });
  }));

// Moderatori zastoja: na karti smiju sakriti kolonu tramvaja koja nije zastoj
router.get('/jam-moderators', asyncRoute(async (req, res) => {
  res.json(await User.find({ jamModerator: true }).select('email emailVerified -_id').sort('email').limit(100).lean());
}));
router.put('/jam-moderator',
  body('email').isString().bail().trim().toLowerCase().isLength({ max: 254 }).isEmail(),
  body('active').isBoolean(),
  asyncRoute(async (req, res) => {
    if (!validationResult(req).isEmpty() || typeof req.body.active !== 'boolean') return res.sendStatus(400);
    const user = await User.findOneAndUpdate({ email: { $in: accountEmails(req.body.email) } },
      req.body.active ? { $set: { jamModerator: true } } : { $unset: { jamModerator: '' } }).select('email emailVerified').lean();
    if (!user) return res.status(404).json({ error: 'Račun nije pronađen.' });
    await auditDashboard(req.body.active ? 'jam.moderator_add' : 'jam.moderator_remove');
    res.json({ email: user.email, emailVerified: Boolean(user.emailVerified) });
  }));
router.get('/jam-places', asyncRoute(async (req, res) => res.json(await listJamPlaces())));
router.delete('/jam-places/:id', asyncRoute(async (req, res) => {
  if (!uuid.test(req.params.id)) return res.sendStatus(400);
  if (!await showJamPlace(req.params.id)) return res.sendStatus(404);
  await auditDashboard('jam.show');
  res.sendStatus(204);
}));

router.get('/feedback', asyncRoute(async (req, res) => {
  const rows = await (await feedbackCollection()).find({ expiresAt: { $gt: new Date() } }, { projection: { photo: 0 } })
    .sort({ state: 1, createdAt: -1 }).limit(80).toArray();
  res.json(rows.map(({ photoBytes, ...row }) => ({ ...row, hasPhoto: Boolean(photoBytes) })));
}));
router.get('/feedback/:id/photo', asyncRoute(async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
  const row = await (await feedbackCollection()).findOne({ _id: new mongoose.Types.ObjectId(req.params.id) }, { projection: { photo: 1 } });
  if (!row?.photo) return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store').type('image/webp').send(Buffer.from(row.photo.buffer ?? row.photo));
}));
router.patch('/feedback/:id', asyncRoute(async (req, res) => {
  const { state } = req.body ?? {};
  if (!/^[a-f0-9]{24}$/.test(req.params.id) || !['open', 'resolved'].includes(state)) return res.sendStatus(400);
  const updated = await (await feedbackCollection()).updateOne({ _id: new mongoose.Types.ObjectId(req.params.id), expiresAt: { $gt: new Date() } }, { $set: { state } });
  if (!updated.matchedCount) return res.sendStatus(404);
  await auditDashboard(`feedback.${state}`);
  res.sendStatus(204);
}));

// Popis autobusa s autobusi.org: stanje i uvoz stranice teme koju je admin spremio u svom pregledniku
router.get('/bus-fleet', asyncRoute(async (req, res) => res.json(await busFleetStatus())));
router.post('/bus-fleet', express.text({ type: ['text/html', 'text/plain'], limit: '2mb' }), asyncRoute(async (req, res) => {
  const count = await importBusFleet(req.body);
  if (!count) return res.status(422).json({ error: 'U datoteci nije pronađen popis autobusa. Spremite cijelu stranicu teme s autobusi.org.' });
  await auditDashboard('fleet.import', String(count));
  res.json(await busFleetStatus());
}));

// Prekidi koje je zabilježio nadzor usluga i automatsko zatvaranje/otvaranje stranice
router.get('/outages', asyncRoute(async (req, res) => {
  res.json(await (await dashboardCollection('dashboard_audit'))
    .find({ action: { $in: ['ops.outage', 'site.auto-closed', 'site.auto-reopened'] } }).sort({ _id: -1 }).limit(20).toArray());
}));

router.get('/audit', asyncRoute(async (req, res) => {
  res.json(await (await dashboardCollection('dashboard_audit')).find({}).sort({ _id: -1 }).limit(100).toArray());
}));
export default router;
