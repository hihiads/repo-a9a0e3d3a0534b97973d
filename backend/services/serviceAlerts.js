// Obavijesti o smetnjama iz GTFS-Realtime feeda (FeedEntity.alert) pretvaraju se u "bulletin" oblik koji sučelje
// već prikazuje uz admin najave. Ako feed nema alerts, popis je prazan i ništa se ne prikazuje.

const EFFECT_DETOUR = 4;
// Dodatna vožnja i "bez učinka" nisu upozorenje
const INFO_EFFECTS = new Set([5, 10]);
const MAX_ALERTS = 20;
const MAX_TEXT = 500;
const FALLBACK_LIFETIME_MS = 30 * 60_000;
const EFFECT_NO_SERVICE = 1;
// ZET otkazane vožnje šalje kao alert čiji je naslov strojni popis "linija/stajalište," bez ljudskog teksta
const MACHINE_TEXT = /^[\d\s\/,;_-]*$/;
const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function translated(value, language) {
  const list = Array.isArray(value?.translation) ? value.translation : [];
  const clean = list.filter(item => typeof item?.text === 'string' && item.text.trim());
  const match = clean.find(item => String(item.language || '').toLowerCase().startsWith(language));
  return (match ?? (language === 'hr' ? clean[0] : undefined))?.text.trim() ?? '';
}

function seconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number * 1000 : 0;
}

function join(header, description) {
  return (description && description !== header ? `${header} — ${description}` : header).slice(0, MAX_TEXT);
}

/**
 * @param entities GTFS-RT FeedEntity[] (samo oni s `alert` se obrađuju)
 * @param routesById Map route_id -> redak iz routes.txt (za kratko ime linije)
 */
export function parseServiceAlerts(entities, { now = Date.now(), routesById = new Map() } = {}) {
  const alerts = [];
  const seen = new Set();
  const cancelledByLine = new Map();
  for (const entity of entities ?? []) {
    const alert = entity?.alert;
    if (!alert) continue;

    const periods = Array.isArray(alert.activePeriod) ? alert.activePeriod : [];
    const ranges = periods.map(period => ({ start: seconds(period.start), end: seconds(period.end) }));
    const active = ranges.length === 0 || ranges.some(range => range.start <= now && (range.end === 0 || range.end > now));
    if (!active) continue;

    const lines = [...new Set((Array.isArray(alert.informedEntity) ? alert.informedEntity : [])
      .map(informed => String(informed?.routeId || informed?.trip?.routeId || '').trim())
      .filter(Boolean)
      .map(routeId => String(routesById.get(routeId)?.route_short_name ?? routeId)))].slice(0, 10);
    const current = ranges.find(range => range.start <= now && (range.end === 0 || range.end > now));

    const header = translated(alert.headerText, 'hr');
    const text = join(header, translated(alert.descriptionText, 'hr'));
    if (MACHINE_TEXT.test(text)) {
      if (Number(alert.effect) !== EFFECT_NO_SERVICE || lines.length !== 1 || !current?.start) continue;
      const entry = cancelledByLine.get(lines[0]) ?? { times: new Set(), start: current.start, end: 0 };
      entry.times.add(clock.format(current.start));
      entry.start = Math.min(entry.start, current.start);
      entry.end = Math.max(entry.end, current.end || now + FALLBACK_LIFETIME_MS);
      cancelledByLine.set(lines[0], entry);
      continue;
    }
    const textEn = join(translated(alert.headerText, 'en'), translated(alert.descriptionText, 'en'));

    const id = `rt-${String(entity.id || alerts.length)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    alerts.push({
      _id: id,
      kind: Number(alert.effect) === EFFECT_DETOUR ? 'detour' : 'announcement',
      audience: 'zet',
      level: INFO_EFFECTS.has(Number(alert.effect)) ? 'info' : 'warning',
      line: lines.length === 1 ? lines[0] : null,
      lines,
      text,
      textEn: textEn === text ? '' : textEn,
      startsAt: new Date(current?.start || now),
      // Alert se svaki put čita iz svježeg feeda; bez kraja vrijedi do idućeg čitanja
      expiresAt: new Date(current?.end || now + FALLBACK_LIFETIME_MS),
      source: 'zet-feed'
    });
    if (alerts.length >= MAX_ALERTS) break;
  }
  for (const [line, { times, start, end }] of cancelledByLine) {
    if (alerts.length >= MAX_ALERTS) break;
    const list = [...times].sort().join(', ');
    alerts.push({
      _id: `rt-cancelled-${line}`, kind: 'announcement', audience: 'zet', level: 'warning', line, lines: [line],
      text: `${times.size > 1 ? 'Otkazani polasci' : 'Otkazan polazak'}: ${list}`,
      textEn: `${times.size > 1 ? 'Cancelled departures' : 'Cancelled departure'}: ${list}`,
      startsAt: new Date(start), expiresAt: new Date(end), source: 'zet-feed'
    });
  }
  return alerts;
}
