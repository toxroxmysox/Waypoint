/** #541 — what deleting a phase moves, and the sentence that says so. */

export interface PhaseContents {
	items: number;
	ideas: number;
	checklists: number;
}

export function phaseContents(
	phaseId: string,
	items: { phase?: string; status: string }[],
	checklists: { phase?: string }[]
): PhaseContents {
	const mine = items.filter((i) => i.phase === phaseId);
	const ideas = mine.filter((i) => i.status === 'unplanned').length;
	return {
		items: mine.length - ideas,
		ideas,
		checklists: checklists.filter((c) => c.phase === phaseId).length
	};
}

const count = (n: number, noun: string) => (n ? [`${n} ${noun}${n === 1 ? '' : 's'}`] : []);

export function deletePhaseMessage(contents: PhaseContents, target: string): string {
	const parts = [
		...count(contents.items, 'item'),
		...count(contents.ideas, 'idea'),
		...count(contents.checklists, 'checklist')
	];
	if (!parts.length) return `Its days join ${target}.`;
	const total = contents.items + contents.ideas + contents.checklists;
	const list =
		parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
	return `${list} ${total === 1 ? 'moves' : 'move'} to ${target}, and its days join it.`;
}
