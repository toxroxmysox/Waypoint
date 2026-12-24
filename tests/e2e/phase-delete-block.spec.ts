import { test, expect } from '@playwright/test';
import { E2E_BASE, E2E_PB_BASE } from './e2e-env';

// #541 — removing a phase moves its items, ideas and checklists to the adjacent
// phase (replacing the #196 "move ideas first" block). The confirmation says
// what moves and where. The last-phase block stays.

const day = (n: number) => `2031-05-${String(n).padStart(2, '0')} 00:00:00.000Z`;

test.describe('#541 removing a phase keeps what was in it', () => {
	test.skip(!process.env.E2E_TEST_EMAIL, 'Set E2E_TEST_EMAIL to run E2E tests');

	test('confirms what moves, moves it, and still refuses the last phase', async ({
		page,
		request
	}) => {
		const auth = await request.post(`${E2E_PB_BASE}/api/dev/auth-bypass`, {
			data: { email: process.env.E2E_TEST_EMAIL }
		});
		const { token, record } = await auth.json();
		const headers = { Authorization: `Bearer ${token}` };
		const create = async (collection: string, data: Record<string, unknown>) => {
			const res = await request.post(`${E2E_PB_BASE}/api/collections/${collection}/records`, {
				headers,
				data
			});
			expect(res.ok(), `${collection}: ${await res.text()}`).toBeTruthy();
			return res.json();
		};
		const read = async (collection: string, id: string) =>
			(
				await request.get(`${E2E_PB_BASE}/api/collections/${collection}/records/${id}`, {
					headers
				})
			).json();

		const slug = `e2e-phase-delete-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
		const trip = await create('trips', {
			title: 'Phase delete',
			slug,
			created_by: record.id,
			timezone: 'UTC',
			start_date: day(1),
			end_date: day(8)
		});
		const phasesUrl = `${E2E_PB_BASE}/api/collections/phases/records?filter=${encodeURIComponent(`trip="${trip.id}"`)}`;
		const [first] = (await (await request.get(phasesUrl, { headers })).json()).items;
		const second = await create('phases', {
			trip: trip.id,
			name: 'Coast',
			start_date: day(5),
			end_date: day(8),
			order: 1
		});
		const idea = await create('items', {
			trip: trip.id,
			phase: second.id,
			type: 'activity',
			title: 'Tide pools',
			status: 'unplanned'
		});
		const list = await create('checklists', {
			trip: trip.id,
			phase: second.id,
			title: 'Beach bag',
			kind: 'manual'
		});

		await page.setViewportSize({ width: 375, height: 812 });
		await page.goto(`${E2E_BASE}/api/dev/login`);
		await page.waitForURL(`${E2E_BASE}/trips`);
		await page.goto(`${E2E_BASE}/trips/${slug}/phases`, { waitUntil: 'networkidle' });

		const visible = (text: string | RegExp) => page.getByText(text).filter({ visible: true });
		const button = (name: string) =>
			page.getByRole('button', { name, exact: true }).filter({ visible: true });

		await button('Remove Coast').click();
		await expect(
			visible('1 idea and 1 checklist move to Phase 1, and its days join it.')
		).toBeVisible();
		// Cancel leaves it alone.
		await button('Cancel').click();
		await expect(button('Remove phase')).toHaveCount(0);

		await button('Remove Coast').click();
		await button('Remove phase').click();
		await expect(visible(/1 phase · 0 travel days/)).toBeVisible({ timeout: 10000 });

		expect((await read('items', idea.id)).phase).toBe(first.id);
		expect((await read('checklists', list.id)).phase).toBe(first.id);

		const last = await request.delete(`${E2E_PB_BASE}/api/collections/phases/records/${first.id}`, {
			headers
		});
		expect(last.status()).toBe(400);
		expect((await last.json()).message).toContain('at least one phase');
	});
});
