// #587 — a cover set in Settings shows on the trip's card and its overview.
import { test, expect } from '@playwright/test';
import { E2E_BASE as BASE, E2E_PB_BASE as PB_BASE } from './e2e-env';

const EMAILS = {
	owner: 'rules-owner@e2e.test',
	co_owner: 'rules-coowner@e2e.test',
	traveler: 'rules-traveler@e2e.test',
	viewer: 'rules-viewer@e2e.test',
	non_member: 'rules-nonmember@e2e.test'
};
const SLUG = 'e2e-trip-cover';

test('upload a cover; it shows on the list and the overview', async ({ browser }) => {
	// Signing each in creates the account the fixture attaches.
	let token = '';
	for (const email of Object.values(EMAILS).reverse()) {
		const auth = await fetch(`${PB_BASE}/api/dev/auth-bypass`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ email })
		});
		if (email === EMAILS.owner) token = ((await auth.json()) as { token: string }).token;
	}
	const seeded = await fetch(`${PB_BASE}/api/dev/rules-fixture`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
		body: JSON.stringify({ emails: EMAILS, slug: SLUG })
	});
	expect(seeded.ok, `rules-fixture: ${await seeded.clone().text()}`).toBe(true);

	const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
	const page = await ctx.newPage();
	await page.goto(`${BASE}/api/dev/login?email=${encodeURIComponent(EMAILS.owner)}`);
	await page.waitForURL(/\/(trips|claim)/, { timeout: 15000 });

	// A real photo-sized image, drawn in the browser.
	const png = await page.evaluate(() => {
		const c = document.createElement('canvas');
		c.width = 2400;
		c.height = 1600;
		const g = c.getContext('2d')!;
		const sky = g.createLinearGradient(0, 0, 0, 1600);
		sky.addColorStop(0, '#6ea8d8');
		sky.addColorStop(1, '#f2c48d');
		g.fillStyle = sky;
		g.fillRect(0, 0, 2400, 1600);
		g.fillStyle = '#3f5b3a';
		g.beginPath();
		g.moveTo(0, 1600);
		g.lineTo(800, 700);
		g.lineTo(1500, 1600);
		g.fill();
		return c.toDataURL('image/png').split(',')[1];
	});

	await page.goto(`${BASE}/trips/${SLUG}/settings`, { waitUntil: 'networkidle' });
	const input = page.getByLabel(/cover photo/i).filter({ visible: true });
	await input.setInputFiles({
		name: 'hill.png',
		mimeType: 'image/png',
		buffer: Buffer.from(png, 'base64')
	});
	await expect(page.getByAltText('Chosen cover').filter({ visible: true })).toBeVisible();
	await page.getByRole('button', { name: 'Save cover' }).filter({ visible: true }).click();
	await expect(
		page.getByRole('button', { name: 'Remove' }).filter({ visible: true })
	).toBeVisible();

	await page.goto(`${BASE}/trips/${SLUG}`, { waitUntil: 'networkidle' });
	const onOverview = page.getByTestId('trip-cover').filter({ visible: true }).locator('img');
	await expect(onOverview).toBeVisible();
	// It loads, and it was shrunk on the way up.
	await expect.poll(() => onOverview.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600);
	await page.screenshot({ path: 'test-results/587-overview.png' });

	await page.goto(`${BASE}/trips`, { waitUntil: 'networkidle' });
	const card = page.locator(`a[href="/trips/${SLUG}"]`).filter({ visible: true });
	await expect(card.locator('img')).toBeVisible();
	await page.screenshot({ path: 'test-results/587-list.png' });
	await ctx.close();
});
