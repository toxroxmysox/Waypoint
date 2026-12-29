export function buildSplitData(
	mode: 'equal' | 'by_amount',
	members: Set<string>,
	amounts: Record<string, string>
): string {
	if (mode === 'equal') {
		return JSON.stringify({ members: [...members] });
	}
	const parsed: Record<string, number> = {};
	for (const [id, val] of Object.entries(amounts)) {
		const n = parseFloat(val);
		if (n > 0) parsed[id] = n;
	}
	return JSON.stringify({ amounts: parsed });
}

/**
 * The form's two split fields (#603). Uneven shares of a local amount go as typed
 * in `split_local`; the server turns them into dollars. Anything else is as before.
 */
export function buildSplitFields(
	mode: 'equal' | 'by_amount',
	members: Set<string>,
	amounts: Record<string, string>,
	isLocal: boolean
): { split_data: string; split_local: string } {
	const split = buildSplitData(mode, members, amounts);
	return mode === 'by_amount' && isLocal
		? { split_data: '', split_local: split }
		: { split_data: split, split_local: '' };
}
