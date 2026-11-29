/* Today's buses for the admin Service page: when a route or a bus counts as inactive */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { LiveFleetService, ROUTE_NUMS, INACTIVE_AFTER_MS, HOLD_MS, STOPPED_AFTER_MS, BREAK_AFTER_MS, OFF_MAP_AFTER_MS } from '../src/models/services/LiveFleetService';
import transitStops from '../src/models/data/transitStops';
import stopSequences from '../src/models/data/gtfsStopSequences.json';

const MIN = 60_000;
const T0 = Date.parse('2026-11-21T15:00:00Z');   // 9:00 AM in Regina
const at = (m: number) => T0 + m * MIN;
const N = INACTIVE_AFTER_MS / MIN;   // minutes before something counts as inactive
const H = HOLD_MS / MIN;             // minutes a bus on its break at a stop is held
const S = STOPPED_AFTER_MS / MIN;    // minutes standing still mid-route before a bus is stopped

/* Route 9: its first stop (a route end), a stop in the middle of the route, and a point on the road
   between two stops, well away from any of its stops and ends */
const dirs = Object.values((stopSequences as Record<string, Record<string, string[]>>)['9']);
const seq = dirs[0];
const where = (id: string) => { const s = transitStops.find(x => x.STOP_ID === id)!; return { lat: Number(s.LAT), lng: Number(s.LON) }; };
const END = where(seq[0]), MIDDLE = where(seq[Math.floor(seq.length / 2)]);
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos(a.lat * Math.PI / 180));
const allStops = [...new Set(dirs.flat())].map(where);
const ends = dirs.flatMap(d => [where(d[0]), where(d[d.length - 1])]);
const BETWEEN = seq.slice(1).map((id, i) => { const a = where(seq[i]), b = where(id); return { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }; })
    .find(p => allStops.every(s => metres(s, p) > 150) && ends.every(e => metres(e, p) > 300))!;
const bus = (bus_id: number, route: number | string, p: { lat: number; lng: number }) => ({ bus_id, route_num: route, line_name: 'Albert Park', heading: 0, speed: 0, ...p });
const routeOf = (snap: ReturnType<typeof LiveFleetService.snapshot>, r: string) => snap.routes.find(x => x.route === r)!;
const busOf = (snap: ReturnType<typeof LiveFleetService.snapshot>, id: number) => snap.buses.find(x => x.busId === id)!;

beforeEach(() => LiveFleetService._reset());

test('the Service page lists all 22 routes, inactive after 10 minutes', () => {
    assert.equal(N, 10);
    assert.equal(LiveFleetService.snapshot(at(0)).inactiveAfterMin, 10);
    assert.equal(ROUTE_NUMS.length, 22);
    assert.equal(LiveFleetService.snapshot(at(0)).routes.length, 22);
});

test(`a route is live while a bus is on it, and inactive after ${INACTIVE_AFTER_MS / MIN} minutes with none`, () => {
    LiveFleetService.record([bus(650, 9, BETWEEN)], at(0));   // away from a stop, so not on a break
    assert.equal(routeOf(LiveFleetService.snapshot(at(0)), '9').status, 'live');
    assert.equal(routeOf(LiveFleetService.snapshot(at(0)), '9').buses, 1);
    for (let m = 1; m < N; m++) LiveFleetService.record([], at(m));
    assert.equal(routeOf(LiveFleetService.snapshot(at(N - 1)), '9').status, 'live', 'a minute short is not yet inactive');
    LiveFleetService.record([], at(N));
    const r = routeOf(LiveFleetService.snapshot(at(N)), '9');
    assert.equal(r.status, 'inactive');
    assert.equal(r.inactiveSince, new Date(at(0)).toISOString(), 'inactive since the last bus was seen');
});

test('a route never seen is "checking" at first, then inactive', () => {
    LiveFleetService.record([], at(0));
    assert.equal(routeOf(LiveFleetService.snapshot(at(2)), '18').status, 'checking');
    LiveFleetService.record([], at(N));
    const r = routeOf(LiveFleetService.snapshot(at(N)), '18');
    assert.equal(r.status, 'inactive');
    assert.equal(r.lastSeenAt, null, 'no bus seen today');
});

test('a bus that leaves the feed away from any stop is inactive (missing) after 10 minutes', () => {
    assert.ok(BETWEEN, 'route 9 has a stretch of road away from its stops');
    LiveFleetService.record([bus(650, 9, BETWEEN), bus(651, 9, END)], at(0));
    for (let m = 1; m <= N; m++) LiveFleetService.record([bus(651, 9, { lat: END.lat + m * 0.001, lng: END.lng })], at(m));
    assert.equal(busOf(LiveFleetService.snapshot(at(N - 1)), 650).status, 'moving', 'a minute short is not yet missing');
    const snap = LiveFleetService.snapshot(at(N));
    assert.equal(busOf(snap, 650).status, 'missing');
    assert.equal(busOf(snap, 650).inactive, true);
    assert.equal(busOf(snap, 651).status, 'moving');
    assert.equal(snap.buses[0].busId, 650, 'inactive buses first');
    assert.equal(routeOf(snap, '9').status, 'live', 'the route still has a bus');
});

test('a bus standing still in the feed for 20 minutes mid-route is inactive (stopped); at a route end it is a layover', () => {
    assert.equal(S, 20);
    for (let m = 0; m <= S; m++) LiveFleetService.record([bus(650, 9, MIDDLE), bus(651, 9, END)], at(m));
    assert.equal(busOf(LiveFleetService.snapshot(at(N)), 650).status, 'moving', 'standing 10 minutes is not yet stopped');
    assert.equal(busOf(LiveFleetService.snapshot(at(S - 1)), 650).status, 'moving', 'a minute short is not yet stopped');
    const snap = LiveFleetService.snapshot(at(S));
    assert.equal(busOf(snap, 650).status, 'stopped');
    assert.equal(busOf(snap, 650).inactive, true);
    assert.equal(busOf(snap, 651).status, 'layover');
    assert.equal(busOf(snap, 651).inactive, false);
    assert.equal(routeOf(snap, '9').stopped, 1);
    // A few metres of GPS wander is still standing still
    LiveFleetService.record([bus(650, 9, { lat: MIDDLE.lat + 0.0001, lng: MIDDLE.lng })], at(S + 1));
    assert.equal(busOf(LiveFleetService.snapshot(at(S + 1)), 650).status, 'stopped');
    // Moving off again makes it active
    LiveFleetService.record([bus(650, 9, { lat: MIDDLE.lat + 0.01, lng: MIDDLE.lng })], at(S + 2));
    assert.equal(busOf(LiveFleetService.snapshot(at(S + 2)), 650).status, 'moving');
});

test('an off-route bus does not make any route live and is never "stopped"', () => {
    for (let m = 0; m <= N + 1; m++) LiveFleetService.record([bus(627, 0, MIDDLE)], at(m));
    const snap = LiveFleetService.snapshot(at(N + 1));
    assert.equal(busOf(snap, 627).status, 'moving');
    assert.ok(snap.routes.every(r => r.status !== 'live'));
});

test('while the feed is down nothing goes missing, and the page says the feed is down', () => {
    LiveFleetService.record([bus(650, 9, MIDDLE)], at(0));
    const snap = LiveFleetService.snapshot(at(3 * N));   // no answer for a long time
    assert.equal(snap.feedOk, false);
    assert.equal(busOf(snap, 650).status, 'moving');
    assert.equal(routeOf(snap, '9').status, 'live');
});

test('a new day starts fresh', () => {
    LiveFleetService.record([bus(650, 9, MIDDLE)], at(0));
    const tomorrow = at(24 * 60);
    LiveFleetService.record([], tomorrow);
    const snap = LiveFleetService.snapshot(tomorrow);
    assert.equal(snap.buses.length, 0);
    assert.equal(routeOf(snap, '9').lastSeenAt, null);
});

/* The hold: a bus that leaves the feed while waiting at a stop is on its break for 20 minutes */

test('a bus that leaves the feed at a stop of its route is on a break for 20 minutes, then missing', () => {
    assert.equal(H, 20);
    LiveFleetService.record([bus(650, 9, MIDDLE)], at(0));
    for (let m = 1; m < H; m++) LiveFleetService.record([], at(m));
    assert.equal(busOf(LiveFleetService.snapshot(at(1)), 650).status, 'moving', 'a minute out is still a gap');
    for (const m of [2, N, H - 1]) {
        const snap = LiveFleetService.snapshot(at(m));
        assert.equal(busOf(snap, 650).status, 'held', `on its break after ${m} min`);
        assert.equal(busOf(snap, 650).inactive, false, 'not counted as a problem');
        assert.equal(busOf(snap, 650).since, new Date(at(0)).toISOString(), 'out of the feed since');
        assert.equal(routeOf(snap, '9').status, 'live', 'its route stays live, even with no other bus on it');
        assert.equal(routeOf(snap, '9').buses, 1);
        assert.equal(routeOf(snap, '9').held, 1);
    }
    LiveFleetService.record([], at(H));
    const snap = LiveFleetService.snapshot(at(H));
    assert.equal(busOf(snap, 650).status, 'missing', 'missing once its 20 minutes are up');
    assert.equal(busOf(snap, 650).inactive, true);
    assert.equal(routeOf(snap, '9').status, 'inactive');
    assert.equal(routeOf(snap, '9').inactiveSince, new Date(at(0)).toISOString(), 'inactive since its bus was last seen');
});

test('a short gap in the feed at a stop is not a break: the map gets the bus as it was', () => {
    assert.equal(BREAK_AFTER_MS, 2 * MIN);
    const last = bus(650, 9, MIDDLE);
    LiveFleetService.record([last], at(0));
    const gap = T0 + BREAK_AFTER_MS - 1000;
    LiveFleetService.record([], gap);
    assert.equal(busOf(LiveFleetService.snapshot(gap), 650).status, 'moving', 'not on a break on the Service page');
    assert.deepEqual(LiveFleetService.withHeld([], gap), [last], 'sent to the map exactly as last reported');
    LiveFleetService.record([], T0 + BREAK_AFTER_MS);
    assert.equal(busOf(LiveFleetService.snapshot(T0 + BREAK_AFTER_MS), 650).status, 'held', 'on a break once the gap is long enough');
});

test('a bus out of the feed between stops is not sent to the map (the map keeps it a minute by itself)', () => {
    LiveFleetService.withHeld([bus(652, 9, BETWEEN)], at(0));
    assert.equal(LiveFleetService.withHeld([], at(0.5)).length, 0);
});

test('a bus that leaves the feed at its route end is on a break too', () => {
    LiveFleetService.record([bus(651, 9, END)], at(0));
    LiveFleetService.record([], at(H - 1));
    assert.equal(busOf(LiveFleetService.snapshot(at(H - 1)), 651).status, 'held');
});

test('a bus on a break that comes back into the feed is moving again', () => {
    LiveFleetService.record([bus(650, 9, MIDDLE)], at(0));
    LiveFleetService.record([], at(15));
    assert.equal(busOf(LiveFleetService.snapshot(at(15)), 650).status, 'held');
    LiveFleetService.record([bus(650, 9, { lat: MIDDLE.lat + 0.01, lng: MIDDLE.lng })], at(16));
    assert.equal(busOf(LiveFleetService.snapshot(at(16)), 650).status, 'moving');
});

test('an off-route bus is never held', () => {
    LiveFleetService.record([bus(627, 0, MIDDLE)], at(0));
    LiveFleetService.record([], at(N));
    assert.equal(busOf(LiveFleetService.snapshot(at(N)), 627).status, 'missing');
});

test('a route with no bus since the morning has nothing to hold: inactive after 10 minutes', () => {
    LiveFleetService.record([bus(650, 9, MIDDLE)], at(0));
    LiveFleetService.record([], at(N));
    assert.equal(routeOf(LiveFleetService.snapshot(at(N)), '18').status, 'inactive');
    assert.equal(routeOf(LiveFleetService.snapshot(at(N)), '9').status, 'live', 'while route 9, seen today, holds its bus');
});

test('the map keeps a bus where it was last seen at a stop: as reported for 20 minutes, then faded (missing)', () => {
    const map = (feed: ReturnType<typeof bus>[], m: number) => LiveFleetService.withHeld(feed, at(m));
    const last = bus(650, 9, MIDDLE);
    assert.equal(map([last, bus(652, 9, BETWEEN)], 0).length, 2);
    assert.deepEqual(map([], 5), [last], 'the one at a stop is kept exactly as last reported; the one between stops is not');
    assert.deepEqual(map([], H - 1), [last], 'not faded a minute before its 20 minutes are up');
    const missing = map([], H);
    assert.deepEqual(
        { id: missing[0].bus_id, lat: missing[0].lat, lng: missing[0].lng, missing: missing[0].missing, speed: missing[0].speed, ago: missing[0].last_seen_ago_s },
        { id: 650, lat: MIDDLE.lat, lng: MIDDLE.lng, missing: true, speed: 0, ago: H * 60 },
        'missing at 20 minutes: still there, marked for the map to fade it');
    assert.equal(map([], 59)[0]?.missing, true, 'still there, faded, a minute before the hour');
    assert.equal(OFF_MAP_AFTER_MS, 60 * MIN);
    assert.equal(map([], 60).length, 0, 'off the map an hour after it left the feed');
    assert.equal(busOf(LiveFleetService.snapshot(at(60)), 650).status, 'missing', 'and still missing on the Service page');
});

test('a missing bus back in the feed is on the map once, live, not faded', () => {
    LiveFleetService.withHeld([bus(650, 9, MIDDLE)], at(0));
    assert.equal(LiveFleetService.withHeld([], at(H + 5))[0].missing, true);
    const back = LiveFleetService.withHeld([bus(650, 9, MIDDLE)], at(H + 6));
    assert.equal(back.length, 1);
    assert.equal(back[0].missing, undefined);
});

test('a new day forgets the missing buses: the map no longer gets them', () => {
    LiveFleetService.withHeld([bus(650, 9, MIDDLE)], at(0));
    assert.equal(LiveFleetService.withHeld([], at(24 * 60)).length, 0);
});
