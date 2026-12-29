import { describe, it, expect } from 'vitest';
import { WRITABLE, BLOCKED_COLLECTIONS, allowedValues, blockedReason } from './registry';
import type { Trip } from '$lib/types';

const dated = {
	start_date: '2026-11-01 00:00:00.000Z',
	end_date: '2026-11-08 00:00:00.000Z'
} as Trip;
const dateless = { start_date: '', end_date: '' } as Trip;

describe("blockedReason — the can't-list", () => {
	it('blocks members and invitations', () => {
		expect(blockedReason('trip_members')).not.toBeNull();
		expect(blockedReason('pending_invites')).not.toBeNull();
	});
	it('blocks authorship fields', () => {
		expect(blockedReason('items', 'created_by')).not.toBeNull();
	});
	it('blocks AI settings', () => {
		expect(blockedReason('trips', 'ai_write')).not.toBeNull();
		expect(blockedReason('trips', 'ai_access')).not.toBeNull();
	});
	it('blocks file fields (upload deferred)', () => {
		expect(blockedReason('memories', 'photo')).not.toBeNull();
	});
	it('allows an ordinary field', () => {
		expect(blockedReason('items', 'title')).toBeNull();
	});
	it('blocks a collection nobody classified', () => {
		expect(blockedReason('brand_new_thing')).not.toBeNull();
	});
	it('blocks a per-collection field (scenario status is set by choosing)', () => {
		expect(blockedReason('scenarios', 'status')).not.toBeNull();
	});
	it('no collection is both writable and blocked', () => {
		for (const name of BLOCKED_COLLECTIONS) expect(WRITABLE[name]).toBeUndefined();
	});
});

describe('registry validate — rules the app checked only in its forms', () => {
	it('refuses an unknown timezone', () => {
		expect(
			WRITABLE.trips.validate!({ timezone: 'Mars/Olympus' }, { action: 'update', trip: dated })
		).toMatch(/timezone/i);
		expect(
			WRITABLE.trips.validate!({ timezone: 'Europe/Lisbon' }, { action: 'update', trip: dated })
		).toBeNull();
	});
	it('closes scenarios once the trip has dates', () => {
		expect(WRITABLE.scenarios.validate!({ title: 'x' }, { action: 'create', trip: dated })).toMatch(
			/already has dates/
		);
		expect(
			WRITABLE.scenarios.validate!({ title: 'x' }, { action: 'create', trip: dateless })
		).toBeNull();
	});
	it('wants scenario dates both-or-neither and in order', () => {
		const ctx = { action: 'create' as const, trip: dateless };
		expect(WRITABLE.scenarios.validate!({ date_start: '2027-01-01' }, ctx)).toMatch(/both dates/);
		expect(
			WRITABLE.scenarios.validate!({ date_start: '2027-01-05', date_end: '2027-01-01' }, ctx)
		).toMatch(/before/);
	});
	it('refuses negative budgets', () => {
		expect(
			WRITABLE.money_units.validate!({ budget_usd: -5 }, { action: 'create', trip: dated })
		).toMatch(/budget/i);
		expect(
			WRITABLE.scenarios.validate!({ budget_per_person: -1 }, { action: 'create', trip: dateless })
		).toMatch(/budget/i);
	});
	it('closes the availability poll once the trip has dates', () => {
		expect(
			WRITABLE.availability.validate!({ value: 'available' }, { action: 'create', trip: dated })
		).toMatch(/already has dates/);
	});
	it('only takes code documents (file upload deferred)', () => {
		expect(
			WRITABLE.documents.validate!({ kind: 'file' }, { action: 'create', trip: dated })
		).toMatch(/upload/i);
		expect(
			WRITABLE.documents.validate!(
				{ kind: 'code', code_value: 'X' },
				{ action: 'create', trip: dated }
			)
		).toBeNull();
	});
});

describe('allowedValues — describe lists the choices (#520)', () => {
	it('reads a | b | c hints as the allowed values', () => {
		expect(allowedValues(WRITABLE.expenses.fields.category)).toEqual([
			'lodging',
			'transportation',
			'food',
			'activity',
			'other'
		]);
		expect(allowedValues(WRITABLE.expenses.fields.split_mode)).toEqual(['equal', 'by_amount']);
		expect(allowedValues(WRITABLE.trip_goals.fields.manual_status)).toEqual([
			'unplanned',
			'planned',
			'done',
			'considered'
		]);
	});
	it('ignores free-text hints, even ones with a pipe in a sentence', () => {
		expect(allowedValues('what it is')).toBeNull();
		expect(allowedValues(WRITABLE.trip_budgets.fields.categories)).toBeNull();
		expect(allowedValues(WRITABLE.items.fields.status)).toEqual([
			'planned',
			'done',
			'considered',
			'unplanned'
		]);
	});
});

describe('vote labels name the read that gives your_vote (#520, #567)', () => {
	it.each([
		['votes', 'get_item'],
		['goal_votes', 'get_trip'],
		['scenario_votes', 'get_trip']
	])('%s → %s', (collection, read) => {
		expect(WRITABLE[collection].label).toContain(`${read} gives as your_vote`);
	});
});

describe('items.rating is writable (#576)', () => {
	it('describe lists its values and the closeout rule', () => {
		expect(allowedValues(WRITABLE.items.fields.rating)).toEqual(['recommend', 'not_recommend']);
		expect(WRITABLE.items.fields.rating).toMatch(/done items only.*empty to clear/);
	});
});

describe('expenses in a local currency (#603)', () => {
	const check = (data: Record<string, unknown>, action: 'create' | 'update' = 'create') =>
		WRITABLE.expenses.validate!(data, { action, trip: dated });
	it('wants an amount, in dollars or as paid', () => {
		expect(check({ description: 'Tacos' })).toMatch(/how much/i);
		expect(check({ amount_usd: 20 })).toBeNull();
		expect(check({ local_amount: 750, local_currency: 'MXN' })).toBeNull();
		expect(check({ description: 'Tacos' }, 'update')).toBeNull();
	});
	it('refuses a currency Waypoint does not know, and dollars as a local one', () => {
		expect(check({ local_amount: 5, local_currency: 'ZZZ' })).toMatch(/"ZZZ" isn't a currency/);
		expect(check({ local_amount: 5, local_currency: 'USD' })).toMatch(/amount_usd/);
		expect(check({ local_currency: '' }, 'update')).toBeNull();
	});
	it('tells the AI never to convert, and keeps the estimate flag to itself', () => {
		expect(WRITABLE.expenses.fields.amount_usd).toMatch(/leave it out/i);
		expect(WRITABLE.expenses.fields.amount_usd).toMatch(/never convert/i);
		expect(Object.keys(WRITABLE.expenses.fields)).not.toContain('dollars_estimated');
	});
});
