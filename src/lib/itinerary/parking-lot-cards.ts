// The testable core of a parking lot's read side: a phase's unplanned [[Item]]s
// as ONE ordered, vote-tagged card list, by the vote-score order in voting.ts
// (score desc, ties by `sort_order` asc). No I/O.

import type { Item } from './types';
import { scoreVotes, sortByVoteScore, type DisplayVote } from '../group-input/voting';

export type CardVote = DisplayVote;

/** A parked (unplanned) item and its votes. */
export interface Card {
	id: string;
	sort_order: number;
	item: Item;
	votes: CardVote[];
}

export function parkingLotCards(
	unplannedItems: Item[],
	votesByItem: Record<string, CardVote[]> = {}
): Card[] {
	const cards: Card[] = unplannedItems.map((item) => ({
		id: item.id,
		sort_order: item.sort_order ?? 0,
		item,
		votes: votesByItem[item.id] ?? []
	}));
	const scores = Object.fromEntries(cards.map((c) => [c.id, scoreVotes(c.votes)]));
	return sortByVoteScore(cards, scores);
}
