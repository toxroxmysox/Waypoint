import { describe, expect, it, vi } from 'vitest';
import { handleError } from './hooks.server';

// #595: unexpected server errors carry a reference id that is also logged.
describe('handleError', () => {
	it('returns a short id and logs it with method, route and the error', () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const boom = new Error('boom');
		const out = handleError({
			error: boom,
			event: {
				route: { id: '/(app)/trips/[slug]' },
				url: new URL('http://x/trips/abc'),
				request: new Request('http://x/trips/abc')
			},
			status: 500,
			message: 'Internal Error'
		} as never) as { message: string; id: string };

		expect(out.message).toBe('Internal Error');
		expect(out.id).toMatch(/^[0-9a-f]{8}$/);
		expect(spy).toHaveBeenCalledWith(`[error ${out.id}] 500 GET /(app)/trips/[slug]`, boom);
		spy.mockRestore();
	});
});
