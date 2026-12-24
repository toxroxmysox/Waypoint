// #610 / ADR-0030: what runs, in what order, and what the report says. Everything
// that touches git, GitHub or the server comes in through `ops`, so the test can
// stand in for all of it.

/** Checks that must be green on the commit (CI's blocking jobs). */
export const BLOCKING_CHECKS = ['check + unit tests', 'lint', 'PocketBase harnesses'];

export const PREPARE = [
	['tree', 'working tree is clean'],
	['onMain', 'commit is on origin/main'],
	['checks', `blocking checks are green: ${BLOCKING_CHECKS.join(', ')}`],
	['version', 'version is not tagged yet'],
	['preflight', 'server has disk and memory to spare, live app healthy'],
	['backup', 'back up the live data and confirm the backup opens'],
	['send', 'send the source to the server'],
	['build', 'build the new version on the server (live app untouched)'],
	['rehearse', 'rehearse on a copy of the backup: no network, no secrets']
];

export const LIVE = [
	['prepared', 'this exact version was prepared and nothing changed since'],
	['backup', 'back up the live data again'],
	['countsBefore', 'count rows'],
	['switch', 'switch to the new version'],
	['verify', 'container healthy and boot log clean'],
	['edge', 'public site: security headers, AI connector, version number'],
	['otp', 'mail service accepts a login code'],
	['countsAfter', 'no table that had data is now empty']
];

export const AFTER_LIVE = [
	['tag', 'tag the release'],
	['cleanup', 'keep the newest five backups and versions']
];

export const RESTORE_STEPS = `The database was NOT restored. Only if data looks wrong:
  1. Open the PocketBase admin (tailnet only) > Settings > Backups.
  2. Restore the backup named above. Anything saved since it was taken is lost.`;

/**
 * A step takes the facts so far and may return more of them.
 * @typedef {Record<string, any>} Ctx
 * @typedef {Record<string, (ctx: Ctx) => any>} Ops
 * @typedef {(line: string) => void} Log
 */

/** @param {string[][]} steps @param {Ops} ops @param {Ctx} ctx @param {Log} log */
async function runSteps(steps, ops, ctx, log) {
	for (const [id, text] of steps) {
		log(`• ${text}`);
		try {
			Object.assign(ctx, await ops[id](ctx));
		} catch (err) {
			return { id, text, error: err instanceof Error ? err.message : String(err) };
		}
	}
	return null;
}

/** @param {'prepare' | 'live'} mode */
export function dryRun(mode) {
	const list = mode === 'prepare' ? PREPARE : [...LIVE, ...AFTER_LIVE];
	return list.map(([, text], i) => `${i + 1}. ${text}`).join('\n');
}

/** @param {Ops} ops @param {Ctx} ctx @param {Log} [log] */
export async function prepare(ops, ctx, log = (/** @type {string} */ _line) => {}) {
	const failed = await runSteps(PREPARE, ops, ctx, log);
	if (failed) {
		return {
			ok: false,
			report: `NOT PREPARED. Failed: ${failed.text}\n${failed.error}\nThe live app was not changed.`
		};
	}
	const changes = Object.entries(ctx.changes ?? {});
	const lines = [
		`Ready: Waypoint ${ctx.versionNumber} (${ctx.sha.slice(0, 7)}). Not live.`,
		`In it:\n${ctx.contents}`,
		'Tested: CI blocking checks, a build on the server, a rehearsal on a copy of your data.',
		changes.length
			? `Your data: ${changes.map(([t, n]) => `${t} ${n > 0 ? '+' : ''}${n}`).join(', ')}`
			: 'Your data: no row counts change.',
		...(ctx.removes?.length
			? [`Removes: ${ctx.removes.join(', ')} (the live version must no longer read these).`]
			: []),
		...(ctx.warnings ?? []).map((/** @type {string} */ w) => `Check: ${w}`),
		`Backup: ${ctx.backup}`,
		'Say "deploy" to put exactly this version live.'
	];
	return { ok: true, report: lines.join('\n') };
}

/** @param {Ops} ops @param {Ctx} ctx @param {Log} [log] */
export async function goLive(ops, ctx, log = (/** @type {string} */ _line) => {}) {
	const failed = await runSteps(LIVE, ops, ctx, log);
	if (failed) {
		const switched =
			LIVE.findIndex(([id]) => id === failed.id) >= LIVE.findIndex(([id]) => id === 'switch');
		if (!switched) {
			return {
				ok: false,
				report: `NOT DEPLOYED. Failed: ${failed.text}\n${failed.error}\nThe live app was not changed.`
			};
		}
		log('• going back to the previous version');
		try {
			await ops.back(ctx);
		} catch (err) {
			return {
				ok: false,
				report: `NOT PUT BACK. The live app may be broken.\nFailed: ${failed.text}: ${failed.error}\nGoing back also failed: ${err instanceof Error ? err.message : err}\nBackup: ${ctx.backup}\n${RESTORE_STEPS}`
			};
		}
		return {
			ok: false,
			report: `Put back to the previous version.\nWhy: ${failed.text}: ${failed.error}\nBackup: ${ctx.backup}\n${RESTORE_STEPS}`
		};
	}
	// The release is good from here: a problem is reported, never undone.
	const late = await runSteps(AFTER_LIVE, ops, ctx, log);
	const lines = [`Live: Waypoint ${ctx.versionNumber} (${ctx.sha.slice(0, 7)}).`];
	if (late) lines.push(`But this failed and needs doing by hand: ${late.text}: ${late.error}`);
	if (ctx.notMadeByScript?.length) {
		lines.push(`Old copies this script did not make: ${ctx.notMadeByScript.join(', ')}`);
	}
	return { ok: true, report: lines.join('\n') };
}

/** Live counts are relaxed (people use the app): only an emptied table fails. */
/** @param {Record<string, number>} before @param {Record<string, number>} after @param {Record<string, number>} [expect] */
export function emptied(before, after, expect = {}) {
	// A table the release was meant to empty (and was shown doing so) is fine.
	return Object.keys(before).filter(
		(t) => before[t] > 0 && !after[t] && before[t] + (expect[t] ?? 0) > 0
	);
}
