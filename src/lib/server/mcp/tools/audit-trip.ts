import { z } from 'zod';
import type { Task } from '$lib/types';
import type { Expense, MoneyUnitRecord, Settlement } from '$lib/money/types';
import { unitDebts } from '$lib/money/money-units';
import { formatDayDate } from '$lib/shell/format';
import { resolveTrip, type McpContext } from '../context';
import { loadMembers } from './get-trip';
import { loadTripDays, loadTripItems } from '../day-data';
import { auditTrip, isOver, type AuditGap, type CodeDoc } from '../audit';
import { offTrip, result, type Card } from '../present';
import type { ToolDef } from './types';

const LABEL: Record<AuditGap['kind'], { emoji: string; tag: string }> = {
	no_lodging: { emoji: '🛏️', tag: 'night without lodging' },
	unbooked: { emoji: '📌', tag: 'not booked yet' },
	flight_no_code: { emoji: '✈️', tag: 'no confirmation code' },
	overlap: { emoji: '⏱️', tag: 'times overlap' },
	unplaced_idea: { emoji: '💡', tag: 'idea not on a day' },
	open_task: { emoji: '☑️', tag: 'open task' },
	unrated: { emoji: '⭐', tag: 'not rated' },
	no_memories: { emoji: '📷', tag: 'wrap-up' },
	open_balance: { emoji: '⚖️', tag: 'see get_money' }
};
const ORDER = Object.keys(LABEL) as AuditGap['kind'][];

/** What the wrap-up still needs, read only once a trip is over (#609). */
async function wrapUpCounts(ctx: McpContext, tripId: string) {
	const pb = ctx.pb;
	const byTrip = pb.filter('trip = {:t}', { t: tripId });
	const [memories, expenses, settlements, units, members] = await Promise.all([
		pb.collection('memories').getList(1, 1, { filter: byTrip, fields: 'id', requestKey: null }),
		pb.collection('expenses').getFullList<Expense>({ filter: byTrip, requestKey: null }),
		pb.collection('settlements').getFullList<Settlement>({ filter: byTrip, requestKey: null }),
		pb.collection('money_units').getFullList<MoneyUnitRecord>({ filter: byTrip, requestKey: null }),
		loadMembers(ctx, tripId)
	]);
	const edges = unitDebts(
		expenses,
		settlements,
		units.map((u) => ({ id: u.id, members: u.members, budget_usd: u.budget_usd })),
		members.map((m) => m.id)
	);
	return { memoryCount: memories.totalItems, openPayments: edges.length };
}

export const auditTripTool: ToolDef = {
	name: 'audit_trip',
	title: "What's missing",
	description:
		'Gaps Waypoint can see on a trip: nights without lodging, items that still need booking, flights without a confirmation code, ' +
		'overlapping times, ideas not yet on a day, and open tasks. For a finished trip it reports only what is left of the ' +
		'wrap-up: unrated activities, missing memories, open balances and unused ideas.',
	inputSchema: { trip: z.string().describe('Trip slug, or part of its title') },
	async run(ctx, { trip: ref }: { trip: string }) {
		const t = await resolveTrip(ctx, ref);
		if (!t.open) return offTrip(t.trip);
		const pb = ctx.pb;
		const [days, items, codeDocs, tasks] = await Promise.all([
			loadTripDays(ctx, t.trip),
			loadTripItems(ctx, t.trip),
			pb.collection('documents').getFullList<CodeDoc>({
				filter: pb.filter('trip = {:t} && kind = "code"', { t: t.trip.id }),
				fields: 'item,kind,code_label,code_value',
				requestKey: null
			}),
			pb.collection('tasks').getFullList<Task>({
				filter: pb.filter('checklist.trip = {:t}', { t: t.trip.id }),
				fields: 'id,checklist,title,checked,assignee,order',
				requestKey: null
			})
		]);
		const wrapUp = isOver(t.trip) ? await wrapUpCounts(ctx, t.trip.id) : {};
		const gaps = auditTrip({ trip: t.trip, days, items, codeDocs, tasks, ...wrapUp }).sort(
			(a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)
		);
		const cards: Card[] = gaps.map((g) => ({
			emoji: LABEL[g.kind].emoji,
			title: g.title,
			tag: LABEL[g.kind].tag,
			lines: [g.date ? formatDayDate(g.date) : '', g.itemId ? `id: ${g.itemId}` : ''].filter(
				Boolean
			)
		}));
		return result(
			`What's missing · ${t.trip.title}`,
			cards,
			cards.length ? {} : { note: 'Nothing missing that Waypoint can see.' }
		);
	}
};
