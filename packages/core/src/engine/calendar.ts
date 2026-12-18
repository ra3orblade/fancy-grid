/**
 * Calendar maths for the date picker and the calendar layout. Everything is
 * in local time and works on midnight-aligned `Date` values; no function
 * mutates its argument.
 */

import { CalendarRange } from '../types/enums';
import { toTime } from './values';

export function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
	return (
		!!a &&
		!!b &&
		a.getFullYear() === b.getFullYear() &&
		a.getMonth() === b.getMonth() &&
		a.getDate() === b.getDate()
	);
}

/** Calendar days, not 24-hour steps, so daylight-saving changes cannot skip or repeat a day. */
export function addCalendarDays(date: Date, days: number): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Same day of another month, clamped to that month's length (31 Jan + 1 → 28/29 Feb). */
export function addCalendarMonths(date: Date, months: number): Date {
	const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
	const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
	return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), length));
}

/** First day of the week containing `date`. `weekStart`: 0 = Sunday … 6 = Saturday. */
export function startOfWeek(date: Date, weekStart = 1): Date {
	return addCalendarDays(date, -((date.getDay() - weekStart + 7) % 7));
}

/**
 * The six weeks shown for a month, each seven days, starting on `weekStart`.
 * Always six rows so the picker does not change height between months.
 */
export function monthMatrix(year: number, month: number, weekStart = 1): Date[][] {
	const first = startOfWeek(new Date(year, month, 1), weekStart);
	return Array.from({ length: 6 }, (_, week) =>
		Array.from({ length: 7 }, (_, day) => addCalendarDays(first, week * 7 + day))
	);
}

/** Copy the clock time of `time` onto the calendar day of `day`. */
export function withTimeOf(day: Date, time: Date): Date {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());
}

// ── Calendar layout ─────────────────────────────────────────────────────

/** Whole calendar days from `a` to `b` (negative when `b` is earlier); daylight saving does not count. */
export function daysBetween(a: Date, b: Date): number {
	const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
	return Math.round((day(b) - day(a)) / 86_400_000);
}

export interface CalendarWindow {
	/** First day shown. */
	from: Date;
	/** Day after the last one shown. */
	to: Date;
}

/** The days a calendar range shows around `anchor`. */
export function calendarWindow(range: CalendarRange, anchor: Date, weekStart = 1, agendaDays = 30): CalendarWindow {
	const day = startOfDay(anchor);
	switch (range) {
		case CalendarRange.Day:
			return { from: day, to: addCalendarDays(day, 1) };
		case CalendarRange.Week: {
			const from = startOfWeek(day, weekStart);
			return { from, to: addCalendarDays(from, 7) };
		}
		case CalendarRange.Year:
			return { from: new Date(day.getFullYear(), 0, 1), to: new Date(day.getFullYear() + 1, 0, 1) };
		case CalendarRange.Agenda:
			return { from: day, to: addCalendarDays(day, agendaDays) };
		default: {
			const weeks = monthMatrix(day.getFullYear(), day.getMonth(), weekStart);
			return { from: weeks[0]![0]!, to: addCalendarDays(weeks[5]![6]!, 1) };
		}
	}
}

/** The anchor one range earlier (`step` -1) or later (+1). */
export function stepAnchor(range: CalendarRange, anchor: Date, step: number, agendaDays = 30): Date {
	switch (range) {
		case CalendarRange.Day:
			return addCalendarDays(anchor, step);
		case CalendarRange.Week:
			return addCalendarDays(anchor, step * 7);
		case CalendarRange.Year:
			return addCalendarMonths(anchor, step * 12);
		case CalendarRange.Agenda:
			return addCalendarDays(anchor, step * agendaDays);
		default:
			return addCalendarMonths(anchor, step);
	}
}

/** First and last day (both included) a record covers. */
export interface DaySpan {
	start: Date;
	end: Date;
}

/** The days between a start and an optional end value; an end before the start counts as the start. */
export function spanOf(start: unknown, end?: unknown): DaySpan | null {
	const s = toTime(start);
	if (s === null) return null;
	const first = startOfDay(new Date(s));
	const e = toTime(end);
	const last = e === null ? first : startOfDay(new Date(e));
	return { start: first, end: last < first ? first : last };
}

export interface Bar<T> {
	item: T;
	/** Day index of the bar's first day within the row of days. */
	col: number;
	/** Days it covers within the row. */
	span: number;
	/** Stacking row, from 0. */
	row: number;
	/** It starts before the first day, or ends after the last. */
	clippedStart: boolean;
	clippedEnd: boolean;
}

/**
 * Lay spans out over a row of consecutive days: each bar takes the first
 * stacking row free across its days. Earlier and longer bars go first, so a
 * multi-day bar keeps one row.
 */
export function packBars<T>(items: Array<{ item: T; span: DaySpan }>, first: Date, length: number): Bar<T>[] {
	const placed = items
		.map(({ item, span }, order) => {
			const a = daysBetween(first, span.start);
			const b = daysBetween(first, span.end);
			return { item, a, b, order };
		})
		.filter(({ a, b }) => b >= 0 && a < length)
		.sort((x, y) => x.a - y.a || y.b - y.a - (x.b - x.a) || x.order - y.order);
	const rowEnds: number[] = [];
	return placed.map(({ item, a, b }) => {
		const col = Math.max(0, a);
		const last = Math.min(length - 1, b);
		let row = rowEnds.findIndex((end) => end < col);
		if (row === -1) row = rowEnds.length;
		rowEnds[row] = last;
		return { item, col, span: last - col + 1, row, clippedStart: a < 0, clippedEnd: b > length - 1 };
	});
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date value moved by whole calendar days, in the form it came in: a
 * `YYYY-MM-DD` string stays one, a timestamp stays a number, anything else
 * becomes an ISO string. The time of day is kept. Empty values stay empty.
 */
export function shiftDateValue(value: unknown, days: number): unknown {
	if (typeof value === 'string' && DATE_ONLY.test(value)) {
		const [y, m, d] = value.split('-').map(Number) as [number, number, number];
		const next = new Date(y, m - 1, d + days);
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
	}
	const t = toTime(value);
	if (t === null) return value;
	const from = new Date(t);
	const next = new Date(
		from.getFullYear(),
		from.getMonth(),
		from.getDate() + days,
		from.getHours(),
		from.getMinutes(),
		from.getSeconds(),
		from.getMilliseconds()
	);
	if (typeof value === 'number') return next.getTime();
	if (value instanceof Date) return next;
	return next.toISOString();
}

/** A new record's value for a day: midnight, as an ISO string like the date editor writes. */
export function dayValue(day: Date): string {
	return startOfDay(day).toISOString();
}
