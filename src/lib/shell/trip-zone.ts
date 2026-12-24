// #602 — is the trip's time zone missing, or on a different clock from its places?
import { isValidTimeZone } from './trip-time';

export interface LocatedPlace {
	type?: string;
	location_coords?: { lat: number; lng: number } | null;
}

export type ZoneWarning =
	| { kind: 'blank'; suggested: string | null }
	| { kind: 'mismatch'; suggested: string };

/** Minutes ahead of UTC in `tz` at `at`. */
function offsetAt(tz: string, at: Date): number {
	const wall = new Intl.DateTimeFormat('sv-SE', {
		timeZone: tz,
		dateStyle: 'short',
		timeStyle: 'medium'
	}).format(at);
	return Math.round((Date.parse(wall.replace(' ', 'T') + 'Z') - at.getTime()) / 60_000);
}

/**
 * Compares clocks, not names (Madrid and Paris agree), on the trip's start date.
 * Transport is left out: its pin is usually where a journey starts, often home.
 * A trip across zones only warns when most of its places disagree.
 */
export function zoneWarning(
	trip: { timezone?: string; start_date?: string },
	places: LocatedPlace[],
	zoneAt: (lat: number, lng: number) => string | null,
	now: Date = new Date()
): ZoneWarning | null {
	const zones: string[] = [];
	for (const p of places) {
		const c = p.location_coords;
		if (p.type === 'transportation' || !c || (!c.lat && !c.lng)) continue;
		const z = zoneAt(c.lat, c.lng);
		if (z) zones.push(z);
	}
	const count = (z: string) => zones.filter((x) => x === z).length;
	const common = [...zones].sort((a, b) => count(b) - count(a))[0] ?? null;

	const tz = trip.timezone?.trim();
	if (!tz || !isValidTimeZone(tz)) return { kind: 'blank', suggested: common };
	if (!common) return null;

	const start = trip.start_date ? new Date(trip.start_date.slice(0, 10) + 'T12:00:00Z') : now;
	const mine = offsetAt(tz, start);
	const off = zones.filter((z) => offsetAt(z, start) !== mine);
	if (off.length * 2 <= zones.length) return null;
	const offCount = (z: string) => off.filter((x) => x === z).length;
	return { kind: 'mismatch', suggested: [...off].sort((a, b) => offCount(b) - offCount(a))[0] };
}
