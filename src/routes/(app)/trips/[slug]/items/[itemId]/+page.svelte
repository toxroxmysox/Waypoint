<script lang="ts">
	import { withOrigin } from '$lib/shell/back-nav';
	import { enhance } from '$app/forms';
	import { itemMenuEntries } from '$lib/itinerary/item-actions';
	import { getFieldConfig } from '$lib/itinerary/item-fields';
	import {
		addLine,
		bookingControls,
		detailsRows,
		goingView,
		itemTimeText,
		itemTypeLine,
		newestFirst,
		votesView,
		tripModeView
	} from '$lib/itinerary/item-page';
	import { applyGoing } from '$lib/itinerary/assignment';
	import { invalidateAll } from '$app/navigation';
	import { bookingWords, needsBooking } from '$lib/itinerary/booking-projection';
	import { documentLabel } from '$lib/documents/files';
	import NavBar from '$lib/ui/NavBar.svelte';
	import Card from '$lib/ui/Card.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SectionH from '$lib/ui/SectionH.svelte';
	import { titleCase } from '$lib/shell/format';
	import { page } from '$app/state';
	import { untrack, onMount } from 'svelte';
	import { useChromeMode } from '$lib/shell/chrome-mode';
	import Hero from '$lib/itinerary/components/Hero.svelte';
	import GoingAnswer from '$lib/itinerary/components/GoingAnswer.svelte';
	import MarkBookedSheet from '$lib/itinerary/components/MarkBookedSheet.svelte';

	import { votePills } from '$lib/group-input/voting';
	import { memberDisplayName } from '$lib/itinerary/member-name';
	import VotePills from '$lib/group-input/components/VotePills.svelte';
	import ItemActionsMenu from '$lib/itinerary/components/ItemActionsMenu.svelte';
	import ItemActionSheets from '$lib/itinerary/components/ItemActionSheets.svelte';
	import ChecklistBody from '$lib/itinerary/components/ChecklistBody.svelte';
	import AssignMemberSheet from '$lib/itinerary/components/AssignMemberSheet.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import WhatIsLink from '$lib/ui/WhatIsLink.svelte';
	import DocumentSection from '$lib/documents/components/DocumentSection.svelte';
	import { logPaymentHref } from '$lib/money/expense-prefill';
	import type { Comment, Task } from '$lib/types';

	let { data, form } = $props();
	// #439 — Trip Mode is the chrome mode (date-active, honouring the mode pill), as Skip reads it.
	const chromeMode = useChromeMode();

	// #416 — every control below renders only for roles the server accepts it
	// from (itemPermissions, computed in the loader). #437 reuses the same set.
	const can = $derived(data.permissions);
	// Per-instance ids: AppShell renders this page twice (mobile + desktop trees).
	const uid = $props.id();
	let moveSheetOpen = $state(false);
	let skipSheetOpen = $state(false);
	let deleteSheetOpen = $state(false);
	const itemUrl = $derived(`/trips/${data.trip.slug}/items/${data.item.id}`);
	const docCount = $derived(data.documents.length);
	const typeLabel = $derived(getFieldConfig(data.item.type).labels.typeLabel.toLowerCase());

	// #229 / ADR-0014 — the paid-moment money-event affordance. "Log payment" opens the
	// #228 prefilled add (amount ← estimate, description ← title, linked_item ← this item;
	// payer = current member + whole-group even split, both editable). The deep-link is
	// pure (logPaymentHref). The expenses-list link-out (the "Paid $X" state) reuses the
	// existing ?item=<id> filter.
	const payHref = $derived(logPaymentHref(data.trip.slug, data.item));
	const expensesHref = $derived(`/trips/${data.trip.slug}/expenses?item=${data.item.id}`);

	// #438 — the Hero's inputs and the Details card, all derived (item-page.ts).
	const typeLine = $derived(itemTypeLine(data.item.type, data.item.subtype));
	const timeText = $derived(itemTimeText(data.item, data.itemDay?.date));
	const heroDocs = $derived(
		data.documents.map((d) => ({
			id: d.id,
			label: documentLabel(d.caption, d.file),
			href: d.file_href
		}))
	);
	// #439 — Trip Mode: trip-local "now", re-anchored to the server on reload and ticked
	// every 30s (the Now page's pattern) so the NOW line counts down and appears at the start.
	let now = $state(new Date(untrack(() => data.now)));
	let clockBase = { server: new Date(untrack(() => data.now)).getTime(), at: Date.now() };
	$effect(() => {
		clockBase = { server: new Date(data.now).getTime(), at: Date.now() };
		now = new Date(data.now);
	});
	// The tick only matters in Trip Mode (the NOW line); Planning Mode never reads `now`.
	$effect(() => {
		if (chromeMode() !== 'trip') return;
		const id = setInterval(
			() => (now = new Date(clockBase.server + (Date.now() - clockBase.at))),
			30_000
		);
		return () => clearInterval(id);
	});
	// Comment dates are timestamps → the viewer's local day, so render them only on
	// the client (SSR would bake in the server's timezone and hydration keeps it).
	let mounted = $state(false);
	onMount(() => (mounted = true));
	const tm = $derived(
		tripModeView({
			tripMode: chromeMode() === 'trip',
			item: data.item,
			dayDate: data.itemDay?.date,
			now,
			paid: data.paidSummary,
			canLogPayment: can.canLogPayment
		})
	);
	const allRows = $derived(
		detailsRows({
			item: data.item,
			phaseName: data.itemPhase?.name,
			paid: data.paidSummary,
			canLogPayment: can.canLogPayment,
			payHref,
			expensesHref
		})
	);
	// Log payment under the Hero replaces the Details row, never duplicates it.
	const rows = $derived(
		tm.logPaymentUnderHero ? allRows.filter((r) => r.key !== 'payment') : allRows
	);
	// #440 — "Are you going?". The answer is written by the caller's own endpoint
	// (self-only server-side); the Hero flips at once from a local mirror (applyGoing),
	// snaps back if the write fails, and the loader's value takes over after invalidate.
	let goingOverride = $state<{ assigned_to: string[]; not_going: string[] } | null>(null);
	let goingPending = $state(false);
	let goingFailed = $state(false);
	$effect(() => {
		void data.item.assigned_to;
		void data.item.not_going;
		goingOverride = null;
	});
	const heroItem = $derived(goingOverride ? { ...data.item, ...goingOverride } : data.item);
	const going = $derived(
		goingView({
			item: heroItem,
			members: data.members,
			myMemberId: data.membership.id,
			role: data.membership.role
		})
	);
	async function answerGoing(state: 'going' | 'not_going') {
		if (goingPending || !going.canAnswer) return;
		goingFailed = false;
		goingPending = true;
		goingOverride = applyGoing(heroItem, data.membership.id, state);
		try {
			const res = await fetch(`/api/items/${data.item.id}/assign-self`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ state })
			});
			if (!res.ok) throw new Error('write failed');
			const saved = (await res.json()) as { assigned_to?: string[]; not_going?: string[] };
			if (Array.isArray(saved.assigned_to) && Array.isArray(saved.not_going)) {
				goingOverride = { assigned_to: saved.assigned_to, not_going: saved.not_going };
			}
			await invalidateAll();
		} catch {
			goingOverride = null;
			goingFailed = true;
		} finally {
			goingPending = false;
		}
	}
	// #442 — votes: pills on an idea, one quiet row on a planned item; never with Going.
	const votesFace = $derived(
		votesView({ item: data.item, canVote: can.canVote, canMove: can.canMove, myVote: data.myVote })
	);
	// #437 — the ⋯ menu's entries are a projection of the same permissions. An idea
	// shows "Add to a day" in the body, so the menu drops its duplicate Move (#500).
	const menuEntries = $derived(
		itemMenuEntries({ ...can, canMove: can.canMove && !votesFace.showAddToDay })
	);
	let voteRowOpen = $state(false);
	// #462 — a meal is reserved: "Reserve ↗" / "Mark reserved".
	const bookWords = $derived(bookingWords(data.item.type));
	const votersByValue = $derived(
		votePills(data.votes, data.membership.id, (id) =>
			memberDisplayName(data.members.find((m) => m.id === id))
		)
			.filter((p) => p.count > 0)
			.map((p) => ({ value: p.value, label: p.label, names: p.names }))
	);
	const voteActions = $derived({ vote: `${itemUrl}?/vote`, unvote: `${itemUrl}?/unvote` });
	// #441 — Book ↗ and Mark booked, beside the To book chip, for those who may edit.
	const booking = $derived(bookingControls({ item: data.item, canEdit: can.canEdit }));
	let markBookedOpen = $state(false);
	// Empty Documents / Checklist shrink to one line; tapping + Document opens the section.
	let docsOpen = $state(false);
	const adds = $derived(
		addLine({
			docCount: docCount,
			hasChecklist: !!data.checklist,
			canUpload: can.canUpload,
			canEditChecklist: can.canEditChecklist,
			docsOpen
		})
	);
	// Comments
	let commentText = $state('');
	let commentSubmitting = $state(false);
	let optimisticComments = $state<Comment[]>([]);
	// Newest first: pending optimistic comments on top of the (-created) server list.
	let allComments = $derived(newestFirst([...optimisticComments, ...data.comments]));

	// #361 — the chevron's origin now rides in `?from=` (see back-nav.ts), so this
	// is only the COLD-LOAD fallback: an invite link or digest email that lands
	// straight here has no origin to go back to. Scott's call was that such a visit
	// returns to the trip's overview rather than guessing at the item's data parent
	// — which is exactly what the old mode-aware chain did, and why it is gone.
	let backHref = $derived(`/trips/${data.trip.slug}`);

	// Inline checklist (ledger, issue #55)
	const doneCount = $derived(data.tasks.filter((t) => t.checked).length);
	let assignOpen = $state(false);
	let activeTask = $state<Task | null>(null);

	function openAssign(task: Task) {
		activeTask = task;
		assignOpen = true;
	}
</script>

{#snippet bookingActions()}
	<span
		class="pointer-events-auto relative z-10 inline-flex flex-wrap items-center gap-x-1"
		data-testid="hero-booking-actions"
	>
		{#if booking.bookHref}
			<a
				href={booking.bookHref}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-ink hover:bg-surface-2 active:bg-surface-2"
				data-testid="book-link"
			>
				{bookWords.book} ↗<span class="sr-only"> (opens in a new tab)</span>
			</a>
		{/if}
		<button
			type="button"
			onclick={() => (markBookedOpen = true)}
			class="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-ink hover:bg-surface-2 active:bg-surface-2"
			data-testid="mark-booked-open"
		>
			{bookWords.mark}
		</button>
	</span>
{/snippet}

{#snippet detailsBody()}
	<dl class="mt-1 divide-y divide-line" data-testid="item-details">
		{#each rows as row (row.key)}
			{#if row.href}
				<!-- The link sits in the dd (dl allows only div/dt/dd children) and stretches
				     over the whole row, so the full row stays the tap target. -->
				<div
					class="relative flex min-h-11 items-center justify-between gap-3 py-2 hover:bg-surface-2 active:bg-surface-2"
					data-detail={row.key}
				>
					<dt class="shrink-0 text-xs font-semibold tracking-wide text-ink-muted uppercase">
						{row.label}
					</dt>
					<dd class="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
						<a
							href={row.href}
							target={row.external ? '_blank' : undefined}
							rel={row.external ? 'noopener noreferrer' : undefined}
							class="truncate after:absolute after:inset-0">{row.value}</a
						>
						{#if row.hint}<span class="shrink-0 text-xs font-normal text-ink-muted">{row.hint}</span
							>{/if}
						<span class="shrink-0 text-ink-muted" aria-hidden="true"
							>{row.external ? '↗' : '›'}</span
						>
					</dd>
				</div>
			{:else}
				<div class="flex min-h-11 items-center justify-between gap-3 py-2" data-detail={row.key}>
					<dt class="shrink-0 text-xs font-semibold tracking-wide text-ink-muted uppercase">
						{row.label}
					</dt>
					<dd class="min-w-0 text-sm font-medium text-ink">{row.value}</dd>
				</div>
			{/if}
		{/each}
	</dl>
	{#if votesFace.face === 'row'}
		<div class="border-t border-line" data-testid="item-your-vote">
			<dl class="flex min-h-11 items-center justify-between gap-3 py-2">
				<dt class="shrink-0 text-xs font-semibold tracking-wide text-ink-muted uppercase">
					Your vote
				</dt>
				<dd class="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
					<span>{votesFace.rowText}</span>
					<span class="text-ink-muted" aria-hidden="true">·</span>
					<button
						type="button"
						onclick={() => (voteRowOpen = !voteRowOpen)}
						aria-expanded={voteRowOpen}
						class="min-h-11 px-1 text-sm font-semibold text-ink-soft underline hover:text-ink active:text-ink"
						data-testid="your-vote-change"
					>
						change
					</button>
				</dd>
			</dl>
			{#if voteRowOpen}
				<div class="pb-2">
					<VotePills
						labels
						votes={data.votes}
						members={data.members}
						myMemberId={data.membership.id}
						canVote={can.canVote}
						voteAction={voteActions.vote}
						unvoteAction={voteActions.unvote}
					/>
				</div>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet goingAnswer()}
	<GoingAnswer
		line={going.line}
		mine={going.mine}
		pending={goingPending}
		failed={goingFailed}
		onanswer={answerGoing}
	/>
{/snippet}

<NavBar title={data.trip.title} back {backHref}>
	{#snippet right()}
		<div class="flex items-center gap-1">
			{#if can.canEdit}
				<a
					href={withOrigin(
						`/trips/${data.trip.slug}/items/${data.item.id}/edit`,
						page.url.pathname
					)}
					class="flex h-11 items-center rounded-md px-3 text-sm font-semibold text-ink-soft hover:text-ink active:bg-surface-2 active:text-ink"
				>
					Edit
				</a>
			{/if}
			<ItemActionsMenu
				entries={menuEntries}
				onselect={(id) => {
					if (id === 'move') moveSheetOpen = true;
					else if (id === 'skip') skipSheetOpen = true;
					else deleteSheetOpen = true;
				}}
			/>
		</div>
	{/snippet}
</NavBar>

<main class="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-8 wide:max-w-2xl md-desktop:max-w-3xl">
	<!-- Desktop (D13): two columns. Left = the Hero, votes, description, Details, Goals.
	     Right = Documents, Checklist, Comments. One column on phones, in that order. -->
	<div
		class="space-y-4 md-desktop:grid md-desktop:grid-cols-2 md-desktop:items-start md-desktop:gap-4 md-desktop:space-y-0"
	>
		<div class="min-w-0 space-y-4" data-testid="item-col-main">
			<!-- #438 — the Hero is the header: icon + title, type in words, the place (opens Maps),
			     the time, codes, documents, status, Going. Planning Mode: not live, no accent.
			     Book / Mark booked ride the `bookingActions` slot (#441); Going is mounted
			     below (#440); votes follow the Hero (#442). -->
			<Hero
				item={heroItem}
				members={data.members}
				{typeLine}
				{timeText}
				status={tm.live}
				codes={data.item.confirmation_codes ?? []}
				docs={heroDocs}
				done={data.item.status === 'done'}
				needsBooking={needsBooking(data.item)}
				goingControl={going.canAnswer && votesFace.showGoing ? goingAnswer : undefined}
				bookingActions={booking.show ? bookingActions : undefined}
			/>

			{#if tm.logPaymentUnderHero}
				<a
					href={payHref}
					class="flex min-h-11 items-center justify-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-2 active:bg-surface-2"
					data-testid="log-payment-hero"
				>
					Log payment
				</a>
			{/if}

			{#if votesFace.face === 'pills'}
				<section class="space-y-2 px-1" data-testid="item-votes" aria-labelledby="{uid}-votes-h">
					<h2 id="{uid}-votes-h" class="font-display text-base font-semibold text-ink">
						What do you think?
					</h2>
					<!-- #406 — someone else's idea: a quick web search for what it is. -->
					{#if data.item.created_by !== data.membership.id}
						<WhatIsLink title={data.item.title} place={data.trip.location_summary} />
					{/if}
					<VotePills
						labels
						votes={data.votes}
						members={data.members}
						myMemberId={data.membership.id}
						canVote={can.canVote}
						voteAction={voteActions.vote}
						unvoteAction={voteActions.unvote}
					/>
					{#if data.votes.length > 0}
						<ul class="space-y-0.5 text-sm text-ink-soft" data-testid="item-voters">
							{#each votersByValue as g (g.value)}
								<li>
									<span class="font-semibold text-ink">{g.label}</span> · {g.names.join(', ')}
								</li>
							{/each}
						</ul>
					{/if}
					{#if votesFace.showAddToDay}
						<div data-testid="add-to-day">
							<Button variant="moss" size="md" class="w-full" onclick={() => (moveSheetOpen = true)}
								>Add to a day</Button
							>
						</div>
					{/if}
				</section>
			{/if}

			{#if data.item.description}
				<p class="px-1 text-sm whitespace-pre-wrap text-ink-soft" data-testid="item-description">
					{data.item.description}
				</p>
			{/if}

			<!-- One Details card (D12). The payment row is its own row and never depends on the
			     estimate (ADR-0014): 0 linked expenses -> "Log payment"; >=1 -> "Paid $X". -->
			{#if rows.length > 0 || votesFace.face === 'row'}
				<Card>
					{#if tm.planDetails}
						<!-- #439 — Trip Mode: planning facts fold away; Log payment is under the Hero. -->
						<details class="group p-4 pb-2" data-testid="plan-details">
							<summary
								class="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-semibold tracking-wide text-ink-muted uppercase hover:text-ink [&::-webkit-details-marker]:hidden"
							>
								Plan details
								<svg
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="transition-transform group-open:rotate-90"
									aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg
								>
							</summary>
							{@render detailsBody()}
						</details>
					{:else}
						<div class="p-4 pb-2">
							<SectionH>Details</SectionH>
							{@render detailsBody()}
						</div>
					{/if}
				</Card>
			{/if}

			<!-- #129 — Goals this item addresses. The link lives goal-side
			     (trip_goals.items); rendered read-only here, each row navigates to the
			     goal. Section omitted entirely when this item links no goals. -->
			{#if data.linkedGoals.length > 0}
				<Card>
					<div class="p-4">
						<SectionH>Goals</SectionH>
						<div class="-mx-1 mt-2">
							{#each data.linkedGoals as goal (goal.id)}
								<a
									href="/trips/{data.trip.slug}/goals/{goal.id}"
									class="flex min-h-11 items-center gap-2 rounded-md px-1 py-2 hover:bg-surface-2 active:bg-surface-2"
								>
									<span class="shrink-0 text-ink-soft" aria-hidden="true">✦</span>
									<span class="min-w-0 flex-1 truncate text-sm font-medium text-ink"
										>{goal.title}</span
									>
									<svg
										width="16"
										height="16"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="shrink-0 text-ink-muted"
									>
										<path d="m9 18 6-6-6-6" />
									</svg>
								</a>
							{/each}
						</div>
					</div>
				</Card>
			{/if}
		</div>

		<div class="min-w-0 space-y-4" data-testid="item-col-side">
			<!-- Documents: the full section only once there is one (or after + Document). Codes
			     stay in the Hero. -->
			{#if docCount > 0 || docsOpen}
				<DocumentSection
					docs={data.documents}
					itemId={data.item.id}
					membershipId={data.membership.id}
					role={data.membership.role}
					canUpload={can.canUpload}
				/>
			{/if}

			{#if form?.uploadError}
				<p class="px-1 text-sm text-clay">{form.uploadError}</p>
			{/if}

			<!-- Inline item checklist — ledger (ADR-0003 grocery case · #55) -->
			{#if data.checklist}
				<div>
					<div class="mb-2.5 flex items-center justify-between px-0.5">
						<h2 class="font-display text-base font-semibold text-ink">{data.checklist.title}</h2>
						<span class="font-mono text-xs text-ink-muted tabular-nums">
							<span class="font-semibold text-ink">{doneCount}</span>/{data.tasks.length}
						</span>
					</div>

					<ChecklistBody
						tasks={data.tasks}
						members={data.members}
						checklistId={data.checklist.id}
						toggleAction="?/toggleTask"
						addAction="?/addTask"
						showControls={false}
						addLabel="Add an item"
						onAssign={openAssign}
						readonly={!can.canEditChecklist}
					/>

					<div class="mt-3 flex items-center gap-1.5 px-1 text-ink-muted">
						<svg width="13" height="13" viewBox="0 0 20 20" fill="none">
							<path
								d="M10 2L11.5 7L16 8L11.5 9L10 14L8.5 9L4 8L8.5 7L10 2z"
								stroke="currentColor"
								stroke-width="1.4"
								stroke-linejoin="round"
							/>
						</svg>
						<span class="font-display text-[11px] italic"
							>This list lives on the item — it travels with it.</span
						>
					</div>

					{#if can.canEditChecklist}
						<form method="POST" action="?/deleteChecklist" use:enhance class="mt-2 px-1">
							<input type="hidden" name="checklist_id" value={data.checklist.id} />
							<button
								type="submit"
								class="min-h-11 text-xs text-ink-muted hover:text-clay active:text-clay"
							>
								Remove checklist
							</button>
						</form>
					{/if}
				</div>
			{/if}

			<!-- Empty Documents / Checklist shrink to one line (D12). -->
			{#if adds.length > 0}
				<div
					class="flex items-center justify-center gap-1 rounded-lg border border-dashed border-line px-2 text-ink-soft"
					data-testid="item-add-line"
				>
					{#each adds as kind, i (kind)}
						{#if i > 0}<span class="text-ink-muted" aria-hidden="true">·</span>{/if}
						{#if kind === 'document'}
							<button
								type="button"
								onclick={() => (docsOpen = true)}
								class="min-h-11 px-3 text-sm font-semibold hover:text-ink active:text-ink"
							>
								+ Document
							</button>
						{:else}
							<form method="POST" action="?/attachChecklist" use:enhance class="inline">
								<button
									type="submit"
									class="min-h-11 px-3 text-sm font-semibold hover:text-ink active:text-ink"
								>
									+ Checklist
								</button>
							</form>
						{/if}
					{/each}
				</div>
			{/if}

			<!-- Comments: the composer first, then the newest-first list (D12). -->
			<Card>
				<div class="space-y-3 p-4">
					<SectionH>Comments</SectionH>

					{#if form?.commentError}
						<p class="text-sm text-clay">{form.commentError}</p>
					{/if}

					<form
						method="POST"
						action="?/addComment"
						use:enhance={({ cancel }) => {
							if (!commentText.trim()) {
								cancel();
								return;
							}
							const optimistic: Comment = {
								id: `opt-${Date.now()}`,
								trip: data.trip.id,
								author: '',
								target_type: 'comment',
								target_item: data.item.id,
								comment_text: commentText.trim(),
								status: 'approved',
								created: new Date().toISOString(),
								author_name:
									data.membership?.display_name || data.membership?.placeholder_name || 'You',
								author_role: data.membership?.role || '',
								// Own avatar resolves on reload (membership isn't avatar-enriched here).
								author_avatar: ''
							};
							optimisticComments = [optimistic, ...optimisticComments];
							commentText = '';
							commentSubmitting = true;
							return async ({ result, update }) => {
								commentSubmitting = false;
								await update({ reset: false });
								// Reloaded data.comments now contains the real record (#122
								// made member reads work) — drop the optimistic copy.
								if (result.type === 'success') optimisticComments = [];
							};
						}}
						class="flex gap-2"
					>
						<textarea
							name="comment_text"
							bind:value={commentText}
							rows="2"
							placeholder="Add a comment…"
							maxlength="5000"
							class="min-h-11 flex-1 resize-none rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
						></textarea>
						<button
							type="submit"
							disabled={commentSubmitting || !commentText.trim()}
							class="min-h-11 self-end rounded-md bg-moss px-4 py-2 text-sm font-semibold text-paper disabled:opacity-40"
						>
							Post
						</button>
					</form>

					{#if allComments.length === 0}
						<p class="text-sm text-ink-muted">No comments yet.</p>
					{:else}
						<div class="space-y-3" data-testid="item-comments">
							{#each allComments as c (c.id)}
								<div class="flex gap-2">
									<Avatar
										img={c.author_avatar}
										initial={c.author_name || 'Unknown'}
										alt={c.author_name || 'Unknown'}
										size={28}
									/>
									<div class="min-w-0 flex-1">
										<div class="flex flex-wrap items-baseline gap-1.5">
											<span class="text-sm font-semibold text-ink"
												>{c.author_name || 'Unknown'}</span
											>
											{#if c.author_role}
												<span class="text-[11px] text-ink-muted">{titleCase(c.author_role)}</span>
											{/if}
											{#if mounted}
												<span class="text-[11px] text-ink-muted">
													{new Date(c.created.replace(' ', 'T')).toLocaleDateString('en-US', {
														month: 'short',
														day: 'numeric'
													})}
												</span>
											{/if}
										</div>
										<p class="mt-0.5 text-sm whitespace-pre-wrap text-ink-soft">{c.comment_text}</p>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</Card>
		</div>
	</div>
</main>

{#if booking.show}
	<MarkBookedSheet
		bind:open={markBookedOpen}
		{itemUrl}
		title={data.item.title}
		words={bookWords}
		error={form?.bookError}
	/>
{/if}

<ItemActionSheets
	bind:moveOpen={moveSheetOpen}
	bind:skipOpen={skipSheetOpen}
	bind:deleteOpen={deleteSheetOpen}
	canMove={can.canMove}
	canSkip={can.canSkip}
	canDelete={can.canDelete}
	slug={data.trip.slug}
	itemId={data.item.id}
	{typeLabel}
	moveTitle={votesFace.showAddToDay ? 'Add to a day' : 'Move Item'}
	{docCount}
	days={data.days}
	phases={data.phases}
	currentDay={data.item.day}
	currentPhase={data.item.phase}
	{form}
/>

{#if activeTask}
	<AssignMemberSheet
		bind:open={assignOpen}
		members={data.members}
		taskId={activeTask.id}
		taskTitle={activeTask.title}
		currentAssignee={activeTask.assignee ?? ''}
		assignAction="?/assignTask"
		deleteAction="?/deleteTask"
	/>
{/if}
