import { describe, expect, it } from 'vitest';
import { CalendarRange } from '../types/enums';
import {
	addCalendarDays,
	addCalendarMonths,
	calendarWindow,
	dayValue,
	daysBetween,
	isSameDay,
	monthMatrix,
	packBars,
	shiftDateValue,
	spanOf,
	startOfDay,
	startOfWeek,
	stepAnchor,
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

describe('calendar layout', () => {
	const d = (s: string) => new Date(`${s}T00:00:00`);
	const iso = (date: Date) => date.toDateString();

	it('shows the days of each range around the anchor', () => {
		const anchor = new Date('2026-03-11T15:00:00'); // a Wednesday
		const span = (range: CalendarRange, weekStart = 1) => {
			const { from, to } = calendarWindow(range, anchor, weekStart, 14);
			return [iso(from), daysBetween(from, to)];
		};
		expect(span(CalendarRange.Day)).toEqual([iso(d('2026-03-11')), 1]);
		expect(span(CalendarRange.Week)).toEqual([iso(d('2026-03-09')), 7]);
		expect(span(CalendarRange.Week, 0)).toEqual([iso(d('2026-03-08')), 7]);
		expect(span(CalendarRange.Month)).toEqual([iso(d('2026-02-23')), 42]);
		expect(span(CalendarRange.Year)).toEqual([iso(d('2026-01-01')), 365]);
		expect(span(CalendarRange.Agenda)).toEqual([iso(d('2026-03-11')), 14]);
	});

	it('steps the anchor a range at a time', () => {
		const anchor = d('2026-01-31');
		expect(iso(stepAnchor(CalendarRange.Month, anchor, 1))).toBe(iso(d('2026-02-28')));
		expect(iso(stepAnchor(CalendarRange.Week, anchor, -1))).toBe(iso(d('2026-01-24')));
		expect(iso(stepAnchor(CalendarRange.Year, anchor, 1))).toBe(iso(d('2027-01-31')));
		expect(iso(stepAnchor(CalendarRange.Agenda, anchor, 1, 10))).toBe(iso(d('2026-02-10')));
		// Across a daylight-saving change, still whole days.
		expect(daysBetween(d('2026-03-28'), d('2026-03-30'))).toBe(2);
	});

	it('turns start and end values into day spans', () => {
		expect(spanOf('2026-03-10T09:00:00', '2026-03-12T18:00:00')).toEqual({
			start: d('2026-03-10'),
			end: d('2026-03-12'),
		});
		// No end, or one before the start: a single day.
		expect(spanOf('2026-03-10T09:00:00')).toEqual({ start: d('2026-03-10'), end: d('2026-03-10') });
		expect(spanOf('2026-03-10', '2026-03-01')!.end).toEqual(d('2026-03-10'));
		expect(spanOf(null, '2026-03-01')).toBeNull();
	});

	it('packs bars into the first free row, keeping long bars whole', () => {
		const first = d('2026-03-09');
		const bars = packBars(
			[
				{ item: 'one-day', span: { start: d('2026-03-10'), end: d('2026-03-10') } },
				{ item: 'long', span: { start: d('2026-03-10'), end: d('2026-03-13') } },
				{ item: 'before', span: { start: d('2026-03-01'), end: d('2026-03-09') } },
				{ item: 'after', span: { start: d('2026-03-14'), end: d('2026-03-20') } },
				{ item: 'later', span: { start: d('2026-03-12'), end: d('2026-03-12') } },
				{ item: 'outside', span: { start: d('2026-03-20'), end: d('2026-03-21') } },
			],
			first,
			7
		);
		const by = Object.fromEntries(bars.map((b) => [b.item, [b.col, b.span, b.row, b.clippedStart, b.clippedEnd]]));
		expect(by).toEqual({
			before: [0, 1, 0, true, false],
			long: [1, 4, 0, false, false],
			'one-day': [1, 1, 1, false, false],
			later: [3, 1, 1, false, false],
			after: [5, 2, 0, false, true],
		});
	});

	it('moves date values by days in the form they came in', () => {
		expect(shiftDateValue('2026-03-30', 2)).toBe('2026-04-01');
		const moved = shiftDateValue('2026-03-10T09:30:00', 3) as string;
		expect(new Date(moved).getDate()).toBe(13);
		expect(new Date(moved).getHours()).toBe(9);
		const stamp = new Date('2026-03-10T09:30:00').getTime();
		expect(new Date(shiftDateValue(stamp, -1) as number).getDate()).toBe(9);
		expect(shiftDateValue(new Date(stamp), 1)).toBeInstanceOf(Date);
		expect(shiftDateValue(null, 3)).toBeNull();
		expect(new Date(dayValue(new Date('2026-03-10T15:00:00'))).getHours()).toBe(0);
	});
});
