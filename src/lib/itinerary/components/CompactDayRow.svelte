<script lang="ts">
	import type { Day } from '$lib/types';
	import { formatCalendarDate } from '$lib/shell/format';

	// #401 — the Overview's compact itinerary row: `Thu 18 [⇄] … N planned`.
	let {
		day,
		href,
		plannedCount,
		doneCount = 0,
		ended = false,
		travel
	}: {
		day: Day;
		href: string;
		plannedCount: number;
		doneCount?: number;
		ended?: boolean;
		travel: boolean;
	} = $props();
	// #599 — "planned" is planning wording: an ended trip counts what the day held.
	const count = $derived(ended ? plannedCount + doneCount : plannedCount);
	const noun = $derived(ended ? (count === 1 ? 'item' : 'items') : 'planned');
	const label = $derived(
		`${formatCalendarDate(day.date, { weekday: 'short' })} ${formatCalendarDate(day.date, { day: 'numeric' })}`
	);
</script>

<a
	{href}
	data-compact-day
	class="flex min-h-11 items-center justify-between gap-3 rounded-md px-2 text-sm hover:bg-surface-2"
>
	<span class="font-medium text-ink">
		{label}{#if travel}<span class="ml-1.5 text-xs text-ink-muted" aria-label="travel day">⇄</span
			>{/if}
	</span>
	<span class={count > 0 ? 'text-ink-soft' : 'text-ink-muted'}>{count} {noun}</span>
</a>
