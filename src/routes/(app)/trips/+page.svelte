<script lang="ts">
	import { formatCalendarDate } from '$lib/shell/format';
	import NavBar from '$lib/ui/NavBar.svelte';
	import Card from '$lib/ui/Card.svelte';
	import CoverImage from '$lib/shell/components/CoverImage.svelte';
	import Pill from '$lib/ui/Pill.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import FAB from '$lib/shell/components/FAB.svelte';
	import { clearOfflineCaches } from '$lib/documents/offline-cache';
	import { goto, invalidateAll } from '$app/navigation';
	import { enhance } from '$app/forms';

	let { data, form } = $props();

	// #397 — invitations waiting for this account. Accepting here needs no code
	// (you're signed in); each email link can open in a browser context without
	// the session and cost a fresh one.
	const ROLE_LABEL: Record<string, string> = {
		co_owner: 'a co-owner',
		traveler: 'a traveler',
		viewer: 'a viewer'
	};
	// The code whose Accept/Decline is in flight — locks every invite button.
	let busy = $state('');
	// Decline deletes the invite, so the first tap only arms it (JS); without
	// JS the form submits straight away.
	let confirmDecline = $state('');

	// Shared enhance for Accept/Decline: lock the buttons while in flight, and
	// on a failure (e.g. revoked or expired meanwhile) re-load the list so a dead
	// card doesn't linger — update() alone only invalidates on success.
	function invitationSubmit(code: string) {
		return () => {
			busy = code;
			return async ({
				result,
				update
			}: {
				result: { type: string };
				update: () => Promise<void>;
			}) => {
				await update();
				if (result.type === 'failure') await invalidateAll();
				busy = '';
				confirmDecline = '';
			};
		};
	}

	// #278 — paste-invite escape hatch for the signed-up-but-trip-less user who
	// has an invite. Accept either a full invite URL (…/join/<token>) OR a bare
	// token, extract the token, and navigate to the EXISTING /join/[token] flow
	// (no new join logic). Tokens are $security.randomString(40) → 40 alphanumerics.
	// Client-side parse+goto (not a form action): the destination is a GET route
	// with the token as a PATH segment, so there's nothing to POST — a form action
	// would only re-parse and 303 to this same GET. The house "progressive
	// enhancement, not client fetch" rule governs data mutations; this is pure
	// navigation to a computed URL, the idiomatic SvelteKit case for goto().
	let inviteInput = $state('');
	let inviteError = $state('');

	function extractToken(raw: string): string | null {
		const trimmed = raw.trim();
		if (!trimmed) return null;
		// Pull the /join/<token> segment out of a pasted URL, else treat the whole
		// string as a bare token. Strip any trailing slash / query / fragment.
		const urlMatch = trimmed.match(/\/join\/([^/?#\s]+)/i);
		const candidate = urlMatch ? urlMatch[1] : trimmed;
		return /^[A-Za-z0-9]{6,}$/.test(candidate) ? candidate : null;
	}

	function submitInvite(e: SubmitEvent) {
		e.preventDefault();
		// An email invite link (…/invite/<code>) goes to its own flow (#397).
		const emailInvite = inviteInput.trim().match(/\/invite\/([A-Za-z0-9]{16,64})/);
		if (emailInvite) {
			inviteError = '';
			goto(`/invite/${emailInvite[1]}`);
			return;
		}
		const token = extractToken(inviteInput);
		if (!token) {
			inviteError =
				"That doesn't look like an invite link. Paste the whole link, or just the code.";
			return;
		}
		inviteError = '';
		goto(`/join/${token}`);
	}

	function formatDateRange(start: string, end: string): string {
		const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
		const startStr = formatCalendarDate(start, opts);
		const endStr = formatCalendarDate(end, { ...opts, year: 'numeric' });
		return `${startStr} – ${endStr}`;
	}

	let isEmpty = $derived(
		data.active.length === 0 &&
			data.upcoming.length === 0 &&
			data.forming.length === 0 &&
			data.past.length === 0
	);
</script>

<NavBar title="Waypoint" homeLink={false}>
	{#snippet right()}
		<div class="flex items-center gap-3">
			<form method="POST" action="/logout" onsubmit={() => clearOfflineCaches()}>
				<button
					type="submit"
					class="text-[12px] font-medium text-ink-muted hover:text-ink-soft active:text-ink-soft"
				>
					Sign out
				</button>
			</form>
			<a
				href="/account"
				class="relative hover:opacity-80 active:opacity-80"
				aria-label="Profile"
				data-sveltekit-preload-data="hover"
			>
				<Avatar
					img={data.avatarUrl}
					initial={(data.profileName || '?').slice(0, 1)}
					alt={data.profileName}
					size={32}
				/>
				{#if data.invitations.length > 0}
					<!-- #397 — pending-invitations count. Visual only: the list itself is
					     on this page (its heading carries the count for screen readers),
					     and the avatar link goes to Profile. -->
					<span
						data-testid="invitations-badge"
						aria-hidden="true"
						class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay px-1 text-[10px] leading-none font-bold text-paper"
					>
						{data.invitations.length}
					</span>
				{/if}
			</a>
		</div>
	{/snippet}
</NavBar>

<main class="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-24 wide:max-w-2xl">
	{#if data.invitations.length > 0}
		<section class="mb-5" aria-labelledby="invitations-heading" data-testid="invitations">
			<h2
				id="invitations-heading"
				class="mb-2 text-[11px] font-bold tracking-[0.2em] text-moss uppercase"
			>
				Invitations · {data.invitations.length}
			</h2>
			<div class="space-y-2">
				{#each data.invitations as inv (inv.code)}
					<Card strong accent="var(--color-moss)">
						<div class="p-4" data-testid="invitation">
							<p class="text-sm font-semibold text-ink">{inv.trip_title}</p>
							<p class="mt-0.5 text-xs text-ink-muted">
								{inv.inviter_name} invited you as {ROLE_LABEL[inv.role] ?? 'a member'}
							</p>
							{#if form?.code === inv.code && form?.error}
								<p role="alert" class="mt-2 text-xs text-error-deep">{form.error}</p>
							{/if}
							<div class="mt-3 flex flex-wrap gap-2">
								{#if inv.needs_choice}
									<!-- The trip has unclaimed placeholders: accept on the invite
									     page, where you can say which one is you (no code — you're
									     signed in). -->
									<Button href="/invite/{inv.code}" variant="moss" size="sm">Accept…</Button>
								{:else}
									<form
										method="POST"
										action="?/acceptInvite"
										use:enhance={invitationSubmit(inv.code)}
									>
										<input type="hidden" name="code" value={inv.code} />
										<Button
											type="submit"
											variant="moss"
											size="sm"
											loading={busy === inv.code}
											disabled={!!busy}
										>
											Accept
										</Button>
									</form>
								{/if}
								<form
									method="POST"
									action="?/declineInvite"
									use:enhance={invitationSubmit(inv.code)}
								>
									<input type="hidden" name="code" value={inv.code} />
									<Button
										type="submit"
										variant="ghost"
										size="sm"
										disabled={!!busy}
										onclick={(e) => {
											if (confirmDecline !== inv.code) {
												e.preventDefault();
												confirmDecline = inv.code;
											}
										}}
									>
										{confirmDecline === inv.code ? 'Tap again to decline' : 'Decline'}
									</Button>
								</form>
							</div>
						</div>
					</Card>
				{/each}
			</div>
		</section>
	{/if}

	{#if data.pendingClaims > 0}
		<!-- #179c: pending placeholder claims skipped at login are otherwise
		     stranded until the next fresh login. This card re-enters the flow. -->
		<a href="/claim" class="mb-4 block" data-sveltekit-preload-data="hover">
			<Card strong accent="var(--color-moss)">
				<div class="flex items-center gap-3 p-4">
					<span
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-moss-tint text-moss"
						aria-hidden="true"
					>
						<svg
							width="18"
							height="18"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M20 6 9 17l-5-5" />
						</svg>
					</span>
					<div class="min-w-0 flex-1">
						<p class="text-sm font-semibold text-ink">
							{#if data.pendingClaims === 1}
								You've been added to {data.firstClaimTitle || 'a trip'}
							{:else}
								{data.pendingClaims} trips are waiting for you
							{/if}
						</p>
						<p class="text-xs text-ink-muted">Tap to review and join.</p>
					</div>
					<svg
						class="shrink-0 text-ink-muted"
						width="18"
						height="18"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="m9 18 6-6-6-6" />
					</svg>
				</div>
			</Card>
		</a>
	{/if}

	{#if isEmpty}
		<!-- #278 First-run for the signed-up-but-trip-less user (grill 2026-07-05, BINDING).
		     A warm orientation, not marketing: one plain sentence on what a trip IS, a
		     prominent "Plan your first trip" → the name-first forming create (#270), and a
		     quieter "Have an invite?" escape hatch that resolves a pasted link/token to the
		     existing /join flow. Evolves #277's on-ramp. NO feature tour, NO templates, NO
		     seeded data. Converges with the in-trip welcome card (#274) once you're in a trip. -->
		<div class="py-14 text-center" data-testid="trips-empty-onramp">
			<p class="font-display text-2xl text-ink italic">Where to?</p>
			<p class="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-ink-muted">
				A trip is a shared place to plan a journey with the people coming along — gather ideas,
				weigh dates, and decide together.
			</p>
			<div class="mt-6">
				<Button href="/trips/new" variant="moss" size="md">Plan your first trip</Button>
			</div>

			<!-- Quieter escape hatch: signed up directly but someone sent you an invite. -->
			<div class="mx-auto mt-10 max-w-xs border-t border-line/60 pt-6 text-left">
				<form onsubmit={submitInvite}>
					<label for="invite-link" class="block text-center text-sm font-medium text-ink-soft">
						Have an invite? Paste your link.
					</label>
					<div class="mt-2 flex items-center gap-2">
						<input
							type="text"
							id="invite-link"
							name="invite"
							bind:value={inviteInput}
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							placeholder="Paste link or code"
							class="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
						/>
						<Button type="submit" variant="ghost" size="sm">Go</Button>
					</div>
					{#if inviteError}
						<p role="alert" class="mt-2 text-xs text-error-deep">{inviteError}</p>
					{/if}
				</form>
			</div>

			<p class="mt-8">
				<a
					href="/trips/import"
					class="text-xs font-medium text-ink-muted hover:text-ink-soft active:text-ink-soft"
				>
					or import from JSON
				</a>
			</p>
		</div>
	{:else}
		<div class="space-y-6">
			{#if data.active.length > 0}
				<section class="space-y-2">
					<div class="flex items-baseline justify-between pt-1">
						<h2 class="text-[11px] font-bold tracking-[0.2em] text-moss uppercase">On trip</h2>
					</div>
					{#each data.active as { trip, countdown }, i (trip?.id ?? i)}
						<Card
							href="/trips/{trip?.slug}"
							strong
							accent="var(--color-clay)"
							class="overflow-hidden"
						>
							<CoverImage trip={trip!} height="h-32">
								<div class="flex items-end justify-between gap-2">
									<div class="min-w-0">
										<h3 class="font-display text-lg leading-tight font-semibold">{trip?.title}</h3>
										{#if trip?.location_summary}
											<p class="font-display text-sm italic opacity-90">{trip.location_summary}</p>
										{/if}
									</div>
									<Pill variant="trip" size="sm">Now</Pill>
								</div>
							</CoverImage>
							{#if trip?.start_date}
								<p
									class="flex justify-between gap-2 px-4 py-2 font-mono text-[12px] text-ink-muted"
								>
									<span>{formatDateRange(trip.start_date, trip.end_date)}</span>
									<span class="text-ink-soft">{countdown}</span>
								</p>
							{/if}
						</Card>
					{/each}
				</section>
			{/if}

			{#if data.upcoming.length > 0}
				<section class="space-y-2">
					<div class="flex items-baseline justify-between pt-1">
						<h2 class="text-[11px] font-bold tracking-[0.2em] text-moss uppercase">Upcoming</h2>
					</div>
					{#each data.upcoming as { trip, countdown }, i (trip?.id ?? i)}
						<Card href="/trips/{trip?.slug}" class="overflow-hidden">
							<CoverImage trip={trip!} height="h-32">
								<div class="flex items-end justify-between gap-2">
									<div class="min-w-0">
										<h3 class="font-display text-lg leading-tight font-semibold">{trip?.title}</h3>
										{#if trip?.location_summary}
											<p class="font-display text-sm italic opacity-90">{trip.location_summary}</p>
										{/if}
									</div>
								</div>
							</CoverImage>
							{#if trip?.start_date}
								<p
									class="flex justify-between gap-2 px-4 py-2 font-mono text-[12px] text-ink-muted"
								>
									<span>{formatDateRange(trip.start_date, trip.end_date)}</span>
									<span class="text-ink-soft">{countdown}</span>
								</p>
							{/if}
						</Card>
					{/each}
				</section>
			{/if}

			{#if data.forming.length > 0}
				<!-- #270 / ADR-0022 — dateless (forming) trips: still alive, sorted ahead
				     of past. Subtle "No dates yet" badge where a date range would sit. -->
				<section class="space-y-2">
					<div class="flex items-baseline justify-between pt-1">
						<h2 class="text-[11px] font-bold tracking-[0.2em] text-moss uppercase">Taking shape</h2>
					</div>
					{#each data.forming as { trip }, i (trip?.id ?? i)}
						<Card href="/trips/{trip?.slug}" class="overflow-hidden">
							<CoverImage trip={trip!} height="h-32">
								<div class="flex items-end justify-between gap-2">
									<div class="min-w-0">
										<h3 class="font-display text-lg leading-tight font-semibold">{trip?.title}</h3>
										{#if trip?.location_summary}
											<p class="font-display text-sm italic opacity-90">{trip.location_summary}</p>
										{/if}
									</div>
									<Pill size="sm">No dates yet</Pill>
								</div>
							</CoverImage>
						</Card>
					{/each}
				</section>
			{/if}

			{#if data.past.length > 0}
				<section class="space-y-2">
					<div class="flex items-baseline justify-between pt-1">
						<h2 class="text-[11px] font-bold tracking-[0.2em] text-ink-muted uppercase">Past</h2>
					</div>
					{#each data.past as { trip, countdown }, i (trip?.id ?? i)}
						<Card href="/trips/{trip?.slug}" class="overflow-hidden opacity-80">
							<CoverImage trip={trip!} height="h-24">
								<div class="flex items-end justify-between gap-2">
									<div class="min-w-0">
										<h3 class="text-base leading-tight font-medium">{trip?.title}</h3>
										{#if trip?.location_summary}
											<p class="font-display text-sm italic opacity-90">{trip.location_summary}</p>
										{/if}
									</div>
								</div>
							</CoverImage>
							{#if trip?.start_date}
								<p
									class="flex justify-between gap-2 px-4 py-2 font-mono text-[12px] text-ink-muted"
								>
									<span>{formatDateRange(trip.start_date, trip.end_date)}</span>
									<span class="text-ink-soft">{countdown}</span>
								</p>
							{/if}
						</Card>
					{/each}
				</section>
			{/if}
		</div>
	{/if}
</main>

{#if !isEmpty}
	<div class="fixed right-[var(--edge-right)] bottom-20 left-0 text-center">
		<a
			href="/trips/import"
			class="text-xs font-medium text-ink-muted hover:text-ink-soft active:text-ink-soft"
		>
			Import from JSON
		</a>
	</div>
	<FAB href="/trips/new" label="New trip" />
{/if}
