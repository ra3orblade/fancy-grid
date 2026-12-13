import { describe, expect, it } from 'vitest';
import {
	addCalendarDays,
	addCalendarMonths,
	isSameDay,
	monthMatrix,
	startOfDay,
	startOfWeek,
	withTimeOf,
} from './calendar';

const ymd = (d: Date) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('calendar', () => {
	it('builds six Monday-first weeks around a month', () => {
		const weeks = monthMatrix(2026, 11); // December 2026 starts on a Tuesday
		expect(weeks).toHaveLength(6);
		expect(weeks.every((w) => w.length === 7)).toBe(true);
		expect(ymd(weeks[0]![0]!)).toBe('2026-11-30');
		expect(ymd(weeks[0]![1]!)).toBe('2026-12-01');
		expect(ymd(weeks[5]![6]!)).toBe('2027-01-10');
		expect(weeks.every((w) => w[0]!.getDay() === 1)).toBe(true);
	});

	it('honours a Sunday week start', () => {
		const weeks = monthMatrix(2026, 11, 0);
		expect(ymd(weeks[0]![0]!)).toBe('2026-11-29');
		expect(weeks.every((w) => w[0]!.getDay() === 0)).toBe(true);
	});

	it('starts on the 1st when the month begins on the week start', () => {
		expect(ymd(monthMatrix(2026, 5)[0]![0]!)).toBe('2026-06-01'); // 1 June 2026 is a Monday
	});

	it('finds the start of the week', () => {
		expect(ymd(startOfWeek(new Date(2026, 11, 13)))).toBe('2026-12-07'); // Sunday → previous Monday
		expect(ymd(startOfWeek(new Date(2026, 11, 13), 0))).toBe('2026-12-13');
	});

	it('adds days across month and year ends', () => {
		expect(ymd(addCalendarDays(new Date(2026, 11, 31), 1))).toBe('2027-01-01');
		expect(ymd(addCalendarDays(new Date(2026, 2, 1), -1))).toBe('2026-02-28');
	});

	it('clamps the day when adding months', () => {
		expect(ymd(addCalendarMonths(new Date(2026, 0, 31), 1))).toBe('2026-02-28');
		expect(ymd(addCalendarMonths(new Date(2028, 0, 31), 1))).toBe('2028-02-29');
		expect(ymd(addCalendarMonths(new Date(2026, 0, 15), -1))).toBe('2025-12-15');
		expect(ymd(addCalendarMonths(new Date(2026, 2, 31), -1))).toBe('2026-02-28');
	});

	it('compares and normalises days', () => {
		const morning = new Date(2026, 11, 13, 8, 30);
		const night = new Date(2026, 11, 13, 23, 59);
		expect(isSameDay(morning, night)).toBe(true);
		expect(isSameDay(morning, addCalendarDays(morning, 1))).toBe(false);
		expect(isSameDay(morning, null)).toBe(false);
		expect(startOfDay(night).getHours()).toBe(0);
		expect(morning.getHours()).toBe(8); // not mutated
	});

	it('copies a clock time onto another day', () => {
		const result = withTimeOf(new Date(2026, 11, 20), new Date(2026, 0, 1, 14, 45));
		expect(ymd(result)).toBe('2026-12-20');
		expect([result.getHours(), result.getMinutes()]).toEqual([14, 45]);
	});
});
