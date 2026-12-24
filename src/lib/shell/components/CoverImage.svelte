<script lang="ts">
	import type { Snippet } from 'svelte';
	import { pbFileUrl } from '$lib/shell/pb-file-url';
	import type { Trip } from '$lib/types';

	// #587 — a trip's cover, or a drawn stand-in. Anything passed as children sits
	// on the bottom edge, over a scrim when there is a photo.
	let {
		trip,
		height = 'h-32',
		children
	}: { trip: Trip; height?: string; children?: Snippet } = $props();
</script>

<div class="relative overflow-hidden {height}" data-testid="trip-cover">
	{#if trip.cover_image}
		<img
			src={pbFileUrl(trip, trip.cover_image)}
			alt=""
			loading="lazy"
			class="absolute inset-0 h-full w-full object-cover"
		/>
		{#if children}
			<div class="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/20 to-transparent"></div>
		{/if}
	{:else}
		<svg
			class="absolute inset-0 h-full w-full bg-moss-tint text-moss/35"
			viewBox="0 0 320 120"
			preserveAspectRatio="xMidYMid slice"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			aria-hidden="true"
		>
			<path d="M-10 96 C 50 40, 110 110, 170 62 S 270 20, 330 44" stroke-dasharray="6 7" />
			<circle cx="170" cy="62" r="5" fill="currentColor" stroke="none" />
			<path d="M-10 120 L 70 70 L 120 104 L 200 52 L 330 120" />
		</svg>
	{/if}
	{#if children}
		<div class="absolute inset-x-0 bottom-0 p-4 {trip.cover_image ? 'text-paper' : 'text-ink'}">
			{@render children()}
		</div>
	{/if}
</div>
