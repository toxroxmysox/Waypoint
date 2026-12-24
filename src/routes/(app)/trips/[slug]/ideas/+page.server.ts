import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import type { Phase } from '$lib/types';
import { getActiveMembership } from '$lib/server/trip-access';

// #252 — the idea/plan fork sheet's "Add an idea" submit target. Action-only route:
// it has no page of its own, so a direct GET bounces to the Overview.
export const load: PageServerLoad = async ({ params }) => {
	redirect(307, `/trips/${params.slug}`);
};

const IDEA_TYPES = ['activity', 'meal', 'lodging', 'transportation', 'flight', 'note'] as const;

export const actions: Actions = {
	// "Add an idea" → an unplanned, phase-REQUIRED item, the same for every role that may add.
	create: async ({ request, params, locals }) => {
		let trip: { id: string; start_date: string };
		try {
			trip = await locals.pb.collection('trips').getFirstListItem<{
				id: string;
				start_date: string;
			}>(locals.pb.filter('slug = {:slug}', { slug: params.slug }));
		} catch {
			return fail(404, { error: 'Trip not found.' });
		}

		// #270 / ADR-0022 — a forming (dateless) trip has NO phases yet; its ideas
		// are collected phase-less (phase='') and re-homed into the seeded Phase 1
		// at promotion (the trips.pb.js update hook). The phase requirement only
		// holds once the trip is dated (#252/#217: every idea has a phase).
		const forming = !trip.start_date;

		const data = await request.formData();
		const title = data.get('title')?.toString().trim() || '';
		const phaseId = data.get('phase')?.toString() || '';
		const typeRaw = data.get('type')?.toString() || 'activity';
		const type = (IDEA_TYPES as readonly string[]).includes(typeRaw) ? typeRaw : 'activity';

		if (!title) return fail(400, { error: 'Give the idea a title.' });
		if (!phaseId && !forming) return fail(400, { error: 'Pick a phase for this idea.' });

		// Validate the phase belongs to this trip (the picker is trusted, but a
		// stale/forged value must not create a cross-trip ghost).
		let phase: Phase | null = null;
		if (phaseId) {
			try {
				phase = await locals.pb.collection('phases').getOne<Phase>(phaseId);
			} catch {
				return fail(400, { error: 'That phase no longer exists.' });
			}
			if (!phase || phase.trip !== trip.id)
				return fail(400, { error: 'Pick a phase for this trip.' });
		}

		// An idea is unplanned + phase-scoped. (Forming: no phase exists yet, so
		// phase='' until promotion.)
		try {
			const membership = await getActiveMembership(locals.pb, trip.id, locals.user?.id);
			await locals.pb.collection('items').create({
				trip: trip.id,
				phase: phaseId,
				title,
				type,
				status: 'unplanned',
				sort_order: 0,
				created_by: membership.id
			});
		} catch (err: unknown) {
			const e = err as { status?: number; response?: { message?: string }; message?: string };
			const code = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
			return fail(code, { error: e.response?.message || e.message || 'Failed to add idea.' });
		}

		// #270 — a forming idea has no phase page to land on; the Overview IS the
		// idea list on a dateless trip. The new idea is visible right there.
		if (!phaseId || !phase) {
			redirect(303, `/trips/${params.slug}`);
		}

		// #252 — replace the old silent redirect-to-Overview with a redirect to the
		// phase where the contribution now lives, plus a toast. Both paths follow
		// this redirect (enhance's update() applies it as a client goto; no-JS does a
		// real 303) and the destination phase page reads + clears ?ideaToast, so the
		// toast text lives in the query param rather than action-return state.
		const toastMsg = `Added to ${phase.name}`;
		redirect(
			303,
			`/trips/${params.slug}/phases/${phaseId}?ideaToast=${encodeURIComponent(toastMsg)}`
		);
	}
};
