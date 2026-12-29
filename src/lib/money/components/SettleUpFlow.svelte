<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '$lib/ui/Button.svelte';
	import { toast } from '$lib/shell/stores/toast';
	import type { DebtEdge } from '$lib/money/debt-simplify';
	import type { TripMember } from '$lib/types';
	import { memberDisplayName } from '$lib/itinerary/member-name';

	interface Props {
		debts: DebtEdge[];
		members: TripMember[];
		membershipId: string;
		form: Record<string, unknown> | null;
		// #230 — when settle-up is unit-collapsed (ADR-0015), the debt from/to are
		// REPRESENTATIVE members of each unit; this maps a member id to their unit's label
		// ("You & Abby") for display, while the recorded settlement still uses the member.
		// Omitted → plain per-person names (unchanged behaviour).
		labelFor?: (memberId: string) => string;
		/** #603 — says that some amounts are estimates; '' when all are real. */
		note?: string;
		/** #370 — bound out to the hosting BottomSheet's discard guard. */
		dirty?: boolean;
	}

	let {
		debts,
		members,
		membershipId,
		form: formProp,
		labelFor,
		note = '',
		dirty = $bindable(false)
	}: Props = $props();

	// Display name for a settle-up party: the unit label when unit-collapsed, else the
	// member name. "You" still wins when the party is the current member's own node.
	function partyLabel(memberId: string): string {
		if (labelFor) return labelFor(memberId);
		return memberName(memberId);
	}

	type SettleStep = 'list' | 'record' | 'confirmed';
	let step = $state<SettleStep>('list');
	let selectedDebt = $state<DebtEdge | null>(null);
	let settleAmount = $state('');
	let settleNote = $state('');
	let submitting = $state(false);

	// #370 — the amount is PREFILLED from the debt, so simply being on the record
	// step is not a draft. Only a changed amount or a typed note is work worth
	// guarding; anything less would nag on every dismissal.
	let prefilledAmount = $state('');

	const dirtyDraft = $derived(
		step === 'record' &&
			!submitting &&
			(settleAmount !== prefilledAmount || settleNote.trim() !== '')
	);

	$effect(() => {
		dirty = dirtyDraft;
	});

	function startRecordPayment(debt: DebtEdge) {
		selectedDebt = debt;
		settleAmount = debt.amount.toFixed(2);
		prefilledAmount = settleAmount;
		settleNote = '';
		step = 'record';
	}

	function memberName(memberId: string): string {
		const m = members.find((mem) => mem.id === memberId);
		if (!m) return 'Unknown';
		if (m.id === membershipId) return 'You';
		return memberDisplayName(m);
	}

	function fmt(n: number): string {
		return n.toFixed(2);
	}
</script>

{#if step === 'list'}
	{#if debts.length === 0}
		<div class="flex flex-col items-center py-8 text-center">
			<svg
				width="32"
				height="32"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="mb-2 text-moss"
			>
				<path d="M20 6 9 17l-5-5" />
			</svg>
			<p class="font-display text-base font-semibold text-moss">All squared up!</p>
			<p class="mt-1 text-sm text-ink-muted">No payments needed.</p>
		</div>
	{:else}
		<p class="mb-4 text-sm text-ink-muted">
			{debts.length}
			{debts.length === 1 ? 'payment' : 'payments'} needed to settle all debts
		</p>
		{#if note}
			<p class="-mt-3 mb-4 text-xs text-ink-muted">{note}</p>
		{/if}
		<div class="space-y-2">
			{#each debts as debt, i (i)}
				{@const iOwe = debt.from === membershipId}
				{@const owedToMe = debt.to === membershipId}
				<div class="flex items-center justify-between rounded-lg border border-line p-3">
					<div>
						<p class="text-sm font-medium text-ink">
							{#if iOwe}
								You owe {partyLabel(debt.to)}
							{:else if owedToMe}
								{partyLabel(debt.from)} owes you
							{:else}
								{partyLabel(debt.from)} owes {partyLabel(debt.to)}
							{/if}
						</p>
						<p
							class="font-mono text-lg font-semibold {iOwe
								? 'text-accent'
								: owedToMe
									? 'text-moss'
									: 'text-ink'}"
						>
							${fmt(debt.amount)}
						</p>
					</div>
					<Button
						variant={iOwe ? 'primary' : 'ghost'}
						size="sm"
						onclick={() => startRecordPayment(debt)}>Record Payment</Button
					>
				</div>
			{/each}
		</div>
	{/if}
{:else if step === 'record' && selectedDebt}
	<form
		method="POST"
		action="?/recordSettlement"
		use:enhance={() => {
			submitting = true;
			return async ({ update, result }) => {
				submitting = false;
				if (result.type === 'success') {
					step = 'confirmed';
					toast.show('Settlement recorded');
				}
				await update();
			};
		}}
	>
		<div class="mb-4 flex items-center justify-center gap-3">
			<div class="text-center">
				<div
					class="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-ink"
				>
					{memberName(selectedDebt.from).charAt(0)}
				</div>
				<p class="mt-1 text-xs text-ink-muted">{partyLabel(selectedDebt.from)}</p>
			</div>
			<svg
				width="20"
				height="20"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="text-ink-muted"
			>
				<path d="M5 12h14M12 5l7 7-7 7" />
			</svg>
			<div class="text-center">
				<div
					class="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-ink"
				>
					{memberName(selectedDebt.to).charAt(0)}
				</div>
				<p class="mt-1 text-xs text-ink-muted">{partyLabel(selectedDebt.to)}</p>
			</div>
		</div>

		<div class="mb-4">
			<label for="settle-amount" class="mb-1 block text-xs font-medium text-ink-muted">Amount</label
			>
			<input
				id="settle-amount"
				name="amount_usd"
				type="number"
				inputmode="decimal"
				step="0.01"
				min="0.01"
				bind:value={settleAmount}
				class="w-full rounded-md border border-line bg-surface px-3 py-2.5 font-mono text-xl font-semibold text-ink focus:border-moss focus:outline-none"
			/>
		</div>

		<div class="mb-4">
			<label for="settle-note" class="mb-1 block text-xs font-medium text-ink-muted"
				>Note (optional)</label
			>
			<input
				id="settle-note"
				name="note"
				type="text"
				bind:value={settleNote}
				placeholder="Venmo, cash, etc."
				class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/40 focus:border-moss focus:outline-none"
			/>
		</div>

		<input type="hidden" name="from_member" value={selectedDebt.from} />
		<input type="hidden" name="to_member" value={selectedDebt.to} />

		{#if formProp?.recordSettlement && 'error' in (formProp.recordSettlement as Record<string, unknown>)}
			<p role="alert" class="mb-3 text-sm text-error">
				{(formProp.recordSettlement as Record<string, string>).error}
			</p>
		{/if}

		<div class="flex gap-2">
			<Button variant="ghost" size="md" class="flex-1" onclick={() => (step = 'list')}>Back</Button>
			<Button
				type="submit"
				variant="primary"
				size="md"
				class="flex-1"
				disabled={submitting}
				loading={submitting}
			>
				{submitting ? 'Recording...' : 'Confirm Payment'}
			</Button>
		</div>
	</form>
{:else if step === 'confirmed' && selectedDebt}
	<div class="flex flex-col items-center py-6 text-center">
		<div class="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-moss-tint">
			<svg
				width="24"
				height="24"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.5"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="text-moss"
			>
				<path d="M20 6 9 17l-5-5" />
			</svg>
		</div>
		<p class="font-display text-base font-semibold text-ink">Payment Recorded</p>
		<p class="mt-1 text-sm text-ink-muted">
			{partyLabel(selectedDebt.from)} paid {partyLabel(selectedDebt.to)} ${settleAmount}
		</p>
	</div>
{/if}
