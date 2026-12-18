/**
 * Time-axis maths for the timeline layout. Local time, midnight-aligned
 * `Date` values; nothing mutates its argument.
 */

import { PropertyKind, TimelineEdge, TimelineScale } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { addCalendarDays, addCalendarMonths, daysBetween, startOfDay, startOfWeek } from './calendar';
import type { DaySpan } from './calendar';
import { isOffered } from './columns';

/** Start of the scale unit (day, week, month or quarter) containing `date`. */
export function unitStart(date: Date, scale: TimelineScale, weekStart = 1): Date {
	const day = startOfDay(date);
	switch (scale) {
		case TimelineScale.Week:
			return startOfWeek(day, weekStart);
		case TimelineScale.Month:
			return new Date(day.getFullYear(), day.getMonth(), 1);
		case TimelineScale.Quarter:
			return new Date(day.getFullYear(), Math.floor(day.getMonth() / 3) * 3, 1);
		default:
			return day;
	}
}

/** Start of the unit after the one starting at `start`. */
export function nextUnit(start: Date, scale: TimelineScale): Date {
	switch (scale) {
		case TimelineScale.Week:
			return addCalendarDays(start, 7);
		case TimelineScale.Month:
			return addCalendarMonths(start, 1);
		case TimelineScale.Quarter:
			return addCalendarMonths(start, 3);
		default:
			return addCalendarDays(start, 1);
	}
}

export interface TimelineAxis {
	/** First day on the axis (a unit start). */
	from: Date;
	/** Starts of the units, in order; the last one ends where the axis does. */
	units: Date[];
	/** Day after the last day on the axis. */
	to: Date;
}

/**
 * An axis covering every span and today, `pad` units wider on each side so
 * there is room to drag past the ends.
 */
export function timelineAxis(
	spans: DaySpan[],
	scale: TimelineScale,
	options: { today?: Date; pad?: number; weekStart?: number } = {}
): TimelineAxis {
	const today = startOfDay(options.today ?? new Date());
	const pad = options.pad ?? 2;
	let first = today;
	let last = today;
	for (const { start, end } of spans) {
		if (start < first) first = start;
		if (end > last) last = end;
	}
	let from = unitStart(first, scale, options.weekStart);
	for (let i = 0; i < pad; i++) from = unitStart(addCalendarDays(from, -1), scale, options.weekStart);
	let to = nextUnit(unitStart(last, scale, options.weekStart), scale);
	for (let i = 0; i < pad; i++) to = nextUnit(to, scale);
	const units: Date[] = [];
	for (let u = from; u < to; u = nextUnit(u, scale)) units.push(u);
	return { from, units, to };
}

/** Pixels from the axis start to the start of `day`. */
export function dayOffset(axis: TimelineAxis, day: Date, dayWidth: number): number {
	return daysBetween(axis.from, day) * dayWidth;
}

/** Days a horizontal drag of `dx` pixels moves by, rounded to the nearest day. */
export function daysForPixels(dx: number, dayWidth: number): number {
	return Math.round(dx / dayWidth) || 0;
}

/**
 * The days a bar covers after a drag: moving shifts both ends, resizing one
 * end shifts only that end and never past the other.
 */
export function draggedSpan(span: DaySpan, edge: TimelineEdge, days: number): DaySpan {
	switch (edge) {
		case TimelineEdge.Start: {
			const start = addCalendarDays(span.start, days);
			return { start: start > span.end ? span.end : start, end: span.end };
		}
		case TimelineEdge.End: {
			const end = addCalendarDays(span.end, days);
			return { start: span.start, end: end < span.start ? span.start : end };
		}
		default:
			return { start: addCalendarDays(span.start, days), end: addCalendarDays(span.end, days) };
	}
}

/** Properties whose option can colour a bar. */
export function timelineColorProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && p.kind === PropertyKind.Select);
}

/** Properties that can name the records a record waits for. */
export function timelineDependencyProperties<TRecord = any>(
	properties: PropertySpec<TRecord>[]
): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && p.kind === PropertyKind.Reference);
}
