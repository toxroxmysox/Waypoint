/**
 * #541 — one case list for both copies of the phase layout rule: the app's
 * (phase-tiling.ts) and the hooks' (backend/pb_hooks/phase-layout.js). A case
 * that passes on one and not the other means they have drifted.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as app from './phase-tiling';

const hookModule: { exports: unknown } = { exports: {} };
new Function('module', 'exports', readFileSync('backend/pb_hooks/phase-layout.js', 'utf8'))(
	hookModule,
	hookModule.exports
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hook = hookModule.exports as any;

type Starts = [id: string, start: string][];
type Ranges = [id: string, start: string, end: string][];

const day = (n: number) => `2026-08-${String(n).padStart(2, '0')}`;
const TRIP = { start: day(1), end: day(10) };
const THREE: Starts = [
	['a', day(1)],
	['b', day(4)],
	['c', day(7)]
];

const appStarts = (s: Starts) => s.map(([id, start]) => ({ id, start_date: start }));
const hookStarts = (s: Starts) => s.map(([id, start]) => ({ id, start }));
const ranges = (tiled: app.TiledPhase[]): Ranges => tiled.map((p) => [p.id, p.start, p.end]);

const copies = {
	app: {
		tile: (s: Starts, end: string, start?: string) => app.retilePhases(appStarts(s), end, start),
		newStartError: (s: string, starts: string[]) =>
			app.validateNewPhaseStart(s, TRIP.start, TRIP.end, starts),
		moveStartError: (id: string, s: string, phases: Starts) =>
			app.validateMovePhaseStart(
				id,
				s,
				app.retilePhases(appStarts(phases), TRIP.end),
				TRIP.start,
				TRIP.end
			),
		dateChange: (s: Starts, start: string, end: string) => {
			const out = app.planDateChange(appStarts(s), start, end);
			return { phases: out.phases, merges: [...out.merges] };
		},
		adjacent: (s: Starts, id: string) => app.adjacentPhaseId(appStarts(s), id) ?? '',
		phasesOn: app.phasesOn,
		covering: app.coveringPhaseId
	},
	hook: {
		tile: (s: Starts, end: string, start?: string) => hook.tile(hookStarts(s), end, start),
		newStartError: (s: string, starts: string[]) =>
			hook.newStartError(s, TRIP.start, TRIP.end, starts),
		moveStartError: (id: string, s: string, phases: Starts) =>
			hook.moveStartError(id, s, hookStarts(phases), TRIP.start, TRIP.end),
		dateChange: (s: Starts, start: string, end: string) => {
			const out = hook.dateChange(hookStarts(s), start, end);
			return {
				phases: out.phases,
				merges: out.merges.map((m: { from: string; into: string }) => [m.from, m.into])
			};
		},
		adjacent: (s: Starts, id: string) => hook.adjacent(hookStarts(s), id),
		phasesOn: hook.phasesOn,
		covering: (d: string, tiled: app.TiledPhase[]) => hook.covering(d, tiled)
	}
};

describe.each(Object.entries(copies))('phase layout: %s copy', (_name, rule) => {
	it('tiles any order of starts, sharing travel days', () => {
		const tiled = rule.tile([THREE[2], THREE[0], THREE[1]], TRIP.end);
		expect(ranges(tiled)).toEqual([
			['a', day(1), day(4)],
			['b', day(4), day(7)],
			['c', day(7), day(10)]
		]);
		expect(tiled.map((p: app.TiledPhase) => p.order)).toEqual([0, 1, 2]);
		expect(rule.phasesOn(day(4), tiled)).toEqual(['a', 'b']);
		expect(rule.phasesOn(day(5), tiled)).toEqual(['b']);
		expect(rule.covering(day(4), tiled)).toBe('b');
		expect(rule.covering('2026-07-30', tiled)).toBe('a');
	});

	it('gives a one-phase trip the whole range', () => {
		expect(ranges(rule.tile([['a', day(3)]], TRIP.end, TRIP.start))).toEqual([
			['a', day(1), day(10)]
		]);
	});

	it('refuses a new phase outside the trip or on a boundary', () => {
		const starts = THREE.map((p) => p[1]);
		expect(rule.newStartError(day(1), starts)).toBe(
			'A new phase must start after the trip begins.'
		);
		expect(rule.newStartError(day(10), starts)).toBe(
			'A new phase must start before the trip ends.'
		);
		expect(rule.newStartError(day(4), starts)).toBe('A phase already starts on that day.');
		expect(rule.newStartError(day(5), starts)).toBeNull();
	});

	it('keeps a moved start between its neighbours', () => {
		expect(rule.moveStartError('a', day(2), THREE)).toBe(
			'The first phase must start when the trip begins.'
		);
		expect(rule.moveStartError('b', day(7), THREE)).toBe(
			`This phase must start between ${day(1)} and ${day(7)}.`
		);
		expect(rule.moveStartError('c', day(10), THREE)).toBe(
			`This phase must start between ${day(4)} and ${day(10)}.`
		);
		expect(rule.moveStartError('b', day(5), THREE)).toBeNull();
	});

	it('picks the adjacent phase for a delete: first, middle, last, only', () => {
		expect(rule.adjacent(THREE, 'a')).toBe('b');
		expect(rule.adjacent(THREE, 'b')).toBe('a');
		expect(rule.adjacent(THREE, 'c')).toBe('b');
		expect(rule.adjacent([['a', day(1)]], 'a')).toBe('');
		// The survivors retile; a deleted first phase's successor is pinned.
		expect(ranges(rule.tile([THREE[1], THREE[2]], TRIP.end, TRIP.start))).toEqual([
			['b', day(1), day(7)],
			['c', day(7), day(10)]
		]);
	});

	it('merges phases that no longer fit when the start moves later', () => {
		const out = rule.dateChange(THREE, day(5), day(10));
		expect(out.merges).toEqual([['a', 'b']]);
		expect(ranges(out.phases)).toEqual([
			['b', day(5), day(7)],
			['c', day(7), day(10)]
		]);
	});

	it('merges phases that no longer fit when the end moves earlier', () => {
		const out = rule.dateChange(THREE, day(1), day(4));
		expect(out.merges).toEqual([
			['b', 'a'],
			['c', 'a']
		]);
		expect(ranges(out.phases)).toEqual([['a', day(1), day(4)]]);
	});

	it('stretches the outer phases when the trip grows at both ends', () => {
		const out = rule.dateChange(THREE, '2026-07-28', day(14));
		expect(out.merges).toEqual([]);
		expect(ranges(out.phases)).toEqual([
			['a', '2026-07-28', day(4)],
			['b', day(4), day(7)],
			['c', day(7), day(14)]
		]);
	});
});
