// Record side of the phase layout rule: reads records, asks phase-layout.js,
// writes back. Saves go through app.save, which fires no request hooks.

const layout = require(`${__hooks}/phase-layout.js`);

const PB_TIME = ' 00:00:00.000Z';

const records = (app, tripId) => {
	const out = [];
	for (const p of app.findRecordsByFilter('phases', 'trip = {:t}', '', 0, 0, { t: tripId }))
		out.push(p);
	return out;
};

const plain = (rec) => ({
	id: rec.id,
	start: layout.toDay(rec.getString('start_date')),
	end: layout.toDay(rec.getString('end_date'))
});

const tripDates = (app, tripId) => {
	try {
		const trip = app.findRecordById('trips', tripId);
		return {
			start: layout.toDay(trip.getString('start_date')),
			end: layout.toDay(trip.getString('end_date'))
		};
	} catch (_) {
		return { start: '', end: '' };
	}
};

// Save only the phases whose start, end or order differ.
const write = (app, recs, tiles) => {
	for (const t of tiles) {
		const rec = recs.find((r) => r.id === t.id);
		const now = plain(rec);
		if (now.start === t.start && now.end === t.end && rec.getInt('order') === t.order) continue;
		rec.set('start_date', t.start + PB_TIME);
		rec.set('end_date', t.end + PB_TIME);
		rec.set('order', t.order);
		app.save(rec);
	}
};

const create = (app, tripId, name, tile) => {
	const rec = new Record(app.findCollectionByNameOrId('phases'));
	rec.set('trip', tripId);
	rec.set('name', name);
	rec.set('start_date', tile.start + PB_TIME);
	rec.set('end_date', tile.end + PB_TIME);
	rec.set('order', tile.order);
	app.save(rec);
	return rec;
};

const bucket = (app, day, tiles) => {
	const matched = layout.phasesOn(day.getString('date'), tiles);
	const current = [];
	const raw = day.getStringSlice('phases');
	for (let i = 0; i < raw.length; i++) current.push('' + raw[i]);
	if (current.sort().join(',') === matched.slice().sort().join(',')) return;
	day.set('phases', matched);
	app.save(day);
};

const ranges = (app, tripId) =>
	records(app, tripId)
		.sort((a, b) => a.getInt('order') - b.getInt('order'))
		.map(plain);

const rebucket = (app, tripId) => {
	const tiles = ranges(app, tripId);
	for (const day of app.findRecordsByFilter('days', 'trip = {:t}', '+date', 0, 0, { t: tripId }))
		bucket(app, day, tiles);
};

// After a phase is created, moved or deleted.
const relayout = (app, tripId) => {
	const dates = tripDates(app, tripId);
	if (dates.start && dates.end) {
		const recs = records(app, tripId);
		write(app, recs, layout.tile(recs.map(plain), dates.end, dates.start));
	}
	rebucket(app, tripId);
};

const moveContents = (app, fromId, intoId) => {
	for (const col of ['items', 'checklists']) {
		for (const row of app.findRecordsByFilter(col, 'phase = {:p}', '', 0, 0, { p: fromId })) {
			row.set('phase', intoId);
			app.save(row);
		}
	}
};

// New trip dates: merge the phases that no longer fit, then tile the rest.
const changeDates = (app, tripId, start, end) => {
	const recs = records(app, tripId);
	const plan = layout.dateChange(recs.map(plain), start, end);
	for (const m of plan.merges) {
		moveContents(app, m.from, m.into);
		app.delete(recs.find((r) => r.id === m.from));
	}
	write(app, recs, plan.phases);
};

module.exports = {
	records,
	plain,
	tripDates,
	create,
	bucket,
	ranges,
	rebucket,
	relayout,
	moveContents,
	changeDates
};
