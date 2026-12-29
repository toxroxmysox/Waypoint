import { describe, it, expect } from 'vitest';
import { inverseOf, revertSettled } from './revert';
import type { CommittedChange } from './types';

const update: CommittedChange = {
	action: 'update',
	collection: 'items',
	id: 'lunch',
	before: { title: 'Picnic lunch', start_time: '2026-11-03 09:00:00.000Z' },
	after: { title: 'Lunch at Taberna', start_time: '2026-11-03 09:40:00.000Z' },
	title: 'Picnic lunch',
	committed: true
};

describe('inverseOf', () => {
	it('restores every field nobody has touched since', () => {
		const inv = inverseOf(update, {
			title: 'Lunch at Taberna',
			start_time: '2026-11-03 09:40:00.000Z'
		});
		expect(inv).toEqual({
			data: { title: 'Picnic lunch', start_time: '2026-11-03 09:00:00.000Z' },
			delete: false,
			skipped: []
		});
	});

	it('skips, by name, a field someone changed since (story 27)', () => {
		const inv = inverseOf(update, { title: 'Brunch', start_time: '2026-11-03 09:40:00.000Z' });
		expect(inv.data).toEqual({ start_time: '2026-11-03 09:00:00.000Z' });
		expect(inv.skipped).toEqual(['Picnic lunch: title changed since']);
	});

	it('skips a record that was deleted since (Review Focus 5)', () => {
		expect(inverseOf(update, null)).toEqual({
			data: null,
			delete: false,
			skipped: ['Picnic lunch was deleted']
		});
	});

	it('removes a record it created (story 28)', () => {
		const create: CommittedChange = { ...update, action: 'create', before: null, title: 'Dinner' };
		expect(inverseOf(create, { id: 'lunch' })).toEqual({ data: null, delete: true, skipped: [] });
		expect(inverseOf(create, null).skipped).toEqual(['Dinner was deleted']);
	});

	it("says it can't undo a change that went out as a suggestion", () => {
		const sug: CommittedChange = {
			...update,
			action: 'create',
			via: 'suggestion',
			before: null,
			title: 'Cooking class',
			suggestionId: 's1'
		};
		expect(inverseOf(sug, null)).toEqual({
			data: null,
			delete: false,
			skipped: ["Cooking class: was sent as a suggestion, so I can't undo it"]
		});
	});

	it('leaves alone a change that never went through', () => {
		expect(inverseOf({ ...update, committed: false }, null)).toEqual({
			data: null,
			delete: false,
			skipped: []
		});
	});
});

describe('inverseOf — undo never clobbers (review I5)', () => {
	it('leaves a created record someone has edited since', () => {
		const create: CommittedChange = {
			...update,
			action: 'create',
			before: null,
			title: 'Lunch at Taberna'
		};
		expect(
			inverseOf(create, {
				title: 'Lunch at Taberna (moved)',
				start_time: '2026-11-03 09:40:00.000Z'
			})
		).toEqual({
			data: null,
			delete: false,
			skipped: [
				'Lunch at Taberna was changed since — remove it in the app if you still want it gone'
			]
		});
	});
});

describe('revertSettled (#520)', () => {
	it('marks undone when something was put back or nothing failed', () => {
		expect(revertSettled(1, 1)).toBe(true);
		expect(revertSettled(0, 0)).toBe(true);
	});
	it("doesn't mark undone when every step failed, so a retry can run", () => {
		expect(revertSettled(0, 2)).toBe(false);
	});
});

describe('expenses with estimated dollars (#603)', () => {
	const expense: CommittedChange = {
		...update,
		collection: 'expenses',
		id: 'tacos',
		title: 'Tacos',
		before: { amount_usd: 41 },
		after: { amount_usd: 0 }
	};
	it('blanked dollars that became an estimate still count as unchanged', () => {
		const inv = inverseOf(expense, { amount_usd: 37.5, dollars_estimated: true });
		expect(inv).toEqual({ data: { amount_usd: 41 }, delete: false, skipped: [] });
	});
	it('real dollars someone typed since do not', () => {
		const inv = inverseOf(expense, { amount_usd: 43, dollars_estimated: false });
		expect(inv.data).toBeNull();
		expect(inv.skipped).toEqual(['Tacos: amount usd changed since']);
	});
	it('an added expense whose blank dollars were estimated can be removed', () => {
		const added = { ...expense, action: 'create' as const, before: null };
		expect(inverseOf(added, { amount_usd: 37.5, dollars_estimated: true }).delete).toBe(true);
	});
});
