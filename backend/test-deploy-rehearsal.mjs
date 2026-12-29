// #610 / ADR-0030: the release rehearsal (scripts/deploy/box.py) on throwaway
// data: a good database change, one that loses rows, one the old version can't
// run on, one that won't apply, and the repo's own migrations and hooks.
// Run: bash scripts/backend-harnesses.sh deploy-rehearsal (needs python3).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const PB = process.env.PB_BIN || join(root, 'backend/pocketbase');
const PORT = process.env.PB_PORT || '8097';
const work = mkdtempSync(join(tmpdir(), 'rehearsal-'));

const BASE = `migrate((app) => {
	const things = new Collection({ name: 'things', type: 'base', fields: [
		{ name: 'title', type: 'text' }, { name: 'note', type: 'text' } ] });
	app.save(things);
	for (const t of ['a', 'b', 'c']) {
		const r = new Record(things); r.set('title', t); app.save(r);
	}
});`;

function version(name, migrations) {
	const dir = join(work, name);
	mkdirSync(join(dir, 'pb_migrations'), { recursive: true });
	mkdirSync(join(dir, 'pb_hooks'));
	migrations.forEach((body, i) =>
		writeFileSync(join(dir, 'pb_migrations', `000${i + 1}_m.js`), body)
	);
	return dir;
}

const change = (body) => `migrate((app) => { ${body} });`;
const old = version('old', [BASE]);

function data(name, from) {
	const dir = join(work, `data-${name}`);
	execFileSync(
		PB,
		['migrate', 'up', '--dir', dir, '--migrationsDir', join(from, 'pb_migrations')],
		{
			stdio: 'ignore'
		}
	);
	// Without a superuser, every boot opens PocketBase's installer in a browser tab.
	execFileSync(PB, ['superuser', 'upsert', 'admin@e2e.test', 'e2eAdminPass123', '--dir', dir], {
		stdio: 'ignore'
	});
	return dir;
}

function rehearse(name, next, expect = {}, from = old, removes = []) {
	const p = spawnSync(
		'python3',
		[
			join(root, 'scripts/deploy/box.py'),
			'rehearse-local',
			data(name, from),
			next,
			from,
			PB,
			PORT,
			JSON.stringify(expect),
			...removes
		],
		{ encoding: 'utf8' }
	);
	return JSON.parse(p.stdout.trim().split('\n').pop() || '{"error":"no output"}');
}

let failed = 0;
function check(label, ok, got) {
	console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — got ${JSON.stringify(got)}`}`);
	if (!ok) failed++;
}

const good = version('good', [
	BASE,
	change(`const c = app.findCollectionByNameOrId('things');
		c.fields.add(new TextField({ name: 'extra' })); app.save(c);`)
]);
let r = rehearse('good', good);
check('a good change passes', r.ok === true, r);

const loses = version('loses', [
	BASE,
	change(`app.delete(app.findFirstRecordByFilter('things', "title = 'a'"));`)
]);
r = rehearse('loses', loses);
check('lost rows fail', r.ok === false && r.error.includes('things changed by -1'), r);
r = rehearse('loses-expected', loses, { things: -1 });
check('lost rows pass once explained', r.ok === true && r.changes.things === -1, r);

const drops = version('drops', [
	BASE,
	change(`const c = app.findCollectionByNameOrId('things');
		c.fields.removeByName('note'); app.save(c);`)
]);
r = rehearse('drops', drops);
check('removing a field fails', r.ok === false && r.error.includes('things.note is gone'), r);

r = rehearse('drops-declared', drops, {}, old, ['things.note']);
check('a declared removal passes (second half of a split)', r.ok === true, r);

const requires = version('requires', [
	BASE,
	change(`const c = app.findCollectionByNameOrId('things');
		c.fields.add(new TextField({ name: 'owner', required: true })); app.save(c);`)
]);
r = rehearse('requires', requires);
check('a new required field fails', r.ok === false && r.error.includes('new required field'), r);

const broken = version('broken', [BASE, change(`app.findCollectionByNameOrId('nope');`)]);
r = rehearse('broken', broken);
check('a migration that will not apply fails', r.ok === false, r);

const real = join(work, 'real');
cpSync(join(root, 'backend/pb_migrations'), join(real, 'pb_migrations'), { recursive: true });
cpSync(join(root, 'backend/pb_hooks'), join(real, 'pb_hooks'), { recursive: true });
r = rehearse('real', real, {}, real);
check("the repo's own migrations and hooks start cleanly with no env", r.ok === true, r);

rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\n8/8');
process.exit(failed ? 1 : 0);
