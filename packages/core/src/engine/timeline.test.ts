import { describe, expect, it } from 'vitest';
import { TimelineEdge, TimelineScale } from '../types/enums';
import { daysBetween } from './calendar';
import { dayOffset, daysForPixels, draggedSpan, nextUnit, timelineAxis, unitStart } from './timeline';

const d = (s: string) => new Date(`${s}T00:00:00`);
const ymd = (date: Date) => date.toDateString();

describe('timeline', () => {
	it('finds the unit a day falls in, and the next one', () => {
		const day = new Date('2026-08-19T15:00:00'); // a Wednesday
		expect(ymd(unitStart(day, TimelineScale.Day))).toBe(ymd(d('2026-08-19')));
		expect(ymd(unitStart(day, TimelineScale.Week))).toBe(ymd(d('2026-08-17')));
		expect(ymd(unitStart(day, TimelineScale.Week, 0))).toBe(ymd(d('2026-08-16')));
		expect(ymd(unitStart(day, TimelineScale.Month))).toBe(ymd(d('2026-08-01')));
		expect(ymd(unitStart(day, TimelineScale.Quarter))).toBe(ymd(d('2026-07-01')));
		expect(ymd(nextUnit(d('2026-07-01'), TimelineScale.Quarter))).toBe(ymd(d('2026-10-01')));
		expect(ymd(nextUnit(d('2026-01-31'), TimelineScale.Month))).toBe(ymd(d('2026-02-28')));
	});

	it('spans every bar and today, with room on both sides', () => {
		const spans = [
			{ start: d('2026-03-10'), end: d('2026-03-12') },
			{ start: d('2026-03-02'), end: d('2026-04-03') },
		];
		const axis = timelineAxis(spans, TimelineScale.Month, { today: d('2026-03-15'), pad: 1 });
		expect(ymd(axis.from)).toBe(ymd(d('2026-02-01')));
		expect(ymd(axis.to)).toBe(ymd(d('2026-06-01')));
		expect(axis.units.map((u) => u.getMonth())).toEqual([1, 2, 3, 4]);
		// No records: the axis sits around today.
		const empty = timelineAxis([], TimelineScale.Week, { today: d('2026-03-11'), pad: 0 });
		expect([ymd(empty.from), daysBetween(empty.from, empty.to)]).toEqual([ymd(d('2026-03-09')), 7]);
	});

	it('turns days into pixels and drags into days', () => {
		const axis = timelineAxis([], TimelineScale.Day, { today: d('2026-03-11'), pad: 2 });
		expect(dayOffset(axis, d('2026-03-11'), 40)).toBe(80);
		expect(daysForPixels(59, 40)).toBe(1);
		expect(daysForPixels(-61, 40)).toBe(-2);
		expect(daysForPixels(10, 40)).toBe(0);
	});

	it('moves a whole bar, or one end without passing the other', () => {
		const span = { start: d('2026-03-10'), end: d('2026-03-12') };
		const ends = (s: { start: Date; end: Date }) => [s.start.getDate(), s.end.getDate()];
		expect(ends(draggedSpan(span, TimelineEdge.Both, 3))).toEqual([13, 15]);
		expect(ends(draggedSpan(span, TimelineEdge.Start, -2))).toEqual([8, 12]);
		expect(ends(draggedSpan(span, TimelineEdge.Start, 5))).toEqual([12, 12]);
		expect(ends(draggedSpan(span, TimelineEdge.End, 4))).toEqual([10, 16]);
		expect(ends(draggedSpan(span, TimelineEdge.End, -9))).toEqual([10, 10]);
	});
});
