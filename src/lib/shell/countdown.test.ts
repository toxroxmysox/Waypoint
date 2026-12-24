import { describe, it, expect } from 'vitest';
import { countdownLine } from './countdown';

const start = '2026-11-13 00:00:00.000Z';
const end = '2026-11-18 00:00:00.000Z';

describe('countdownLine (#587)', () => {
	it('counts down, then through the trip, then says when it ended', () => {
		expect(countdownLine(start, end, '2026-10-21')).toBe('in 23 days');
		expect(countdownLine(start, end, '2026-11-12')).toBe('tomorrow');
		expect(countdownLine(start, end, '2026-11-13')).toBe('Day 1 of 6');
		expect(countdownLine(start, end, '2026-11-18')).toBe('Day 6 of 6');
		expect(countdownLine(start, end, '2026-12-01')).toBe('ended Nov 18');
		expect(countdownLine(start, end, '2027-01-02')).toBe('ended Nov 18, 2026');
	});

	it('says nothing without dates', () => {
		expect(countdownLine('', '', '2026-11-13')).toBeNull();
	});
});
