import { test, expect, type Browser } from '@playwright/test';
import { E2E_BASE } from './e2e-env';

// M3 Money E2E.
// Requires: PB on :8090 with WAYPOINT_DEV_MODE=true + E2E_TEST_EMAILS set.
// Uses the rules-fixture to bootstrap a trip with owner, co_owner, traveler, viewer.
//
// Scope:
//   - Expenses page empty state
//   - Add expense via FAB → form → verify in list
//   - Budget page: set budget, save, verify
//   - Budget-vs-actual summary appears on expenses page
//   - Settle up flow accessible
//   - Mobile responsive at 375px for expenses + budget

const BASE = E2E_BASE;
// Direct-PB calls (auth-bypass + rules-fixture) target the same instance the
// app talks to. Configurable so the suite can run against an isolated PB
// (e.g. a clean per-run instance in CI) without editing the spec.
const PB_BASE = process.env.PUBLIC_PB_URL ?? 'http://127.0.0.1:8090';

const EMAILS = {
	owner: 'rules-owner@e2e.test',
	co_owner: 'rules-coowner@e2e.test',
	traveler: 'rules-traveler@e2e.test',
	viewer: 'rules-viewer@e2e.test',
	non_member: 'rules-nonmember@e2e.test'
};

async function devLogin(browser: Browser, email: string) {
	const ctx = await browser.newContext();
	const page = await ctx.newPage();
	await page.goto(`${BASE}/api/dev/login?email=${encodeURIComponent(email)}`);
	await page.waitForURL(`${BASE}/trips`, { timeout: 15000 });
	return { ctx, page };
}

// Per-file fixture slug: m2-collab and m3-money both seed the rules-fixture, and
// the fixture tears its trip down by slug. With a shared slug, one file's
// teardown (running in a parallel worker) wipes the other's trip — and its
// expenses — mid-run. An isolated slug per file keeps each suite deterministic.
const FIXTURE_SLUG = 'e2e-rules-test-m3';

async function setupFixture(email: string): Promise<void> {
	const bypassRes = await fetch(`${PB_BASE}/api/dev/auth-bypass`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email })
	});
	const { token } = (await bypassRes.json()) as { token: string };

	await fetch(`${PB_BASE}/api/dev/rules-fixture`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
		body: JSON.stringify({ emails: EMAILS, slug: FIXTURE_SLUG })
	});
}

test.describe('M3 Money', () => {
	// Later tests read the expense the add-expense test creates: run in order (#384).
	test.describe.configure({ mode: 'serial' });
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');

	const tripSlug = FIXTURE_SLUG;

	test.beforeAll(async () => {
		await setupFixture(EMAILS.owner);
	});

	test('expenses page shows empty state initially', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			await page.goto(`${BASE}/trips/${tripSlug}/expenses`, { waitUntil: 'networkidle' });
			// Dual-tree layout → scope content/form locators to the visible subtree.
			await expect(
				page
					.getByText(/no expenses yet/i)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 10000 });
			await expect(
				page
					.getByRole('button', { name: /add expense/i })
					.filter({ visible: true })
					.first()
			).toBeVisible();
		} finally {
			await ctx.close();
		}
	});

	test('add expense via FAB, verify it appears in list', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			// Add-expense is a mobile-first FAB + bottom-sheet flow; exercise it at the
			// project's standard 375px mobile width.
			await page.setViewportSize({ width: 375, height: 812 });
			// networkidle: the FAB's handler is client-side; a pre-hydration click does nothing.
			await page.goto(`${BASE}/trips/${tripSlug}/expenses`, { waitUntil: 'networkidle' });

			// Open Add Expense sheet via FAB
			await page
				.getByRole('button', { name: /add expense/i })
				.filter({ visible: true })
				.first()
				.click();
			await expect(
				page
					.getByText(/amount/i)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 5000 });

			// Fill the form
			await page.locator('input[name="amount_usd"]:visible').first().fill('42.50');
			await page.locator('input[name="description"]:visible').first().fill('E2E Test Dinner');

			// Submit (the form's submit button, not the FAB)
			await page
				.getByRole('button', { name: 'Add Expense', exact: true })
				.filter({ visible: true })
				.first()
				.click();

			// Expense should appear in list
			await expect(page.getByText('E2E Test Dinner').filter({ visible: true }).first()).toBeVisible(
				{ timeout: 10000 }
			);
			await expect(page.getByText('$42.50').filter({ visible: true }).first()).toBeVisible();
		} finally {
			await ctx.close();
		}
	});

	test('quick-split presets set the split and stay in sync (#258)', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			// Mobile-first bottom-sheet flow at the standard 375px width.
			await page.setViewportSize({ width: 375, height: 812 });
			await page.goto(`${BASE}/trips/${tripSlug}/expenses`, { waitUntil: 'networkidle' });

			// Open the Add Expense sheet via FAB.
			await page
				.getByRole('button', { name: /add expense/i })
				.filter({ visible: true })
				.first()
				.click();
			await expect(
				page
					.getByText(/amount/i)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 5000 });

			// Reveal the split config. ADD mode has TWO "Change" buttons (Paid by + Split);
			// scope to the one in the row that shows "Split ... among" (it carries the
			// `among` text the Paid-by row lacks).
			const splitRow = page
				.locator('div')
				.filter({ hasText: /Split\s+(equally|by amount)\s+among/ })
				.filter({ has: page.getByRole('button', { name: 'Change', exact: true }) })
				.filter({ visible: true })
				.last();
			await splitRow.getByRole('button', { name: 'Change', exact: true }).click();

			const wholeGroup = page
				.getByRole('button', { name: 'Whole group', exact: true })
				.filter({ visible: true })
				.first();
			const justMe = page
				.getByRole('button', { name: 'Just me', exact: true })
				.filter({ visible: true })
				.first();
			await expect(wholeGroup).toBeVisible();
			await expect(justMe).toBeVisible();

			// Default ADD split is whole-group → that chip reads active.
			await expect(wholeGroup).toHaveAttribute('aria-pressed', 'true');

			// One tap → Just me; chips swap their active state.
			await justMe.click();
			await expect(justMe).toHaveAttribute('aria-pressed', 'true');
			await expect(wholeGroup).toHaveAttribute('aria-pressed', 'false');

			// One tap back to Whole group.
			await wholeGroup.click();
			await expect(wholeGroup).toHaveAttribute('aria-pressed', 'true');
			await expect(justMe).toHaveAttribute('aria-pressed', 'false');

			// Manually unchecking a member must de-highlight Whole group (the active
			// preset can't lie, acceptance #2). The fixture trip has >=2 members, so the
			// equal-split checklist has >=2 boxes; uncheck the second.
			const memberBoxes = page.locator('.space-y-1\\.5 > label input[type="checkbox"]:visible');
			await memberBoxes.nth(1).uncheck();
			await expect(wholeGroup).toHaveAttribute('aria-pressed', 'false');
			await expect(justMe).toHaveAttribute('aria-pressed', 'false');
		} finally {
			await ctx.close();
		}
	});

	test('budget page loads with categories, save works', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			await page.goto(`${BASE}/trips/${tripSlug}/budget`, { waitUntil: 'networkidle' });

			// Category labels visible
			await expect(page.getByText('Lodging').filter({ visible: true }).first()).toBeVisible({
				timeout: 10000
			});
			await expect(page.getByText('Food').filter({ visible: true }).first()).toBeVisible();
			await expect(page.getByText('Transport').filter({ visible: true }).first()).toBeVisible();

			// Grand total header visible (renamed "Estimated Total" → "Budget Total" in #198,
			// which disambiguates the budget envelope from the plan's cost estimate).
			await expect(
				page
					.getByText(/budget total/i)
					.filter({ visible: true })
					.first()
			).toBeVisible();

			// Save button visible for owner
			await expect(
				page
					.getByRole('button', { name: /save budget/i })
					.filter({ visible: true })
					.first()
			).toBeVisible();

			// #604 — an organizer says whose figures these are; save needs the answer.
			const perPerson = page.getByRole('radio', { name: 'Per person' }).filter({ visible: true });
			await perPerson.check();

			// Click Save Budget
			await page
				.getByRole('button', { name: /save budget/i })
				.filter({ visible: true })
				.first()
				.click();
			await expect(
				page
					.getByText(/budget saved/i)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 5000 });
			await expect(
				page.getByText('Budget Total · per person').filter({ visible: true })
			).toBeVisible();
		} finally {
			await ctx.close();
		}
	});

	test('settle up flow opens from expenses page', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			// Mobile-first flow (settle-up bottom sheet); 375px, see add-expense test.
			await page.setViewportSize({ width: 375, height: 812 });
			await page.goto(`${BASE}/trips/${tripSlug}/expenses`, { waitUntil: 'networkidle' });

			// After adding an expense in a prior test, either settle up button or
			// "all squared up" banner should be visible (depends on split config).
			// At minimum the expense list should not be empty.
			await expect(page.getByText('E2E Test Dinner').filter({ visible: true }).first()).toBeVisible(
				{ timeout: 10000 }
			);

			// If there are debts, the Settle Up button is shown.
			const settleBtn = page
				.getByRole('button', { name: /settle up/i })
				.filter({ visible: true })
				.first();
			const squaredUp = page
				.getByText(/all squared up/i)
				.filter({ visible: true })
				.first();

			const hasSettle = await settleBtn.isVisible().catch(() => false);
			const hasSquared = await squaredUp.isVisible().catch(() => false);

			expect(hasSettle || hasSquared).toBe(true);

			if (hasSettle) {
				await settleBtn.click();
				// Settle Up sheet should open — use .first() because both
				// the button label and a <p> contain "payment(s) needed"
				await expect(
					page
						.getByText(/payment.*needed/i)
						.filter({ visible: true })
						.first()
				).toBeVisible({ timeout: 5000 });
			}
		} finally {
			await ctx.close();
		}
	});

	test('mobile responsive: expenses page at 375px', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			await page.setViewportSize({ width: 375, height: 812 });
			await page.goto(`${BASE}/trips/${tripSlug}/expenses`, { waitUntil: 'networkidle' });
			// Wait for page to load — either expenses exist or the empty state shows
			await expect(
				page
					.getByText('E2E Test Dinner')
					.filter({ visible: true })
					.or(page.getByText(/no expenses yet/i).filter({ visible: true }))
					.first()
			).toBeVisible({ timeout: 10000 });

			const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
			const viewportWidth = await page.evaluate(() => window.innerWidth);
			expect(bodyWidth).toBeLessThanOrEqual(viewportWidth);
		} finally {
			await ctx.close();
		}
	});

	test('mobile responsive: budget page at 375px', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser, EMAILS.owner);

		try {
			await page.setViewportSize({ width: 375, height: 812 });
			await page.goto(`${BASE}/trips/${tripSlug}/budget`, { waitUntil: 'networkidle' });
			await expect(page.getByText('Lodging').filter({ visible: true }).first()).toBeVisible({
				timeout: 10000
			});

			const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
			const viewportWidth = await page.evaluate(() => window.innerWidth);
			expect(bodyWidth).toBeLessThanOrEqual(viewportWidth);
		} finally {
			await ctx.close();
		}
	});
});
