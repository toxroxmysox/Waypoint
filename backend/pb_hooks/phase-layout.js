// The phase layout rule (ADR-0021), on plain values only. Required by hooks
// inside the callback: require(`${__hooks}/phase-layout.js`).
// The app keeps its own copy (src/lib/itinerary/phase-tiling.ts); both run the
// case list in src/lib/itinerary/phase-layout.test.ts.
// A phase is { id, start }; days are 'YYYY-MM-DD' (or longer PB datetimes).

const toDay = (d) => String(d || '').substring(0, 10);

const sortByStart = (phases) =>
	phases
		.map((p) => ({ id: p.id, start: toDay(p.start) }))
		.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

// Sorted by start; each end is the next start (the shared travel day), the last
// ends at the trip end, order = position. With tripStart, the first is pinned.
const tile = (phases, tripEnd, tripStart) => {
	const ps = sortByStart(phases);
	if (tripStart && ps.length) ps[0].start = toDay(tripStart);
	return ps.map((p, i) => ({
		id: p.id,
		start: p.start,
		end: i < ps.length - 1 ? ps[i + 1].start : toDay(tripEnd),
		order: i
	}));
};

const newStartError = (start, tripStart, tripEnd, existingStarts) => {
	const s = toDay(start);
	if (s <= toDay(tripStart)) return 'A new phase must start after the trip begins.';
	if (s >= toDay(tripEnd)) return 'A new phase must start before the trip ends.';
	if (existingStarts.map(toDay).indexOf(s) !== -1) return 'A phase already starts on that day.';
	return null;
};

// phases = the current layout, the moving phase included at its old start.
const moveStartError = (phaseId, newStart, phases, tripStart, tripEnd) => {
	const s = toDay(newStart);
	const ps = sortByStart(phases);
	const i = ps.findIndex((p) => p.id === phaseId);
	if (i === -1) return 'Phase not found.';
	if (i === 0) {
		return s === toDay(tripStart) ? null : 'The first phase must start when the trip begins.';
	}
	const lower = ps[i - 1].start;
	const upper = i < ps.length - 1 ? ps[i + 1].start : toDay(tripEnd);
	if (s <= lower || s >= upper) return `This phase must start between ${lower} and ${upper}.`;
	return null;
};

// New trip dates. Every phase starting on/before the new start except the last
// of them merges into it; every later one starting on/after the new end merges
// into its predecessor.
const dateChange = (phases, tripStart, tripEnd) => {
	const ps = sortByStart(phases);
	const start = toDay(tripStart);
	const end = toDay(tripEnd);
	let firstIdx = 0;
	for (let i = 0; i < ps.length; i++) if (ps[i].start <= start) firstIdx = i;
	const kept = [];
	const merges = [];
	ps.forEach((p, i) => {
		if (i < firstIdx) merges.push({ from: p.id, into: ps[firstIdx].id });
		else if (i > firstIdx && p.start >= end)
			merges.push({ from: p.id, into: kept[kept.length - 1].id });
		else kept.push(p);
	});
	return { phases: tile(kept, end, start), merges: merges };
};

// Where a deleted phase's contents go: the previous phase, or the next one when
// the first goes. '' when there is no other phase.
const adjacent = (phases, phaseId) => {
	const ps = sortByStart(phases);
	const i = ps.findIndex((p) => p.id === phaseId);
	const other = i === -1 ? undefined : ps[i > 0 ? i - 1 : 1];
	return other ? other.id : '';
};

// Every phase whose range holds the day (two on a travel day).
const phasesOn = (day, tiled) => {
	const d = toDay(day);
	return tiled.filter((p) => d >= toDay(p.start) && d <= toDay(p.end)).map((p) => p.id);
};

// The phase an item takes when it loses its day: the last one starting on or
// before that date, else the first. '' when there are none.
const covering = (day, phases) => {
	const d = toDay(day);
	const ps = sortByStart(phases);
	let pick = ps.length ? ps[0].id : '';
	for (const p of ps) if (p.start <= d) pick = p.id;
	return pick;
};

module.exports = {
	toDay,
	tile,
	newStartError,
	moveStartError,
	dateChange,
	adjacent,
	phasesOn,
	covering
};
