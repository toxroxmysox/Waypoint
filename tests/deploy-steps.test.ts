// #610: the list of steps, with a stand-in for git, GitHub and the server.
import { describe, expect, it } from 'vitest';
import {
	AFTER_LIVE,
	LIVE,
	PREPARE,
	dryRun,
	emptied,
	goLive,
	prepare
} from '../scripts/deploy/steps.mjs';

type Ctx = Record<string, unknown>;

function standIn(failAt: string[] = [], answers: Record<string, Ctx> = {}) {
	const calls: string[] = [];
	const ids = [...PREPARE, ...LIVE, ...AFTER_LIVE].map(([id]) => id).concat('back');
	const ops = Object.fromEntries(
		ids.map((id) => [
			id,
			() => {
				calls.push(id);
				if (failAt.includes(id)) throw new Error(`${id} broke`);
				return answers[id];
			}
		])
	);
	return { ops, calls };
}

const facts = () => ({ sha: 'abcdef1234567', versionNumber: '3.5.0', contents: '- a thing' });

describe('prepare', () => {
	it('runs every step in order and reports, without going live', async () => {
		const { ops, calls } = standIn([], {
			backup: { backup: 'deploy_x.zip' },
			rehearse: { changes: { items: 3, suggestions: -3 }, warnings: ['look at rules'] }
		});
		const r = await prepare(ops, facts());
		expect(r.ok).toBe(true);
		expect(calls).toEqual(PREPARE.map(([id]) => id));
		expect(r.report).toContain('items +3, suggestions -3');
		expect(r.report).toContain('look at rules');
		expect(r.report).toContain('Say "deploy"');
	});

	it.each(PREPARE.map(([id]) => id))('stops at a failing %s', async (bad) => {
		const { ops, calls } = standIn([bad]);
		const r = await prepare(ops, facts());
		expect(r.ok).toBe(false);
		expect(calls.at(-1)).toBe(bad);
		expect(r.report).toContain('The live app was not changed');
		expect(r.report).not.toContain('Say "deploy"');
	});
});

describe('go live', () => {
	it('switches, verifies, tags, then cleans up', async () => {
		const { ops, calls } = standIn([], { cleanup: { notMadeByScript: ['repo_prev_old'] } });
		const r = await goLive(ops, facts());
		expect(r.ok).toBe(true);
		expect(calls).toEqual([...LIVE, ...AFTER_LIVE].map(([id]) => id));
		expect(r.report).toContain('repo_prev_old');
	});

	// An unprepared or changed version fails `prepared`.
	it.each(['prepared', 'backup', 'countsBefore'])('changes nothing when %s fails', async (bad) => {
		const { ops, calls } = standIn([bad]);
		const r = await goLive(ops, facts());
		expect(r.report).toContain('The live app was not changed');
		expect(calls).not.toContain('switch');
		expect(calls).not.toContain('back');
	});

	it.each(['switch', 'verify', 'edge', 'otp', 'countsAfter'])(
		'goes back when %s fails, and never tags',
		async (bad) => {
			const { ops, calls } = standIn([bad], { backup: { backup: 'deploy_x.zip' } });
			const r = await goLive(ops, facts());
			expect(r.ok).toBe(false);
			expect(calls.at(-1)).toBe('back');
			expect(calls).not.toContain('tag');
			expect(r.report).toContain('Put back');
			expect(r.report).toContain('deploy_x.zip');
			expect(r.report).toContain('database was NOT restored');
		}
	);

	it('says so loudly when going back fails too', async () => {
		const { ops } = standIn(['verify', 'back']);
		const r = await goLive(ops, facts());
		expect(r.report).toContain('NOT PUT BACK');
	});

	it.each(['tag', 'cleanup'])('keeps the release live when %s fails', async (bad) => {
		const { ops, calls } = standIn([bad]);
		const r = await goLive(ops, facts());
		expect(r.ok).toBe(true);
		expect(calls).not.toContain('back');
		expect(r.report).toContain(`${bad} broke`);
	});
});

it('fails only a table that had data and is now empty', () => {
	expect(emptied({ a: 5, b: 1, c: 0 }, { a: 4, b: 0, c: 0 })).toEqual(['b']);
	expect(emptied({ a: 1 }, {})).toEqual(['a']);
	// Emptying that was rehearsed and shown is not a failure.
	expect(emptied({ s: 3 }, { s: 0 }, { s: -3 })).toEqual([]);
	expect(emptied({ s: 5 }, { s: 0 }, { s: -3 })).toEqual(['s']);
});

it('dry run lists every step', () => {
	expect(dryRun('prepare').split('\n')).toHaveLength(PREPARE.length);
	expect(dryRun('live').split('\n')).toHaveLength(LIVE.length + AFTER_LIVE.length);
});
