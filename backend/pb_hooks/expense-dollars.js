// What an expense costs in dollars (#603, ADR-0028), on plain values only.
// Required by hooks inside the callback: require(`${__hooks}/expense-dollars.js`).
// Tests: src/lib/money/expense-dollars.test.ts.

const toDay = (d) => String(d || '').substring(0, 10);

// At least one cent: 0 means "no estimate yet".
const toDollars = (localAmount, rate) => Math.max(1, Math.round(localAmount * rate * 100)) / 100;

// The rate service has nothing for future dates, so those use today's rate.
const rateDate = (date, todayUtc) => {
	const day = toDay(date);
	const today = toDay(todayUtc);
	return day < today ? day : today;
};

// next/prev: { localAmount, currency, date, amountUsd }, prev also `estimated`,
// or null on create. sent: what the request did with the dollars ('value',
// 'blank' or 'absent'). rateFor() is called only when an estimate is needed.
const resolveDollars = (next, prev, sent, rateFor) => {
	if (next.localAmount < 0 || (sent === 'value' && next.amountUsd < 0)) {
		return { error: 'Enter an amount.' };
	}
	if (next.currency === 'USD') return { error: 'Enter dollars as dollars.' };
	if (next.localAmount > 0 && !next.currency) return { error: 'Pick a currency.' };
	if (next.currency && !(next.localAmount > 0)) return { error: 'Enter an amount.' };

	if (sent === 'value' && next.amountUsd > 0)
		return { amountUsd: next.amountUsd, estimated: false };
	if (sent === 'absent' && prev && !prev.estimated && prev.amountUsd > 0) {
		return { amountUsd: prev.amountUsd, estimated: false };
	}
	if (!next.currency) {
		return { error: prev && prev.estimated ? 'Enter the dollars.' : 'Enter an amount.' };
	}

	const unchanged =
		prev &&
		prev.estimated &&
		prev.amountUsd > 0 &&
		prev.localAmount === next.localAmount &&
		prev.currency === next.currency &&
		toDay(prev.date) === toDay(next.date);
	if (unchanged) return { amountUsd: prev.amountUsd, estimated: true };

	const rate = rateFor();
	return { amountUsd: rate ? toDollars(next.localAmount, rate) : 0, estimated: true };
};

// Typed shares -> dollar shares. Rounded down in cents; what is left goes to the
// payer, or to the largest share when the payer has none.
const dollarShares = (typed, amountUsd, payerId) => {
	const ids = Object.keys(typed);
	const total = Math.round(amountUsd * 100);
	const parts = ids.map((id) => Math.round((Number(typed[id]) || 0) * 1000));
	const whole = parts.reduce((s, p) => s + p, 0);
	const cents = parts.map((p) => (whole > 0 ? Math.floor((total * p) / whole) : 0));
	if (whole > 0) {
		let taker = ids.indexOf(payerId);
		if (taker === -1 || !(parts[taker] > 0)) taker = parts.indexOf(Math.max.apply(null, parts));
		cents[taker] += total - cents.reduce((s, c) => s + c, 0);
	}
	const out = {};
	ids.forEach((id, i) => (out[id] = cents[i] / 100));
	return out;
};

module.exports = { toDollars, rateDate, resolveDollars, dollarShares };
