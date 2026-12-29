import { test, expect, type Browser, type Page } from '@playwright/test';
import { E2E_BASE } from './e2e-env';

// #603 — an expense in the currency paid, with estimated dollars. The rate
// service is scripts/rates-stub.mjs (MXN 0.05, XAF without one), so 750 MXN = $37.50.
// Dollar rules and shares are proven in Vitest and backend/test-money.mjs; this
// covers what a person sees and types.

const BASE = E2E_BASE;
const PB_BASE = process.env.PUBLIC_PB_URL ?? 'http://127.0.0.1:8090';
const OWNER = 'rules-owner@e2e.test';
const COOWNER = 'rules-coowner@e2e.test';
const EMAILS = {
	owner: OWNER,
	co_owner: COOWNER,
	traveler: 'rules-traveler@e2e.test',
	viewer: 'rules-viewer@e2e.test',
	non_member: 'rules-nonmember@e2e.test'
};

type Json = Record<string, unknown>;

async function pb<T = Json>(method: string, path: string, token = '', body?: Json): Promise<T> {
	const res = await fetch(`${PB_BASE}${path}`, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: `Bearer ${token}` } : {})
		},
		body: body ? JSON.stringify(body) : undefined
	});
	if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
	return (await res.json()) as T;
}

/** An own trip whose first phase is in Mexico. */
async function seedTrip(slug: string) {
	const { token } = await pb<{ token: string }>('POST', '/api/dev/auth-bypass', '', {
		email: OWNER
	});
	const fx = await pb<{
		tripId: string;
		phaseId: string;
		memberIds: Record<'owner' | 'co_owner' | 'traveler', string>;
	}>('POST', '/api/dev/rules-fixture', token, { emails: EMAILS, slug });
	await pb('PATCH', `/api/collections/phases/records/${fx.phaseId}`, token, {
		country_code: 'MX'
	});
	const { owner, co_owner } = fx.memberIds;
	const addExpense = (extra: Json) =>
		pb<{ id: string }>('POST', '/api/collections/expenses/records', token, {
			trip: fx.tripId,
			paid_by: owner,
			date: '2026-06-02 00:00:00.000Z', // inside the fixture trip
			category: 'food',
			split_mode: 'equal',
			split_data: { members: [owner, co_owner] },
			...extra
		});
	return { ...fx, token, addExpense };
}

async function openExpenses(browser: Browser, slug: string, email = OWNER, query = '') {
	const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
	const page = await ctx.newPage();
	await page.goto(`${BASE}/api/dev/login?email=${encodeURIComponent(email)}`);
	await page.waitForURL(`${BASE}/trips`, { timeout: 15000 });
	await page.goto(`${BASE}/trips/${slug}/expenses${query}`, { waitUntil: 'networkidle' });
	return { ctx, page };
}

const sheet = (page: Page) => page.locator('[data-sheet-panel]');
const chip = (page: Page, name: string) =>
	sheet(page).getByRole('group', { name: 'Currency' }).getByRole('button', { name, exact: true });
const amount = (page: Page) => page.locator('#expense-amount');
const dollars = (page: Page) => page.getByLabel('Dollars, if you know them');
const row = (page: Page, title: string) => page.getByRole('button', { name: title });

async function openAdd(page: Page) {
	await page.getByRole('button', { name: 'Add expense', exact: true }).click();
	await expect(amount(page)).toBeVisible();
}
async function save(page: Page, label: 'Add Expense' | 'Save Changes') {
	await sheet(page).getByRole('button', { name: label, exact: true }).click();
}

test.describe('Expense currency (#603)', () => {
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');

	test.describe('the form', () => {
		// One trip; each test builds on the one before.
		test.describe.configure({ mode: 'serial' });
		const SLUG = 'e2e-expense-currency-form';
		test.beforeAll(async () => {
			await seedTrip(SLUG);
		});

		test('pesos with blank dollars: the list shows an estimate', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await openAdd(page);
			await expect(chip(page, 'USD')).toHaveAttribute('aria-pressed', 'true');
			await chip(page, 'MXN').click();
			await expect(page.getByLabel('Amount (MXN)')).toBeVisible();
			await amount(page).fill('750');
			await page.locator('#expense-desc').fill('Tacos');
			await save(page, 'Add Expense');
			await expect(sheet(page)).toHaveCount(0);
			await expect(row(page, 'Tacos')).toContainText('~$37.50');
			await expect(row(page, 'Tacos')).toContainText('750 MXN');
			await ctx.close();
		});

		test('entering the real dollars replaces the estimate, and balances follow', async ({
			browser
		}) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await row(page, 'Tacos').click();
			await expect(amount(page)).toHaveValue('750');
			await expect(dollars(page)).toHaveValue('');
			await expect(dollars(page)).toHaveAttribute('placeholder', '~37.50');
			await dollars(page).fill('41');
			await save(page, 'Save Changes');
			await expect(row(page, 'Tacos')).toContainText('$41.00');
			await expect(row(page, 'Tacos')).not.toContainText('~');
			// Split four ways (everyone but the viewer): each other member owes 41 / 4.
			await expect(page.getByText('$10.25').first()).toBeVisible();
			await ctx.close();
		});

		test('tapping another currency and back loses neither amount', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await row(page, 'Tacos').click();
			await expect(dollars(page)).toHaveValue('41');
			await chip(page, 'USD').click();
			await expect(amount(page)).toHaveValue('41');
			await chip(page, 'MXN').click();
			await expect(amount(page)).toHaveValue('750');
			await expect(dollars(page)).toHaveValue('41');
			// A number retyped in between is the one that counts.
			await chip(page, 'USD').click();
			await amount(page).fill('60');
			await chip(page, 'MXN').click();
			await expect(amount(page)).toHaveValue('60');
			await expect(dollars(page)).toHaveValue('');
			await ctx.close();
		});

		test('the next expense opens on pesos; someone else’s opens on dollars', async ({
			browser
		}) => {
			const mine = await openExpenses(browser, SLUG);
			await openAdd(mine.page);
			await expect(chip(mine.page, 'MXN')).toHaveAttribute('aria-pressed', 'true');
			await mine.ctx.close();
			const theirs = await openExpenses(browser, SLUG, COOWNER);
			await openAdd(theirs.page);
			await expect(chip(theirs.page, 'USD')).toHaveAttribute('aria-pressed', 'true');
			await theirs.ctx.close();
		});

		test('an amount carried from an item is dollars, even after pesos', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG, OWNER, '?action=add&amount=20');
			await expect(amount(page)).toHaveValue('20');
			await expect(chip(page, 'USD')).toHaveAttribute('aria-pressed', 'true');
			await ctx.close();
		});

		test('uneven shares are typed in pesos and must add up', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await openAdd(page);
			await amount(page).fill('750');
			await page.locator('#expense-desc').fill('Boat');
			await sheet(page).getByRole('button', { name: 'Change', exact: true }).last().click();
			await sheet(page).getByRole('button', { name: 'By Amount' }).click();
			const shares = sheet(page).getByRole('spinbutton', { name: /^Share for / });
			await shares.nth(0).fill('500');
			await shares.nth(1).fill('100');
			await expect(sheet(page).getByText('150 MXN')).toBeVisible();
			await save(page, 'Add Expense');
			await expect(sheet(page).getByRole('alert')).toHaveText(
				'The shares add up to 600, not 750 MXN.'
			);
			await shares.nth(1).fill('250');
			await save(page, 'Add Expense');
			await expect(sheet(page)).toHaveCount(0);
			await row(page, 'Boat').click();
			await expect(shares.nth(0)).toHaveValue('500');
			await expect(shares.nth(1)).toHaveValue('250');
			await ctx.close();
		});

		test('a currency from the full list gets its own chip', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await openAdd(page);
			await chip(page, 'More').click();
			await page.getByLabel('All currencies').selectOption('KES');
			await expect(chip(page, 'KES')).toHaveAttribute('aria-pressed', 'true');
			await expect(page.getByLabel('Amount (KES)')).toBeVisible();
			await ctx.close();
		});

		test('a dollar expense looks as it always did', async ({ browser }) => {
			const { ctx, page } = await openExpenses(browser, SLUG);
			await openAdd(page);
			await chip(page, 'USD').click();
			await expect(dollars(page)).toHaveCount(0);
			await amount(page).fill('20');
			await page.locator('#expense-desc').fill('Taxi');
			await save(page, 'Add Expense');
			await expect(row(page, 'Taxi')).toContainText('$20.00');
			await expect(row(page, 'Taxi')).not.toContainText(/MXN|USD|~/);
			await ctx.close();
		});
	});

	test('a copy of the form opened before the real dollars does not wipe them', async ({
		browser
	}) => {
		const slug = 'e2e-expense-currency-stale';
		const { addExpense } = await seedTrip(slug);
		await addExpense({ description: 'Tacos', local_amount: 750, local_currency: 'MXN' });
		const laptop = await openExpenses(browser, slug);
		await row(laptop.page, 'Tacos').click();
		await expect(dollars(laptop.page)).toHaveAttribute('placeholder', '~37.50');

		const phone = await openExpenses(browser, slug);
		await row(phone.page, 'Tacos').click();
		await dollars(phone.page).fill('41');
		await save(phone.page, 'Save Changes');
		await expect(row(phone.page, 'Tacos')).toContainText('$41.00');
		await phone.ctx.close();

		await laptop.page.locator('#expense-desc').fill('Tacos al pastor');
		await save(laptop.page, 'Save Changes');
		await expect(row(laptop.page, 'Tacos al pastor')).toContainText('$41.00');
		await expect(row(laptop.page, 'Tacos al pastor')).not.toContainText('~');
		await laptop.ctx.close();
	});

	test('tapping USD on an estimate never turns the pesos into dollars (#644)', async ({
		browser
	}) => {
		const slug = 'e2e-expense-currency-to-usd';
		const { addExpense } = await seedTrip(slug);
		await addExpense({ description: 'Tacos', local_amount: 750, local_currency: 'MXN' });

		const { ctx, page } = await openExpenses(browser, slug);
		await row(page, 'Tacos').click();
		await expect(amount(page)).toHaveValue('750');
		await chip(page, 'USD').click();
		await expect(amount(page)).toHaveValue('');
		// Nothing to save until someone types the dollars.
		await save(page, 'Save Changes');
		await expect(sheet(page)).toBeVisible();
		// The pesos are still there on the way back.
		await chip(page, 'MXN').click();
		await expect(amount(page)).toHaveValue('750');
		await expect(dollars(page)).toHaveValue('');
		await ctx.close();
	});

	const NOTE = 'Some expenses are estimates, so this may shift.';

	test('settling up on an estimate, then the real dollars arrive', async ({ browser }) => {
		const slug = 'e2e-expense-currency-settle';
		const { addExpense } = await seedTrip(slug);
		await addExpense({ description: 'Tacos', local_amount: 750, local_currency: 'MXN' });

		const { ctx, page } = await openExpenses(browser, slug);
		await expect(page.getByText(NOTE)).toBeVisible();
		await page.getByRole('button', { name: /^Settle Up/ }).click();
		await expect(sheet(page).getByText(NOTE)).toBeVisible();
		await sheet(page).getByRole('button', { name: 'Record Payment' }).click();
		await expect(page.locator('#settle-amount')).toHaveValue('18.75');
		await sheet(page).getByRole('button', { name: 'Confirm Payment' }).click();
		await expect(sheet(page).getByText('Payment Recorded')).toBeVisible();

		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByText('All squared up!')).toBeVisible();
		await row(page, 'Tacos').click();
		await dollars(page).fill('41');
		await save(page, 'Save Changes');
		// Half of $41 is $20.50; $18.75 was paid and stays paid.
		await expect(page.getByText('$1.75').first()).toBeVisible();
		await expect(page.getByText(NOTE)).toHaveCount(0);
		await ctx.close();
	});

	test('an expense with no estimate yet is not "all squared up"', async ({ browser }) => {
		const slug = 'e2e-expense-currency-none';
		const { addExpense } = await seedTrip(slug);
		await addExpense({ description: 'Ferry', local_amount: 9000, local_currency: 'XAF' });

		const { ctx, page } = await openExpenses(browser, slug);
		await expect(row(page, 'Ferry')).toContainText('No estimate yet');
		await expect(row(page, 'Ferry')).toContainText('9,000 XAF');
		await expect(page.getByText("1 expense has no estimate yet and isn't counted.")).toBeVisible();
		await expect(page.getByText('All squared up!')).toHaveCount(0);
		await ctx.close();
	});
});
