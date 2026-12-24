import { test, expect, type Browser } from '@playwright/test';
import { E2E_BASE } from './e2e-env';

// #330 — phase calendar editor lifecycle. Uses the global-setup e2e-active-trip
// (a clean single phase over a 9-day trip). Split → rename → delete in ONE flow so
// the trip ends exactly as it started (single phase). The DRAG gesture (move a
// boundary) can't be faithfully automated (Pointer-Event sequence + elementFromPoint
// — the #201/#234/#324 scar); its logic is covered by validateMovePhaseStart unit
// tests, and the gesture is dogfood-verified.

const BASE = E2E_BASE;

async function devLogin(browser: Browser) {
	const ctx = await browser.newContext();
	const page = await ctx.newPage();
	await page.goto(`${BASE}/api/dev/login`);
	await page.waitForURL(`${BASE}/trips`, { timeout: 15000 });
	return { ctx, page };
}

test.describe('#330 phase calendar editor', () => {
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');

	test('renders the calendar, then split → rename → delete round-trips', async ({ browser }) => {
		const { page, ctx } = await devLogin(browser);
		try {
			await page.setViewportSize({ width: 375, height: 812 });
			await page.goto(`${BASE}/trips/e2e-active-trip/phases`, { waitUntil: 'networkidle' });

			// Editor renders: hint, weekday header, calendar cells, single-phase summary.
			await expect(
				page
					.getByText(/tap a day to split/i)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 10000 });
			await expect(page.locator('[data-day]:visible').first()).toBeVisible();
			const summary = page
				.getByText(/phase.*travel day.*days/i)
				.filter({ visible: true })
				.first();
			await expect(summary).toHaveText(/1 phase · 0 travel days/);

			// Split at day 5 → 2 phases, 1 travel day. On the 9-day trip the split tiles
			// into Days 1–5 (5d) and Days 5–9 (5d) — the tiling invariant, verified end to end.
			await page.locator('[data-day="5"]:visible').first().click();
			await expect(
				page
					.getByText(/2 phases · 1 travel day/)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 10000 });
			await expect(page.getByText('New phase').filter({ visible: true }).first()).toBeVisible();
			await expect(page.getByText('Days 1–5').filter({ visible: true }).first()).toBeVisible();
			await expect(page.getByText('Days 5–9').filter({ visible: true }).first()).toBeVisible();
			// Phase Detail is reachable from each phase's Overview card (#391 moved it off the editor rows).
			await expect(
				page.locator('a[href^="/trips/e2e-active-trip/phases/"]:visible').first()
			).toBeVisible();

			// Drag the boundary handle day 5 → day 7 (a real Pointer-Event drag, multiple
			// days). Regression guard: the handle used to lose pointer capture after 1 day
			// (drag "stopped" + never persisted); capture now lives on the stable grid.
			const handle = page.locator('[data-handle]:visible').first();
			const target = page.locator('[data-day="7"]:visible').first();
			// #391: the editor sits below the Phase Overview cards — bring it on screen.
			await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
			const hb = await handle.boundingBox();
			const tb = await target.boundingBox();
			if (!hb || !tb) throw new Error('handle/target not measurable');
			await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
			await page.mouse.down();
			await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 10 });
			await page.mouse.up();
			await expect(page.getByText('Days 1–7').filter({ visible: true }).first()).toBeVisible({
				timeout: 10000
			});
			await expect(page.getByText('Days 7–9').filter({ visible: true }).first()).toBeVisible();
			// Persisted: a reload keeps the moved boundary (not just optimistic local state).
			await page.reload({ waitUntil: 'networkidle' });
			await expect(page.getByText('Days 1–7').filter({ visible: true }).first()).toBeVisible({
				timeout: 10000
			});

			// Rename the new phase via its pill → inline input → Enter.
			await page
				.getByRole('button', { name: 'New phase', exact: true })
				.filter({ visible: true })
				.first()
				.click();
			const input = page.locator('input:not([type="hidden"]):visible').first();
			await input.fill('Islands');
			await input.press('Enter');
			await expect(page.getByText('Islands').filter({ visible: true }).first()).toBeVisible({
				timeout: 10000
			});

			// Delete the new phase (its list-row trash) → merge back to a single phase.
			await page
				.getByRole('button', { name: /^Remove Islands/ })
				.filter({ visible: true })
				.first()
				.click();
			await page
				.getByRole('button', { name: 'Remove phase', exact: true })
				.filter({ visible: true })
				.first()
				.click();
			await expect(
				page
					.getByText(/1 phase · 0 travel days/)
					.filter({ visible: true })
					.first()
			).toBeVisible({ timeout: 10000 });
			await expect(page.getByText('Islands')).toHaveCount(0);
		} finally {
			await ctx.close();
		}
	});
});
