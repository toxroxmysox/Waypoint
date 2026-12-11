import { test, expect } from '@playwright/test';
import { E2E_BASE } from './e2e-env';

// #594 — a pasted join link unfurls as "Join <trip> on Waypoint" + brand card.
// Fetched WITHOUT a browser, the way iMessage / Slack unfurl bots see it: SSR only.

const PB = process.env.PUBLIC_PB_URL ?? 'http://127.0.0.1:8090';
const EMAIL = process.env.E2E_TEST_EMAIL ?? '';

async function pbPost(path: string, body: unknown, token?: string) {
	const res = await fetch(`${PB}${path}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
		body: JSON.stringify(body)
	});
	if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
	return res.json();
}

const meta = (html: string, prop: string) =>
	html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];

test.describe('#594 link previews', () => {
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');

	test('join link SSR carries og title, dates, brand image; unknown token stays generic', async () => {
		const auth = await pbPost('/api/dev/auth-bypass', { email: EMAIL });
		const trip = await pbPost(
			'/api/collections/trips/records',
			{
				slug: `e2e-preview-${Date.now()}`,
				title: 'E2E Preview Trip',
				timezone: 'UTC',
				start_date: '2027-06-01 00:00:00.000Z',
				end_date: '2027-06-05 00:00:00.000Z',
				created_by: auth.record.id
			},
			auth.token
		);
		await new Promise((r) => setTimeout(r, 300));
		const { token } = await pbPost(
			'/api/join/create',
			{ trip_id: trip.id, role: 'traveler' },
			auth.token
		);

		const html = await (await fetch(`${E2E_BASE}/join/${token}`)).text();
		expect(html).toContain('<title>Join E2E Preview Trip on Waypoint</title>');
		expect(meta(html, 'og:title')).toBe('Join E2E Preview Trip on Waypoint');
		expect(meta(html, 'og:description')).toContain('Jun 1');
		expect(meta(html, 'og:image')).toMatch(/\/brand\/og-card\.png$/);
		expect(meta(html, 'twitter:card')).toBe('summary_large_image');
		expect(meta(html, 'robots')).toBe('noindex');

		const img = await fetch(meta(html, 'og:image')!);
		expect(img.status).toBe(200);
		expect(img.headers.get('content-type')).toContain('image/png');

		const bogus = await (await fetch(`${E2E_BASE}/join/not-a-real-token`)).text();
		expect(meta(bogus, 'og:title')).toBe('Waypoint');
	});
});
