// #568 — the server-wide switch: with MCP_WRITES=off the write tools are neither
// listed nor callable. Starts its own app server on the build the suite already
// made, against the same PocketBase.
import { spawn, type ChildProcess } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { connect } from './mcp-helpers';
import { MCP_EMAILS, seedMcpTrips } from './mcp-seed';
import { e2ePort } from './e2e-env';

const PORT = e2ePort() + 100;
const OFF = `http://localhost:${PORT}`;
const WRITE_TOOLS = ['propose_changes', 'commit_changes', 'revert_change'];

let server: ChildProcess;
let token = '';

async function rpc(method: string, params: Record<string, unknown> = {}) {
	const res = await fetch(`${OFF}/mcp`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
	});
	return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

test.beforeAll(async () => {
	await seedMcpTrips();
	token = (await connect(MCP_EMAILS.owner)).access;
	server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], {
		env: { ...process.env, MCP_WRITES: 'off' },
		stdio: 'ignore'
	});
	await expect
		.poll(
			async () =>
				fetch(OFF).then(
					() => true,
					() => false
				),
			{ timeout: 20000 }
		)
		.toBe(true);
});

test.afterAll(() => {
	server?.kill();
});

test('MCP_WRITES=off: write tools are not listed, and a direct call is refused', async () => {
	const list = await rpc('tools/list');
	const names = (list.json.result.tools as { name: string }[]).map((t) => t.name);
	expect(names, 'the read tools are still there').toContain('get_trip');
	for (const tool of WRITE_TOOLS) {
		expect(names).not.toContain(tool);
		const call = await rpc('tools/call', { name: tool, arguments: {} });
		const refused = Boolean(call.json.error) || call.json.result?.isError === true;
		expect(refused, `${tool}: ${JSON.stringify(call.json)}`).toBe(true);
		expect(JSON.stringify(call.json)).toMatch(/not found|unknown/i);
	}
});
