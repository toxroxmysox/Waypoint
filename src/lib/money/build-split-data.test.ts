import { describe, it, expect } from 'vitest';
import { buildSplitData, buildSplitFields } from './build-split-data';

describe('buildSplitData', () => {
	it('returns equal split JSON with member IDs', () => {
		const result = buildSplitData('equal', new Set(['m1', 'm2', 'm3']), {});
		expect(JSON.parse(result)).toEqual({ members: ['m1', 'm2', 'm3'] });
	});

	it('returns by_amount split JSON with positive amounts only', () => {
		const result = buildSplitData('by_amount', new Set(), {
			m1: '10.50',
			m2: '0',
			m3: '5.25'
		});
		const parsed = JSON.parse(result);
		expect(parsed).toEqual({ amounts: { m1: 10.5, m3: 5.25 } });
	});

	it('filters out zero and negative amounts in by_amount mode', () => {
		const result = buildSplitData('by_amount', new Set(), {
			m1: '-5',
			m2: '0',
			m3: ''
		});
		expect(JSON.parse(result)).toEqual({ amounts: {} });
	});

	it('handles empty member set in equal mode', () => {
		const result = buildSplitData('equal', new Set(), {});
		expect(JSON.parse(result)).toEqual({ members: [] });
	});
});

describe('buildSplitFields (#603)', () => {
	const members = new Set(['a', 'b']);
	const amounts = { a: '500', b: '250' };
	it('sends uneven shares of a local amount as typed, for the server to turn into dollars', () => {
		expect(buildSplitFields('by_amount', members, amounts, true)).toEqual({
			split_data: '',
			split_local: '{"amounts":{"a":500,"b":250}}'
		});
	});
	it('sends everything else as before', () => {
		expect(buildSplitFields('by_amount', members, amounts, false)).toEqual({
			split_data: '{"amounts":{"a":500,"b":250}}',
			split_local: ''
		});
		expect(buildSplitFields('equal', members, amounts, true)).toEqual({
			split_data: '{"members":["a","b"]}',
			split_local: ''
		});
	});
});
