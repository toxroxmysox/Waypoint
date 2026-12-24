// #502 — "what are we missing?": the gaps Waypoint can see on a trip, computed
// from the app's own modules (booking need, codes, overlaps, spans). Pure. It
// reports gaps; it doesn't decide what to do about them.
import type { Day, Item, Task, Trip } from '$lib/types';
import type { Document } from '$lib/documents/types';
import { needsBooking } from '$lib/itinerary/booking-projection';
import { codesForItem } from '$lib/documents/codes';
import { detectOverlaps } from '$lib/itinerary/timeline';
import { itemDateRange, toDateOnly } from '$lib/itinerary/multi-day';
import { lodgingForNight, nightsOf } from '$lib/itinerary/lodging-nights';
import { getTripLifecycle } from '$lib/trip-mode/trip-lifecycle';

export type CodeDoc = Pick<Document, 'item' | 'code_label' | 'code_value' | 'kind'>;

export interface AuditGap {
	kind:
		| 'no_lodging'
		| 'unbooked'
		| 'flight_no_code'
		| 'overlap'
		| 'unplaced_idea'
		| 'open_task'
		| 'unrated'
		| 'no_memories'
		| 'open_balance';
	title: string;
	date?: string;
	itemId?: string;
}

export function isOver(trip: Trip, now?: Date): boolean {
	const stage = getTripLifecycle(trip, now);
	return stage === 'wrap-up' || stage === 'closed';
}

export function auditTrip(input: {
	trip: Trip;
	days: Day[];
	items: Item[];
	codeDocs: CodeDoc[];
	tasks: Task[];
	/** Memories recorded and settle-up payments left: read only once the trip is over. */
	memoryCount?: number;
	openPayments?: number;
	now?: Date;
}): AuditGap[] {
	const { days, items, codeDocs, tasks } = input;
	const dayDate = new Map(days.map((d) => [d.id, toDateOnly(d.date)]));
	const placed = items.filter((i) => i.day && dayDate.has(i.day));
	const gaps: AuditGap[] = [];

	// Unused ideas take one line at every stage (#609).
	const ideas = items.filter((x) => !x.day && x.status !== 'considered').length;
	const ideaLine: AuditGap[] = ideas
		? [{ kind: 'unplaced_idea', title: `${ideas} ${ideas === 1 ? 'idea' : 'ideas'} not on a day` }]
		: [];

	// A finished trip has nothing left to plan: report only the wrap-up.
	if (isOver(input.trip, input.now)) {
		for (const i of placed) {
			if ((i.type === 'activity' || i.type === 'meal') && i.status !== 'considered' && !i.rating)
				gaps.push({ kind: 'unrated', title: i.title, date: dayDate.get(i.day), itemId: i.id });
		}
		if (input.memoryCount === 0) gaps.push({ kind: 'no_memories', title: 'No memories yet' });
		const n = input.openPayments ?? 0;
		if (n > 0) {
			const title = `${n} ${n === 1 ? 'payment' : 'payments'} left to settle up`;
			gaps.push({ kind: 'open_balance', title });
		}
		return [...gaps, ...ideaLine];
	}

	for (const date of nightsOf(days)) {
		if (!lodgingForNight(items, days, date).length)
			gaps.push({ kind: 'no_lodging', title: 'No lodging', date });
	}
	for (const i of placed) {
		if (needsBooking(i))
			gaps.push({ kind: 'unbooked', title: i.title, date: dayDate.get(i.day), itemId: i.id });
	}
	for (const i of placed) {
		if (i.type === 'flight' && !codesForItem(codeDocs, i.id).length) {
			gaps.push({ kind: 'flight_no_code', title: i.title, date: dayDate.get(i.day), itemId: i.id });
		}
	}
	for (const d of days) {
		const dayItems = placed.filter((i) => i.day === d.id && !itemDateRange(i, days));
		const ids = detectOverlaps(dayItems);
		if (ids.size) {
			const names = dayItems.filter((i) => ids.has(i.id)).map((i) => i.title);
			gaps.push({ kind: 'overlap', title: names.join(' / '), date: toDateOnly(d.date) });
		}
	}
	gaps.push(...ideaLine);
	for (const t of tasks.filter((x) => !x.checked)) gaps.push({ kind: 'open_task', title: t.title });
	return gaps;
}
