/*
 Frontend model for live bus data.
 */

export interface BusPosition {
    bus_id: number;
    lat: number;
    lng: number;
    heading: number;
    speed: number;
    route_num: number | string;
    line_name: string;
    /** Out of the feed for 20+ minutes after it was last seen at a stop: shown there faded (LiveFleetService.withHeld) */
    missing?: boolean;
    /** Missing: seconds since the feed last had it */
    last_seen_ago_s?: number;
}
