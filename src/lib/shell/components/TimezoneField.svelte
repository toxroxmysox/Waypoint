<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import PlacesAutocomplete from '$lib/itinerary/components/PlacesAutocomplete.svelte';

	// #602 — the person gives a city and the zone follows from it. Never filled
	// in silently: the device's zone is only offered, and named as such.
	let {
		value = '',
		required = true,
		onCity
	}: {
		value?: string;
		required?: boolean;
		onCity?: (name: string) => void;
	} = $props();

	let zone = $state(untrack(() => value));
	let fromCity = $state('');
	let cityUnknown = $state(false);
	let deviceZone = $state('');
	const uid = $props.id();

	onMount(() => {
		deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	});
</script>

<div class="space-y-2">
	<div>
		<label for="city-{uid}" class="block text-sm font-medium text-ink-soft">City</label>
		<p class="mt-0.5 mb-1 text-xs text-ink-muted">Sets the trip's time zone.</p>
		<PlacesAutocomplete
			id="city-{uid}"
			cities
			placeholder="Madrid"
			failText="Enter the time zone below."
			onSelect={(place) => {
				cityUnknown = !place.timeZone;
				fromCity = place.timeZone ? place.name : '';
				if (place.timeZone) zone = place.timeZone;
				onCity?.(place.name);
			}}
		/>
		{#if cityUnknown}
			<p class="mt-1 text-xs text-clay">Couldn't tell the time zone there. Enter it below.</p>
		{/if}
	</div>

	<div>
		<label for="timezone" class="block text-sm font-medium text-ink-soft">Timezone</label>
		<input
			type="text"
			id="timezone"
			name="timezone"
			list="timezone-list-{uid}"
			{required}
			bind:value={zone}
			oninput={() => (fromCity = '')}
			class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
			placeholder="Europe/Madrid"
		/>
		<datalist id="timezone-list-{uid}">
			{#each typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [] as tz (tz)}
				<option value={tz}></option>
			{/each}
		</datalist>
		{#if fromCity}
			<p class="mt-1 text-xs text-moss">From {fromCity}. Change it if that's wrong.</p>
		{:else if deviceZone && zone !== deviceZone}
			<button
				type="button"
				class="mt-1 min-h-[44px] text-left text-xs text-accent underline underline-offset-2"
				onclick={() => (zone = deviceZone)}
			>
				Use this device's zone ({deviceZone})
			</button>
		{/if}
	</div>
</div>
