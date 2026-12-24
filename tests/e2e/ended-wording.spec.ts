import { test, expect } from '@playwright/test';
import { E2E_BASE } from './e2e-env';
import { EMAILS, token, pb, loginOwner, seedOwnTrip } from './japan-fixture';

// #599 — a trip that has ended drops planning wording.
const SLUG = 'e2e-ended-wording-599';

test.describe('Ended trip wording (#599)', () => {
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');
	test.describe.configure({ mode: 'serial' });

	test.beforeAll(async () => {
		// The fixture's June 2026 dates: past the end, not archived → wrap-up.
		const { tripId, phaseId } = await seedOwnTrip(SLUG);
		const owner = await token(EMAILS.owner);
		const days = await pb(
			owner,
			'GET',
			`/api/collections/days/records?sort=date&filter=${encodeURIComponent(`trip="${tripId}"`)}`
		);
		await pb(owner, 'POST', '/api/collections/items/records', {
			trip: tripId,
			phase: phaseId,
			day: (days.items as { id: string }[])[0].id,
			type: 'activity',
			title: 'Done with an estimate',
			status: 'done',
			cost_estimate_usd: 50,
			sort_order: 100
		});
	});

	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 375, height: 812 });
		await page.addInitScript(() => localStorage.setItem('wp.itineraryDensity', 'compact'));
		await loginOwner(page);
	});

	test('overview: no "planned" counts, no welcome card', async ({ page }) => {
		await page.goto(`${E2E_BASE}/trips/${SLUG}`, { waitUntil: 'networkidle' });
		const rows = page.locator('[data-compact-day]').filter({ visible: true });
		await expect(rows.first()).toContainText(/\d+ items?/);
		await expect(rows.first()).not.toContainText('planned');
		await expect(page.getByTestId('welcome-card').filter({ visible: true })).toHaveCount(0);
		await page.screenshot({ path: '.visual/ended-overview@375.png' });
	});

	test('money: nothing is "still planned"', async ({ page }) => {
		await page.goto(`${E2E_BASE}/trips/${SLUG}/money`, { waitUntil: 'networkidle' });
		await expect(page.locator('#remaining-planned').filter({ visible: true })).toHaveCount(0);
		await expect(page.getByText(/still planned/i).filter({ visible: true })).toHaveCount(0);
		await page.screenshot({ path: '.visual/ended-money@375.png', fullPage: true });
	});
});
