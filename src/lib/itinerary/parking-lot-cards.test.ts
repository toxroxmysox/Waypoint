import { describe, it, expect } from 'vitest';
import { parkingLotCards, type CardVote } from './parking-lot-cards';
import type { Item } from './types';
import type { VoteValue } from '../group-input/types';

const item = (over: Partial<Item>) =>
	({ id: 'i1', title: 'Item', status: 'unplanned', sort_order: 0, ...over }) as Item;

const votes = (...values: VoteValue[]): CardVote[] =>
	values.map((value, i) => ({ id: `v${i}`, value, member: `m${i}` }));

describe('parkingLotCards', () => {
	it('sorts by vote score, ties by sort_order', () => {
		const cards = parkingLotCards(
			[
				item({ id: 'a', sort_order: 2 }),
				item({ id: 'b', sort_order: 1 }),
				item({ id: 'c', sort_order: 3 })
			],
			{ c: votes('love') }
		);
		expect(cards.map((c) => c.id)).toEqual(['c', 'b', 'a']);
		expect(cards[0].votes).toHaveLength(1);
		expect(cards[1].votes).toEqual([]);
	});

	it('leaves its inputs alone', () => {
		const items = [item({ id: 'a', sort_order: 2 }), item({ id: 'b', sort_order: 1 })];
		parkingLotCards(items);
		expect(items.map((i) => i.id)).toEqual(['a', 'b']);
	});
});
