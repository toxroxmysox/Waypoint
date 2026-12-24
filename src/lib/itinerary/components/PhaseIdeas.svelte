<script lang="ts">
	// Phase Detail's parking list (#424; spec §Ideas grouping): the phase's ideas
	// under type headings, Lodging · Flights ·
	// Transportation · Activities · Meals · Notes, each group sorted by the weighted
	// vote score. Idea cards carry no type icon. No drag here: dragging among ideas
	// changes nothing (drag only plans), and Phase Detail has no day to drop on.
	// Replaces PhaseParkingReorder (#88).
	import type { Card as ParkingCard } from '$lib/itinerary/parking-lot-cards';
	import type { MemberWithAvatar } from '$lib/group-input/member-avatar';
	import { scoreVotes } from '$lib/group-input/voting';
	import IdeaCard from './IdeaCard.svelte';
	import IdeaGroupHeading from './IdeaGroupHeading.svelte';
	import { ideaGroups } from '$lib/itinerary/idea-groups';
	import PlanOnDayMenu, { type PlannedIdea } from './PlanOnDayMenu.svelte';
	import type { DayMenuRow } from '$lib/itinerary/phase-logistics';

	let {
		cards,
		tripSlug,
		members = [],
		myMemberId = '',
		canVote = false,
		planRows = [],
		canPlanIds = new Set<string>(),
		onPlanned = () => {}
	}: {
		/** The vote-tagged cards from `parkingLotCards`. */
		cards: ParkingCard[];
		tripSlug: string;
		members?: MemberWithAvatar[];
		myMemberId?: string;
		canVote?: boolean;
		/** #401 — the phase's days for "On which day?". */
		planRows?: DayMenuRow[];
		/** #401 — ideas this viewer may plan (creator, or owner/co_owner). */
		canPlanIds?: Set<string>;
		onPlanned?: (p: PlannedIdea) => void;
	} = $props();

	const typeOf = (c: ParkingCard) => c.item.type;
	const scores = $derived(Object.fromEntries(cards.map((c) => [c.id, scoreVotes(c.votes)])));
	const groups = $derived(ideaGroups(cards, typeOf, scores));
	let planningId = $state('');
	let planOpen = $state(false);
</script>

<div class="space-y-3" data-phase-ideas>
	{#each groups as group (group.type)}
		<section class="space-y-1.5" aria-label={group.label}>
			<IdeaGroupHeading type={group.type} />
			{#each group.items as card (card.id)}
				{@const itemId = card.item.id}
				<div data-idea-id={itemId}>
					{#snippet doThis()}
						<button
							type="button"
							onclick={() => ((planningId = itemId), (planOpen = true))}
							class="hit-44 rounded-full border border-moss/30 px-2.5 py-0.5 text-xs font-semibold text-moss hover:bg-moss-tint"
						>
							Do this
						</button>
					{/snippet}
					<IdeaCard
						item={card.item}
						{tripSlug}
						votes={card.votes}
						{members}
						{myMemberId}
						{canVote}
						action={canPlanIds.has(itemId) && planRows.length > 0 ? doThis : undefined}
					/>
				</div>
			{/each}
		</section>
	{/each}
</div>

{#if planRows.length > 0}
	<PlanOnDayMenu itemId={planningId} rows={planRows} bind:open={planOpen} {onPlanned} />
{/if}
