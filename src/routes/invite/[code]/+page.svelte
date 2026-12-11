<script lang="ts">
	import { enhance } from '$app/forms';
	import { otpAutoSubmit } from '$lib/shell/actions/otp-auto-submit';
	import { invalidateAll } from '$app/navigation';
	import Button from '$lib/ui/Button.svelte';

	let { data, form } = $props();

	let otpId = $state('');
	let loading = $state(false);
	let error = $derived(form?.error ?? '');
	// #374 — the 6th digit (typed or dropped in by iOS one-time-code autofill)
	// submits the form itself. Latched so a second input event while the verify
	// is in flight can't fire a second POST — a double-submit burns the code.
	const otp = otpAutoSubmit();
	let selectedPlaceholder = $state<string | null>(null);
	const placeholders = $derived(data.unclaimedPlaceholders ?? []);

	const roleLabel: Record<string, string> = {
		owner: 'Owner',
		co_owner: 'Co-Owner',
		traveler: 'Traveler',
		viewer: 'Viewer'
	};
</script>

<svelte:head>
	<!-- #594: link preview for an emailed/forwarded invite. Trip title only. -->
	<title>{data.tripTitle ? `You're invited to ${data.tripTitle}` : 'Waypoint'}</title>
	<meta name="robots" content="noindex" />
	{#if data.tripTitle && data.status !== 'not_found'}
		<meta property="og:title" content="You're invited to {data.tripTitle}" />
		<meta property="og:description" content="Join the trip on Waypoint." />
	{:else}
		<meta property="og:title" content="Waypoint" />
		<meta property="og:description" content="Plan the trip together." />
	{/if}
	<meta property="og:type" content="website" />
</svelte:head>

<div class="flex min-h-dvh items-center justify-center bg-paper p-4 text-ink">
	<div class="w-full max-w-sm">
		<div class="mb-6 text-center">
			<h1 class="font-display text-3xl font-semibold tracking-tight text-ink">Waypoint</h1>
		</div>

		{#if data.status === 'not_found'}
			<div
				role="alert"
				class="rounded-md border border-error/30 bg-error/10 p-4 text-sm text-error-deep"
			>
				<p class="font-semibold">Invite not found</p>
				<p class="mt-1">
					This link is invalid or has already been used. If you think it should still work, ask the
					person who invited you to send a fresh one.
				</p>
			</div>
			<a
				href="/trips"
				class="mt-4 block text-center text-sm text-ink-muted hover:text-ink-soft active:text-ink-soft"
				>Back to your trips</a
			>
		{:else if data.status === 'expired'}
			<div
				role="alert"
				class="rounded-md border border-error/30 bg-error/10 p-4 text-sm text-error-deep"
			>
				<p class="font-semibold">Invite expired</p>
				<p class="mt-1">
					This invitation to <strong>{data.tripTitle}</strong> has expired. Ask the person who invited
					you to send a new one.
				</p>
			</div>
			<a
				href="/trips"
				class="mt-4 block text-center text-sm text-ink-muted hover:text-ink-soft active:text-ink-soft"
				>Back to your trips</a
			>
		{:else if data.status === 'mismatch'}
			<div
				role="alert"
				class="rounded-md border border-error/30 bg-error/10 p-4 text-sm text-error-deep"
			>
				<p class="font-semibold">Wrong account</p>
				<p class="mt-2">
					This invite was sent to <strong>{data.email}</strong>, but you're signed in as
					<strong>{data.authEmail}</strong>.
				</p>
				<p class="mt-2">
					Sign out and accept the invite as <strong>{data.email}</strong>, or ask for a new invite
					to your current address.
				</p>
			</div>
			<form
				method="POST"
				action="?/signOut"
				use:enhance={() => {
					loading = true;
					return async ({ update }) => {
						loading = false;
						await update();
					};
				}}
				class="mt-4"
			>
				<Button
					type="submit"
					disabled={loading}
					{loading}
					variant="primary"
					size="md"
					class="w-full"
				>
					{loading ? 'Signing out…' : 'Sign out and accept as ' + data.email}
				</Button>
			</form>
		{:else if data.status === 'match'}
			<div class="text-center">
				<p class="text-sm text-ink-soft">You've been invited to join</p>
				<p class="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
					{data.tripTitle}
				</p>
				<p class="mt-1 text-sm text-ink-muted">
					as a <strong>{roleLabel[data.role] ?? data.role}</strong>
				</p>
			</div>

			{#if placeholders.length > 0}
				<div class="mt-6 space-y-2">
					<p class="text-sm text-ink-soft">Were you already added to this trip?</p>

					{#each placeholders as ph (ph.member_id)}
						<button
							type="button"
							class="w-full rounded-lg border border-line p-3 text-left transition-colors
								{selectedPlaceholder === ph.member_id
								? 'border-moss bg-moss-tint'
								: 'bg-surface hover:bg-surface-2 active:bg-surface-2'}"
							onclick={() => {
								selectedPlaceholder = selectedPlaceholder === ph.member_id ? null : ph.member_id;
							}}
						>
							<span class="font-medium text-ink">{ph.display_name}</span>
							<span class="ml-1 text-sm text-ink-muted">
								{roleLabel[ph.role] ?? ph.role}
							</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if error}
				<div
					role="alert"
					class="mt-4 rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error-deep"
				>
					{error}
				</div>
			{/if}

			<form
				method="POST"
				action="?/accept"
				use:enhance={() => {
					loading = true;
					return async ({ update }) => {
						loading = false;
						await update();
					};
				}}
				class="mt-6"
			>
				{#if selectedPlaceholder}
					<input type="hidden" name="claim_placeholder" value={selectedPlaceholder} />
				{/if}
				<Button type="submit" disabled={loading} {loading} variant="moss" size="lg" class="w-full">
					{#if loading}
						Joining…
					{:else if selectedPlaceholder}
						Join as {placeholders.find((p) => p.member_id === selectedPlaceholder)?.display_name}
					{:else}
						Accept invite
					{/if}
				</Button>
			</form>

			{#if placeholders.length > 0 && !selectedPlaceholder}
				<p class="mt-2 text-center text-xs text-ink-muted">
					None of those are me — join as a new member
				</p>
			{/if}
		{:else if data.status === 'logged_out'}
			<div class="text-center">
				<p class="text-sm text-ink-soft">You've been invited to join</p>
				<p class="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
					{data.tripTitle}
				</p>
				<p class="mt-1 text-sm text-ink-muted">
					as a <strong>{roleLabel[data.role] ?? data.role}</strong>
				</p>
				<p class="mt-3 text-sm text-ink-muted">
					Verify your email <strong>{data.email}</strong> to continue.
				</p>
			</div>

			{#if error}
				<div
					role="alert"
					class="mt-4 rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error-deep"
				>
					{error}
				</div>
			{/if}

			{#if !otpId}
				<form
					method="POST"
					action="?/requestOTP"
					use:enhance={() => {
						loading = true;
						return async ({ result, update }) => {
							loading = false;
							if (result.type === 'success' && result.data?.otpId) {
								otpId = result.data.otpId as string;
							} else {
								await update();
							}
						};
					}}
					class="mt-4"
				>
					<input type="hidden" name="email" value={data.email} />
					<Button
						type="submit"
						disabled={loading}
						{loading}
						variant="moss"
						size="lg"
						class="w-full"
					>
						{loading ? 'Sending…' : 'Send 6-digit code'}
					</Button>
				</form>
			{:else}
				<form
					method="POST"
					action="?/verifyOTP"
					use:enhance={() => {
						loading = true;
						return async ({ result, update }) => {
							loading = false;
							if (result.type === 'success') {
								// Reload to pick up the new auth state; load() will return
								// status='match' and the page will show the accept button.
								await invalidateAll();
							} else {
								await update();
								// Release the latch so a corrected code auto-submits again.
								otp.release();
							}
						};
					}}
					class="mt-4"
				>
					<input type="hidden" name="otpId" value={otpId} />
					<label for="code" class="block text-sm font-medium text-ink-soft">Code</label>
					<input
						type="text"
						id="code"
						name="code"
						required
						autocomplete="one-time-code"
						inputmode="numeric"
						enterkeyhint="go"
						maxlength="6"
						use:otp.action={loading}
						class="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2 text-center font-mono text-2xl tracking-[0.5em] text-ink"
						placeholder="000000"
					/>
					<Button
						type="submit"
						disabled={loading}
						{loading}
						variant="moss"
						size="lg"
						class="mt-4 w-full"
					>
						{loading ? 'Verifying…' : 'Verify and join'}
					</Button>
					<button
						type="button"
						class="mt-2 w-full text-sm text-ink-muted hover:text-ink-soft active:text-ink-soft"
						onclick={() => {
							otpId = '';
							otp.release();
						}}
					>
						Resend code
					</button>
				</form>
			{/if}
		{/if}
	</div>
</div>
