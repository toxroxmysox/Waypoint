import { describe, it, expect } from 'vitest';
import { zoneWarning } from './trip-zone';
import { zoneAt } from '$lib/server/zone-at';

const madrid = { type: 'activity', location_coords: { lat: 40.4168, lng: -3.7038 } };
const paris = { type: 'meal', location_coords: { lat: 48.8566, lng: 2.3522 } };
const chicago = { type: 'activity', location_coords: { lat: 41.8781, lng: -87.6298 } };
const start_date = '2026-06-10 00:00:00.000Z';
const warn = (timezone: string, places: Parameters<typeof zoneWarning>[1]) =>
	zoneWarning({ timezone, start_date }, places, zoneAt);

describe('zone suggestion (#602)', () => {
	it('looks a city up offline', () => {
		expect(zoneAt(40.4168, -3.7038)).toBe('Europe/Madrid');
		expect(zoneAt(35.6762, 139.6503)).toBe('Asia/Tokyo');
		expect(zoneAt(999, 0)).toBeNull();
	});

	it('suggests the most common zone for a blank or invalid one', () => {
		for (const tz of ['', 'Spain']) {
			expect(warn(tz, [madrid, madrid, chicago])).toEqual({
				kind: 'blank',
				suggested: 'Europe/Madrid'
			});
		}
		expect(warn('', [])).toEqual({ kind: 'blank', suggested: null });
	});
});

describe('zone mismatch (#602)', () => {
	it('warns when the places are on another clock', () => {
		expect(warn('America/Chicago', [madrid, paris])).toEqual({
			kind: 'mismatch',
			suggested: 'Europe/Madrid'
		});
	});

	it('is quiet when the clocks agree, whatever the zone is called', () => {
		expect(warn('Europe/Paris', [madrid])).toBeNull();
	});

	it('is quiet with nothing to compare', () => {
		expect(warn('America/Chicago', [])).toBeNull();
		expect(warn('America/Chicago', [{ location_coords: { lat: 0, lng: 0 } }])).toBeNull();
	});

	it('ignores transport pins and a minority of far places', () => {
		expect(warn('Europe/Madrid', [{ ...chicago, type: 'transportation' }])).toBeNull();
		expect(warn('Europe/Madrid', [madrid, paris, chicago])).toBeNull();
	});
});
