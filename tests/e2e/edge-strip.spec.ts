import { test, expect, type Browser, type Page } from '@playwright/test';
import { E2E_BASE } from './e2e-env';
import { seedJapanTrip, EMAILS, type JapanFx } from './japan-fixture';

// #553: on the iPhone Duo the clock, camera and battery sit in a column on the
// right. An installed app gets the full width and is told so through
// env(safe-area-inset-right) = 84px (measured on the device 2026-12-23: folded
// 461x678, unfolded sideways 951x669). Nothing tappable may sit under it.
// The bottom nav may: it is below the column.

const STRIP = 84;
const POSES = [
	{ name: 'folded', width: 461, height: 678 },
	{ name: 'unfolded sideways', width: 951, height: 669 }
];

async function open(browser: Browser, size: { width: number; height: number }) {
	const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
	const page = await ctx.newPage();
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('Emulation.setSafeAreaInsetsOverride', {
		insets: { right: STRIP, bottom: 34 }
	});
	await page.goto(`${E2E_BASE}/api/dev/login?email=${encodeURIComponent(EMAILS.owner)}`);
	await page.waitForURL('**/trips', { timeout: 15000 });
	return { page, close: () => ctx.close() };
}

/** Visible controls that reach into the strip, as "label @ right edge". */
async function underStrip(page: Page): Promise<string[]> {
	return page.evaluate((strip) => {
		const probe = document.createElement('div');
		probe.style.cssText = 'position:fixed;padding-right:env(safe-area-inset-right)';
		document.body.append(probe);
		const inset = getComputedStyle(probe).paddingRight;
		probe.remove();
		if (inset !== `${strip}px`) return [`the emulated inset did not apply: ${inset}`];

		const limit = window.innerWidth - strip + 0.5;
		return [...document.querySelectorAll<HTMLElement>('a, button, input, select, textarea')]
			.filter((el) => el.checkVisibility() && !el.closest('nav.safe-bottom'))
			.map((el) => ({ el, box: el.getBoundingClientRect() }))
			.filter(({ box }) => box.width > 1 && box.right > limit)
			.map(
				({ el, box }) =>
					`${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)} @ ${Math.round(box.right)}`
			);
	}, STRIP);
}

test.describe('the right-hand strip stays clear', () => {
	test.describe.configure({ mode: 'serial', timeout: 90_000 });
	const slug = `e2e-edge-strip-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
	let fx: JapanFx;

	test.beforeAll(async () => {
		fx = await seedJapanTrip(slug);
	});

	for (const pose of POSES) {
		test(pose.name, async ({ browser }) => {
			const { page, close } = await open(browser, pose);
			const trip = `/trips/${slug}`;
			const routes = [
				'/trips',
				trip,
				`${trip}/phases/${fx.tokyo}`,
				`${trip}/days/${fx.days['2027-11-22']}`,
				`${trip}/items/${fx.ownerIdea}`,
				`${trip}/items/${fx.ownerIdea}/edit`,
				`${trip}/expenses`
			];
			for (const route of routes) {
				await page.goto(`${E2E_BASE}${route}`, { waitUntil: 'networkidle' });
				expect.soft(await underStrip(page), route).toEqual([]);
			}

			// A sheet is pinned to the screen, not to the page, so it is its own case.
			await page.goto(`${E2E_BASE}${trip}`, { waitUntil: 'networkidle' });
			await page
				.getByRole('button', { name: 'Add idea or plan' })
				.filter({ visible: true })
				.click();
			const sheet = page.locator('[data-sheet-panel]').filter({ visible: true });
			await expect(sheet).toBeVisible();
			const box = (await sheet.boundingBox())!;
			expect.soft(box.x + box.width, 'sheet edge').toBeLessThanOrEqual(pose.width - STRIP + 0.5);
			await close();
		});
	}
});
