// #503 / ADR-0025 §5 — undo an AI Change, from chat ("undo that") or Account →
// Recent AI changes. Best-effort and never clobbering (story 27): a field is put
// back only if it still holds what the AI wrote; a record the AI created is
// removed. Runs with the user's own PB client, so PB rules apply as in the app;
// only the private audit row (reverted_at) and removing an item the user added
// as a traveler (they have no delete rule, ADR-0029) go through the superuser.
import type PocketBase from 'pocketbase';
import { adminPb } from '../admin-pb';
import { pbErrorText } from './commit';
import { ideasLeft, movesDates } from './cascade';
import { SPLIT_FIELDS, type Cascade, type CommittedChange } from './types';

export const ALREADY_UNDONE = 'Already undone.';
const CASCADE_NOTE =
	'phases re-tile from the restored dates; ideas moved earlier stay where they are';

const norm = (v: unknown) =>
	v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** The field still holds what the AI wrote. #603: dollars it left blank are filled
 * in on save, so an estimate there is not someone else's edit. */
const untouched = (current: Record<string, unknown>, f: string, v: unknown) =>
	norm(current[f]) === norm(v) || (f === 'amount_usd' && !v && !!current.dollars_estimated);

/** #603 — an expense's split, with the amount it divides. */
const DIVIDED = [...SPLIT_FIELDS, 'local_amount', 'local_currency'];

/** Someone has changed the split since the AI did. */
function splitChangedSince(change: CommittedChange, current: Record<string, unknown>): boolean {
	const { before, after } = change;
	const same = (f: string) => norm(current[f]) === norm(before?.[f]);
	return (
		DIVIDED.some((f) => f in after && !untouched(current, f, after[f])) ||
		(!('split_mode' in after) && !same('split_mode')) ||
		// With a local amount PocketBase rewrites the dollar shares, so a difference says nothing.
		(!('split_data' in after) && !current.local_currency && !same('split_data'))
	);
}

/** What undoing one change means, given the record as it is now. Pure. */
export function inverseOf(
	change: CommittedChange,
	current: Record<string, unknown> | null
): { data: Record<string, unknown> | null; delete: boolean; skipped: string[] } {
	if (!change.committed) return { data: null, delete: false, skipped: [] };
	// ADR-0029 — the suggestion it made no longer exists as one.
	if (change.via === 'suggestion')
		return {
			data: null,
			delete: false,
			skipped: [`${change.title}: was sent as a suggestion, so I can't undo it`]
		};
	if (!current) return { data: null, delete: false, skipped: [`${change.title} was deleted`] };
	if (change.action === 'create') {
		// Story 27: someone has built on it since → leave it, say so.
		const edited = Object.entries(change.after).some(
			([f, v]) => f in current && !untouched(current, f, v)
		);
		return edited
			? {
					data: null,
					delete: false,
					skipped: [
						`${change.title} was changed since — remove it in the app if you still want it gone`
					]
				}
			: { data: null, delete: true, skipped: [] };
	}
	const data: Record<string, unknown> = {};
	const skipped: string[] = [];
	const { before } = change;
	const splitToo =
		change.collection === 'expenses' && SPLIT_FIELDS.some((f) => before && f in before);
	if (splitToo && splitChangedSince(change, current))
		skipped.push(`${change.title}: the split changed since`);
	else if (splitToo) for (const f of DIVIDED) if (f in before!) data[f] = before![f] ?? null;
	for (const [f, v] of Object.entries(change.after)) {
		if (splitToo && DIVIDED.includes(f)) continue;
		// Meaningless alone: it would replace dollars someone typed since with an estimate.
		if (f === 'dollars_estimated' && !untouched(current, 'amount_usd', change.after.amount_usd))
			continue;
		if (untouched(current, f, v)) data[f] = change.before?.[f] ?? '';
		else skipped.push(`${change.title}: ${f.replace(/_/g, ' ')} changed since`);
	}
	return { data: Object.keys(data).length ? data : null, delete: false, skipped };
}

async function hasOthersWork(pb: PocketBase, itemId: string): Promise<boolean> {
	const by = (f: string) => pb.filter(`${f} = {:i}`, { i: itemId });
	const counts = await Promise.all(
		[
			pb.collection('suggestions').getList(1, 1, {
				filter: `${by('target_item')} && target_type = "comment"`,
				fields: 'id',
				requestKey: null
			}),
			pb.collection('votes').getList(1, 1, { filter: by('item'), fields: 'id', requestKey: null }),
			pb
				.collection('documents')
				.getList(1, 1, { filter: by('item'), fields: 'id', requestKey: null }),
			pb
				.collection('expenses')
				.getList(1, 1, { filter: by('linked_item'), fields: 'id', requestKey: null }),
			pb
				.collection('checklists')
				.getList(1, 1, { filter: by('item'), fields: 'id', requestKey: null }),
			pb
				.collection('items')
				.getList(1, 1, { filter: by('parent_item'), fields: 'id', requestKey: null })
			// A count that fails reads as "someone has": never delete on a guess.
		].map((p) => p.then((r) => r.totalItems).catch(() => 1))
	);
	return counts.some((n) => n > 0);
}

/** True when this user is a traveler on the trip and the item is credited to them. */
async function addedAsTraveler(
	pb: PocketBase,
	userId: string,
	tripId: string,
	item: Record<string, unknown> | null
): Promise<boolean> {
	const filter = pb.filter('trip = {:t} && user = {:u} && removed_at = ""', {
		t: tripId,
		u: userId
	});
	const me = await pb
		.collection('trip_members')
		.getFirstListItem(filter, { requestKey: null })
		.catch(() => null);
	return me?.role === 'traveler' && item?.created_by === me.id;
}

/** #520 — mark the change undone unless every step that ran failed (a transient PB error), so a retry can still run. */
export const revertSettled = (restored: number, failed: number) => restored > 0 || failed === 0;

/** Undo one of the user's AI Changes (their latest un-undone one without an id). */
export async function revertChange(
	pb: PocketBase,
	userId: string,
	changeId?: string,
	/** Chat undo is an AI write: the tool passes the trip-switch check (review I2). The app's Revert button doesn't. */
	gate?: (tripId: string) => Promise<void>
): Promise<{ restored: string[]; skipped: string[]; quote: string; already?: true }> {
	// The user's own client: the ai_changes rules show only their own rows, so
	// "only the author can revert" is PB's rule, not a check here.
	const row = changeId
		? await pb
				.collection('ai_changes')
				.getOne(changeId.trim(), { requestKey: null })
				.catch(() => null)
		: await pb
				.collection('ai_changes')
				.getFirstListItem(pb.filter('user = {:u} && reverted_at = ""', { u: userId }), {
					sort: '-created',
					requestKey: null
				})
				.catch(() => null);
	if (!row || row.user !== userId)
		throw new Error(
			changeId ? 'No AI change of yours with that id.' : 'No AI change of yours to undo.'
		);
	const quote = String(row.quote ?? '');
	if (row.reverted_at) return { restored: [], skipped: [], quote, already: true };
	if (gate) await gate(String(row.trip));

	const restored: string[] = [];
	const skipped: string[] = [];
	const failed: string[] = [];
	const changes = ((row.changes as CommittedChange[]) ?? []).slice().reverse();
	for (const c of changes) {
		const current = await pb
			.collection(c.collection)
			.getOne(c.id, { requestKey: null })
			.then((r) => r as Record<string, unknown>)
			.catch(() => null);
		const inv = inverseOf(c, current);
		// Story 27: an added item others have since commented on, voted on or
		// attached something to is theirs too now; leave it.
		if (inv.delete && c.collection === 'items' && (await hasOthersWork(pb, c.id))) {
			skipped.push(
				`${c.title} has been built on since — remove it in the app if you still want it gone`
			);
			continue;
		}
		skipped.push(...inv.skipped);
		try {
			if (inv.delete) {
				const own =
					c.collection === 'items' &&
					(await addedAsTraveler(pb, userId, String(row.trip), current));
				// This delete goes past the traveler's rules, so any edit at all stops it,
				// fields the AI never wrote included.
				if (own && current?.updated !== current?.created) {
					skipped.push(`${c.title} was changed since — ask an owner to remove it if it should go`);
					continue;
				}
				const client = own ? await adminPb() : pb;
				await client.collection(c.collection).delete(c.id, { requestKey: null });
				restored.push(`${c.title} removed`);
			} else if (inv.data) {
				await pb.collection(c.collection).update(c.id, inv.data, { requestKey: null });
				restored.push(
					`${c.title}: ${Object.keys(inv.data)
						.map((f) => f.replace(/_/g, ' '))
						.join(', ')} restored`
				);
			}
		} catch (err) {
			failed.push(`${c.title}: ${pbErrorText(err)}`);
		}
	}
	if (!revertSettled(restored.length, failed.length))
		throw new Error(`Couldn't undo that, so nothing changed. Try again. (${failed.join('; ')})`);
	skipped.push(...failed);
	if ((row.changes as CommittedChange[] | undefined)?.some(movesDates)) {
		// #520 — name the items the date change made ideas (rows from before 0090 have no cascade).
		const ideas = ideasLeft((row.cascade as Cascade | null) ?? null);
		skipped.push(
			ideas.length
				? `${CASCADE_NOTE}: ${ideas.join(', ')} ${ideas.length === 1 ? 'stays an idea' : 'stay ideas'}`
				: CASCADE_NOTE
		);
	}

	await (await adminPb())
		.collection('ai_changes')
		.update(
			row.id,
			{ reverted_at: new Date().toISOString().replace('T', ' ') },
			{ requestKey: null }
		);
	return { restored, skipped, quote };
}
