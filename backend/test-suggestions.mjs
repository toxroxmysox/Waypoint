#!/usr/bin/env node
// #608 / ADR-0029: travelers add items directly, credited to themselves;
// viewers and non-members can't; comments work as before.
// Requires: PocketBase on $PUBLIC_PB_URL, WAYPOINT_DEV_MODE=true, E2E_TEST_EMAILS set.

import { config } from 'dotenv';
config({ path: '.env.local' });
config({ path: '.env' });

const BASE = process.env.PUBLIC_PB_URL || 'http://127.0.0.1:8090';

const EMAILS = {
	owner: 'rules-owner@e2e.test',
	co_owner: 'rules-coowner@e2e.test',
	traveler: 'rules-traveler@e2e.test',
	viewer: 'rules-viewer@e2e.test',
	non_member: 'rules-nonmember@e2e.test'
};

let passed = 0;
let failed = 0;

function pass(label) {
	console.log('  PASS ', label);
	passed++;
}
function fail(label, detail) {
	console.error('  FAIL ', label, detail ? `(${detail})` : '');
	failed++;
}

async function bypass(email) {
	const res = await fetch(`${BASE}/api/dev/auth-bypass`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email })
	});
	if (!res.ok) throw new Error(`bypass failed for ${email}: ${res.status}`);
	const { token } = await res.json();
	return token;
}

async function api(method, path, body, token) {
	const res = await fetch(`${BASE}${path}`, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: 'Bearer ' + token } : {})
		},
		body: body ? JSON.stringify(body) : undefined
	});
	let json = null;
	try {
		json = await res.json();
	} catch (_) {}
	return { status: res.status, json };
}

// ─── setup ──────────────────────────────────────────────────────────────────

const tokens = {};
for (const [role, email] of Object.entries(EMAILS)) {
	tokens[role] = await bypass(email);
}

const fixtureRes = await api('POST', '/api/dev/rules-fixture', { emails: EMAILS }, tokens.owner);
if (fixtureRes.status !== 200) {
	console.error('FATAL: fixture creation failed', fixtureRes.status, fixtureRes.json);
	process.exit(1);
}
const { tripId, memberIds } = fixtureRes.json;

// ─── helpers ────────────────────────────────────────────────────────────────

const days = (
	await api(
		'GET',
		`/api/collections/days/records?filter=${encodeURIComponent(`trip="${tripId}"`)}&sort=date`,
		null,
		tokens.owner
	)
).json.items;
const phaseId = days[0].phases[0];

const add = (role, extra) =>
	api(
		'POST',
		'/api/collections/items/records',
		{ trip: tripId, phase: phaseId, type: 'activity', title: `Added by ${role}`, ...extra },
		tokens[role]
	);

function check(label, ok, r) {
	ok ? pass(label) : fail(label, `${r.status} ${JSON.stringify(r.json)}`);
}

console.log('\n[traveler adds]');
{
	const idea = await add('traveler', {});
	check(
		'traveler adds an idea, credited to them',
		idea.status === 200 &&
			idea.json.created_by === memberIds.traveler &&
			idea.json.status === 'unplanned',
		idea
	);
	const dated = await add('traveler', { day: days[0].id, status: 'unplanned' });
	check(
		'a day puts it on the plan',
		dated.status === 200 && dated.json.status === 'planned',
		dated
	);
	const edit = await api(
		'PATCH',
		`/api/collections/items/records/${idea.json.id}`,
		{ title: 'Renamed' },
		tokens.traveler
	);
	check('traveler edits their own item', edit.status === 200, edit);
	const del = await api(
		'DELETE',
		`/api/collections/items/records/${idea.json.id}`,
		null,
		tokens.traveler
	);
	check('traveler cannot delete it', del.status === 403, del);

	const other = await add('traveler', { created_by: memberIds.owner });
	check('traveler cannot credit someone else', other.status === 403, other);
	for (const status of ['done', 'considered']) {
		const r = await add('traveler', { status, created_by: memberIds.traveler });
		check(`traveler cannot add a ${status} item`, r.status === 403, r);
	}
}

console.log('\n[refused]');
for (const role of ['viewer', 'non_member']) {
	const r = await add(role, {});
	check(`${role} cannot add an item`, r.status === 403 || r.status === 400, r);
}

console.log('\n[the queue is gone]');
for (const [method, path] of [
	['POST', '/api/suggestions/create'],
	['GET', `/api/suggestions/list?trip_id=${tripId}`],
	['POST', '/api/suggestions/review'],
	['POST', '/api/suggestions/update']
]) {
	const r = await api(method, path, method === 'GET' ? null : {}, tokens.owner);
	check(`${path.split('?')[0]} → 404`, r.status === 404, r);
}

console.log('\n[rollback safety]');
{
	const me = JSON.parse(Buffer.from(tokens.owner.split('.')[1], 'base64url').toString()).id;
	const r = await api(
		'POST',
		'/api/collections/trips/records',
		{ slug: `harness-rollback-${Date.now()}`, title: 'Rollback', created_by: me },
		tokens.owner
	);
	check(
		'a new trip stores auto-approve on for the previous version',
		r.status === 200 && r.json.auto_approve_suggestions === true,
		r
	);
}

console.log('\n[comments]');
{
	const item = (await add('owner', { created_by: memberIds.owner })).json;
	for (const role of ['owner', 'traveler', 'viewer']) {
		const r = await api(
			'POST',
			'/api/comments/add',
			{ item_id: item.id, comment_text: `from ${role}` },
			tokens[role]
		);
		check(`${role} comments`, r.status === 200 && !!r.json.comment_id, r);
	}
	const nm = await api(
		'POST',
		'/api/comments/add',
		{ item_id: item.id, comment_text: 'x' },
		tokens.non_member
	);
	check('non-member cannot comment', nm.status === 403, nm);
	const list = await api(
		'GET',
		`/api/collections/suggestions/records?filter=${encodeURIComponent(
			`target_item="${item.id}" && target_type="comment"`
		)}`,
		null,
		tokens.viewer
	);
	check('a member reads them', list.json?.totalItems === 3, list);
}

// ─── summary ─────────────────────────────────────────────────────────────────

console.log(`\n${'─'.repeat(50)}`);
console.log(`Suggestions harness: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
