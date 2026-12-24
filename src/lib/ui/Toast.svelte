<script lang="ts">
	import { toast } from '$lib/shell/stores/toast';
	import { reducedMotion } from '$lib/shell/stores/reduced-motion';
	import { fly, fade } from 'svelte/transition';

	let current = $derived($toast);
	let noMotion = $derived($reducedMotion);

	const flyIn = $derived(noMotion ? { y: 0, duration: 0 } : { y: 20, duration: 250 });
	const fadeOut = $derived(noMotion ? { duration: 0 } : { duration: 150 });
</script>

{#if current}
	<div class="toast-position pointer-events-none fixed z-modal" role="status" aria-live="polite">
		<div
			class="pointer-events-auto inline-flex items-center gap-2 rounded-[14px] px-3 py-2.5 text-sm font-medium shadow-dropdown
				{current.variant === 'success' ? 'border border-moss/20 bg-moss-tint text-moss' : ''}
				{current.variant === 'error' ? 'border border-error/20 bg-error/10 text-error-deep' : ''}
				{current.variant === 'info' ? 'border border-sky/20 bg-sky-tint text-sky' : ''}"
			in:fly={flyIn}
			out:fade={fadeOut}
		>
			{#if current.variant === 'success'}
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="M20 6 9 17l-5-5" /></svg
				>
			{:else if current.variant === 'error'}
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></svg
				>
			{:else}
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg
				>
			{/if}
			<span>{current.message}</span>
			{#if current.action}
				<button
					type="button"
					onclick={() => toast.runAction()}
					class="-my-2 ml-1 min-h-11 rounded-full px-3 font-semibold underline underline-offset-2"
				>
					{current.action.label}
				</button>
			{/if}
			<button
				type="button"
				onclick={() => toast.dismiss()}
				class="hit-44 ml-1 rounded-full p-0.5 opacity-40 hover:opacity-100 active:opacity-100"
				aria-label="Dismiss"
			>
				<svg
					width="14"
					height="14"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg
				>
			</button>
		</div>
	</div>
{/if}

<style>
	.toast-position {
		left: calc((100% - var(--edge-right)) / 2);
		transform: translateX(-50%);
		bottom: calc(env(safe-area-inset-bottom, 0px) + 7.5rem);
	}
	@media (min-width: 1024px) {
		.toast-position {
			left: auto;
			transform: none;
			right: calc(1.5rem + var(--edge-right));
			top: 1.5rem;
			bottom: auto;
		}
	}
</style>
