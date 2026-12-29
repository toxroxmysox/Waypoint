// Works out an expense's dollars on every write (#603, ADR-0028), so the app, the
// connector and a connector undo all get the same answer. PocketBase side of
// expense-dollars.js; tests: backend/test-money.mjs.
//
// What a request means:
//   amount_usd > 0                       real dollars
//   amount_usd blank or 0 + local amount "estimate it"
//   amount_usd left out of an update     no change
//   dollars_estimated: true              "estimate it", whatever amount_usd says
//   split_local                          by-amount shares in local_currency; the
//                                        dollar shares (split_data) follow from it

// A JSON field reads back as bytes or a string in hooks.
const readJson = (record, field) => {
	const raw = record.get(field);
	if (!raw) return null;
	try {
		if (typeof raw === 'string') return JSON.parse(raw);
		if (typeof raw.length === 'number') return JSON.parse(toString(raw));
	} catch (_) {
		return null;
	}
	return raw;
};

const amountsOf = (record) => ({
	localAmount: Number(record.get('local_amount')) || 0,
	currency: record.getString('local_currency'),
	date: record.getString('date'),
	amountUsd: Number(record.get('amount_usd')) || 0,
	estimated: record.getBool('dollars_estimated')
});

// What the request did with the dollars: 'value', 'blank' or 'absent'.
const sentDollars = (body, isCreate) => {
	if (body.dollars_estimated === true) return 'blank';
	if (body.amount_usd === undefined) return isCreate ? 'blank' : 'absent';
	return Number(body.amount_usd) ? 'value' : 'blank';
};

// Sets split_data from split_local for a by-amount local expense.
const deriveShares = (record) => {
	const now = amountsOf(record);
	if (!now.currency || record.getString('split_mode') !== 'by_amount') {
		record.set('split_local', null);
		return;
	}
	const typed = (readJson(record, 'split_local') || {}).amounts;
	if (!typed || typeof typed !== 'object' || Object.keys(typed).length === 0) {
		throw new BadRequestError('split_local.amounts is required to split a local amount.');
	}
	let sum = 0;
	for (const id of Object.keys(typed)) {
		const share = Number(typed[id]) || 0;
		if (share < 0) throw new BadRequestError("A share can't be negative.");
		sum += share;
	}
	if (Math.abs(sum - now.localAmount) > 0.011) {
		throw new BadRequestError(
			'The shares add up to ' +
				Math.round(sum * 100) / 100 +
				', not ' +
				now.localAmount +
				' ' +
				now.currency +
				'.'
		);
	}
	const { dollarShares } = require(`${__hooks}/expense-dollars.js`);
	record.set('split_data', {
		amounts: dollarShares(typed, now.amountUsd, record.getString('paid_by'))
	});
};

const applyDollars = (e, isCreate) => {
	const { resolveDollars } = require(`${__hooks}/expense-dollars.js`);
	const { rateFor } = require(`${__hooks}/expense-rates.js`);
	const record = e.record;
	const next = amountsOf(record);
	const sent = sentDollars(e.requestInfo().body || {}, isCreate);

	let result;
	try {
		result = resolveDollars(next, isCreate ? null : amountsOf(record.original()), sent, () =>
			rateFor(e.app, next.currency, next.date)
		);
	} catch (err) {
		if (String(err).indexOf('unknown-currency') === -1) throw err;
		throw new BadRequestError('"' + next.currency + '" isn\'t a currency Waypoint knows.');
	}
	if (result.error) throw new BadRequestError(result.error);

	record.set('amount_usd', result.amountUsd);
	record.set('dollars_estimated', result.estimated);
	deriveShares(record);
};

// The job: fill in expenses saved while there was no rate.
const fillEstimates = (app) => {
	const { toDollars } = require(`${__hooks}/expense-dollars.js`);
	const { rateFor, clearOutage } = require(`${__hooks}/expense-rates.js`);
	const missing = (r) => r.localAmount > 0 && r.amountUsd === 0;

	clearOutage(app);
	const rows = app.findRecordsByFilter(
		'expenses',
		'local_amount > 0 && amount_usd = 0',
		'-created',
		100,
		0
	);
	for (const row of rows) {
		try {
			const asked = amountsOf(row);
			const rate = rateFor(app, asked.currency, asked.date);
			if (!rate) continue;
			// Someone may have saved while the rate was being fetched: look again.
			app.runInTransaction((tx) => {
				const fresh = tx.findRecordById('expenses', row.id);
				const now = amountsOf(fresh);
				if (!missing(now) || now.currency !== asked.currency || now.date !== asked.date) return;
				fresh.set('amount_usd', toDollars(now.localAmount, rate));
				fresh.set('dollars_estimated', true);
				deriveShares(fresh);
				tx.save(fresh);
			});
		} catch (err) {
			console.log('expense_estimates: ' + row.id + ': ' + err);
		}
	}
};

module.exports = { applyDollars, fillEstimates };
