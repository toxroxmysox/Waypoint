import { describe, expect, it } from 'vitest';
import {
	COUNTRY_CURRENCY,
	CURRENCIES,
	currencyDigits,
	currencyForCountry,
	currencyName,
	lastCurrency,
	localCurrencies
} from './currencies';
import type { Expense } from './types';

describe('currencyForCountry', () => {
	it('finds the currency, in any letter case', () => {
		expect(currencyForCountry('mx')).toBe('MXN');
		expect(
			['KE', 'TZ', 'ZM', 'BW', 'NA', 'IS', 'CO', 'JP', 'HR', 'EC'].map((c) => currencyForCountry(c))
		).toEqual(['KES', 'TZS', 'ZMW', 'BWP', 'NAD', 'ISK', 'COP', 'JPY', 'EUR', 'USD']);
	});
	it('is null for none or an unknown one', () => {
		expect(currencyForCountry('')).toBeNull();
		expect(currencyForCountry('XX')).toBeNull();
	});
	it('only ever gives a currency the rate service has', () => {
		const known = new Set([...CURRENCIES, 'USD']);
		expect([...COUNTRY_CURRENCY.values()].filter((c) => !known.has(c))).toEqual([]);
	});
});

describe('the list', () => {
	it('has no dollars in it, and every code has a name', () => {
		for (const no of ['USD', 'XDR', 'CNH']) expect(CURRENCIES).not.toContain(no);
		expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length);
		expect(currencyName('MXN')).toBe('Mexican Peso');
	});
	it('knows each currency’s decimals', () => {
		expect([currencyDigits('JPY'), currencyDigits('MXN'), currencyDigits('KWD')]).toEqual([
			0, 2, 3
		]);
	});
});

describe('localCurrencies', () => {
	it('is the phases’ currencies in trip order, once each, without dollars', () => {
		const phases = ['KE', 'US', '', 'TZ', 'KE'].map((country_code) => ({ country_code }));
		expect(localCurrencies([...phases, {}])).toEqual(['KES', 'TZS']);
	});
});

describe('lastCurrency', () => {
	const e = (created_by: string, created: string, local_currency?: string) =>
		({ created_by, created, local_currency }) as Expense;
	it('is what this member used last, whatever the list order', () => {
		const list = [e('a', '2026-01-02', 'MXN'), e('b', '2026-01-09', 'KES'), e('a', '2026-01-01')];
		expect(lastCurrency(list, 'a')).toBe('MXN');
	});
	it('is dollars after a dollar expense, and with none', () => {
		expect(lastCurrency([e('a', '2026-01-01', 'MXN'), e('a', '2026-01-02', '')], 'a')).toBe('USD');
		expect(lastCurrency([], 'a')).toBe('USD');
	});
});
