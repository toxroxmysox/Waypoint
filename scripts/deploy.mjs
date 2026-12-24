#!/usr/bin/env node
// #610 / ADR-0030: release Waypoint to basecamp. docs/DEPLOY_RUNBOOK.md explains
// each step and is the manual fallback.
//
//   node scripts/deploy.mjs prepare [sha] [--expect items=+3,suggestions=-3] [--removes things.note] [--dry-run]
//   node scripts/deploy.mjs live <sha> [--dry-run]
//   node scripts/deploy.mjs back <sha>      (only if `live` was interrupted)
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

// A hung tailnet connection must end, not sit there.
const SSH = ['-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=8', HOST];

const sh = (cmd, args, opts = {}) =>
	execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts }).trim();
const git = (...args) => sh('git', args);

/** Run one box.py command on the server and return its JSON answer. */
function box(command, args = {}) {
	const quoted = `'${JSON.stringify(args).replaceAll("'", `'\\''`)}'`;
	const p = spawnSync('ssh', [...SSH, `python3 - ${command} ${quoted}`], {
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
	need(home.headers.get('x-content-type-options') === 'nosniff', 'nosniff is missing');
	need(home.headers.get('x-frame-options') === 'DENY', 'X-Frame-Options is not DENY');
	for (const h of ['strict-transport-security', 'referrer-policy', 'permissions-policy']) {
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
			`set -o pipefail; git archive --format=tar ${sha} | ssh ${SSH.join(' ')} 'mkdir -p ${dir} && rm -f ${dir}/manifest.json && if [ -e ${dir}/src ]; then mv ${dir}/src ${dir}/src_old_$(date +%s); fi && mkdir ${dir}/src && tar -xf - -C ${dir}/src'`
		]);
		const local = git('ls-tree', '-r', '--name-only', sha).split('\n').length;
		const remote = Number(sh('ssh', [...SSH, `find ${dir}/src -type f -o -type l | wc -l`]));
		if (local !== remote) throw new Error(`server has ${remote} files, expected ${local}`);
	},
	build: ({ sha }) => box('build', { sha }),
	rehearse: ({ sha, backup, versionNumber, expect, removes }) =>
		box('rehearse', { sha, backup, version: versionNumber, expect, removes })
};

const liveOps = {
	prepared: ({ sha }) => {
		const { version, expect } = box('check-prepared', { sha });
		return { versionNumber: version, expect };
	},
	backup: ({ sha }) => box('backup', { sha }),
	countsBefore: () => ({ before: box('counts').counts }),
	switch: ({ sha }) => box('switch', { sha }),
	verify: () => box('verify'),
	edge: ({ versionNumber }) => expectEdge(versionNumber),
	otp: () => {
		box('otp', { email: process.env.WAYPOINT_DEPLOY_EMAIL || git('config', 'user.email') });
	},
	countsAfter: ({ before, expect }) => {
		const gone = emptied(before, box('counts').counts, expect);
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
	const removesAt = argv.indexOf('--removes');
	const removes = removesAt >= 0 ? argv.splice(removesAt, 2)[1].split(',') : [];
	const [mode, ref] = argv.filter((a) => !a.startsWith('--'));

	if (!['prepare', 'live', 'back'].includes(mode)) {
		console.error('usage: deploy.mjs prepare [sha] | live <sha> | back <sha>  [--dry-run]');
		process.exit(2);
	}
	// "live" never guesses: it takes the version Scott was shown.
	if (mode !== 'prepare' && !ref) {
		console.error(`${mode} needs the sha from the prepare report`);
		process.exit(2);
	}
	if (mode === 'back') {
		if (dry) return console.log('Dry run of back: nothing is changed.\n1. previous version again');
		liveOps.back({ sha: git('rev-parse', '--verify', `${ref}^{commit}`) });
		return console.log('Put back. The database was not restored.');
	}
	if (dry) {
		console.log(`Dry run of ${mode}: nothing is changed.\n${dryRun(mode)}`);
		return;
	}
	const sha = git('rev-parse', '--verify', `${ref || 'origin/main'}^{commit}`);
	const result =
		mode === 'prepare'
			? await prepare(prepareOps, { sha, expect, removes }, console.log)
			: await goLive(liveOps, { sha }, console.log);
	console.log(`\n${result.report}`);
	process.exit(result.ok ? 0 : 1);
}

await main();
