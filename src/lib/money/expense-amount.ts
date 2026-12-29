import { currencyDigits } from './currencies';
import type { Expense } from './types';

// #603 — how an expense's amount reads: dollars first, "~" on an estimate, and
// the amount as paid beside it.

type Amounts = Pick<
	Expense,
	'amount_usd' | 'local_amount' | 'local_currency' | 'dollars_estimated'
>;

/** Paid in a local currency, and no rate for it yet. Counts for nothing until then. */
export const hasNoEstimate = (e: Amounts): boolean => (e.local_amount ?? 0) > 0 && !e.amount_usd;

/** `750 MXN`; decimals only when there are some. */
export function formatLocal(amount: number, currency: string): string {
	const digits = Number.isInteger(amount) ? 0 : currencyDigits(currency);
	const n = new Intl.NumberFormat('en-US', {
		minimumFractionDigits: digits,
		maximumFractionDigits: Math.max(digits, 2)
	}).format(amount);
	return `${n} ${currency}`;
}

export function expenseAmount(e: Amounts): { main: string; local: string } {
	const local = e.local_amount ? formatLocal(e.local_amount, e.local_currency ?? '') : '';
	if (hasNoEstimate(e)) return { main: 'No estimate yet', local };
	return { main: `${e.dollars_estimated ? '~' : ''}$${e.amount_usd.toFixed(2)}`, local };
}

/** One line, whole dollars without cents: the connector's style. */
export function expenseAmountText(e: Amounts): string {
	const { main, local } = expenseAmount(e);
	return main.replace(/\.00$/, '') + (local ? ` (${local})` : '');
}

/** The quiet line under a total that includes estimates; '' when every amount is real. */
export function estimateNote(expenses: Amounts[]): string {
	const missing = expenses.filter(hasNoEstimate).length;
	const estimated = expenses.some((e) => e.dollars_estimated && !hasNoEstimate(e));
	const parts: string[] = [];
	if (estimated) parts.push('Some expenses are estimates, so this may shift.');
	if (missing === 1) parts.push("1 expense has no estimate yet and isn't counted.");
	if (missing > 1) parts.push(`${missing} expenses have no estimate yet and aren't counted.`);
	return parts.join(' ');
}
