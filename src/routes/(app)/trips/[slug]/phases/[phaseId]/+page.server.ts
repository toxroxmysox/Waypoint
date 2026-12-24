import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import type { Phase, Day, Item, TripMember, Vote } from '$lib/types';
import { nextSortOrder, insertBetween, reorderUpdates } from '$lib/itinerary/sort-order';
import { summarizeDays } from '$lib/itinerary/day-card';
import { withAvatarUrls } from '$lib/group-input/member-avatar';
import { parkingLotCards } from '$lib/itinerary/parking-lot-cards';
import { retilePhases, validateMovePhaseStart, toDay } from '$lib/itinerary/phase-tiling';
import {
	phaseArrival,
	phaseDeparture,
	phaseStaying,
	dayMenuRows
} from '$lib/itinerary/phase-logistics';
import { formatCalendarDate } from '$lib/shell/format';
import { planIdeaOnDay } from '$lib/server/plan-idea';
import {
	failStatus,
	getActiveMembership,
	getTripBySlug,
	isOrganizer,
	isViewer
} from '$lib/server/trip-access';
import { PARKING_LOT_FILTER } from '$lib/itinerary/parking-lot';

const IDEA_TYPES = ['activity', 'meal', 'lodging', 'transportation', 'flight', 'note'] as const;

export const load: PageServerLoad = async ({ params, locals, parent }) => {
	const { trip, membership } = await parent();

	let phase: Phase;
	try {
		phase = await locals.pb.collection('phases').getOne<Phase>(params.phaseId);
	} catch {
		error(404, 'Phase not found');
	}

	if (phase.trip !== trip.id) {
		error(404, 'Phase not found');
	}

	// Note: filtering multi-relation `phases` via `?=` against PB's filter parser
	// returned nothing despite data being correct (Apr 2026, PB v0.27.x). Fetch
	// trip's days and filter in-memory — same pattern the trip overview uses.
	// #401: the trip's items, not just this phase's — a Travel Day is shared, so the
	// train homed on Tokyo is also Kanazawa's Arrival, and a day's fullness counts
	// every item on it whichever phase it is homed on.
	const [allDays, tripItems, members, myVotes] = await Promise.all([
		locals.pb.collection('days').getFullList<Day>({
			filter: `trip = "${trip.id}"`,
			sort: 'date'
		}),
		locals.pb.collection('items').getFullList<Item>({
			filter: `trip = "${trip.id}"`,
			sort: 'sort_order'
		}),
		locals.pb.collection('trip_members').getFullList<TripMember>({
			filter: `trip = "${trip.id}" && removed_at = ""`,
			expand: 'user'
		}),
		locals.pb.collection('votes').getFullList<Vote>({
			filter: `trip = "${trip.id}" && member = "${membership.id}"`,
			fields: 'item'
		})
	]);

	const items = tripItems.filter((it) => it.phase === phase.id);
	const days = allDays.filter((d) => (d.phases ?? []).includes(phase.id));

	// Same day-card summaries as the overview (#65) — count + booked + budget +
	// stay chip, one source — over every item on the phase's days.
	const daySummaries = summarizeDays(tripItems, days);

	// The viewer's own membership — drives the vote affordance (viewers read-only).
	const me = members.find((m) => m.user === locals.user?.id);
	const myMemberId = me?.id ?? '';

	// #424: item votes for this phase's ideas — the in-group sort (weighted score)
	// needs them. One trip-scoped query kept to the shown ids (an id-per-clause OR
	// chain would grow with the parking lot and hit PB's filter-length limit).
	const unplanned = items.filter((it) => it.status === 'unplanned');
	const unplannedIds = new Set(unplanned.map((it) => it.id));
	const itemVotes =
		unplannedIds.size > 0
			? await locals.pb
					.collection('votes')
					.getFullList<Vote>({ filter: `trip = "${trip.id}"` })
					.then((all) => all.filter((v) => unplannedIds.has(v.item)))
			: [];
	const votesByItem: Record<string, Vote[]> = {};
	for (const v of itemVotes) (votesByItem[v.item] ??= []).push(v);

	// The single ordered, vote-tagged card list every parking-lot surface renders.
	const parkingCards = parkingLotCards(unplanned, votesByItem);

	// #401 — In / Staying / Out, the "On which day?" rows, and who may plan which idea.
	const canPrivileged = isOrganizer(membership.role);
	const canPlanIds = isViewer(membership.role)
		? []
		: unplanned.filter((it) => canPrivileged || it.created_by === membership.id).map((it) => it.id);
	const voted = new Set(myVotes.map((v) => v.item));
	// "Rate N" = this viewer's unvoted ideas (the parking lot it sits over).
	const unratedCount = unplanned.filter((it) => !it.day && !voted.has(it.id)).length;

	return {
		phase,
		arrival: phaseArrival(tripItems, allDays, phase),
		departure: phaseDeparture(tripItems, allDays, phase),
		staying: phaseStaying(tripItems, allDays, phase),
		planRows: dayMenuRows(days, daySummaries),
		canPlanIds,
		unratedCount,
		canEditNotes: !isViewer(membership.role),
		canAddLogistics: canPrivileged,
		phaseDays: days,
		phaseItems: items,
		daySummaries,
		parkingCards,
		members: withAvatarUrls(locals.pb, members),
		myMemberId,
		viewerRole: me?.role ?? 'viewer'
	};
};

export const actions: Actions = {
	// #401 — Phase Notes, edited like day notes; phases.pb.js lets any non-viewer
	// change `notes` (and only that, for a traveler).
	updateNotes: async ({ request, params, locals }) => {
		const data = await request.formData();
		const notes = data.get('notes')?.toString() || '';
		try {
			await locals.pb.collection('phases').update(params.phaseId, { notes });
			return { success: true };
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : "Couldn't save notes.";
			return fail(failStatus(err), { error: message });
		}
	},

	// #401 — Do this → day: plan one of this phase's ideas on one of its days.
	planIdea: async ({ request, params, locals }) => {
		const data = await request.formData();
		const itemId = data.get('item_id')?.toString();
		const dayId = data.get('day_id')?.toString();
		if (!itemId || !dayId) return fail(400, { error: 'Pick a day.' });
		try {
			// Only this phase's still-unplanned ideas: a stale tab must not move an
			// item someone already planned (and Undo would then invent a state).
			const idea = await locals.pb
				.collection('items')
				.getOne<Item>(itemId, { fields: 'id,phase,day,status' });
			if (idea.phase !== params.phaseId || idea.status !== 'unplanned' || idea.day) {
				return fail(409, { error: 'That idea is already planned.' });
			}
			const day = await locals.pb.collection('days').getOne<Day>(dayId);
			if (!(day.phases ?? []).includes(params.phaseId)) {
				return fail(400, { error: 'That day isn’t in this phase.' });
			}
			const prev = await planIdeaOnDay(locals.pb, itemId, dayId);
			const dayLabel = `${formatCalendarDate(day.date, { weekday: 'short' })} ${formatCalendarDate(day.date, { day: 'numeric' })}`;
			return {
				planned: { itemId, dayLabel, prevDay: prev.prevDay, prevSortOrder: prev.prevSortOrder }
			};
		} catch (err: unknown) {
			const status = failStatus(err);
			if (status === 404) return fail(404, { error: 'That idea no longer exists.' });
			const message = err instanceof Error ? err.message : 'Failed to plan the idea.';
			return fail(status, { error: message });
		}
	},

	// #401 — Undo a Do this: back to an unplanned idea at its prior place.
	unplanIdea: async ({ request, locals }) => {
		const data = await request.formData();
		const itemId = data.get('item_id')?.toString();
		if (!itemId) return fail(400, { error: 'Missing idea.' });
		const day = data.get('day')?.toString() ?? '';
		const sortOrder = Number(data.get('sort_order')?.toString() ?? '0') || 0;
		try {
			await locals.pb
				.collection('items')
				.update(itemId, { status: 'unplanned', day, sort_order: sortOrder });
			return { unplanned: true };
		} catch (err: unknown) {
			const status = failStatus(err);
			if (status === 404) return fail(404, { error: 'That idea no longer exists.' });
			const message = err instanceof Error ? err.message : 'Failed to undo.';
			return fail(status, { error: message });
		}
	},

	update: async ({ request, params, locals }) => {
		const trip = await getTripBySlug(locals.pb, params.slug);
		const data = await request.formData();
		const name = data.get('name')?.toString().trim();
		const location = data.get('location')?.toString().trim() || '';
		const countryCode = data.get('country_code')?.toString().trim() || '';
		const startDate = data.get('start_date')?.toString();
		if (!name) return fail(400, { error: 'Phase name is required.' });
		if (!startDate) return fail(400, { error: 'A start day is required.' });

		const tripStart = toDay(String(trip['start_date']));
		const tripEnd = toDay(String(trip['end_date']));

		// Boundary model (ADR-0021): editing a phase moves its start boundary.
		// validateMovePhaseStart keeps it strictly between its neighbours (and pins
		// the first phase to the trip start); phases.pb.js re-validates and retiles (#411).
		const all = await locals.pb.collection('phases').getFullList({
			filter: `trip = "${trip.id}"`,
			fields: 'id,start_date,end_date,order'
		});
		const tiled = retilePhases(all as unknown as { id: string; start_date: string }[], tripEnd);
		const moveError = validateMovePhaseStart(params.phaseId, startDate, tiled, tripStart, tripEnd);
		if (moveError) return fail(400, { error: moveError });

		try {
			await locals.pb.collection('phases').update(params.phaseId, {
				name,
				location,
				country_code: countryCode,
				start_date: toDay(startDate) + ' 00:00:00.000Z'
			});
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Failed to update phase.';
			return fail(500, { error: message });
		}

		throw redirect(303, `/trips/${params.slug}/phases`);
	},

	// #57 — capture an idea straight into this phase's parking lot: an unplanned,
	// phase-scoped, day-less item. No day is ever required or implied (status =
	// day ? planned : unplanned — here there is no day, so unplanned).
	addIdea: async ({ request, params, locals }) => {
		const trip = await getTripBySlug(locals.pb, params.slug);

		const phase = await locals.pb.collection('phases').getOne<Phase>(params.phaseId);
		if (phase.trip !== trip.id) return fail(404, { ideaError: 'Phase not found.' });

		const membership = await getActiveMembership(locals.pb, trip.id, locals.user?.id);

		const data = await request.formData();
		const title = data.get('title')?.toString().trim();
		const typeRaw = data.get('type')?.toString() || 'activity';
		const type = (IDEA_TYPES as readonly string[]).includes(typeRaw) ? typeRaw : 'activity';

		if (!title) return fail(400, { ideaError: 'Give the idea a title.' });

		try {
			// Order among this phase's existing ideas (day-less unplanned items).
			const existing = await locals.pb.collection('items').getFullList({
				filter: `trip = "${trip.id}" && phase = "${phase.id}" && ${PARKING_LOT_FILTER}`,
				fields: 'sort_order'
			});
			const sort_order = nextSortOrder(existing.map((i) => Number(i.sort_order)));

			await locals.pb.collection('items').create({
				trip: trip.id,
				phase: phase.id,
				day: '',
				type,
				title,
				status: 'unplanned',
				requires_booking: type === 'lodging' || type === 'flight' || type === 'transportation',
				sort_order,
				created_by: membership.id
			});
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Failed to add idea.';
			return fail(500, { ideaError: message });
		}

		// Success: no redirect — progressive enhancement re-runs load, so the idea
		// shows in the parking lot immediately on the same screen.
		return { ideaAdded: true };
	},

	// #88 — persist drag-reorder of ideas within THIS phase's parking lot. Phase
	// Detail is the canonical idea-reorder home (#60 left parking→parking visual-
	// only on the day page). Only `sort_order` changes: status, phase, and day are
	// untouched. Neighbor orders come from the client's drop position via
	// neighborsForMove; the action consumes the shared insertBetween/reorderUpdates.
	reorder: async ({ request, params, locals }) => {
		const data = await request.formData();
		const itemId = data.get('item_id')?.toString();
		if (!itemId) return fail(400, { error: 'Missing item ID.' });

		const beforeRaw = data.get('before_order')?.toString();
		const afterRaw = data.get('after_order')?.toString();
		const before = beforeRaw && !isNaN(Number(beforeRaw)) ? Number(beforeRaw) : null;
		const after = afterRaw && !isNaN(Number(afterRaw)) ? Number(afterRaw) : null;

		try {
			// Guard: only an unplanned, day-less idea in this phase may be reordered
			// here. Anything else (a planned item, another phase) is rejected so a
			// reorder can never quietly re-home an item.
			const moved = await locals.pb.collection('items').getOne<Item>(itemId);
			if (moved.phase !== params.phaseId || moved.status !== 'unplanned' || moved.day !== '') {
				return fail(400, { error: 'Only this phase’s ideas can be reordered.' });
			}

			// Fast path: a gap is available → a single sort_order update.
			const direct = insertBetween(before, after);
			if (direct !== null) {
				await locals.pb.collection('items').update(itemId, { sort_order: direct });
				return { success: true };
			}

			// Gap collapsed → rebalance this phase's unplanned ideas as one block.
			const ideas = await locals.pb.collection('items').getFullList<Item>({
				filter: `phase = "${params.phaseId}" && ${PARKING_LOT_FILTER} && day = ""`,
				sort: 'sort_order',
				fields: 'id,sort_order'
			});
			const updates = reorderUpdates(
				ideas.map((i) => ({ id: i.id, sort_order: Number(i.sort_order) })),
				itemId,
				before,
				after
			);
			await Promise.all(
				updates.map((u) => locals.pb.collection('items').update(u.id, { sort_order: u.sort_order }))
			);
			return { success: true };
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Failed to reorder.';
			return fail(500, { error: message });
		}
	}
};
