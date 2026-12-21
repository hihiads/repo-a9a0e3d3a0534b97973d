// Dnevni raspored ZET-ovog voznog reda (npr. 161/1): sve današnje vožnje koje vozi isti vozni red,
// i na drugim linijama. ZET vozni red zapisuje u trip_id: 0_1_16101_161_10353 -> vozni red 16101 (161/1).

export const runCode = tripId => {
  const part = String(tripId ?? '').split('_')[2];
  return /^\d{3,7}$/.test(part ?? '') ? part : null;
};

/** Početak, kraj, prva i zadnja stanica svake vožnje, iz stopTimesByStop ([vožnja, sekunde, redni broj] po stanici). */
export function tripBounds(tripCount, stopTimesByStop) {
  // Cijeli brojevi u Uint32 nizovima: pola memorije od običnih brojeva za ~100 000 vožnji
  const start = new Uint32Array(tripCount), end = new Uint32Array(tripCount);
  const firstSeq = new Uint32Array(tripCount).fill(0xffffffff), lastSeq = new Uint32Array(tripCount);
  const first = new Array(tripCount), last = new Array(tripCount);
  for (const [stopId, entries] of stopTimesByStop) {
    for (let i = 0; i < entries.length; i += 3) {
      const trip = entries[i], seconds = entries[i + 1], sequence = entries[i + 2];
      if (sequence < firstSeq[trip]) { firstSeq[trip] = sequence; start[trip] = seconds; first[trip] = stopId; }
      if (sequence >= lastSeq[trip]) { lastSeq[trip] = sequence; end[trip] = seconds; last[trip] = stopId; }
    }
  }
  return { start, end, first, last };
}

const clock = seconds => `${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}`;

/** Vožnje voznog reda `run` koje danas voze, po vremenu polaska. */
export function runSchedule({ trips, routesById, stopsById, bounds, activeServices, run }) {
  const result = [];
  trips.forEach((trip, index) => {
    if (runCode(trip.trip_id) !== run || !activeServices.has(String(trip.service_id)) || !bounds.first[index]) return;
    const route = routesById.get(String(trip.route_id));
    result.push({
      tripId: String(trip.trip_id), line: route?.route_short_name || String(trip.route_id),
      type: ({ 0: 'tram', 3: 'bus', 11: 'trolleybus' })[Number(route?.route_type)] ?? 'bus',
      headsign: trip.trip_headsign || '', startSeconds: bounds.start[index],
      start: clock(bounds.start[index]), end: clock(bounds.end[index]),
      from: stopsById.get(bounds.first[index])?.stop_name ?? '', to: stopsById.get(bounds.last[index])?.stop_name ?? ''
    });
  });
  return result.sort((a, b) => a.startSeconds - b.startSeconds).map(({ startSeconds, ...trip }) => trip);
}
