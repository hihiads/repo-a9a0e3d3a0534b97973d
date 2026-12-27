import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlannedPositions } from './plannedPositions.js';

const stop = (id, lat, lon) => ({ stop_id: id, stop_lat: String(lat), stop_lon: String(lon) });
function network(shape) {
  const trips = [{ trip_id: 'a', route_id: '6', service_id: 'radni', trip_headsign: 'Sopot', shape_id: 's' }, { trip_id: 'b', route_id: '6', service_id: 'nedjelja', shape_id: 's' }];
  return {
    trips, routesById: new Map([['6', { route_type: '0', route_short_name: '6' }]]),
    stops: [stop('1', 45.8, 15.9), stop('2', 45.8, 15.92), stop('3', 45.82, 15.92)],
    stopTimesByStop: new Map([['1', [0, 36000, 1, 1, 36000, 1]], ['2', [0, 36100, 2, 1, 36100, 2]], ['3', [0, 36300, 3, 1, 36300, 3]]]),
    shapeResponse: { shapes: shape ? [{ id: 's', coordinates: shape }] : [] }
  };
}
const weekday = [new Set(['radni']), new Set()];

test('a vehicle moves along its shape between the stops where the timetable puts it', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions();
  const [vehicle, ...others] = positions(data, weekday, 36050);
  assert.equal(others.length, 0, 'only services running today');
  assert.deepEqual([vehicle.line, vehicle.type, vehicle.source, vehicle.currentStopSequence, vehicle.bearing], ['6', 'tram', 'gtfs', 2, 90]);
  assert.ok(Math.abs(vehicle.lat - 45.8) < 1e-4 && Math.abs(vehicle.lon - 15.91) < 1e-4);
  const [later] = positions(data, weekday, 36200);
  assert.ok(Math.abs(later.lat - 45.81) < 1e-4 && Math.abs(later.lon - 15.92) < 1e-4);
  assert.equal(later.id, vehicle.id);
});

test('nothing is shown before the first stop or after the last one', () => {
  const data = network(null), positions = createPlannedPositions();
  assert.equal(positions(data, weekday, 35999).length, 0);
  assert.equal(positions(data, weekday, 36300).length, 0);
});

test('yesterday’s trip after midnight, a route without a shape, and a loop that passes a stop twice', () => {
  const data = network(null);
  data.stopTimesByStop = new Map([['1', [0, 86400 + 100, 1]], ['2', [0, 86400 + 200, 2]]]);
  const [night] = createPlannedPositions()(data, [new Set(), new Set(['radni'])], 150);
  assert.ok(Math.abs(night.lon - 15.91) < 1e-6);
  // Trasa na kraju opet prolazi kraj druge stanice; vozilo ne smije preskočiti na taj drugi prolaz
  const loop = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92], [45.82, 15.95], [45.8, 15.95], [45.8, 15.92]]);
  const [vehicle] = createPlannedPositions()(loop, weekday, 36099);
  assert.ok(vehicle.lon < 15.9201 && Math.abs(vehicle.lat - 45.8) < 1e-4);
});
