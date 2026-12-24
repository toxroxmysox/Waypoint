import { describe, expect, it } from 'vitest';
import { deletePhaseMessage, phaseContents } from './phase-delete';

describe('phaseContents', () => {
	it('splits ideas from the other items and counts only this phase', () => {
		expect(
			phaseContents(
				'a',
				[
					{ phase: 'a', status: 'planned' },
					{ phase: 'a', status: 'done' },
					{ phase: 'a', status: 'unplanned' },
					{ phase: 'b', status: 'unplanned' }
				],
				[{ phase: 'a' }, { phase: '' }]
			)
		).toEqual({ items: 2, ideas: 1, checklists: 1 });
	});
});

describe('deletePhaseMessage', () => {
	it('lists what moves and where', () => {
		expect(deletePhaseMessage({ items: 3, ideas: 2, checklists: 1 }, 'Kyoto')).toBe(
			'3 items, 2 ideas and 1 checklist move to Kyoto, and its days join it.'
		);
		expect(deletePhaseMessage({ items: 0, ideas: 1, checklists: 0 }, 'Kyoto')).toBe(
			'1 idea moves to Kyoto, and its days join it.'
		);
	});

	it('warns that phase notes are deleted', () => {
		expect(deletePhaseMessage({ items: 0, ideas: 0, checklists: 0 }, 'Kyoto', true)).toBe(
			'Its days join Kyoto. Its phase notes are deleted.'
		);
	});

	it('says only where the days go when the phase is empty', () => {
		expect(deletePhaseMessage({ items: 0, ideas: 0, checklists: 0 }, 'Kyoto')).toBe(
			'Its days join Kyoto.'
		);
	});
});
