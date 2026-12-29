// The public daily rate for one currency (#603, ADR-0028). The service gets a
// currency and dates, nothing about the trip.
// Tests: src/lib/money/expense-rates.test.ts, which passes `deps`
// ({ send, env, todayUtc, nowMs }); hooks pass none.

const OUTAGE_KEY = 'expense_rates_outage';
const PAUSE_MS = 60 * 1000;

const daysBefore = (day, n) =>
	new Date(Date.parse(day + 'T00:00:00Z') - n * 86400000).toISOString().substring(0, 10);

// Dollars per unit, or null when there is no rate. Throws Error('unknown-currency').
// After a failed call it answers null for a minute without asking: a connector
// commit saves up to 50 expenses in one transaction, and each must not wait.
const rateFor = (app, currency, date, deps) => {
	deps = deps || {};
	const send = deps.send || ((req) => $http.send(req));
	const env = deps.env || ((key) => $os.getenv(key));
	const now = deps.nowMs === undefined ? Date.now() : deps.nowMs;
	const today = deps.todayUtc || new Date().toISOString();
	const { rateDate } = require(`${__hooks}/expense-dollars.js`);

	if (!/^[A-Z]{3}$/.test(currency)) throw new Error('unknown-currency');

	const failedAt = app.store().get(OUTAGE_KEY);
	if (failedAt && now - Number(failedAt) < PAUSE_MS) return null;

	const to = rateDate(date, today);
	// A week back: some currencies have gaps on weekends and holidays.
	const query = 'from=' + daysBefore(to, 7) + '&to=' + to + '&base=' + currency + '&quotes=USD';
	const base = env('WAYPOINT_RATES_URL') || 'https://api.frankfurter.dev/v2/rates';

	let res = null;
	try {
		res = send({ url: base + '?' + query, method: 'GET', timeout: 3 });
	} catch (err) {
		console.log('expense-rates: ' + err);
	}
	if (res && res.statusCode === 422) throw new Error('unknown-currency');
	if (!res || res.statusCode !== 200) {
		app.store().set(OUTAGE_KEY, now);
		return null;
	}

	const rows = res.json;
	const last = rows && rows.length ? rows[rows.length - 1] : null;
	const rate = last ? Number(last.rate) : 0;
	return rate > 0 && isFinite(rate) ? rate : null;
};

const clearOutage = (app) => app.store().remove(OUTAGE_KEY);

module.exports = { rateFor, clearOutage };
