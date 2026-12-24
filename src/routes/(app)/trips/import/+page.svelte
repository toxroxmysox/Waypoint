<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import NavBar from '$lib/ui/NavBar.svelte';
	import TimezoneField from '$lib/shell/components/TimezoneField.svelte';
	import { isValidTimeZone } from '$lib/shell/trip-time';
	import Button from '$lib/ui/Button.svelte';
	import ServerErrorAlert from '$lib/ui/ServerErrorAlert.svelte';

	let { form } = $props();

	let submitting = $state(false);
	let needsZone = $state(false);

	let fileInput: HTMLInputElement | undefined = $state();
	// #410: `fileInput.files` is a DOM property Svelte doesn't track, so gating the
	// button on it left Import disabled forever after a file was picked.
	let hasFile = $state(false);
	let preview = $state<{ title: string; dates: string; phases: number; items: number } | null>(
		null
	);

	function handleFileChange() {
		const file = fileInput?.files?.[0];
		hasFile = !!file;
		if (!file) {
			preview = null;
			needsZone = false;
			return;
		}

		const reader = new FileReader();
		reader.onload = () => {
			try {
				const data = JSON.parse(reader.result as string);
				needsZone = !isValidTimeZone(data.trip?.timezone?.trim() ?? '');
				if (data._waypoint_version === 1 && data.trip?.title) {
					preview = {
						title: data.trip.title,
						dates: `${data.trip.start_date} to ${data.trip.end_date}`,
						phases: Array.isArray(data.phases) ? data.phases.length : 0,
						items: Array.isArray(data.items) ? data.items.length : 0
					};
				} else {
					preview = null;
				}
			} catch {
				preview = null;
			}
		};
		reader.readAsText(file);
	}
</script>

<svelte:head>
	<title>Import Trip</title>
</svelte:head>

<NavBar title="Import Trip" back backHref="/trips" />

<main class="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-8 md-desktop:max-w-2xl">
	<ServerErrorAlert {form} class="mb-4" />

	<form
		method="POST"
		action="?/import"
		enctype="multipart/form-data"
		use:enhance={() => {
			submitting = true;
			return async ({ result, update }) => {
				submitting = false;
				if (result.type === 'redirect') {
					// replaceState so back from the imported trip skips the import
					// form and returns to the trips list (#214 / ADR-0012).
					await goto(result.location, { replaceState: true });
				} else {
					// reset: false — the chosen file has to survive a "needs a zone" reply.
					await update({ reset: false });
				}
			};
		}}
		class="space-y-4"
	>
		<div>
			<label for="file" class="block text-sm font-medium text-ink-soft">
				Select a Waypoint JSON export file
			</label>
			<input
				bind:this={fileInput}
				type="file"
				id="file"
				name="file"
				accept=".json,application/json"
				onchange={handleFileChange}
				class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink file:mr-3 file:rounded file:border-0 file:bg-gray-100 file:px-3 file:py-1 file:text-sm"
			/>
		</div>

		{#if preview}
			<div class="border-border space-y-1 rounded-lg border bg-surface p-4">
				<p class="text-sm font-semibold text-ink">{preview.title}</p>
				<p class="text-xs text-ink-muted">{preview.dates}</p>
				<p class="text-xs text-ink-muted">{preview.phases} phases, {preview.items} items</p>
			</div>
		{/if}

		{#if needsZone || (form && 'needsTimezone' in form)}
			<TimezoneField />
		{/if}

		<Button
			type="submit"
			disabled={submitting || !hasFile}
			loading={submitting}
			variant="moss"
			size="md"
			class="w-full"
		>
			{submitting ? 'Importing...' : 'Import Trip'}
		</Button>
	</form>

	<p class="mt-6 text-center text-xs text-ink-muted">
		Import creates a new trip from a previously exported Waypoint JSON file. Confirmation codes and
		costs are included if present in the export.
	</p>
</main>
