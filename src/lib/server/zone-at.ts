// #602 — coordinates → IANA zone, offline. Server-only: keeps the table out of
// the client bundle.
import tzlookup from '@photostructure/tz-lookup';

export function zoneAt(lat: number, lng: number): string | null {
	try {
		return tzlookup(lat, lng) || null;
	} catch {
		return null;
	}
}
