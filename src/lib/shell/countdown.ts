// #587 — the line under a trip: how far off, how far in, or when it ended.
import { formatCalendarDate } from './format';

const day = (s: string) => Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 86_400_000;

/** `today` is trip-local YYYY-MM-DD. Null for a trip without dates. */
export function countdownLine(start: string, end: string, today: string): string | null {
	if (!start || !end) return null;
	const t = day(today);
	const away = Math.round(day(start) - t);
	if (away === 1) return 'tomorrow';
	if (away > 1) return `in ${away} days`;
	if (t <= day(end))
		return `Day ${Math.round(t - day(start)) + 1} of ${Math.round(day(end) - day(start)) + 1}`;
	const sameYear = end.slice(0, 4) === today.slice(0, 4);
	return `ended ${formatCalendarDate(end, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}
