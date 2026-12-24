/// <reference path="../pb_data/types.d.ts" />

// Re-bucket days when phases are created, updated, or deleted.
// Each day gets ALL phases whose date range contains it (multi-relation).
//
// IMPORTANT: PocketBase's JS hook runtime executes each callback in a pooled
// goja runtime that does NOT have access to functions/variables defined at
// file scope. The rebucket logic must therefore be fully inlined into every
// callback body (same constraint trips.pb.js documents). A previous version
// called a file-scope `rebucketDays()` helper, which threw a silently-
// swallowed ReferenceError after e.next() — so days were never bucketed.

// ---------------------------------------------------------------------------
// #175 — role gate. Phases are trip-structure: SPEC §4 puts them at the same
// tier as "Create/edit trip metadata" — owner/co_owner only. Travelers and
// viewers are read-only. PB rules stay at MEMBER_VIA_TRIP (membership) because
// phases have no `created_by` field and the acting caller's role can't be
// correlated in a rule for update/delete (multi-relation `?=` aliasing) — so the
// owner/co_owner gate is enforced here, resolving the caller's actual membership.
//
// These role hooks are registered BEFORE the day-rebucket hooks below, so they
// run first in the request chain: a viewer/traveler write throws here (before
// any e.next()), aborting the request, and the rebucket hooks never fire. An
// owner/co_owner write calls e.next(), which cascades into the rebucket hook.
//
// PB 0.27 isolated-sandbox + handler-first signature: membership lookup inlined
// per callback (cerebrum Do-Not-Repeat [2026-06-05]).
onRecordCreateRequest((e) => {
	const authId = e.requestInfo().auth?.id;
	if (!authId) throw new UnauthorizedError('Authentication required');

	const tripId = e.record.get('trip');
	if (!tripId) throw new BadRequestError('trip is required');

	let callerMember;
	try {
		callerMember = e.app.findFirstRecordByFilter(
			'trip_members',
			'trip = {:tripId} && user = {:uid}',
			{ tripId: tripId, uid: authId }
		);
	} catch (_) {
		throw new ForbiddenError('You are not a member of this trip');
	}

	const role = callerMember.getString('role');
	if (role !== 'owner' && role !== 'co_owner') {
		throw new ForbiddenError('Only an owner or co-owner can create phases.');
	}

	e.next();
}, 'phases');

onRecordUpdateRequest((e) => {
	const authId = e.requestInfo().auth?.id;
	if (!authId) throw new UnauthorizedError('Authentication required');

	const tripId = e.record.get('trip');

	let callerMember;
	try {
		callerMember = e.app.findFirstRecordByFilter(
			'trip_members',
			'trip = {:tripId} && user = {:uid}',
			{ tripId: tripId, uid: authId }
		);
	} catch (_) {
		throw new ForbiddenError('You are not a member of this trip');
	}

	const role = callerMember.getString('role');
	// #401 — Phase Notes are edited like day notes: any non-viewer member. A
	// traveler may change `notes` and nothing else; structure stays owner/co_owner.
	if (role === 'viewer') throw new ForbiddenError("Viewers can't edit the plan.");
	if (role !== 'owner' && role !== 'co_owner') {
		const original = e.record.original();
		const val = (r, f) => {
			const v = r.get(f);
			if (v && typeof v === 'object' && typeof v.length === 'number') {
				const out = [];
				for (let j = 0; j < v.length; j++) out.push('' + v[j]);
				return out.join(',');
			}
			return r.getString(f);
		};
		const fieldNames = e.record.collection().fields.fieldNames();
		for (let i = 0; i < fieldNames.length; i++) {
			const f = '' + fieldNames[i];
			if (f === 'updated' || f === 'notes') continue;
			if (val(e.record, f) !== val(original, f)) {
				throw new ForbiddenError('Only an owner or co-owner can edit phases.');
			}
		}
	}

	e.next();
}, 'phases');

onRecordDeleteRequest((e) => {
	const authId = e.requestInfo().auth?.id;
	if (!authId) throw new UnauthorizedError('Authentication required');

	const tripId = e.record.get('trip');

	let callerMember;
	try {
		callerMember = e.app.findFirstRecordByFilter(
			'trip_members',
			'trip = {:tripId} && user = {:uid}',
			{ tripId: tripId, uid: authId }
		);
	} catch (_) {
		throw new ForbiddenError('You are not a member of this trip');
	}

	const role = callerMember.getString('role');
	if (role !== 'owner' && role !== 'co_owner') {
		throw new ForbiddenError('Only an owner or co-owner can delete phases.');
	}

	e.next();
}, 'phases');

// ---------------------------------------------------------------------------
// #411 — phase tiling validation (ADR-0021), for every client, not only the
// SvelteKit phases actions. A new phase's start must split a segment strictly
// inside the trip and not sit on an existing boundary; a moved start must stay
// strictly between its neighbours, and the first phase is pinned to the trip
// start. Messages match validateNewPhaseStart / validateMovePhaseStart
// (src/lib/itinerary/phase-tiling.ts). The record's own end_date / order are
// set here from the tiled layout (client values are ignored) so the response
// is already tiled; siblings are retiled after the save, in the hooks below.
// Registered after the role gate, before the rebucket hooks.
// ---------------------------------------------------------------------------
onRecordCreateRequest((e) => {
	const layout = require(`${__hooks}/phase-layout.js`);
	const store = require(`${__hooks}/phase-store.js`);
	const tripId = e.record.getString('trip');
	const dates = store.tripDates(e.app, tripId);
	if (!dates.start || !dates.end) {
		e.next();
		return;
	}
	const s = layout.toDay(e.record.getString('start_date'));
	const others = store.records(e.app, tripId).map(store.plain);
	if (others.length > 0) {
		const err = layout.newStartError(
			s,
			dates.start,
			dates.end,
			others.map((p) => p.start)
		);
		if (err) throw new BadRequestError(err);
	}
	// '' stands for the record being created, which has no id yet.
	const mine = layout
		.tile(others.concat([{ id: '', start: s }]), dates.end)
		.find((p) => p.id === '');
	e.record.set('end_date', mine.end + ' 00:00:00.000Z');
	e.record.set('order', mine.order);
	e.next();
}, 'phases');

onRecordUpdateRequest((e) => {
	const layout = require(`${__hooks}/phase-layout.js`);
	const store = require(`${__hooks}/phase-store.js`);
	const tripId = e.record.getString('trip');
	const dates = store.tripDates(e.app, tripId);
	if (!dates.start || !dates.end) {
		e.next();
		return;
	}
	const others = store
		.records(e.app, tripId)
		.map(store.plain)
		.filter((p) => p.id !== e.record.id);
	const oldStart = layout.toDay(e.record.original().getString('start_date'));
	const s = layout.toDay(e.record.getString('start_date'));
	if (s !== oldStart) {
		// Position among the CURRENT layout decides the bounds.
		const current = others.concat([{ id: e.record.id, start: oldStart }]);
		const err = layout.moveStartError(e.record.id, s, current, dates.start, dates.end);
		if (err) throw new BadRequestError(err);
	}
	const mine = layout
		.tile(others.concat([{ id: e.record.id, start: s }]), dates.end)
		.find((p) => p.id === e.record.id);
	e.record.set('end_date', mine.end + ' 00:00:00.000Z');
	e.record.set('order', mine.order);
	e.next();
}, 'phases');

onRecordCreateRequest((e) => {
	e.next();
	require(`${__hooks}/phase-store.js`).relayout(e.app, e.record.getString('trip'));
}, 'phases');

onRecordUpdateRequest((e) => {
	e.next();
	require(`${__hooks}/phase-store.js`).relayout(e.app, e.record.getString('trip'));
}, 'phases');

onRecordDeleteRequest((e) => {
	const tripId = e.record.getString('trip');

	// #217 — a trip must always have at least one phase. Block deleting the
	// LAST remaining phase of its trip. Counted BEFORE e.next() so the throw
	// aborts the delete (a throw after e.next() is too late — bug-114). Inlined
	// per the goja isolated-sandbox constraint documented above.
	let phaseCount = 0;
	try {
		const tripPhases = e.app.findRecordsByFilter('phases', 'trip = {:tripId}', '', 0, 0, {
			tripId: tripId
		});
		phaseCount = tripPhases.length;
	} catch (_) {
		phaseCount = 0;
	}
	if (phaseCount <= 1) {
		throw new BadRequestError(
			'A trip must have at least one phase. Add another phase before deleting this one.'
		);
	}

	// #196 — block-until-moved: a phase still holding unplanned ("idea") items
	// cannot be deleted. items.phase has no cascadeDelete, so PB would clear
	// item.phase and strand those ideas in phase-less limbo (renderable on no
	// surface). Force the owner to re-home them first. Counted BEFORE e.next()
	// so the throw aborts the delete (a throw after e.next() is too late —
	// bug-114 / cerebrum). Planned items keep their day and survive a phase
	// delete fine, so only status=unplanned blocks.
	let orphanCount = 0;
	try {
		const stranded = e.app.findRecordsByFilter(
			'items',
			'phase = {:phaseId} && status = "unplanned"',
			'',
			0,
			0,
			{ phaseId: e.record.id }
		);
		orphanCount = stranded.length;
	} catch (_) {
		orphanCount = 0;
	}
	if (orphanCount > 0) {
		throw new BadRequestError(
			'Move ' +
				orphanCount +
				' idea' +
				(orphanCount === 1 ? '' : 's') +
				' out of this phase before deleting it.'
		);
	}

	// #616 — checklists.phase has cascadeDelete, so move them (their tasks come
	// along) before the delete.
	{
		const layout = require(`${__hooks}/phase-layout.js`);
		const store = require(`${__hooks}/phase-store.js`);
		const into = layout.adjacent(store.records(e.app, tripId).map(store.plain), e.record.id);
		const rows = e.app.findRecordsByFilter('checklists', 'phase = {:p}', '', 0, 0, {
			p: e.record.id
		});
		for (const row of rows) {
			row.set('phase', into);
			e.app.save(row);
		}
	}

	e.next();
	require(`${__hooks}/phase-store.js`).relayout(e.app, tripId);
}, 'phases');
