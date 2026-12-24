// #503 / ADR-0025 §3 — commit exactly the proposal the user saw. Order matters:
// ownership and expiry, then a second commit (Confirm *and* "yes") answers
// "Already saved", then the switches are re-checked against a fresh read of the
// trip, then every touched field must still hold its preview value (stale →
// refuse, re-propose). Record changes go in ONE PB batch (a transaction: all or
// nothing) with the user's own token, so PB rules + hooks decide as in the app.
// Last, the
// private AI Change audit row (superuser: members can't write it).
import { env } from '$env/dynamic/private';
import { ClientResponseError } from 'pocketbase';
import { adminPb } from '../admin-pb';
import { myTrips, type McpContext } from '../context';
import { scrub } from '../present';
import { assertCanWrite, writesEnabled } from './gate';
import { cascadeFor, sameCascade } from './cascade';
import { loadSnapshot, pbLoader } from './loader';
import { SAVED } from './preview';
import { markCommitted, staleFields, takeProposal } from './proposals';
import type { CommittedChange, Proposal } from './types';

export const ALREADY_SAVED = 'Already saved.';
/** ai_changes.quote max (0081). propose trims to it too. */
export const QUOTE_MAX = 2000;
export const WRITES_OFF = 'AI changes are turned off on this Waypoint right now.';

/** Every human-readable message in a PB error, batch sub-errors included. */
export function pbErrorText(err: unknown): string {
	if (!(err instanceof ClientResponseError))
		return (err as Error)?.message || 'Something went wrong.';
	const found: string[] = [];
	const walk = (v: unknown) => {
		if (!v || typeof v !== 'object') return;
		const o = v as Record<string, unknown>;
		if (typeof o.message === 'string' && o.message) found.push(o.message);
		for (const x of Object.values(o)) walk(x);
	};
	walk(err.response);
	const msgs = [...new Set(found)].filter(
		(m) =>
			!/^(Batch transaction failed|Failed to process the request|Something went wrong)/i.test(m)
	);
	return scrub(msgs.join(' ') || err.message || 'Waypoint refused the change.');
}

/** A batch failure, naming the change PB refused when it says which (review: "which op failed"). */
export function batchErrorText(err: unknown, titles: string[]): string {
	const msg = pbErrorText(err).replace(/^Batch request failed\.?\s*/i, '');
	const reqs =
		err instanceof ClientResponseError
			? (err.response?.data as { requests?: Record<string, unknown> } | undefined)?.requests
			: undefined;
	const idx = reqs
		? Object.keys(reqs)
				.map(Number)
				.filter((n) => Number.isInteger(n) && titles[n])
		: [];
	return idx.length ? `${idx.map((n) => titles[n]).join(', ')}: ${msg}` : msg;
}

export async function commitProposal(
	ctx: McpContext,
	proposalId: string
): Promise<{
	changeId: string;
	changes: CommittedChange[];
	outcome: string;
	proposal: Proposal;
	already?: true;
	unrecorded?: true;
}> {
	const p = takeProposal(proposalId.trim(), ctx.user.id, ctx.connectionId);
	if (p === 'expired')
		throw new Error('That preview has expired (they last 15 minutes). Ask me to propose it again.');
	if (p === 'not_yours') throw new Error("That preview isn't yours to confirm.");
	if (p.committedChangeId || p.committing) {
		return {
			changeId: p.committedChangeId ?? '',
			changes: [],
			outcome: ALREADY_SAVED,
			proposal: p,
			already: true
		};
	}
	// Claimed before the first await: Confirm and "yes" can arrive together (review I3).
	p.committing = true;
	try {
		return await commitClaimed(ctx, p);
	} finally {
		p.committing = false;
	}
}

async function commitClaimed(
	ctx: McpContext,
	p: Proposal
): Promise<{
	changeId: string;
	changes: CommittedChange[];
	outcome: string;
	proposal: Proposal;
	unrecorded?: true;
}> {
	if (!writesEnabled(env)) throw new Error(WRITES_OFF);
	const ref = (await myTrips(ctx)).find((t) => t.trip.id === p.tripId);
	if (!ref) throw new Error("You're no longer a member of that trip.");
	assertCanWrite(ref);

	const loader = pbLoader(ctx.pb);
	for (const c of p.changes) {
		if (c.action !== 'update') continue;
		const stale = staleFields(c, await loader.get(c.collection, c.id));
		if (stale.length)
			throw new Error(
				`${c.title} changed since the preview (${stale.join(', ')}). Ask me to propose again.`
			);
	}

	// #520 — a phase, day or item added since the preview changes what the
	// re-tile does; commit only the cascade the user saw.
	if (
		p.cascade &&
		!sameCascade(p.cascade, cascadeFor(p.changes, await loadSnapshot(ctx.pb, ref.trip)))
	)
		throw new Error(
			"The trip's phases or plans changed since the preview, so the date change would do something else now. Ask me to propose again."
		);

	if (p.changes.length) {
		const batch = ctx.pb.createBatch();
		for (const c of p.changes) {
			if (c.action === 'create') batch.collection(c.collection).create({ id: c.id, ...c.after });
			else batch.collection(c.collection).update(c.id, c.after);
		}
		try {
			await batch.send({ requestKey: null });
		} catch (err) {
			throw new Error(
				batchErrorText(
					err,
					p.changes.map((c) => c.title)
				),
				{ cause: err }
			);
		}
	}

	const committed: CommittedChange[] = p.changes.map((c) => ({
		...c,
		// The previous version's undo checks for others' work only on 'record' rows (ADR-0030).
		via: 'record' as const,
		committed: true
	}));
	const outcome = SAVED;
	// The data is written: never let the audit row turn that into an error (review I4).
	try {
		const row = await (await adminPb()).collection('ai_changes').create(
			{
				user: ctx.user.id,
				connection: ctx.connectionId,
				trip: p.tripId,
				quote: p.quote.slice(0, QUOTE_MAX),
				changes: committed,
				cascade: p.cascade
			},
			{ requestKey: null }
		);
		markCommitted(p.id, row.id);
		return { changeId: row.id, changes: committed, outcome, proposal: p };
	} catch {
		markCommitted(p.id, 'unrecorded');
		return { changeId: '', changes: committed, outcome, proposal: p, unrecorded: true };
	}
}
