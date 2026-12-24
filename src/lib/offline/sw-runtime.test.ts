import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
	cacheFirst,
	networkFirst,
	prefetchManifest,
	markWrite,
	AFTER_WRITE_TIMEOUT_MS,
	NETWORK_TIMEOUT_MS,
	SHELL_URL,
	SHELL_HTML
} from './sw-runtime';
import { buildOfflineManifest } from './offline-manifest';

// ── Minimal in-memory Cache Storage mock ──────────────────────────────────────
// Keys entries by request URL string (enough for these strategies). `caches.match`
// searches every open cache, mirroring the real global behavior.

function keyOf(req: RequestInfo | URL): string {
	if (typeof req === 'string') return req;
	if (req instanceof URL) return req.toString();
	return (req as Request).url;
}

class MockCache {
	store = new Map<string, Response>();
	async match(req: RequestInfo | URL): Promise<Response | undefined> {
		return this.store.get(keyOf(req));
	}
	async put(req: RequestInfo | URL, res: Response): Promise<void> {
		this.store.set(keyOf(req), res);
	}
}

class MockCacheStorage {
	caches = new Map<string, MockCache>();
	async open(name: string): Promise<MockCache> {
		let c = this.caches.get(name);
		if (!c) {
			c = new MockCache();
			this.caches.set(name, c);
		}
		return c;
	}
	async match(req: RequestInfo | URL): Promise<Response | undefined> {
		for (const c of this.caches.values()) {
			const hit = await c.match(req);
			if (hit) return hit;
		}
		return undefined;
	}
	async keys(): Promise<string[]> {
		return [...this.caches.keys()];
	}
}

const ORIGIN = 'https://waypoint.test';
let mockCaches: MockCacheStorage;

beforeEach(() => {
	mockCaches = new MockCacheStorage();
	vi.stubGlobal('caches', mockCaches);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** Seed a cache with a response for a URL. */
async function seed(cacheName: string, url: string, body: string, status = 200) {
	const cache = await mockCaches.open(cacheName);
	await cache.put(new Request(url), new Response(body, { status }));
}

describe('cacheFirst', () => {
	it('returns the cached copy without touching the network', async () => {
		await seed('static', `${ORIGIN}/_app/x.js`, 'cached-asset');
		const fetchSpy = vi.fn();
		vi.stubGlobal('fetch', fetchSpy);

		const res = await cacheFirst(new Request(`${ORIGIN}/_app/x.js`), 'static');

		expect(await res.text()).toBe('cached-asset');
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('fetches and populates the cache on a miss', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('fresh-asset', { status: 200 }))
		);

		const res = await cacheFirst(new Request(`${ORIGIN}/_app/y.js`), 'static');
		expect(await res.text()).toBe('fresh-asset');

		// Second call now hits the cache (no second fetch).
		const cache = await mockCaches.open('static');
		const stored = await cache.match(new Request(`${ORIGIN}/_app/y.js`));
		expect(stored).toBeDefined();
		expect(await stored!.text()).toBe('fresh-asset');
	});

	it('does NOT cache a non-ok response', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('nope', { status: 404 }))
		);

		await cacheFirst(new Request(`${ORIGIN}/_app/z.js`), 'static');
		const stored = await mockCaches.match(new Request(`${ORIGIN}/_app/z.js`));
		expect(stored).toBeUndefined();
	});
});

describe('networkFirst', () => {
	it('serves the network response and refreshes the cache when online', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'STALE');
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('FRESH', { status: 200 }))
		);

		const res = await networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true);
		expect(await res.text()).toBe('FRESH');

		// Cache was refreshed with the fresh copy.
		const stored = await mockCaches.match(new Request(`${ORIGIN}/trips/paris`));
		expect(await stored!.text()).toBe('FRESH');
	});

	it('falls back to the cached page when the network is offline (offline nav → cached page)', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'CACHED-PAGE');
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);

		const res = await networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true);
		expect(await res.text()).toBe('CACHED-PAGE');
	});

	it('serves the precached shell on an offline navigation MISS (cold-launch offline)', async () => {
		await mockCaches
			.open('static')
			.then((c) => c.put(new Request(`${ORIGIN}${SHELL_URL}`), new Response(SHELL_HTML)));
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);

		// `caches.match(SHELL_URL)` is called with the bare sentinel string; seed it
		// under that exact key so the match resolves.
		const shellCache = await mockCaches.open('static');
		await shellCache.put(SHELL_URL, new Response(SHELL_HTML));

		const res = await networkFirst(
			new Request(`${ORIGIN}/never-visited`),
			'data',
			/* fallbackToShell */ true
		);
		expect(res.status).toBe(200);
		expect(await res.text()).toContain('Waypoint');
	});

	it('synthesizes a shell even if the precached shell is missing (defensive)', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('offline');
			})
		);

		const res = await networkFirst(new Request(`${ORIGIN}/cold`), 'data', true);
		expect(res.status).toBe(200);
		expect(await res.text()).toContain('Waypoint');
	});

	it('returns 503 (not a shell) on an offline MISS when shell fallback is off (e.g. __data.json)', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('offline');
			})
		);

		const res = await networkFirst(
			new Request(`${ORIGIN}/trips/paris/__data.json`),
			'data',
			/* fallbackToShell */ false
		);
		expect(res.status).toBe(503);
	});

	it('does NOT cache a non-ok network response', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('err', { status: 500 }))
		);

		const res = await networkFirst(new Request(`${ORIGIN}/trips/x`), 'data', true);
		expect(res.status).toBe(500);
		const stored = await mockCaches.match(new Request(`${ORIGIN}/trips/x`));
		expect(stored).toBeUndefined();
	});
});

describe('networkFirst on weak signal ("lie-fi", #533)', () => {
	// A fetch that never settles: what a stalled connection looks like to the SW.
	const hang = () => vi.fn(() => new Promise<Response>(() => {}));

	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('serves the cached copy after the timeout when the network stalls', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'CACHED');
		vi.stubGlobal('fetch', hang());
		const onOutcome = vi.fn();

		const pending = networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true, {
			onOutcome
		});
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);

		expect(await (await pending).text()).toBe('CACHED');
		expect(onOutcome).toHaveBeenCalledWith('degraded');
	});

	it('after a write, waits longer before serving the older copy (#572)', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'BEFORE-MY-EDIT');
		await markWrite('data');
		let resolve!: (r: Response) => void;
		vi.stubGlobal(
			'fetch',
			vi.fn(() => new Promise<Response>((r) => (resolve = r)))
		);

		const pending = networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true);
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS + 1000);
		resolve(new Response('AFTER-MY-EDIT', { status: 200 }));

		expect(await (await pending).text()).toBe('AFTER-MY-EDIT');
	});

	it('after a write, a hung network still ends at the older copy', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'CACHED');
		await markWrite('data');
		vi.stubGlobal('fetch', hang());

		const pending = networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true);
		await vi.advanceTimersByTimeAsync(AFTER_WRITE_TIMEOUT_MS);

		expect(await (await pending).text()).toBe('CACHED');
	});

	it('a copy saved after the write is served on the short wait again', async () => {
		await markWrite('data');
		await vi.advanceTimersByTimeAsync(1);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('FRESH', { status: 200 }))
		);
		const background: Promise<unknown>[] = [];
		await networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true, {
			waitUntil: (p) => background.push(p)
		});
		// The first fetch of a page has nothing cached, so wait for the save.
		await vi.advanceTimersByTimeAsync(0);
		await Promise.all(background);
		vi.stubGlobal('fetch', hang());

		const pending = networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true);
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);

		expect(await (await pending).text()).toBe('FRESH');
	});

	it('does not time out before NETWORK_TIMEOUT_MS', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'CACHED');
		vi.stubGlobal('fetch', hang());
		let settled = false;

		void networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true).then(() => {
			settled = true;
		});
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS - 1);

		expect(settled).toBe(false);
	});

	it('keeps waiting on the network when nothing is cached (slow first load still works)', async () => {
		let resolve!: (r: Response) => void;
		vi.stubGlobal(
			'fetch',
			vi.fn(() => new Promise<Response>((r) => (resolve = r)))
		);
		const onOutcome = vi.fn();

		const pending = networkFirst(new Request(`${ORIGIN}/trips/new`), 'data', true, { onOutcome });
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS * 5);
		resolve(new Response('SLOW-BUT-FRESH', { status: 200 }));

		expect(await (await pending).text()).toBe('SLOW-BUT-FRESH');
		expect(onOutcome).toHaveBeenCalledWith('network');
		expect(onOutcome).not.toHaveBeenCalledWith('degraded');
	});

	it('a timed-out fetch keeps running and refreshes the cache when it lands', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'STALE');
		let resolve!: (r: Response) => void;
		vi.stubGlobal(
			'fetch',
			vi.fn(() => new Promise<Response>((r) => (resolve = r)))
		);
		const background: Promise<unknown>[] = [];
		const onOutcome = vi.fn();

		const pending = networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true, {
			onOutcome,
			waitUntil: (p) => background.push(p)
		});
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);
		expect(await (await pending).text()).toBe('STALE');

		resolve(new Response('FRESH', { status: 200 }));
		await Promise.all(background);

		const stored = await mockCaches.match(new Request(`${ORIGIN}/trips/paris`));
		expect(await stored!.text()).toBe('FRESH');
		// The late success is reported too, so the client can clear "degraded".
		expect(onOutcome).toHaveBeenLastCalledWith('network');
	});

	it('reports degraded on a network error, and network on a fast success', async () => {
		await seed('data', `${ORIGIN}/trips/paris`, 'CACHED');
		const onOutcome = vi.fn();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);
		await networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true, { onOutcome });
		expect(onOutcome).toHaveBeenLastCalledWith('degraded');

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('FRESH', { status: 200 }))
		);
		await networkFirst(new Request(`${ORIGIN}/trips/paris`), 'data', true, { onOutcome });
		expect(onOutcome).toHaveBeenLastCalledWith('network');
	});
});

describe('prefetchManifest (SW glue — a prefetch populates the cache from the manifest)', () => {
	it('fetches every URL the manifest yields and stores each into the cache', async () => {
		// A real manifest drives the glue end-to-end: builder output → prefetch →
		// cache populated. This is the #254 "SW glue" assertion.
		const manifest = buildOfflineManifest({
			trip: { slug: 'paris' },
			days: [{ id: 'd1' }, { id: 'd2' }],
			items: [{ id: 'i1' }],
			documents: [{ id: 'doc1' }]
		});

		const fetched: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				fetched.push(url);
				return new Response(`body:${url}`, { status: 200 });
			})
		);

		const cached = await prefetchManifest(manifest, 'data');

		// Every manifest URL was requested and every OK response stored.
		expect(fetched.sort()).toEqual([...manifest].sort());
		expect(cached).toBe(manifest.length);
		for (const url of manifest) {
			const hit = await mockCaches.match(url);
			expect(hit, `expected ${url} cached`).toBeDefined();
			expect(await hit!.text()).toBe(`body:${url}`);
		}
	});

	it('is best-effort (allSettled): one failing URL does not abort the rest', async () => {
		const urls = ['/trips/p', '/trips/p/now', '/trips/p/documents'];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url === '/trips/p/now') throw new TypeError('Failed to fetch');
				return new Response('ok', { status: 200 });
			})
		);

		const cached = await prefetchManifest(urls, 'data');

		expect(cached).toBe(2); // the two reachable URLs
		expect(await mockCaches.match('/trips/p')).toBeDefined();
		expect(await mockCaches.match('/trips/p/now')).toBeUndefined();
		expect(await mockCaches.match('/trips/p/documents')).toBeDefined();
	});

	it('does NOT cache a non-ok (e.g. 404) response, and counts it as a miss', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				url.endsWith('/file')
					? new Response('gone', { status: 404 })
					: new Response('ok', { status: 200 })
			)
		);

		const cached = await prefetchManifest(['/trips/p', '/trips/p/documents/x/file'], 'data');

		expect(cached).toBe(1);
		expect(await mockCaches.match('/trips/p/documents/x/file')).toBeUndefined();
	});

	it('resolves to 0 with no fetch on an empty manifest', async () => {
		const fetchSpy = vi.fn();
		vi.stubGlobal('fetch', fetchSpy);
		expect(await prefetchManifest([], 'data')).toBe(0);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('caches nothing when fully offline (every fetch rejects)', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('offline');
			})
		);
		const cached = await prefetchManifest(['/trips/p', '/trips/p/now'], 'data');
		expect(cached).toBe(0);
		expect(await mockCaches.match('/trips/p')).toBeUndefined();
	});
});
