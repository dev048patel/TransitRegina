/**
 * LiveFleetService — which routes and buses are running today, for the admin Service page.
 *
 * Every 15 seconds (server.ts) it reads the live feed, the same shared fetch the map uses, and keeps
 * for today:
 *   per bus    where it was last seen, when it last moved, and its route
 *   per route  when a bus was last seen on it
 *
 * A bus is inactive when it has been missing from the feed for 10 minutes, or has not moved for 20
 * minutes away from its route's ends (standing at a route's first or last stop is a layover, not a
 * problem).
 *
 * The hold (a bus on its break): the feed leaves buses out of its answers all day, mostly while they
 * stand at a stop, and for longer while a bus waits out its break. A bus on a route whose last position
 * today was at one of that route's stops (or an end) is held there for 20 minutes instead of 10:
 *   - on the map (withHeld()) it stays where it was last reported, looking as it did, for those 20
 *     minutes; once missing it stays there faded, and an hour out of the feed it is taken off the map
 *     (a bus that reports again is a live bus again at any point)
 *   - here, its first 2 minutes out are a gap (the feed's usual), then it is on its break ("held"): not
 *     missing, and it keeps its route live; at 20 minutes it is missing
 * A route that has had no bus all day has nothing to hold, so it is inactive after 10 minutes, as before.
 *
 * A route is inactive when no bus on it has been in the feed for 10 minutes and none is held.
 *
 * Kept in memory only: it starts again at midnight (Regina) and after a redeploy. While the feed is
 * down, time stands still: nothing becomes missing because TransitLive stopped answering.
 */
import transitRoutes from '../data/transitRoutes';
import transitStops from '../data/transitStops';
import stopSequences from '../data/gtfsStopSequences.json';
import { RealTimeService } from './RealTimeService';
import { reginaDateKey } from './ReginaTime';
import type { BusPosition } from '../transit/BusPosition';

export const INACTIVE_AFTER_MS = 10 * 60_000;
/** How long a bus last seen at a stop of its route is held (on its break) before it counts as missing */
export const HOLD_MS = 20 * 60_000;
/** The feed leaves buses out of its answers all day, for a few seconds up to a minute or so (watched live
 *  on 29 Nov 2026: a quarter to a half of the fleet missing from any one answer, most gaps under 35 s,
 *  the longest 67 s), most often while they stand at a stop. So a bus is on its break only after this
 *  long out of the feed; until then the map is sent it as it was last seen, like a bus in the feed. */
export const BREAK_AFTER_MS = 2 * 60_000;
/** How long a bus last seen at a stop stays on the map (faded once missing) before it is taken off */
export const OFF_MAP_AFTER_MS = 60 * 60_000;
/** How long a bus in the feed may stand still mid-route before it counts as stopped */
export const STOPPED_AFTER_MS = 20 * 60_000;
const MOVED_METRES = 50;          // GPS wander at a standstill stays well inside this
const ROUTE_END_METRES = 200;     // this close to a route's first or last stop is a layover
const STOP_METRES = 50;           // this close to one of its route's stops, a bus is waiting at that stop
const FEED_STALE_MS = 60_000;     // no good answer for this long: the feed is down
const OFF_ROUTE = '0';            // TransitLive's route for a bus not in service ("Off Route")

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const R = 6_371_000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

/* The ends of each route: the first and last stop of each direction (a loop starts and ends at one stop) */
const stopAt = new Map(transitStops.map(s => [s.STOP_ID, { lat: Number(s.LAT), lng: Number(s.LON) }]));
const routeEnds = new Map<string, { lat: number; lng: number }[]>(
    Object.entries(stopSequences as Record<string, Record<string, string[]>>).map(([route, dirs]) => [
        route,
        Object.values(dirs).flatMap(seq => [seq[0], seq[seq.length - 1]]).map(id => stopAt.get(id)).filter((p): p is { lat: number; lng: number } => !!p),
    ]));
const atRouteEnd = (route: string, p: { lat: number; lng: number }) => (routeEnds.get(route) ?? []).some(e => metres(e, p) <= ROUTE_END_METRES);

/* Every stop of each route, either direction */
const routeStops = new Map<string, { lat: number; lng: number }[]>(
    Object.entries(stopSequences as Record<string, Record<string, string[]>>).map(([route, dirs]) => [
        route,
        [...new Set(Object.values(dirs).flat())].map(id => stopAt.get(id)).filter((p): p is { lat: number; lng: number } => !!p),
    ]));
/** Where a bus takes its break: at one of its route's stops, or at an end */
const atStopOfRoute = (route: string, p: { lat: number; lng: number }) =>
    atRouteEnd(route, p) || (routeStops.get(route) ?? []).some(s => metres(s, p) <= STOP_METRES);

/** Every route the City runs (the 22 on the Service page), in route number order */
export const ROUTE_NUMS = [...new Set(transitRoutes.map(r => String(r.ROUTE_NUM)))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));

interface BusState { busId: number; route: string; line: string; lat: number; lng: number; /** its latest report, as the feed gave it */ last: BusPosition; firstSeen: number; lastSeen: number; anchor: { lat: number; lng: number }; lastMoved: number }

/** held: out of the feed but last seen at a stop of its route, so on its break (up to 20 min) */
export type BusStatus = 'moving' | 'layover' | 'held' | 'stopped' | 'missing';
export interface FleetBus {
    busId: number;
    route: string;
    line: string;
    status: BusStatus;
    /** stopped or missing: one of the two ways a bus is inactive */
    inactive: boolean;
    lastSeenAt: string;
    /** When it last moved (stopped, layover) or was last in the feed (held, missing) */
    since: string | null;
    lat: number;
    lng: number;
}
export type RouteStatus = 'live' | 'inactive' | 'checking';
export interface FleetRoute {
    route: string;
    /** live: a bus on it in the last 10 min, or one held on its break. inactive: neither for 10 min or more. checking: tracking began under 10 min ago. */
    status: RouteStatus;
    /** Buses on it in the feed now (or in the last 10 min), or held on their break */
    buses: number;
    /** Of those, stopped mid-route for 20+ min */
    stopped: number;
    /** Of those, out of the feed on their break at a stop */
    held: number;
    lastSeenAt: string | null;
    /** inactive: since when no bus has been seen (the start of tracking if none was seen today) */
    inactiveSince: string | null;
}
export interface FleetSnapshot {
    day: string;
    /** How long without a bus before something counts as inactive */
    inactiveAfterMin: number;
    /** How long a bus on its break at a stop is held, and how long a bus may stand still mid-route */
    holdMin: number;
    /** How long out of the feed, at a stop, before a bus is on its break (shorter is the feed's usual gap) */
    breakAfterMin: number;
    trackingSince: string | null;
    feedOk: boolean;
    lastFeedAt: string | null;
    routes: FleetRoute[];
    buses: FleetBus[];
}

let day = '';
let trackingSince = 0;
let lastFeedOk = 0;
const buses = new Map<number, BusState>();
const routeLastSeen = new Map<string, number>();

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * What a bus is doing at `ref`, the time of the feed's latest good answer (or now). `kept`: out of the
 * feed now but last seen at a stop of its route under an hour ago, so the map is still sent it where it
 * was last seen: as it was for its first 20 minutes out, faded once it is missing.
 */
function statusOf(b: BusState, ref: number): { status: BusStatus; since: number | null; kept: boolean } {
    const onRoute = b.route !== OFF_ROUTE;
    const out = ref - b.lastSeen;
    const atStop = onRoute && b.lastSeen < lastFeedOk && atStopOfRoute(b.route, b);
    if (out >= (atStop ? HOLD_MS : INACTIVE_AFTER_MS)) return { status: 'missing', since: b.lastSeen, kept: atStop && out < OFF_MAP_AFTER_MS };
    if (atStop && out >= BREAK_AFTER_MS) return { status: 'held', since: b.lastSeen, kept: true };
    if (onRoute && ref - b.lastMoved >= STOPPED_AFTER_MS) return { status: atRouteEnd(b.route, b) ? 'layover' : 'stopped', since: b.lastMoved, kept: atStop };
    return { status: 'moving', since: null, kept: atStop };
}

function startDay(d: string, now: number) {
    day = d;
    trackingSince = now;
    buses.clear();
    routeLastSeen.clear();
}

export const LiveFleetService = {
    /** Takes in one answer from the feed */
    record(feed: BusPosition[], now = Date.now()): void {
        const d = reginaDateKey(now);
        if (d !== day) startDay(d, now);
        lastFeedOk = now;
        for (const b of feed) {
            const lat = Number(b.lat), lng = Number(b.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || b.bus_id == null) continue;
            const route = String(b.route_num ?? OFF_ROUTE) || OFF_ROUTE;
            const known = buses.get(b.bus_id);
            if (!known) {
                buses.set(b.bus_id, { busId: b.bus_id, route, line: b.line_name ?? '', lat, lng, last: b, firstSeen: now, lastSeen: now, anchor: { lat, lng }, lastMoved: now });
            } else {
                // Moving to another route (or off route) counts as moving: it is doing something
                if (known.route !== route || metres(known.anchor, { lat, lng }) > MOVED_METRES) { known.anchor = { lat, lng }; known.lastMoved = now; }
                Object.assign(known, { route, line: b.line_name ?? known.line, lat, lng, last: b, lastSeen: now });
            }
            if (route !== OFF_ROUTE) routeLastSeen.set(route, now);
        }
    },

    /**
     * For the map: takes in this answer from the feed and adds the buses out of it that were last seen at
     * a stop of their route today, where they were last seen: for their first 20 minutes out exactly as
     * last reported, then marked missing (the map fades them), and after an hour out not at all.
     */
    withHeld(feed: BusPosition[], now = Date.now()): BusPosition[] {
        LiveFleetService.record(feed, now);
        const kept: BusPosition[] = [];
        for (const b of buses.values()) {
            const { status, kept: keep } = statusOf(b, now);
            if (!keep) continue;
            kept.push(status === 'missing'
                ? { ...b.last, speed: 0, missing: true, last_seen_ago_s: Math.round((now - b.lastSeen) / 1000) }
                : b.last);
        }
        return kept.length ? [...feed, ...kept] : feed;
    },

    /** Reads the feed once. A failed read changes nothing (the feed being down is not buses going missing). */
    async poll(now = Date.now()): Promise<void> {
        try { LiveFleetService.record(await RealTimeService.getLiveBuses(), now); }
        catch { /* RealTimeService has logged it; snapshot() reports the feed as down after a minute */ }
    },

    snapshot(now = Date.now()): FleetSnapshot {
        if (!day) return { day: reginaDateKey(now), inactiveAfterMin: INACTIVE_AFTER_MS / 60_000, holdMin: HOLD_MS / 60_000, breakAfterMin: BREAK_AFTER_MS / 60_000, trackingSince: null, feedOk: false, lastFeedAt: null, routes: ROUTE_NUMS.map(route => ({ route, status: 'checking', buses: 0, stopped: 0, held: 0, lastSeenAt: null, inactiveSince: null })), buses: [] };
        // While the feed is down the clock stops at its last good answer, so nothing goes missing for that
        const ref = Math.min(now, lastFeedOk);
        const list: FleetBus[] = [...buses.values()].map(b => {
            const { status, since } = statusOf(b, ref);
            return { busId: b.busId, route: b.route, line: b.line, status, inactive: status === 'stopped' || status === 'missing', lastSeenAt: iso(b.lastSeen), since: since === null ? null : iso(since), lat: b.lat, lng: b.lng };
        }).sort((a, b) => Number(b.inactive) - Number(a.inactive) || (Number(a.route) - Number(b.route)) || a.busId - b.busId);

        const routes: FleetRoute[] = ROUTE_NUMS.map(route => {
            const last = routeLastSeen.get(route) ?? null;
            const onIt = list.filter(b => b.route === route && b.status !== 'missing');
            const quietFor = ref - (last ?? trackingSince);
            const status: RouteStatus = (last !== null && ref - last < INACTIVE_AFTER_MS) || onIt.some(b => b.status === 'held') ? 'live' : quietFor >= INACTIVE_AFTER_MS ? 'inactive' : 'checking';
            return {
                route, status, buses: onIt.length, stopped: onIt.filter(b => b.status === 'stopped').length, held: onIt.filter(b => b.status === 'held').length,
                lastSeenAt: last === null ? null : iso(last),
                inactiveSince: status === 'inactive' ? iso(last ?? trackingSince) : null,
            };
        });
        return { day, inactiveAfterMin: INACTIVE_AFTER_MS / 60_000, holdMin: HOLD_MS / 60_000, breakAfterMin: BREAK_AFTER_MS / 60_000, trackingSince: iso(trackingSince), feedOk: now - lastFeedOk < FEED_STALE_MS, lastFeedAt: lastFeedOk ? iso(lastFeedOk) : null, routes, buses: list };
    },

    /** Tests: forget everything */
    _reset() { day = ''; trackingSince = 0; lastFeedOk = 0; buses.clear(); routeLastSeen.clear(); },
};
