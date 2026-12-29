/** #603 — fetching a daily rate (backend/pb_hooks/expense-rates.js), service faked. */
import { describe, expect, it, vi } from 'vitest';
import { loadHookModule } from './load-hook-module';

const { rateFor, clearOutage } = loadHookModule('expense-rates.js', {
	'expense-dollars.js': loadHookModule('expense-dollars.js')
});

const row = (rate: unknown) => ({ date: '2026-12-20', base: 'MXN', quote: 'USD', rate });
const fakeApp = () => {
	const m = new Map<string, unknown>();
	return {
		store: () => ({
			get: (k: string) => m.get(k),
			set: (k: string, v: unknown) => m.set(k, v),
			remove: (k: string) => m.delete(k)
		})
	};
};
const setup = (answer: () => unknown) => {
	const app = fakeApp();
	const send = vi.fn((_req: unknown) => answer());
	const ask = (nowMs = 0, currency = 'MXN', env = () => '') =>
		rateFor(app, currency, '2026-12-20', { send, env, todayUtc: '2026-12-25', nowMs });
	return { app, send, ask };
};

describe('rateFor', () => {
	it('sends a currency and dates, nothing else', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [row(0.05)] }));
		ask();
		expect(send.mock.calls).toEqual([
			[
				{
					url: 'https://api.frankfurter.dev/v2/rates?from=2026-12-13&to=2026-12-20&base=MXN&quotes=USD',
					method: 'GET',
					timeout: 3
				}
			]
		]);
	});
	it('asks the address in WAYPOINT_RATES_URL', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [] }));
		ask(0, 'MXN', () => 'http://127.0.0.1:8300/rates');
		expect(send.mock.calls[0][0]).toMatchObject({
			url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:8300\/rates\?from=/)
		});
	});
	it('uses the newest row', () => {
		expect(setup(() => ({ statusCode: 200, json: [row(0.04), row(0.05)] })).ask()).toBe(0.05);
	});
	it.each([
		['no rows', () => ({ statusCode: 200, json: [] })],
		['a 503', () => ({ statusCode: 503, json: null })],
		['a body that is not a list', () => ({ statusCode: 200, json: null })],
		['a rate of 0', () => ({ statusCode: 200, json: [row(0)] })],
		['a negative rate', () => ({ statusCode: 200, json: [row(-1)] })],
		['a rate that is not a number', () => ({ statusCode: 200, json: [row('x')] })],
		[
			'a timeout',
			() => {
				throw new Error('timeout');
			}
		]
	])('gives null for %s', (_name, answer) => {
		expect(setup(answer).ask()).toBeNull();
	});
	it('asks once an hour for the same currency and day', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [row(0.05)] }));
		expect(ask(0)).toBe(0.05);
		expect(ask(59 * 60_000)).toBe(0.05);
		expect(send).toHaveBeenCalledTimes(1);
		ask(0, 'JPY');
		expect(send).toHaveBeenCalledTimes(2);
		ask(61 * 60_000);
		expect(send).toHaveBeenCalledTimes(3);
	});
	it('uses a kept rate while the service is down', () => {
		let up = true;
		const { ask } = setup(() =>
			up ? { statusCode: 200, json: [row(0.05)] } : { statusCode: 503 }
		);
		ask(0);
		up = false;
		expect(ask(1, 'JPY')).toBeNull();
		expect(ask(2)).toBe(0.05);
	});
	it('asks again when there was no rate', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [] }));
		ask(0);
		ask(1);
		expect(send).toHaveBeenCalledTimes(2);
	});
	it('throws for a currency the service does not know', () => {
		const { ask } = setup(() => ({ statusCode: 422, json: {} }));
		expect(() => ask()).toThrow('unknown-currency');
	});
	it('never sends anything that is not a currency code', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [row(1)] }));
		expect(() => ask(0, 'MXN&x=1')).toThrow('unknown-currency');
		expect(send).not.toHaveBeenCalled();
	});
});

describe('after an outage', () => {
	it.each([
		['a 503', () => ({ statusCode: 503, json: null })],
		[
			'a timeout',
			() => {
				throw new Error('timeout');
			}
		]
	])('%s pauses calls for a minute', (_name, answer) => {
		const { app, send, ask } = setup(answer);
		ask(1_000);
		expect(ask(60_000)).toBeNull();
		expect(send).toHaveBeenCalledTimes(1);
		ask(61_001);
		expect(send).toHaveBeenCalledTimes(2);
		clearOutage(app);
		ask(61_002);
		expect(send).toHaveBeenCalledTimes(3);
	});
	it('no rows is not an outage', () => {
		const { send, ask } = setup(() => ({ statusCode: 200, json: [] }));
		ask(1);
		ask(2);
		expect(send).toHaveBeenCalledTimes(2);
	});
});
