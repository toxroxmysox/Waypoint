<script lang="ts">
	import { enhance } from '$app/forms';
	import { validateForm } from '$lib/shell/actions/validate-form';
	import ServerErrorAlert from '$lib/ui/ServerErrorAlert.svelte';
	import NavBar from '$lib/ui/NavBar.svelte';
	import SaveBar from '$lib/ui/SaveBar.svelte';
	import UnsavedChangesGuard from '$lib/ui/UnsavedChangesGuard.svelte';
	import ItemForm from '$lib/itinerary/components/ItemForm.svelte';
	import type { ItemFormData } from '$lib/itinerary/components/ItemFormFields';
	import { buildEmptyFormData } from '$lib/itinerary/item-fields';
	import type { ItemType } from '$lib/types';

	let { data, form } = $props();

	// Back/cancel target mirrors where a successful submit returns (#178): the day
	// it was entered from (?day=), else the trip Overview. A `?from=` origin (#361)
	// wins over this fallback.
	let backHref = $derived(
		data.preselectedDay
			? `/trips/${data.trip.slug}/days/${data.preselectedDay}`
			: `/trips/${data.trip.slug}`
	);

	let dirty = $state(false);
	let submitting = $state(false);
	let loading = $state(false);

	let buttonLabel = $derived(loading ? 'Creating…' : 'Create item');

	// #367 — the navigation guard and its beforeunload twin now live in
	// UnsavedChangesGuard (rendered at the bottom of this page), which replaces
	// the browser's own confirm dialog. In the installed PWA that rendered as
	// "app.vandenwarsen.com says…" in the middle of a form.
	const guardDirty = $derived(dirty && !submitting);

	// #263 — Goal → "Plan this": when the composer arrives seeded from a goal,
	// the goal title/notes seed the item and the
	// originating goal is pre-checked under "Addresses goal(s)".
	let goalPrefillId = $derived(data.prefillGoalId ?? '');
	let goalPrefillTitle = $derived(data.prefillGoalTitle ?? '');
	let goalPrefillDescription = $derived(data.prefillGoalDescription ?? '');

	let initialData: ItemFormData = $derived({
		...buildEmptyFormData((data.presetType || 'activity') as ItemType),
		title: goalPrefillTitle,
		description: goalPrefillDescription,
		end_date: data.presetEnd ?? '',
		linked_goal_ids: goalPrefillId ? [goalPrefillId] : []
	});
</script>

<NavBar title="New item" subtitle={data.trip.title} back {backHref} />

<main class="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 pt-4 pb-8 md-desktop:max-w-2xl">
	<ServerErrorAlert {form} />

	<form
		method="POST"
		use:validateForm
		use:enhance={() => {
			loading = true;
			submitting = true;
			return async ({ update, result }) => {
				if (result.type === 'failure') {
					loading = false;
					submitting = false;
				}
				await update();
			};
		}}
		class="space-y-4"
	>
		<ItemForm
			mode="create"
			{initialData}
			context={{
				days: data.days,
				phases: data.phases,
				members: data.members,
				goals: data.goals,
				preselectedDay: data.preselectedDay,
				preselectedPhase: data.preselectedPhase,
				tripStartDate: data.tripStartDate,
				tripEndDate: data.tripEndDate
			}}
			bind:dirty
			typeEditable={true}
		/>

		<SaveBar {loading} label={buttonLabel} />
	</form>
	<div class="save-bar-spacer" aria-hidden="true"></div>
</main>

<UnsavedChangesGuard
	dirty={guardDirty}
	body="This item has not been created yet. Leaving now discards what you have typed."
/>

<style>
	/* Reserve scroll room so the last fields clear the fixed SaveBar (see SaveBar.svelte).
	   Heights track SaveBar's padding: mobile clears the BottomNav (+5rem); >=900px there
	   is no BottomNav so a small clearance suffices. */
	.save-bar-spacer {
		height: calc(env(safe-area-inset-bottom, 0px) + 8.5rem);
	}
	@media (min-width: 900px) {
		.save-bar-spacer {
			height: 4rem;
		}
	}
</style>
