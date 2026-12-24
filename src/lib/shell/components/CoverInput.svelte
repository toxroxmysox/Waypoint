<script lang="ts">
	import { onDestroy } from 'svelte';
	import { isStrippableImage, reencodeStripMetadata } from '$lib/image/strip-exif';

	// #587 — picks a cover photo and shrinks it in the browser before upload
	// (metadata stripped on the way). Small enough for the server's body limit.
	const TARGET_BYTES = 450_000;

	let { name = 'cover_image', label = 'Cover photo' }: { name?: string; label?: string } = $props();

	let preview = $state('');
	let failed = $state(false);
	let preparing = $state(false);
	const uid = $props.id();

	async function shrink(input: HTMLInputElement) {
		const picked = input.files?.[0];
		failed = false;
		if (preview) URL.revokeObjectURL(preview);
		preview = '';
		if (!picked || !isStrippableImage(picked)) return;
		preparing = true;
		try {
			// As JPEG whatever it was: a PNG photo stays far too big.
			const source = new File([picked], 'cover.jpg', { type: 'image/jpeg' });
			let out = await reencodeStripMetadata(source, { maxEdge: 1600, quality: 0.8 });
			if (out.size > TARGET_BYTES) {
				out = await reencodeStripMetadata(source, { maxEdge: 1100, quality: 0.7 });
			}
			const dt = new DataTransfer();
			dt.items.add(out);
			input.files = dt.files;
			preview = URL.createObjectURL(out);
		} catch {
			failed = true;
			input.value = '';
		} finally {
			preparing = false;
		}
	}

	onDestroy(() => {
		if (preview) URL.revokeObjectURL(preview);
	});
</script>

<div>
	<label for="cover-{uid}" class="block text-sm font-medium text-ink-soft">
		{label} <span class="font-normal text-ink-muted">(optional)</span>
	</label>
	<input
		type="file"
		id="cover-{uid}"
		{name}
		accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
		onchange={(e) => shrink(e.currentTarget)}
		class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink file:mr-3 file:rounded file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm"
	/>
	{#if preparing}
		<p class="mt-1 text-xs text-ink-muted" role="status">Preparing photo…</p>
	{/if}
	{#if failed}
		<p class="mt-1 text-xs text-error">That photo couldn't be read. Try a JPEG.</p>
	{/if}
	{#if preview}
		<img src={preview} alt="Chosen cover" class="mt-2 h-32 w-full rounded-md object-cover" />
	{/if}
</div>
