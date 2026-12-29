import { describe, expect, it } from 'vitest';
import { estimateNote, expenseAmount, expenseAmountText, formatLocal } from './expense-amount';

const pesos = { local_amount: 750, local_currency: 'MXN' };
const dollarsOnly20 = { amount_usd: 20 };
const estimated = { ...pesos, amount_usd: 37.5, dollars_estimated: true };
const realWithLocal = { ...pesos, amount_usd: 41, dollars_estimated: false };
const noEstimate = { ...pesos, amount_usd: 0, dollars_estimated: true };

describe('expenseAmount', () => {
	it('puts dollars first, with "~" on an estimate and the local amount apart', () => {
		expect(expenseAmount(dollarsOnly20)).toEqual({ main: '$20.00', local: '' });
		expect(expenseAmount(estimated)).toEqual({ main: '~$37.50', local: '750 MXN' });
		expect(expenseAmount(realWithLocal)).toEqual({ main: '$41.00', local: '750 MXN' });
		expect(expenseAmount(noEstimate)).toEqual({ main: 'No estimate yet', local: '750 MXN' });
	});
	it('fits on one line for the connector', () => {
		expect(expenseAmountText(estimated)).toBe('~$37.50 (750 MXN)');
		expect(expenseAmountText(noEstimate)).toBe('No estimate yet (750 MXN)');
		expect(expenseAmountText(dollarsOnly20)).toBe('$20');
	});
	it('shows decimals only when there are some', () => {
		expect(formatLocal(1250.5, 'MXN')).toBe('1,250.50 MXN');
		expect(formatLocal(12000, 'JPY')).toBe('12,000 JPY');
	});
});

describe('estimateNote', () => {
	it('is empty when every amount is real', () => {
		expect(estimateNote([dollarsOnly20, realWithLocal])).toBe('');
	});
	it('says that estimates may shift', () => {
		expect(estimateNote([estimated])).toBe('Some expenses are estimates, so this may shift.');
	});
	it('says how many are not counted', () => {
		expect(estimateNote([noEstimate])).toBe("1 expense has no estimate yet and isn't counted.");
		expect(estimateNote([noEstimate, noEstimate])).toBe(
			"2 expenses have no estimate yet and aren't counted."
		);
	});
	it('says both when both are true', () => {
		expect(estimateNote([estimated, noEstimate])).toBe(
			"Some expenses are estimates, so this may shift. 1 expense has no estimate yet and isn't counted."
		);
	});
});
