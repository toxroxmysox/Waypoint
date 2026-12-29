<script lang="ts">
	import { enhance } from '$app/forms';
	import { validateForm } from '$lib/shell/actions/validate-form';
	import { untrack } from 'svelte';
	import Button from '$lib/ui/Button.svelte';
	import { toast } from '$lib/shell/stores/toast';
	import { buildSplitFields } from '$lib/money/build-split-data';
	import { CURRENCIES, currencyDigits, currencyName } from '$lib/money/currencies';
	import { formatLocal } from '$lib/money/expense-amount';
	import { presetMembers, activePreset, type SplitPreset } from '$lib/money/split-presets';
	import type { Expense, ExpenseCategory, TripMember } from '$lib/types';
	import { memberDisplayName } from '$lib/itinerary/member-name';

	interface Props {
		members: TripMember[];
		membershipId: string;
		expense?: Expense | null;
		form: Record<string, unknown> | null;
		onclose: () => void;
		// #273 — trip date range. Constrains the date picker to the trip and anchors an
		// empty ADD to the trip start (not today) so it lands in-range. Empty string =
		// dateless trip → no constraint / no prefill (falls back to today).
		tripStartDate?: string;
		tripEndDate?: string;
		// #128 — when this expense's linked_item is set, the page resolves the item
		// and passes its detail href + title so we can render a "View item" link.
		linkedItemHref?: string;
		linkedItemTitle?: string;
		// #228 — discrete prefill values for an ADD (NOT edit). These seed the $state
		// initializers below WITHOUT touching `isEdit` (passing `expense` still = edit
		// mode), so the booked/paid-moment capture (#229) and any future caller can open
		// the add form pre-filled. Ignored when `expense` is set (edit wins). Payer
		// (`initialPaidBy`) defaults to the current member but stays editable (ADR-0014).
		initialAmount?: string;
		initialDescription?: string;
		initialDate?: string;
		initialPaidBy?: string;
		initialLinkedItem?: string;
		// #229 — the prefilled split (carries the SPLIT, not just the payer, per ADR-0014).
		// Shared big-ticket items default to a whole-group even split; both stay editable.
		initialSplitMode?: 'equal' | 'by_amount';
		initialSplitMembers?: string[];
		/** #603 — the trip's own currencies (from its phases' countries), for the chips. */
		localCurrencies?: string[];
		/** #603 — what a new expense opens on: the currency this member used last. */
		initialCurrency?: string;
		/** #370 — bound out to the hosting BottomSheet's discard guard. */
		dirty?: boolean;
	}

	let {
		members,
		membershipId,
		expense = null,
		form: formProp,
		onclose,
		linkedItemHref = '',
		linkedItemTitle = '',
		initialAmount = '',
		initialDescription = '',
		initialDate = '',
		initialPaidBy = '',
		initialLinkedItem = '',
		initialSplitMode,
		initialSplitMembers,
		tripStartDate = '',
		tripEndDate = '',
		localCurrencies = [],
		initialCurrency = 'USD',
		dirty = $bindable(false)
	}: Props = $props();

	// #273 — normalize to YYYY-MM-DD (strip any stored time portion).
	const tripStart = $derived(tripStartDate.split(/[T ]/)[0]);
	const tripEnd = $derived(tripEndDate.split(/[T ]/)[0]);

	let isEdit = $derived(expense !== null);
	let submitting = $state(false);
	let deleting = $state(false);

	const categories: { value: ExpenseCategory; label: string }[] = [
		{ value: 'food', label: 'Food' },
		{ value: 'transportation', label: 'Transport' },
		{ value: 'lodging', label: 'Lodging' },
		{ value: 'activity', label: 'Activity' },
		{ value: 'other', label: 'Other' }
	];

	function memberName(memberId: string): string {
		const m = members.find((mem) => mem.id === memberId);
		if (!m) return 'Unknown';
		if (m.id === membershipId) return 'You';
		return memberDisplayName(m);
	}

	// ADD-mode initializers fall back to the #228 prefill props (edit wins — when
	// `expense` is set the record's own values seed the fields; the prefill is ignored).
	// #603 — `amount` is in `currency`. For a local currency `dollars` holds the real
	// dollars, if known; an estimate only ever shows as its placeholder. A prefilled
	// amount comes from an item's dollar estimate, so it opens in dollars.
	let currency = $state(
		untrack(() =>
			expense ? expense.local_currency || 'USD' : initialAmount ? 'USD' : initialCurrency
		)
	);
	let amount = $state(
		untrack(() =>
			expense ? String(expense.local_amount || expense.amount_usd || '') : initialAmount
		)
	);
	let dollars = $state(
		untrack(() =>
			expense?.local_currency && !expense.dollars_estimated ? String(expense.amount_usd) : ''
		)
	);
	let showAllCurrencies = $state(false);
	let isLocal = $derived(currency !== 'USD');
	let currencyChips = $derived([...new Set(['USD', ...localCurrencies, currency])]);
	let description = $state(untrack(() => expense?.description ?? initialDescription));
	// #273 — empty ADD anchors to the trip start (in-range) rather than today. Edit
	// (expense.date) and explicit prefill (initialDate) still win; today is the last
	// resort for a dateless trip.
	let expenseDate = $state(
		untrack(
			() =>
				expense?.date?.split(/[T ]/)[0] ??
				(initialDate || tripStart || new Date().toISOString().split('T')[0])
		)
	);
	let category = $state<ExpenseCategory>(
		untrack(() => (expense?.category as ExpenseCategory) ?? 'other')
	);
	let paidBy = $state(untrack(() => expense?.paid_by ?? (initialPaidBy || membershipId)));
	let splitMode = $state<'equal' | 'by_amount'>(
		untrack(() => (expense?.split_mode as 'equal' | 'by_amount') ?? initialSplitMode ?? 'equal')
	);

	let splitMembers = $state<Set<string>>(
		untrack(() => {
			if (expense) {
				const sd = expense.split_data as { members?: string[] } | null;
				return new Set(sd?.members ?? members.map((m) => m.id));
			}
			// #229 prefill: an explicit initialSplitMembers (e.g. whole-group even split) seeds
			// the checklist; otherwise default to everyone (the form's existing ADD default).
			if (initialSplitMembers && initialSplitMembers.length > 0) {
				return new Set(initialSplitMembers);
			}
			return new Set(members.map((m) => m.id));
		})
	);

	let splitAmounts = $state<Record<string, string>>(
		untrack(() => {
			if (expense) {
				const sd = (expense.split_local ?? expense.split_data) as {
					amounts?: Record<string, number>;
				} | null;
				const raw = sd?.amounts ?? {};
				return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v)]));
			}
			return {};
		})
	);

	let showMoreOptions = $state(untrack(() => isEdit));
	let showSplitConfig = $state(untrack(() => isEdit));

	let splitFields = $derived(buildSplitFields(splitMode, splitMembers, splitAmounts, isLocal));

	// The local amount and dollars as they were before USD was tapped.
	let beforeUsd: { amount: string; dollars: string } | null = null;

	function chooseCurrency(code: string) {
		// A local number is never carried into dollars (#644): tapping USD shows the
		// dollars already given, or nothing. If that was a stray tap, returning
		// brings both amounts back rather than turning $41 into 41 pesos.
		if (code === 'USD' && isLocal) {
			beforeUsd = { amount, dollars };
			amount = dollars ?? '';
			dollars = '';
		} else if (code !== 'USD' && beforeUsd) {
			// An emptied number input binds null, so compare blanks as blanks.
			if (String(amount ?? '') === String(beforeUsd.dollars ?? ''))
				({ amount, dollars } = beforeUsd);
			beforeUsd = null;
		}
		currency = code;
		showAllCurrencies = false;
	}

	// Blank dollars on what was already an estimate change nothing, so they aren't
	// sent: real dollars may have been saved elsewhere since this form opened.
	let keepsEstimate = $derived(!!expense?.dollars_estimated && !dollars);

	// The current estimate, while it still belongs to what is on screen.
	let estimateHint = $derived(
		expense?.dollars_estimated &&
			expense.amount_usd > 0 &&
			currency === expense.local_currency &&
			parseFloat(String(amount)) === expense.local_amount &&
			expenseDate === expense.date.split(/[T ]/)[0]
			? `~${expense.amount_usd.toFixed(2)}`
			: ''
	);

	// #258 — quick-split presets. `members` is already active-only (page load filters
	// removed_at = ""), so "Whole group" = every member here, "Just me" = current member.
	// `selectedPreset` is DERIVED from the live split state (not a separate flag), so a
	// manual checkbox toggle de-highlights the chip automatically — the active preset
	// never lies (acceptance #2).
	let memberIds = $derived(members.map((m) => m.id));
	let selectedPreset = $derived(activePreset(splitMode, splitMembers, memberIds, membershipId));

	function applyPreset(preset: SplitPreset) {
		splitMode = 'equal';
		splitMembers = presetMembers(preset, memberIds, membershipId);
	}

	// #370 — surface "there is unsaved work here" so the hosting BottomSheet can
	// guard its dismissal paths. Compared against a snapshot taken at mount rather
	// than a per-field touched flag: a value typed and then typed back to what it
	// was is NOT a draft worth interrupting someone over. `showMoreOptions` /
	// `showSplitConfig` are deliberately excluded — expanding a section discards
	// nothing. Cleared while submitting/deleting so the success path, which closes
	// the sheet from the parent, never trips the guard.
	function snapshot() {
		return JSON.stringify({
			currency,
			amount,
			dollars,
			description,
			expenseDate,
			category,
			paidBy,
			splitMode,
			splitMembers: [...splitMembers].sort(),
			splitAmounts
		});
	}

	const initialSnapshot = untrack(snapshot);
	const changed = $derived(snapshot() !== initialSnapshot);

	$effect(() => {
		dirty = changed && !submitting && !deleting;
	});
</script>

<form
	method="POST"
	action={isEdit ? '?/updateExpense' : '?/addExpense'}
	use:validateForm
	use:enhance={() => {
		submitting = true;
		return async ({ update, result }) => {
			submitting = false;
			if (result.type === 'success') {
				onclose();
				toast.show(isEdit ? 'Expense updated' : 'Expense added');
			}
			await update();
		};
	}}
>
	{#if isEdit && expense}
		<input type="hidden" name="expense_id" value={expense.id} />
	{/if}

	<!-- #128 — back-link to the linked item's detail when one is set. -->
	{#if isEdit && linkedItemHref}
		<a
			href={linkedItemHref}
			class="mb-4 flex items-center justify-between rounded-md border border-line bg-surface-2 px-3 py-2"
		>
			<span class="min-w-0">
				<span class="block text-xs text-ink-muted">Linked item</span>
				<span class="block truncate text-sm font-medium text-ink"
					>{linkedItemTitle || 'View item'}</span
				>
			</span>
			<span class="flex flex-shrink-0 items-center gap-1 text-xs font-medium text-moss">
				View item
				<svg
					width="14"
					height="14"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path d="m9 18 6-6-6-6" />
				</svg>
			</span>
		</a>
	{/if}

	<!-- #603 — the currency paid. Nobody is ever asked for a rate. -->
	<div role="group" aria-label="Currency" class="mb-3 flex flex-wrap gap-1.5">
		{#each currencyChips as code (code)}
			<button
				type="button"
				aria-pressed={currency === code}
				class="rounded-full px-3 py-1 text-xs font-medium transition-colors {currency === code
					? 'bg-ink text-paper'
					: 'bg-surface-2 text-ink-soft hover:bg-line active:bg-line'}"
				onclick={() => chooseCurrency(code)}>{code}</button
			>
		{/each}
		<button
			type="button"
			aria-expanded={showAllCurrencies}
			class="rounded-full px-3 py-1 text-xs font-medium text-moss"
			onclick={() => (showAllCurrencies = !showAllCurrencies)}>More</button
		>
	</div>
	{#if showAllCurrencies}
		<select
			aria-label="All currencies"
			value={currency}
			onchange={(e) => chooseCurrency(e.currentTarget.value)}
			class="mb-3 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
		>
			{#each ['USD', ...CURRENCIES] as code (code)}
				<option value={code}>{code} · {currencyName(code)}</option>
			{/each}
		</select>
	{/if}

	<div class="mb-4">
		<label for="expense-amount" class="mb-1 block text-xs font-medium text-ink-muted"
			>Amount ({currency})</label
		>
		<input
			id="expense-amount"
			name={isLocal ? 'local_amount' : 'amount_usd'}
			type="number"
			inputmode="decimal"
			step={currencyDigits(currency) > 2 ? '0.001' : '0.01'}
			min={currencyDigits(currency) > 2 ? '0.001' : '0.01'}
			bind:value={amount}
			placeholder={currencyDigits(currency) === 0 ? '0' : '0.00'}
			required
			class="w-full rounded-md border border-line bg-surface px-3 py-2.5 font-mono text-2xl font-semibold text-ink placeholder:text-ink-muted/40 focus:border-moss focus:outline-none"
		/>
	</div>

	{#if isLocal}
		<div class="mb-4">
			<label for="expense-dollars" class="mb-1 block text-xs font-medium text-ink-muted"
				>Dollars, if you know them</label
			>
			<input
				id="expense-dollars"
				name={keepsEstimate ? undefined : 'amount_usd'}
				type="number"
				inputmode="decimal"
				step="0.01"
				min="0.01"
				bind:value={dollars}
				placeholder={estimateHint}
				aria-describedby="expense-dollars-hint"
				class="w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-muted focus:border-moss focus:outline-none"
			/>
			<p id="expense-dollars-hint" class="mt-1 text-xs text-ink-muted">
				Leave blank and we'll estimate it.
			</p>
		</div>
	{/if}

	<div class="mb-4">
		<label for="expense-desc" class="mb-1 block text-xs font-medium text-ink-muted"
			>Description</label
		>
		<input
			id="expense-desc"
			name="description"
			type="text"
			bind:value={description}
			placeholder="What was this for?"
			required
			class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/40 focus:border-moss focus:outline-none"
		/>
	</div>

	{#if !isEdit}
		<div class="mb-3 flex items-center justify-between rounded-md bg-surface-2 px-3 py-2">
			<span class="text-sm text-ink-soft">
				Paid by <strong class="text-ink">{memberName(paidBy)}</strong>
			</span>
			<button
				type="button"
				class="text-xs font-medium text-moss"
				onclick={() => (showMoreOptions = true)}>Change</button
			>
		</div>

		<div class="mb-4 flex items-center justify-between rounded-md bg-surface-2 px-3 py-2">
			<span class="text-sm text-ink-soft">
				Split <strong class="text-ink">{splitMode === 'equal' ? 'equally' : 'by amount'}</strong>
				among
				<strong class="text-ink"
					>{splitMode === 'equal'
						? splitMembers.size
						: Object.keys(splitAmounts).filter((k) => parseFloat(splitAmounts[k]) > 0)
								.length}</strong
				>
			</span>
			<button
				type="button"
				class="text-xs font-medium text-moss"
				onclick={() => (showSplitConfig = !showSplitConfig)}>Change</button
			>
		</div>
	{/if}

	{#if isEdit}
		<fieldset class="mb-4">
			<legend class="mb-1.5 text-xs font-medium text-ink-muted">Category</legend>
			<div class="flex flex-wrap gap-1.5">
				{#each categories as cat (cat.value)}
					<button
						type="button"
						class="rounded-full px-3 py-1 text-xs font-medium transition-colors {category ===
						cat.value
							? 'bg-ink text-paper'
							: 'bg-surface-2 text-ink-soft hover:bg-line active:bg-line'}"
						onclick={() => (category = cat.value)}>{cat.label}</button
					>
				{/each}
			</div>
		</fieldset>

		<div class="mb-4">
			<label for="expense-date" class="mb-1 block text-xs font-medium text-ink-muted">Date</label>
			<input
				id="expense-date"
				type="date"
				bind:value={expenseDate}
				min={tripStart || undefined}
				max={tripEnd || undefined}
				class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
			/>
		</div>

		<div class="mb-4">
			<label for="expense-paid-by" class="mb-1 block text-xs font-medium text-ink-muted"
				>Paid by</label
			>
			<select
				id="expense-paid-by"
				bind:value={paidBy}
				class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
			>
				{#each members as member (member.id)}
					<option value={member.id}>{memberName(member.id)}</option>
				{/each}
			</select>
		</div>
	{/if}

	{#if showSplitConfig}
		<div class="mb-4 space-y-3 rounded-md border border-line p-3">
			<!-- #258 — one-tap quick-split presets. Active chip is derived from the live
			     split state, so toggling a member off de-highlights it automatically. -->
			<div>
				<span class="mb-1.5 block text-xs font-medium text-ink-muted">Quick split</span>
				<div class="flex gap-2">
					<button
						type="button"
						aria-pressed={selectedPreset === 'whole_group'}
						class="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {selectedPreset ===
						'whole_group'
							? 'bg-ink text-paper'
							: 'bg-surface-2 text-ink-soft hover:bg-line active:bg-line'}"
						onclick={() => applyPreset('whole_group')}>Whole group</button
					>
					<button
						type="button"
						aria-pressed={selectedPreset === 'just_me'}
						class="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {selectedPreset ===
						'just_me'
							? 'bg-ink text-paper'
							: 'bg-surface-2 text-ink-soft hover:bg-line active:bg-line'}"
						onclick={() => applyPreset('just_me')}>Just me</button
					>
				</div>
			</div>

			<div class="flex gap-2">
				<button
					type="button"
					class="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {splitMode ===
					'equal'
						? 'bg-ink text-paper'
						: 'bg-surface-2 text-ink-soft'}"
					onclick={() => (splitMode = 'equal')}>Equal</button
				>
				<button
					type="button"
					class="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {splitMode ===
					'by_amount'
						? 'bg-ink text-paper'
						: 'bg-surface-2 text-ink-soft'}"
					onclick={() => (splitMode = 'by_amount')}>By Amount</button
				>
			</div>

			{#if splitMode === 'equal'}
				<div class="space-y-1.5">
					{#each members as member (member.id)}
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								checked={splitMembers.has(member.id)}
								onchange={() => {
									const next = new Set(splitMembers);
									if (next.has(member.id)) next.delete(member.id);
									else next.add(member.id);
									splitMembers = next;
								}}
								class="h-4 w-4 rounded border-line text-moss accent-moss"
							/>
							<span class="text-sm text-ink">{memberName(member.id)}</span>
						</label>
					{/each}
				</div>
			{:else}
				<div class="space-y-2">
					{#each members as member (member.id)}
						<div class="flex items-center gap-2">
							<span class="min-w-[80px] truncate text-sm text-ink">{memberName(member.id)}</span>
							<input
								type="number"
								inputmode="decimal"
								step={currencyDigits(currency) > 2 ? '0.001' : '0.01'}
								min="0"
								aria-label="Share for {memberName(member.id)}"
								placeholder="0.00"
								value={splitAmounts[member.id] ?? ''}
								oninput={(e) => {
									splitAmounts = {
										...splitAmounts,
										[member.id]: (e.target as HTMLInputElement).value
									};
								}}
								class="flex-1 rounded-md border border-line bg-surface px-2 py-1.5 font-mono text-sm text-ink placeholder:text-ink-muted/40 focus:border-moss focus:outline-none"
							/>
						</div>
					{/each}
					{#if true}
						{@const allocated = Object.values(splitAmounts).reduce(
							(s, v) => s + (parseFloat(v) || 0),
							0
						)}
						{@const remaining = Math.round(((parseFloat(amount) || 0) - allocated) * 1000) / 1000}
						<p class="text-xs text-ink-muted">
							Remaining: <span
								class="font-mono {remaining < -0.01
									? 'text-error'
									: remaining > 0.01
										? 'text-gold'
										: 'text-moss'}"
								>{isLocal ? formatLocal(remaining, currency) : `$${remaining.toFixed(2)}`}</span
							>
						</p>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if !isEdit && showMoreOptions}
		<div class="mb-4 space-y-3 rounded-md border border-line p-3">
			<fieldset>
				<legend class="mb-1.5 text-xs font-medium text-ink-muted">Category</legend>
				<div class="flex flex-wrap gap-1.5">
					{#each categories as cat (cat.value)}
						<button
							type="button"
							class="rounded-full px-3 py-1 text-xs font-medium transition-colors {category ===
							cat.value
								? 'bg-ink text-paper'
								: 'bg-surface-2 text-ink-soft hover:bg-line active:bg-line'}"
							onclick={() => (category = cat.value)}>{cat.label}</button
						>
					{/each}
				</div>
			</fieldset>

			<div>
				<label for="expense-date" class="mb-1 block text-xs font-medium text-ink-muted">Date</label>
				<input
					id="expense-date"
					type="date"
					bind:value={expenseDate}
					min={tripStart || undefined}
					max={tripEnd || undefined}
					class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
				/>
			</div>

			<div>
				<label for="expense-paid-by" class="mb-1 block text-xs font-medium text-ink-muted"
					>Paid by</label
				>
				<select
					id="expense-paid-by"
					bind:value={paidBy}
					class="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
				>
					{#each members as member (member.id)}
						<option value={member.id}>{memberName(member.id)}</option>
					{/each}
				</select>
			</div>
		</div>
	{:else if !isEdit}
		<button
			type="button"
			class="mb-4 text-xs font-medium text-moss"
			onclick={() => (showMoreOptions = true)}>More options (category, date, paid by)</button
		>
	{/if}

	<input type="hidden" name="date" value={expenseDate} />
	<input type="hidden" name="category" value={category} />
	<input type="hidden" name="paid_by" value={paidBy} />
	<input type="hidden" name="split_mode" value={splitMode} />
	<input type="hidden" name="split_data" value={splitFields.split_data} />
	<input type="hidden" name="local_currency" value={isLocal ? currency : ''} />
	{#if splitFields.split_local}
		<input type="hidden" name="split_local" value={splitFields.split_local} />
	{/if}
	<!-- #228 — round-trip the linked item on ADD so the captured expense links back to it
	     (?/addExpense reads `linked_item`). Empty on a normal blank add; edits keep their
	     existing linkage via the record, so we only emit it for an unlinked ADD. -->
	{#if !isEdit && initialLinkedItem}
		<input type="hidden" name="linked_item" value={initialLinkedItem} />
	{/if}

	{#if !isEdit && formProp?.addExpense && 'error' in (formProp.addExpense as Record<string, unknown>)}
		<p role="alert" class="mb-3 text-sm text-error">
			{(formProp.addExpense as Record<string, string>).error}
		</p>
	{/if}
	{#if isEdit && formProp?.updateExpense && 'error' in (formProp.updateExpense as Record<string, unknown>)}
		<p role="alert" class="mb-3 text-sm text-error">
			{(formProp.updateExpense as Record<string, string>).error}
		</p>
	{/if}

	<Button
		type="submit"
		variant="primary"
		size="lg"
		class="w-full"
		disabled={submitting}
		loading={submitting}
	>
		{submitting ? (isEdit ? 'Saving...' : 'Adding...') : isEdit ? 'Save Changes' : 'Add Expense'}
	</Button>
</form>

{#if isEdit && expense}
	<form
		method="POST"
		action="?/deleteExpense"
		class="mt-3"
		use:enhance={() => {
			deleting = true;
			return async ({ update, result }) => {
				deleting = false;
				if (result.type === 'success') {
					onclose();
					toast.show('Expense deleted');
				}
				await update();
			};
		}}
	>
		<input type="hidden" name="expense_id" value={expense.id} />

		{#if formProp?.deleteExpense && 'error' in (formProp.deleteExpense as Record<string, unknown>)}
			<p role="alert" class="mb-2 text-sm text-error">
				{(formProp.deleteExpense as Record<string, string>).error}
			</p>
		{/if}

		<Button
			type="submit"
			variant="ghost"
			size="md"
			class="w-full text-error"
			disabled={deleting}
			loading={deleting}
		>
			{deleting ? 'Deleting...' : 'Delete Expense'}
		</Button>
	</form>
{/if}
