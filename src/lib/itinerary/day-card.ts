import type { Item, Day } from '$lib/types';
import { needsBooking } from './booking-projection';
import { toDateOnly, spanningItemsForDate, nightInfo } from './multi-day';
import type { TripViewMode } from '$lib/trip-mode/activation';
import { orderDayItems } from './timeline';

// Day-card content per CARD_CONTENT_SPEC §1. One flat item list in, per-day
// summaries out — the trip overview rides a single fetch (no N+1), and Phase
// Detail reuses the same logic over its already-loaded phase items.

export type StayKind = 'check-in' | 'staying' | 'check-out';

export interface StayChip {
	kind: StayKind;
	/** Lodging title. */
	name: string;
	/** The stay line as shown (#426): `Night 2 of 3 · The American Club`, or `Check-out · Name` on the last day. */
	text: string;
}

export interface DayCardSummary {
	/** Sole fullness signal: timed + untimed day items, excludes multi-day banners. */
	itemCount: number;
	/** Items already booked. */
	bookedCount: number;
	/** Items that can be booked (booked + still-needs-booking). */
	bookableCount: number;
	/** Items that still need booking: the open loop the gold pill names (#426). */
	needsBookingCount: number;
	/** Σ cost_estimate_usd over the day's items. */
	budgetTotal: number;
	/** One stay line per lodging spanning this date (#426): Night N of M, or Check-out on the last day. Empty when none. */
	stays: StayChip[];
	/**
	 * Title of the day's first item in itinerary order (#355) — what the card
	 * leads with when the day has no notes. '' when the day has no items, or
	 * (unreachable via PB, where items.title is required min:1) when every item
	 * is blank-titled.
	 */
	leadTitle: string;
	/** #401 — own day items with status `planned` (the Overview's `N planned`). */
	plannedCount: number;
	/** #599 — own day items marked `done`: counted with the planned once a trip is over. */
	doneCount: number;
}

/** Day-scoped, non-banner items for a day: `day === id && end_date === ''`. */
function dayItemsFor(items: Item[], dayId: string): Item[] {
	return items.filter((i) => i.day === dayId && toDateOnly(i.end_date ?? '') === '');
}

export function summarizeDay(items: Item[], days: Day[], day: Day): DayCardSummary {
	const own = dayItemsFor(items, day.id);

	const bookedCount = own.filter((i) => i.booked === true).length;
	const bookableCount = own.filter((i) => i.booked === true || needsBooking(i)).length;
	const budgetTotal = own.reduce((sum, i) => sum + (i.cost_estimate_usd || 0), 0);

	const date = toDateOnly(day.date);
	const lodging = spanningItemsForDate(
		// #537 — a considered stay is an abandoned option, not where you sleep.
		items.filter((i) => i.type === 'lodging' && i.status !== 'considered'),
		days,
		date
	);
	const stays: StayChip[] = [];
	for (const it of lodging) {
		const start = it.day ? toDateOnly(days.find((d) => d.id === it.day)?.date ?? '') : '';
		const end = toDateOnly(it.end_date ?? '');
		const kind: StayKind = date === start ? 'check-in' : date === end ? 'check-out' : 'staying';
		const name = it.title ?? '';
		const night = nightInfo(it, days, date);
		const lead =
			kind === 'check-out' || !night ? 'Check-out' : `Night ${night.night} of ${night.total}`;
		stays.push({ kind, name, text: name ? `${lead} · ${name}` : lead });
	}

	// First *titled* item in itinerary order — an untitled item shouldn't make a
	// non-empty day read as empty.
	const leadTitle =
		orderDayItems(own)
			.find((i) => i.title?.trim())
			?.title.trim() ?? '';

	return {
		itemCount: own.length,
		bookedCount,
		bookableCount,
		needsBookingCount: bookableCount - bookedCount,
		budgetTotal,
		stays,
		leadTitle,
		plannedCount: own.filter((i) => i.status === 'planned').length,
		doneCount: own.filter((i) => i.status === 'done').length
	};
}

/** Per-day summaries keyed by day id, for a whole trip's (or phase's) items. */
export function summarizeDays(items: Item[], days: Day[]): Record<string, DayCardSummary> {
	const out: Record<string, DayCardSummary> = {};
	for (const day of days) out[day.id] = summarizeDay(items, days, day);
	return out;
}

export type TodayTreatment = 'outline' | 'pill' | 'none';

/**
 * How the card marks today (#426, CARD_SYSTEM D10). Planning Mode: the accent
 * (moss) outline, no pill. Trip Mode keeps the TODAY pill. Compares calendar-date
 * strings only; `today` is the trip-local date (`tripToday`), never local Date math.
 */
export function todayTreatment(
	dayDate: string,
	today: string | undefined,
	mode: TripViewMode
): TodayTreatment {
	if (!today || toDateOnly(dayDate) !== today) return 'none';
	return mode === 'planning' ? 'outline' : 'pill';
}
