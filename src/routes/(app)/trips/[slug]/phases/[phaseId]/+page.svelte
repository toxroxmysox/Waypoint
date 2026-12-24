<script lang="ts">
	import { enhance } from '$app/forms';
	import NavBar from '$lib/ui/NavBar.svelte';
	import Card from '$lib/ui/Card.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SectionH from '$lib/ui/SectionH.svelte';
	import DayCard from '$lib/itinerary/components/DayCard.svelte';
	import PhaseIdeas from '$lib/itinerary/components/PhaseIdeas.svelte';
	import DayMetricToggle from '$lib/itinerary/components/DayMetricToggle.svelte';
	import FAB from '$lib/shell/components/FAB.svelte';
	import IdeaCaptureSheet from '$lib/itinerary/components/IdeaCaptureSheet.svelte';
	import { toast } from '$lib/shell/stores/toast';
	import { titleCase } from '$lib/shell/format';
	import { tripToday, tripTz } from '$lib/shell/trip-time';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { revealServerError, errorField } from '$lib/shell/actions/validate-form';
	import LevelHeader from '$lib/itinerary/components/LevelHeader.svelte';
	import NotesEditor from '$lib/itinerary/components/NotesEditor.svelte';
	import PhaseLogistics from '$lib/itinerary/components/PhaseLogistics.svelte';
	import type { PlannedIdea } from '$lib/itinerary/components/PlanOnDayMenu.svelte';
	import { spanLabel, dateRangeLabel } from '$lib/itinerary/span-label';
	import { toDateOnly } from '$lib/itinerary/multi-day';

	let { data, form } = $props();

	// #273 — constrain the phase date pickers to the trip range (a phase span lives
	// inside the trip). Empty = dateless trip → no bound.
	const tripStart = $derived(String(data.trip.start_date || '').split(/[T ]/)[0]);
	const tripEnd = $derived(String(data.trip.end_date || '').split(/[T ]/)[0]);
	// #323 — the first phase (start == trip start) is pinned; under the tiling model
	// (ADR-0021) its boundary can't move, so its start picker is locked to trip start.
	const isFirstPhase = $derived(String(data.phase.start_date || '').split(/[T ]/)[0] === tripStart);

	// #252 — consistent capture affordance, defaulting to THIS phase.
	let ideaSheetOpen = $state(false);

	// #252 — show the post-submit toast carried by the /ideas redirect param, then
	// strip it from the URL so a refresh doesn't re-toast. Matches the expenses/
	// documents ?action= cleanup: shallow `replaceState` (no navigation, so it never
	// touches the contextual-back depth counter — ADR-0012 scar).
	// #387 — `afterNavigate`, not `$effect`. Shallow `replaceState` never updates
	// `page.url`, so the effect this used to be re-fired on every later re-render
	// and re-showed the toast (same defect as the expenses/documents ?action=
	// sheets). `afterNavigate` shows it once per arrival. The nav-depth counter the
	// comment above guards against no longer exists (deleted in #361).
	afterNavigate(() => {
		const msg = page.url.searchParams.get('ideaToast');
		if (!msg) return;
		toast.show(msg);
		const url = new URL(page.url);
		url.searchParams.delete('ideaToast');
		replaceState(url, page.state);
	});

	// Trip-local calendar date (the trip's timezone), not the viewer's UTC clock (#426).
	const today = $derived(tripToday(tripTz(data.trip)));

	let editing = $state(false);
	let loading = $state(false);
	let error = $derived(form?.error ?? form?.reviewError ?? '');

	// #375 — a server fail() renders its explanation at the top of the page,
	// out of sight from the submit control. Scroll it (or the named field) back
	// into view and give it focus.
	let alertEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (form?.error || form?.reviewError) revealServerError(alertEl, errorField(form));
	});
	const parkingLotItems = $derived(data.phaseItems.filter((it) => it.status === 'unplanned'));
	// #248 — pending suggestions for this phase, as Ghost Cards (dotted "pending"),
	// sourced from the pure parking-lot-cards merge so they tag + sort consistently.
	const ghostCards = $derived(data.parkingCards.filter((c) => c.kind === 'ghost'));
	// Viewers see ghosts read-only-but-can-see (no cast buttons).
	const canVoteGhosts = $derived(data.viewerRole !== 'viewer');
	// #249/#250 — owner/co_owner get in-place approve/reject on each ghost.
	const canReviewGhosts = $derived(data.viewerRole === 'owner' || data.viewerRole === 'co_owner');

	// #249/#250 — surface the review outcome as a toast (enhance already re-ran load,
	// so the ghost has already promoted/left by the time this fires).
	$effect(() => {
		if (form?.approved) toast.show('Idea approved');
		else if (form?.rejected) toast.show('Idea rejected');
	});
	const parkingLotCount = $derived(parkingLotItems.length + ghostCards.length);

	// #57 — quick-add an idea into this phase's parking lot.
	let addingIdea = $state(false);

	// #401 — Do this → Undo. The undo form lives here (the idea's own card leaves
	// the parking lot once planned); the toast's Undo submits it.
	let undoForm = $state<HTMLFormElement | null>(null);
	let undo = $state({ itemId: '', day: '', sortOrder: 0 });
	function onPlanned(p: PlannedIdea) {
		undo = { itemId: p.itemId, day: p.prevDay, sortOrder: p.prevSortOrder };
		toast.show(`Planned on ${p.dayLabel}`, 'success', {
			action: { label: 'Undo', run: () => undoForm?.requestSubmit() }
		});
	}
	const canPlanIds = $derived(new Set(data.canPlanIds));
	const canEditStructure = $derived(data.viewerRole === 'owner' || data.viewerRole === 'co_owner');
	const phasePath = $derived(`/trips/${data.trip.slug}/phases/${data.phase.id}`);
	const dayChips = $derived(
		data.planRows.map((r) => ({
			label: r.label,
			href: `/trips/${data.trip.slug}/days/${r.dayId}`,
			filled:
				(data.daySummaries[r.dayId]?.plannedCount ?? 0) +
					(data.daySummaries[r.dayId]?.doneCount ?? 0) >
				0,
			travel: r.travel
		}))
	);
	let savingIdea = $state(false);
	let ideaTitle = $state('');
	let ideaType = $state('activity');
	let ideaError = $derived(form?.ideaError ?? '');
	const ideaTypes = ['activity', 'meal', 'lodging', 'transportation', 'flight', 'note'] as const;
</script>

<NavBar
	title={data.phase.name}
	subtitle={data.trip.title}
	back
	backHref="/trips/{data.trip.slug}/phases"
/>

<!-- #89 layout pass — composition only. Three zones with distinct textures:
     1. Phase identity as a masthead set directly on paper (typography carries
        the hierarchy, not card chrome), closed by a hairline.
     2. Days — the committed plan — lead as standard cards on paper.
     3. Parking lot below, as a recessed surface-2 tray — white idea cards pop
        against it, and the tray reads as "holding area" vs. the plan above.
     ≥900px the two working zones sit side by side (7fr plan / 5fr pool).
     Card content, drag wiring (#87/#88), and DayCard internals (#65) untouched. -->
<main class="mx-auto w-full max-w-lg flex-1 px-4 pt-5 pb-10 md-desktop:max-w-4xl">
	{#if error}
		<div
			bind:this={alertEl}
			role="alert"
			class="mb-4 rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error-deep"
		>
			{error}
		</div>
	{/if}

	<div class="border-b border-line pb-4">
		<LevelHeader
			title={data.phase.name}
			place={data.phase.location}
			dates={dateRangeLabel(data.phase.start_date, data.phase.end_date)}
			span={spanLabel(data.phase.start_date, data.phase.end_date)}
			chips={dayChips}
		>
			{#snippet actions()}
				{#if canEditStructure}
					<Button onclick={() => (editing = !editing)} variant="ghost" size="sm">
						{editing ? 'Cancel' : 'Edit'}
					</Button>
				{/if}
			{/snippet}
			{#snippet notes()}
				<NotesEditor
					notes={data.phase.notes ?? ''}
					action="?/updateNotes"
					canEdit={data.canEditNotes}
					emptyPrompt="Add phase notes"
				/>
			{/snippet}
		</LevelHeader>
	</div>

	<section class="mt-4" aria-label="Getting in, staying, getting out">
		<PhaseLogistics
			arrival={data.arrival}
			departure={data.departure}
			staying={data.staying}
			tripSlug={data.trip.slug}
			firstDayId={data.planRows[0]?.dayId ?? ''}
			lastDayId={data.planRows.at(-1)?.dayId ?? ''}
			lastDate={toDateOnly(data.phase.end_date)}
			canAdd={data.canAddLogistics}
			originPath={phasePath}
		/>
	</section>

	{#if editing}
		<Card class="mt-4">
			<form
				method="POST"
				action="?/update"
				use:enhance={() => {
					loading = true;
					return async ({ result, update }) => {
						loading = false;
						if (result.type === 'success') {
							editing = false;
							toast.show('Phase updated');
						}
						await update();
					};
				}}
				class="space-y-3 p-4"
			>
				<div>
					<label for="name" class="block text-sm font-medium text-ink-soft">Name</label>
					<input
						type="text"
						id="name"
						name="name"
						required
						value={data.phase.name}
						class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
					/>
				</div>

				<div>
					<label for="location" class="block text-sm font-medium text-ink-soft">Location</label>
					<input
						type="text"
						id="location"
						name="location"
						value={data.phase.location}
						class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
					/>
				</div>

				<div>
					<label for="start_date" class="block text-sm font-medium text-ink-soft">Starts</label>
					<input
						type="date"
						id="start_date"
						name="start_date"
						required
						value={data.phase.start_date.split('T')[0].split(' ')[0]}
						min={tripStart || undefined}
						max={(isFirstPhase ? tripStart : tripEnd) || undefined}
						class="mt-1 block w-full min-w-0 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
					/>
					<p class="mt-1 text-xs text-ink-muted">
						{isFirstPhase
							? 'The first phase always starts when the trip begins.'
							: 'Runs until the next phase begins (or the end of the trip).'}
					</p>
				</div>

				<div>
					<label for="country_code" class="block text-sm font-medium text-ink-soft">Country</label>
					<input
						type="text"
						id="country_code"
						name="country_code"
						maxlength="2"
						value={data.phase.country_code}
						class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink uppercase"
					/>
				</div>

				<Button type="submit" disabled={loading} {loading} variant="moss" size="md" class="w-full">
					{loading ? 'Saving…' : 'Save changes'}
				</Button>
			</form>
		</Card>
	{/if}

	<div
		class="mt-6 space-y-7 md-desktop:grid md-desktop:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md-desktop:items-start md-desktop:space-y-0 md-desktop:gap-x-10"
	>
		<section class="md-desktop:mt-0">
			<div class="mb-2 flex items-center justify-between gap-2">
				<div class="flex items-baseline gap-2">
					<SectionH>Days</SectionH>
					<span class="font-mono text-[11px] text-ink-muted">{data.phaseDays.length}</span>
				</div>
				{#if data.phaseDays.length > 0}
					<DayMetricToggle />
				{/if}
			</div>
			{#if data.phaseDays.length === 0}
				<div class="px-4 py-7 text-center">
					<p class="font-display text-base text-ink-soft italic">A blank stretch of calendar.</p>
					<p class="mt-1 text-[13px] text-ink-muted">
						No days fall within this phase's date range.
					</p>
				</div>
			{:else}
				<div class="space-y-1.5">
					{#each data.phaseDays as day (day.id)}
						<DayCard
							{day}
							href="/trips/{data.trip.slug}/days/{day.id}"
							summary={data.daySummaries[day.id]}
							{today}
						/>
					{/each}
				</div>
			{/if}
		</section>

		<section>
			<div class="mb-2 flex items-center justify-between gap-2">
				<div class="flex items-baseline gap-2">
					<SectionH>Parking lot</SectionH>
					<span class="font-mono text-[11px] text-ink-muted">{parkingLotCount}</span>
				</div>
				<div class="flex items-center gap-1">
					{#if data.unratedCount > 0}
						<a
							href="/trips/{data.trip.slug}/swipe/{data.phase.id}?from={encodeURIComponent(
								phasePath
							)}"
							class="min-h-11 px-2 text-sm leading-[44px] font-semibold text-moss"
							>Rate {data.unratedCount}</a
						>
					{/if}
					<Button onclick={() => (addingIdea = !addingIdea)} variant="ghost" size="sm">
						{addingIdea ? 'Cancel' : '+ Add idea'}
					</Button>
				</div>
			</div>

			<div class="space-y-3 rounded-lg border border-line bg-surface-2 p-2.5">
				{#if addingIdea}
					<Card>
						<form
							method="POST"
							action="?/addIdea"
							use:enhance={() => {
								savingIdea = true;
								return async ({ result, update }) => {
									savingIdea = false;
									if (result.type === 'success') {
										addingIdea = false;
										ideaTitle = '';
										ideaType = 'activity';
										toast.show('Idea added to parking lot');
									}
									await update();
								};
							}}
							class="space-y-3 p-3"
						>
							{#if ideaError}
								<p role="alert" class="text-sm text-error-deep">{ideaError}</p>
							{/if}
							<div>
								<label for="idea-title" class="block text-sm font-medium text-ink-soft">Idea</label>
								<input
									type="text"
									id="idea-title"
									name="title"
									required
									bind:value={ideaTitle}
									placeholder="e.g. Tapas crawl in Seville"
									class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
								/>
							</div>
							<div>
								<label for="idea-type" class="block text-sm font-medium text-ink-soft">Type</label>
								<select
									id="idea-type"
									name="type"
									bind:value={ideaType}
									class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
								>
									{#each ideaTypes as t (t)}
										<option value={t}>{titleCase(t)}</option>
									{/each}
								</select>
							</div>
							<Button
								type="submit"
								disabled={savingIdea}
								loading={savingIdea}
								variant="moss"
								size="md"
								class="w-full"
							>
								{savingIdea ? 'Adding…' : 'Add to parking lot'}
							</Button>
						</form>
					</Card>
				{/if}

				{#if data.parkingCards.length > 0}
					<!-- #424 — the phase's ideas (items + pending Ghost Cards, #248) grouped
					     by type, each group sorted by vote score. -->
					<PhaseIdeas
						cards={data.parkingCards}
						tripSlug={data.trip.slug}
						members={data.members}
						myMemberId={data.myMemberId}
						{canVoteGhosts}
						{canReviewGhosts}
						place={data.trip.location_summary}
						planRows={data.planRows}
						{canPlanIds}
						{onPlanned}
					/>
				{/if}

				{#if parkingLotItems.length === 0 && ghostCards.length === 0 && !addingIdea}
					<div class="px-4 py-7 text-center">
						<p class="font-display text-base text-ink-soft italic">No ideas yet.</p>
						<p class="mt-1 text-[13px] text-ink-muted">
							Add one to start a parking lot for this phase.
						</p>
					</div>
				{/if}
			</div>
		</section>
	</div>
</main>

<form
	bind:this={undoForm}
	method="POST"
	action="?/unplanIdea"
	class="hidden"
	use:enhance={() => {
		return async ({ result, update }) => {
			if (result.type === 'failure') {
				toast.show((result.data?.error as string) || "Couldn't undo.", 'error');
			} else {
				await update();
			}
		};
	}}
>
	<input type="hidden" name="item_id" value={undo.itemId} />
	<input type="hidden" name="day" value={undo.day} />
	<input type="hidden" name="sort_order" value={undo.sortOrder} />
</form>

<!-- #252 — same capture affordance + position as the Overview and day views.
     Defaults the idea's phase to THIS phase. -->
<FAB onclick={() => (ideaSheetOpen = true)} label="Add idea or plan" />
<IdeaCaptureSheet
	bind:open={ideaSheetOpen}
	slug={data.trip.slug}
	phases={data.phases}
	defaultPhaseId={data.phase.id}
/>
