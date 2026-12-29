<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';
	import NavBar from '$lib/ui/NavBar.svelte';
	import SubTabs from '$lib/ui/SubTabs.svelte';
	import NotificationBell from '$lib/group-input/components/NotificationBell.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Card from '$lib/ui/Card.svelte';
	import FAB from '$lib/shell/components/FAB.svelte';
	import BottomSheet from '$lib/ui/BottomSheet.svelte';
	import TypeIcon from '$lib/ui/TypeIcon.svelte';
	import type { DebtEdge } from '$lib/money/debt-simplify';
	import { expensesForItem } from '$lib/money/linked-expenses';
	import { unitDebts, type UnitDebtEdge } from '$lib/money/money-units';
	import { lastCurrency } from '$lib/money/currencies';
	import { estimateNote, expenseAmount, hasNoEstimate } from '$lib/money/expense-amount';
	import { moneyTabs } from '$lib/money/money-tabs';
	import type { Notification, Expense, ExpenseCategory, ItemType } from '$lib/types';

	import BudgetSummary from '$lib/money/components/BudgetSummary.svelte';
	import SettleUpFlow from '$lib/money/components/SettleUpFlow.svelte';
	import ExpenseForm from '$lib/money/components/ExpenseForm.svelte';

	let { data, form } = $props();

	let notifications = $state<Notification[]>(untrack(() => data.notifications ?? []));
	let unreadCount = $state(untrack(() => data.unreadCount ?? 0));
	// #297: re-seed from server data so persisted read_at survives navigation.
	$effect(() => {
		notifications = data.notifications ?? [];
		unreadCount = data.unreadCount ?? 0;
	});

	// #230 / ADR-0015 — settle-up collapses to unit-nodes. With no units declared this is
	// EXACTLY per-person (every node is a unit of one). Edges carry representative members
	// (recordable as a member-level settlement) + unit keys (for labels). Prefer MY member
	// id as my unit's representative so "You owe / owes you" framing stays correct.
	let myUnitId = $derived(
		data.moneyUnits.find((u) => u.members.includes(data.membership.id))?.id ?? data.membership.id
	);
	let rawUnitDebts = $derived(
		unitDebts(
			data.expenses,
			data.settlements,
			data.moneyUnits.map((u) => ({ id: u.id, members: u.members, budget_usd: u.budget_usd })),
			data.members.map((m) => m.id)
		)
	);
	// #603 — the quiet line under balances that rest on estimates.
	let note = $derived(estimateNote(data.expenses));
	// Swap in my own member id as the representative for whichever side is my unit.
	let myDebtEdges = $derived(
		rawUnitDebts.map((e: UnitDebtEdge) => ({
			from: e.fromUnit === myUnitId ? data.membership.id : e.fromMember,
			to: e.toUnit === myUnitId ? data.membership.id : e.toMember,
			amount: e.amount,
			fromUnit: e.fromUnit,
			toUnit: e.toUnit
		}))
	);
	// DebtEdge[] for SettleUpFlow (member-keyed, recordable).
	let debts = $derived<DebtEdge[]>(
		myDebtEdges.map((e) => ({ from: e.from, to: e.to, amount: e.amount }))
	);
	let myDebts = $derived(
		myDebtEdges.filter((e) => e.fromUnit === myUnitId || e.toUnit === myUnitId)
	);

	// Map a representative member id (a debt party) → its unit label, for unit-collapsed
	// display. A member in no declared unit → just their own name.
	function unitLabelFor(memberId: string): string {
		if (memberId === data.membership.id) return 'You';
		const unit = data.moneyUnits.find((u) => u.members.includes(memberId));
		if (!unit) return memberName(memberId);
		return unit.members.map(memberName).join(' & ');
	}
	let hasUnits = $derived(data.moneyUnits.length > 0);
	let hasBudget = $derived(
		data.budget !== null && (data.budget?.categories.reduce((s, c) => s + c.total, 0) ?? 0) > 0
	);

	let showSettleUp = $state(false);
	let showAddExpense = $state(false);
	let showExpenseDetail = $state(false);

	// #370 — bound out of each form so its sheet can guard the discard paths.
	let addDirty = $state(false);
	let editDirty = $state(false);
	let settleDirty = $state(false);
	let selectedExpense = $state<Expense | null>(null);

	// #228 — prefill values captured from the ?action=add value params (amount /
	// description / date / linked_item). Read once in the effect below and fed to the ADD
	// ExpenseForm so a caller (e.g. #229's paid-moment capture) can open it pre-filled.
	const NO_PREFILL = { amount: '', description: '', date: '', linkedItem: '' };
	let prefill = $state<{
		amount: string;
		description: string;
		date: string;
		linkedItem: string;
	}>({ ...NO_PREFILL });

	// #128 — when deep-linked from an item (?item=<id>), show only that item's
	// expenses. Multiplicity-safe: a filtered list, never an assumed single record.
	let filterItemId = $derived(data.filterItemId ?? '');
	let visibleExpenses = $derived(
		filterItemId ? expensesForItem(data.expenses, filterItemId) : data.expenses
	);
	// The item behind the currently-open expense, for the detail "View item" link.
	let selectedLinkedItem = $derived(
		selectedExpense?.linked_item
			? (data.items.find((i) => i.id === selectedExpense!.linked_item) ?? null)
			: null
	);

	const expenseCategoryIcon: Record<ExpenseCategory, ItemType> = {
		lodging: 'lodging',
		transportation: 'transportation',
		food: 'meal',
		activity: 'activity',
		other: 'note'
	};

	function memberName(memberId: string): string {
		const m = data.members.find((mem) => mem.id === memberId);
		if (!m) return 'Unknown';
		if (m.id === data.membership.id) return 'You';
		return m.display_name || m.placeholder_name || '(member)';
	}

	function formatAmount(n: number): string {
		return n.toFixed(2);
	}

	function formatDate(dateStr: string): string {
		if (!dateStr) return '';
		const day = dateStr.split(/[T ]/)[0];
		const d = new Date(day + 'T00:00:00');
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}

	function openExpenseDetail(expense: Expense) {
		selectedExpense = expense;
		showExpenseDetail = true;
	}

	// The Trip Mode central Add navigates here with ?action=add — open the sheet.
	// #228 — also read the optional value params (amount/description/date/
	// linked_item) into `prefill` so the ADD form can open pre-filled (the
	// booked/paid-moment capture passes them, ADR-0014).
	//
	// #387 — this MUST be `afterNavigate`, not an `$effect`. It used to be an
	// effect reading `page.url`, followed by a shallow `replaceState` to strip the
	// params. But shallow `replaceState` never updates `page.url` — it rewrites the
	// address bar and `page.state` only — so as far as the app could see, the
	// `?action=add` was never gone. The effect re-fired on the next re-render,
	// which is the post-save `update()`: save an expense and the sheet came straight
	// back, prefilled, and #370's dirty guard then wanted two taps to dismiss it.
	// `afterNavigate` fires once per NAVIGATION, and a form save is not one.
	afterNavigate(() => {
		if (page.url.searchParams.get('action') !== 'add') return;
		const sp = page.url.searchParams;
		prefill = {
			amount: sp.get('amount') ?? '',
			description: sp.get('description') ?? '',
			date: sp.get('date') ?? '',
			linkedItem: sp.get('linked_item') ?? ''
		};
		showAddExpense = true;
		// Cosmetic only now: tidies the address bar so a manual refresh or a
		// copied URL doesn't carry the intent. It is NOT what stops the reopen.
		const url = new URL(page.url);
		for (const key of ['action', 'amount', 'description', 'date', 'linked_item']) {
			url.searchParams.delete(key);
		}
		replaceState(url, page.state);
	});
</script>

<!-- #603 — dollars first, the amount as paid beneath. -->
{#snippet paidAmount(expense: Expense)}
	{@const { main, local } = expenseAmount(expense)}
	<div class="flex-shrink-0 text-right">
		<p
			class={hasNoEstimate(expense)
				? 'text-xs text-ink-muted'
				: 'font-mono text-sm font-semibold text-ink'}
		>
			{main}
		</p>
		{#if local}
			<p class="text-xs text-ink-muted">{local}</p>
		{/if}
	</div>
{/snippet}

<NavBar
	title={data.trip.title}
	subtitle={data.trip.location_summary || undefined}
	subtitleStyle="tagline"
	back
	backHref="/trips/{data.trip.slug}"
>
	{#snippet right()}
		<NotificationBell bind:notifications bind:unreadCount />
	{/snippet}
</NavBar>
<SubTabs tabs={moneyTabs(data.trip.slug)} />

<main class="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-24 wide:max-w-2xl">
	{#if data.expenses.length === 0}
		<div class="flex flex-col items-center justify-center py-16 text-center">
			<div class="mb-2 text-3xl text-ink-muted">$</div>
			<p class="font-display text-base text-ink-soft italic">No expenses yet.</p>
			<p class="mt-1 text-sm text-ink-muted">Tap + to log your first expense.</p>
		</div>
	{:else if filterItemId}
		<!-- #128 — filtered to one item's expenses. Banner + escape back to all. -->
		<div class="mb-4 flex items-center justify-between gap-3 rounded-lg bg-moss-tint px-4 py-3">
			<div class="min-w-0">
				<p class="text-xs text-moss">Expenses for</p>
				<p class="truncate text-sm font-semibold text-ink">{data.filterItemTitle || 'this item'}</p>
			</div>
			<a
				href="/trips/{data.trip.slug}/expenses"
				class="flex-shrink-0 text-xs font-medium text-moss"
			>
				Show all
			</a>
		</div>

		{#if visibleExpenses.length === 0}
			<div class="flex flex-col items-center justify-center py-16 text-center">
				<p class="font-display text-base text-ink-soft italic">No expenses linked to this item.</p>
			</div>
		{:else}
			<div class="space-y-2">
				{#each visibleExpenses as expense (expense.id)}
					{@const payerName = memberName(expense.paid_by)}
					<Card>
						<button
							type="button"
							class="flex w-full items-center gap-3 p-3 text-left"
							onclick={() => openExpenseDetail(expense)}
						>
							<TypeIcon
								type={expenseCategoryIcon[expense.category as ExpenseCategory] ?? 'note'}
								size={36}
								variant="square"
							/>
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-medium text-ink">{expense.description}</p>
								<p class="text-xs text-ink-muted">
									{payerName} paid &middot; {formatDate(expense.date)}
								</p>
							</div>
							{@render paidAmount(expense)}
						</button>
					</Card>
				{/each}
			</div>
		{/if}
	{:else}
		{#if hasBudget && data.budget}
			<BudgetSummary budget={data.budget} spentByCategory={data.budgetSpent} />
		{/if}

		{#if myDebts.length > 0}
			<div class="-mx-4 mb-4 flex gap-3 overflow-x-auto px-4 pb-1">
				{#each myDebts as debt, i (i)}
					{@const iOwe = debt.from === data.membership.id}
					<div
						class="min-w-[200px] flex-shrink-0 rounded-lg border px-4 py-3 {iOwe
							? 'border-accent/30 bg-accent/5'
							: 'border-moss/30 bg-moss-tint'}"
					>
						<p class="text-xs font-medium {iOwe ? 'text-accent' : 'text-moss'}">
							{iOwe ? `You owe ${unitLabelFor(debt.to)}` : `${unitLabelFor(debt.from)} owes you`}
						</p>
						<p class="font-mono text-lg font-semibold {iOwe ? 'text-accent' : 'text-moss'}">
							${formatAmount(debt.amount)}
						</p>
					</div>
				{/each}
			</div>
		{/if}

		{#if debts.length > 0}
			<div class="mb-4">
				<Button variant="ghost" size="md" class="w-full" onclick={() => (showSettleUp = true)}>
					Settle Up ({debts.length}
					{debts.length === 1 ? 'payment' : 'payments'} needed)
				</Button>
			</div>
		{:else if !data.expenses.some(hasNoEstimate)}
			<div class="mb-4 flex items-center gap-2 rounded-lg bg-moss-tint px-4 py-3">
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="text-moss"
				>
					<path d="M20 6 9 17l-5-5" />
				</svg>
				<span class="text-sm font-medium text-moss">All squared up!</span>
			</div>
		{/if}
		{#if note}
			<p class="-mt-2 mb-4 text-xs text-ink-muted">{note}</p>
		{/if}

		<div class="space-y-2">
			{#each data.expenses as expense (expense.id)}
				{@const payerName = memberName(expense.paid_by)}
				<Card>
					<button
						type="button"
						class="flex w-full items-center gap-3 p-3 text-left"
						onclick={() => openExpenseDetail(expense)}
					>
						<TypeIcon
							type={expenseCategoryIcon[expense.category as ExpenseCategory] ?? 'note'}
							size={36}
							variant="square"
						/>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-ink">{expense.description}</p>
							<p class="text-xs text-ink-muted">
								{payerName} paid &middot; {formatDate(expense.date)}
							</p>
						</div>
						{@render paidAmount(expense)}
					</button>
				</Card>
			{/each}
		</div>
	{/if}
</main>

<FAB
	onclick={() => {
		// A blank add. Without this, the prefill from an earlier ?action=add
		// deep-link (e.g. a planned item's Log payment) would still be loaded.
		prefill = { ...NO_PREFILL };
		showAddExpense = true;
	}}
	label="Add expense"
/>

<!--
	#370 — these three hold typed money entry, the app's most daily-driven form.
	Before this, one mis-tap above the sheet threw a half-entered expense away
	silently, while the page-hosted item forms had full navigation guards.
-->
<BottomSheet
	bind:open={showAddExpense}
	title="Add Expense"
	dirty={addDirty}
	discardLabel="Discard this expense?"
>
	<ExpenseForm
		members={data.splitMembers}
		membershipId={data.membership.id}
		{form}
		initialAmount={prefill.amount}
		initialDescription={prefill.description}
		initialDate={prefill.date}
		initialLinkedItem={prefill.linkedItem}
		tripStartDate={data.trip.start_date}
		tripEndDate={data.trip.end_date}
		localCurrencies={data.localCurrencies}
		initialCurrency={lastCurrency(data.expenses, data.membership.id)}
		bind:dirty={addDirty}
		onclose={() => (showAddExpense = false)}
	/>
</BottomSheet>

<BottomSheet
	bind:open={showExpenseDetail}
	title="Edit Expense"
	dirty={editDirty}
	discardLabel="Discard these changes?"
>
	{#if selectedExpense}
		<ExpenseForm
			members={data.splitMembers}
			membershipId={data.membership.id}
			expense={selectedExpense}
			linkedItemHref={selectedLinkedItem
				? `/trips/${data.trip.slug}/items/${selectedLinkedItem.id}`
				: ''}
			linkedItemTitle={selectedLinkedItem?.title ?? ''}
			tripStartDate={data.trip.start_date}
			tripEndDate={data.trip.end_date}
			localCurrencies={data.localCurrencies}
			{form}
			bind:dirty={editDirty}
			onclose={() => {
				showExpenseDetail = false;
				selectedExpense = null;
			}}
		/>
	{/if}
</BottomSheet>

<BottomSheet
	bind:open={showSettleUp}
	title="Settle Up"
	dirty={settleDirty}
	discardLabel="Discard this settlement?"
>
	<SettleUpFlow
		{debts}
		{note}
		members={data.members}
		membershipId={data.membership.id}
		labelFor={hasUnits ? unitLabelFor : undefined}
		{form}
		bind:dirty={settleDirty}
	/>
</BottomSheet>
