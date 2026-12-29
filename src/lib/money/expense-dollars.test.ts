/** #603 — the hooks' dollar rules (backend/pb_hooks/expense-dollars.js). */
import { describe, expect, it, vi } from 'vitest';
import { loadHookModule } from './load-hook-module';

const { toDollars, rateDate, resolveDollars, dollarShares } = loadHookModule('expense-dollars.js');

const MXN = { localAmount: 750, currency: 'MXN', date: '2026-12-20', amountUsd: 0 };
const est = { ...MXN, amountUsd: 37.5, estimated: true };
const real = { ...MXN, amountUsd: 41, estimated: false };
const rate = (n: number | null) => vi.fn(() => n);

describe('toDollars', () => {
	it('rounds to cents, never below one', () => {
		expect(toDollars(750, 0.05)).toBe(37.5);
		expect(toDollars(1, 0.00006)).toBe(0.01);
	});
});

describe('rateDate', () => {
	it('is the expense date, or today for a future one', () => {
		expect(rateDate('2027-03-01', '2026-12-25')).toBe('2026-12-25');
		expect(rateDate('2026-12-20 00:00:00.000Z', '2026-12-25')).toBe('2026-12-20');
	});
});

describe('resolveDollars on create', () => {
	it('dollars only: as today, no rate asked for', () => {
		const r = rate(0.05);
		const next = { ...MXN, localAmount: 0, currency: '', amountUsd: 20 };
		expect(resolveDollars(next, null, 'value', r)).toEqual({ amountUsd: 20, estimated: false });
		expect(r).not.toHaveBeenCalled();
	});
	it('local only: estimated', () => {
		expect(resolveDollars(MXN, null, 'blank', rate(0.05))).toEqual({
			amountUsd: 37.5,
			estimated: true
		});
	});
	it('both: the given dollars, no rate asked for', () => {
		const r = rate(0.05);
		expect(resolveDollars({ ...MXN, amountUsd: 41 }, null, 'value', r)).toEqual({
			amountUsd: 41,
			estimated: false
		});
		expect(r).not.toHaveBeenCalled();
	});
	it('no rate: saved without dollars', () => {
		expect(resolveDollars(MXN, null, 'blank', rate(null))).toEqual({
			amountUsd: 0,
			estimated: true
		});
	});
	it.each([
		['neither amount', { localAmount: 0, currency: '' }, 'Enter an amount.'],
		['amount without currency', { currency: '' }, 'Pick a currency.'],
		['currency without amount', { localAmount: 0 }, 'Enter an amount.'],
		['a negative local amount', { localAmount: -5 }, 'Enter an amount.'],
		['USD as a local currency', { currency: 'USD' }, 'Enter dollars as dollars.']
	])('%s: refused', (_name, change, error) => {
		expect(resolveDollars({ ...MXN, ...change }, null, 'blank', rate(0.05))).toEqual({ error });
	});
	it('negative dollars: refused', () => {
		const next = { ...MXN, amountUsd: -1 };
		expect(resolveDollars(next, null, 'value', rate(0.05))).toEqual({ error: 'Enter an amount.' });
	});
});

describe('resolveDollars on update', () => {
	it.each(['absent', 'blank'])('an estimate stays when nothing relevant changed (%s)', (sent) => {
		const r = rate(0.06);
		expect(resolveDollars({ ...MXN, amountUsd: 37.5 }, est, sent, r)).toEqual({
			amountUsd: 37.5,
			estimated: true
		});
		expect(r).not.toHaveBeenCalled();
	});
	it.each([
		['amount', { localAmount: 1000 }, 60],
		['currency', { currency: 'KES' }, 45],
		['date', { date: '2026-12-21' }, 45]
	])('an estimate is recalculated when the %s changes', (_name, change, dollars) => {
		const r = rate(0.06);
		const next = { ...MXN, amountUsd: 37.5, ...change };
		expect(resolveDollars(next, est, 'absent', r)).toEqual({ amountUsd: dollars, estimated: true });
		expect(r).toHaveBeenCalledTimes(1);
	});
	it('the same date in the longer stored form is not a change', () => {
		const r = rate(0.06);
		const next = { ...MXN, amountUsd: 37.5, date: '2026-12-20 00:00:00.000Z' };
		expect(resolveDollars(next, est, 'absent', r).amountUsd).toBe(37.5);
		expect(r).not.toHaveBeenCalled();
	});
	it('a missing estimate is tried again on any edit', () => {
		const prev = { ...est, amountUsd: 0 };
		expect(resolveDollars(MXN, prev, 'absent', rate(0.05))).toEqual({
			amountUsd: 37.5,
			estimated: true
		});
	});
	it('real dollars replace an estimate', () => {
		expect(resolveDollars({ ...MXN, amountUsd: 41 }, est, 'value', rate(0.05))).toEqual({
			amountUsd: 41,
			estimated: false
		});
	});
	it.each([
		['amount', { localAmount: 1000 }],
		['date', { date: '2026-12-21' }]
	])('real dollars stay when the %s changes', (_name, change) => {
		const r = rate(0.06);
		expect(resolveDollars({ ...MXN, amountUsd: 41, ...change }, real, 'absent', r)).toEqual({
			amountUsd: 41,
			estimated: false
		});
		expect(r).not.toHaveBeenCalled();
	});
	it('real dollars cleared: estimated again', () => {
		expect(resolveDollars(MXN, real, 'blank', rate(0.05))).toEqual({
			amountUsd: 37.5,
			estimated: true
		});
	});
	it('local removed from an estimate without giving dollars: refused', () => {
		const next = { ...MXN, localAmount: 0, currency: '', amountUsd: 37.5 };
		expect(resolveDollars(next, est, 'absent', rate(0.05))).toEqual({
			error: 'Enter the dollars.'
		});
	});
	it('local removed from real dollars: the dollars stay', () => {
		const next = { ...MXN, localAmount: 0, currency: '', amountUsd: 41 };
		expect(resolveDollars(next, real, 'absent', rate(0.05))).toEqual({
			amountUsd: 41,
			estimated: false
		});
	});
});

describe('dollarShares', () => {
	it('gives the leftover cent to the payer', () => {
		expect(dollarShares({ a: 250, b: 250, c: 250 }, 10, 'b')).toEqual({
			a: 3.33,
			b: 3.34,
			c: 3.33
		});
	});
	it('payer not in the split: the largest share gets it', () => {
		expect(dollarShares({ a: 500, b: 250 }, 10, 'z')).toEqual({ a: 6.67, b: 3.33 });
		expect(dollarShares({ a: 500, b: 250, z: 0 }, 10, 'z')).toEqual({ a: 6.67, b: 3.33, z: 0 });
	});
	it('no estimate yet: the names stay, at zero', () => {
		expect(dollarShares({ a: 500, b: 250 }, 0, 'a')).toEqual({ a: 0, b: 0 });
	});
	it('always adds up to the dollars, in cents, and never goes negative', () => {
		let seed = 603;
		const next = (max: number) => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed % max;
		};
		for (let i = 0; i < 200; i++) {
			const typed: Record<string, number> = {};
			const people = 1 + next(6);
			for (let p = 0; p < people; p++) typed['m' + p] = (1 + next(500000)) / 100;
			const cents = 1 + next(100000);
			const shares = Object.values<number>(dollarShares(typed, cents / 100, 'm' + next(7)));
			expect(shares).toHaveLength(people);
			expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
			expect(shares.reduce((s, v) => s + Math.round(v * 100), 0)).toBe(cents);
		}
	});
});
