#!/usr/bin/env node
// #610 / ADR-0030: release Waypoint to basecamp. docs/DEPLOY_RUNBOOK.md explains
// each step and is the manual fallback.
//
//   node scripts/deploy.mjs prepare [sha] [--expect items=+3,suggestions=-3] [--dry-run]
//   node scripts/deploy.mjs live <sha> [--dry-run]
//
// `prepare` never changes the live app. `live` runs ONLY after Scott has typed
// "deploy" in chat for the version the prepare report showed him.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BLOCKING_CHECKS, dryRun, emptied, goLive, prepare } from './deploy/steps.mjs';

const HOST = process.env.WAYPOINT_DEPLOY_HOST || 'vandenwarsen@100.82.71.103';
const STACK = '/volume1/docker/stacks/waypoint';
const PUBLIC = 'https://app.vandenwarsen.com';
const BOX = readFileSync(new URL('./deploy/box.py', import.meta.url), 'utf8');

const sh = (cmd, args, opts = {}) =>
	execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts }).trim();
const git = (...args) => sh('git', args);

/** Run one box.py command on the server and return its JSON answer. */
function box(command, args = {}) {
	const quoted = `'${JSON.stringify(args).replaceAll("'", `'\\''`)}'`;
	const p = spawnSync('ssh', [HOST, `python3 - ${command} ${quoted}`], {
		input: BOX,
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024
	});
	const last = (p.stdout || '').trim().split('\n').pop();
	let answer;
	try {
		answer = JSON.parse(last);
	} catch {
		throw new Error(`server ${command}: ${(p.stderr || last || 'no answer').trim().slice(-800)}`);
	}
	if (!answer.ok) throw new Error(answer.error);
	delete answer.ok;
	return answer;
}

async function expectEdge(version) {
	const need = (cond, what) => {
		if (!cond) throw new Error(what);
	};
	const home = await fetch(`${PUBLIC}/`, { redirect: 'manual' });
	need([200, 303].includes(home.status), `home answered ${home.status}`);
	for (const h of [
		'x-content-type-options',
		'x-frame-options',
		'strict-transport-security',
		'referrer-policy',
		'permissions-policy'
	]) {
		need(home.headers.has(h), `header ${h} is missing`);
	}
	const token = await fetch(`${PUBLIC}/oauth/token`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: 'grant_type=refresh_token&refresh_token=x'
	});
	const body = await token.text();
	need(body.includes('invalid_grant'), `token endpoint answered ${token.status}`);
	const meta = await (await fetch(`${PUBLIC}/.well-known/oauth-authorization-server`)).json();
	need(meta.client_id_metadata_document_supported === true, 'connector metadata is wrong');
	const mcp = await fetch(`${PUBLIC}/mcp`, { method: 'POST' });
	need(mcp.status === 401, `/mcp answered ${mcp.status}, not 401`);
	const built = await (await fetch(`${PUBLIC}/_app/version.json`)).json();
	need(built.version === version, `live version is ${built.version}, not ${version}`);
}

function parseExpect(text = '') {
	return Object.fromEntries(
		text
			.split(',')
			.filter(Boolean)
			.map((pair) => {
				const [table, n] = pair.split('=');
				if (!table || !Number.isInteger(Number(n))) throw new Error(`bad --expect "${pair}"`);
				return [table, Number(n)];
			})
	);
}

const versionAt = (sha) => JSON.parse(git('show', `${sha}:package.json`)).version;

const prepareOps = {
	tree: () => {
		if (git('status', '--porcelain')) throw new Error('uncommitted changes');
	},
	onMain: ({ sha }) => {
		git('fetch', '--quiet', '--tags', 'origin');
		git('merge-base', '--is-ancestor', sha, 'origin/main');
	},
	checks: ({ sha }) => {
		const runs = JSON.parse(
			sh('gh', ['api', `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`])
		).check_runs;
		for (const name of BLOCKING_CHECKS) {
			const run = runs.find((r) => r.name === name);
			if (run?.conclusion !== 'success') {
				throw new Error(`"${name}" is ${run?.conclusion ?? run?.status ?? 'missing'}`);
			}
		}
	},
	version: ({ sha }) => {
		const versionNumber = versionAt(sha);
		if (git('tag', '-l', `v${versionNumber}`)) {
			throw new Error(`v${versionNumber} is already tagged: bump package.json`);
		}
		const last = git('describe', '--tags', '--abbrev=0', sha);
		const contents = git('log', '--first-parent', '--format=- %s%n%b', `${last}..${sha}`)
			.split('\n')
			.filter((l) => l.trim() && !/^(Co-Authored|🤖)/.test(l))
			.filter((l) => l.startsWith('- ') || /#\d+/.test(l))
			.join('\n');
		return { versionNumber, contents: contents || `- changes since ${last}` };
	},
	preflight: () => box('preflight'),
	backup: ({ sha }) => box('backup', { sha }),
	send: ({ sha }) => {
		const dir = `${STACK}/releases/${sha}`;
		// A fresh directory each time, so nothing deleted from the repo lingers.
		sh('bash', [
			'-c',
			`set -o pipefail; git archive --format=tar ${sha} | ssh ${HOST} 'mkdir -p ${dir} && if [ -e ${dir}/src ]; then mv ${dir}/src ${dir}/src_old_$(date +%s); fi && mkdir ${dir}/src && tar -xf - -C ${dir}/src'`
		]);
		const local = git('ls-tree', '-r', '--name-only', sha).split('\n').length;
		const remote = Number(sh('ssh', [HOST, `find ${dir}/src -type f -o -type l | wc -l`]));
		if (local !== remote) throw new Error(`server has ${remote} files, expected ${local}`);
	},
	build: ({ sha }) => box('build', { sha }),
	rehearse: ({ sha, backup, versionNumber, expect }) =>
		box('rehearse', { sha, backup, version: versionNumber, expect })
};

const liveOps = {
	prepared: ({ sha }) => {
		const { version } = box('check-prepared', { sha });
		return { versionNumber: version };
	},
	backup: ({ sha }) => box('backup', { sha }),
	countsBefore: () => ({ before: box('counts').counts }),
	switch: ({ sha }) => box('switch', { sha }),
	verify: () => box('verify'),
	edge: ({ versionNumber }) => expectEdge(versionNumber),
	otp: () => {
		box('otp', { email: process.env.WAYPOINT_DEPLOY_EMAIL || git('config', 'user.email') });
	},
	countsAfter: ({ before }) => {
		const gone = emptied(before, box('counts').counts);
		if (gone.length) throw new Error(`now empty: ${gone.join(', ')}`);
	},
	back: ({ sha }) => box('back', { sha }),
	tag: ({ sha, versionNumber }) => {
		git('tag', '-a', `v${versionNumber}`, sha, '-m', `Waypoint ${versionNumber}`);
		git('push', 'origin', `v${versionNumber}`);
	},
	cleanup: () => box('cleanup')
};

async function main() {
	const argv = process.argv.slice(2);
	const dry = argv.includes('--dry-run');
	const expectAt = argv.indexOf('--expect');
	const expect = parseExpect(expectAt >= 0 ? argv.splice(expectAt, 2)[1] : '');
	const [mode, ref] = argv.filter((a) => !a.startsWith('--'));

	if (mode !== 'prepare' && mode !== 'live') {
		console.error('usage: deploy.mjs prepare [sha] | live <sha>  [--dry-run]');
		process.exit(2);
	}
	// "live" never guesses: it takes the version Scott was shown.
	if (mode === 'live' && !ref) {
		console.error('live needs the sha from the prepare report');
		process.exit(2);
	}
	if (dry) {
		console.log(`Dry run of ${mode}: nothing is changed.\n${dryRun(mode)}`);
		return;
	}
	const sha = git('rev-parse', '--verify', `${ref || 'origin/main'}^{commit}`);
	const result =
		mode === 'prepare'
			? await prepare(prepareOps, { sha, expect }, console.log)
			: await goLive(liveOps, { sha }, console.log);
	console.log(`\n${result.report}`);
	process.exit(result.ok ? 0 : 1);
}

await main();
