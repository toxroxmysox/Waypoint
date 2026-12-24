// #596 — axe on the critical-path pages at phone width: no serious or critical
// WCAG 2 A/AA violation. A known one is excluded by rule id with its issue number.
import { test, type Page } from '@playwright/test';
import { E2E_BASE as BASE, E2E_PB_BASE as PB } from './e2e-env';
import { expectNoA11yViolations } from './helpers/a11y';

const SLUG = 'e2e-a11y-596';
const email = process.env.E2E_TEST_EMAIL;
let seed: { days: { id: string }[]; tripId: string; nowItems: { live: string } };
let joinToken = '';

test.use({ viewport: { width: 375, height: 812 } });
test.skip(!email, 'Set E2E_TEST_EMAIL to run E2E tests');

async function post(path: string, body: unknown, token?: string) {
	const res = await fetch(`${PB}${path}`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: token } : {})
		},
		body: JSON.stringify(body)
	});
	if (!res.ok) throw new Error(`${path} ${res.status}: ${await res.text()}`);
	return res.json();
}

test.beforeAll(async () => {
	seed = await post('/api/dev/seed-visual-trip', { slug: SLUG, now: 'hero' });
	const { token } = await post('/api/dev/auth-bypass', { email });
	await post('/api/join/create', { trip_id: seed.tripId, role: 'traveler' }, token);
	const list = await fetch(
		`${PB}/api/collections/join_tokens/records?filter=${encodeURIComponent(`trip = "${seed.tripId}"`)}`,
		{ headers: { Authorization: token } }
	);
	joinToken = (await list.json()).items[0].token;
});

// The baseline, per page. Only ever shrinks.
const KNOWN: Record<string, Record<string, string>> = {
	'trip overview': { 'color-contrast': '#633' },
	day: { 'color-contrast': '#633', 'aria-prohibited-attr': '#633' }
};

async function scan(page: Page, name: string, path: string) {
	await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
	await expectNoA11yViolations(page, { exclude: KNOWN[name] });
}

const signedIn: [string, () => string][] = [
	['trip overview', () => `/trips/${SLUG}`],
	['day', () => `/trips/${SLUG}/days/${seed.days[0].id}`],
	['item detail', () => `/trips/${SLUG}/items/${seed.nowItems.live}`],
	['money', () => `/trips/${SLUG}/money`]
];

for (const [name, path] of signedIn) {
	test(`a11y: ${name}`, async ({ page }) => {
		await page.goto(`${BASE}/api/dev/login?email=${encodeURIComponent(email!)}`);
		await page.waitForURL(/\/(trips|claim)/);
		await scan(page, name, path());
	});
}

test('a11y: join', async ({ page }) => {
	await scan(page, 'join', `/join/${joinToken}`);
});

test('a11y: login', async ({ page }) => {
	await scan(page, 'login', '/login');
});
