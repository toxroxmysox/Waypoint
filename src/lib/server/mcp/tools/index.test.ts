import { describe, expect, it } from 'vitest';
import { TOOLS, WRITE_TOOLS } from '.';

describe('what draws a card in the chat', () => {
	it('is only the change preview', () => {
		const ui = [...TOOLS, ...WRITE_TOOLS].filter((t) => t.ui).map((t) => t.name);
		expect(ui).toEqual(['propose_changes']);
	});
});
