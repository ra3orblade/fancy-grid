/**
 * Date buckets: the span a date falls into, shared by grouping and charts.
 * A bucket's id is its start time (local), so ids sort chronologically and
 * a record dropped into a bucket gets its start date.
 */

import { DateBucket, RelativeSpan } from '../types/enums';

export function dayStart(time: number): number {
	const d = new Date(time);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/** Calendar days, not 24-hour steps: right across daylight-saving changes. */
function addDays(time: number, days: number): number {
	const d = new Date(time);
	d.setDate(d.getDate() + days);
	return d.getTime();
}

/** Start of the named relative spans, latest first, for `now`. */
function relativeStarts(now: number): [RelativeSpan, number][] {
	const today = dayStart(now);
	return [
		[RelativeSpan.Upcoming, addDays(today, 1)],
		[RelativeSpan.Today, today],
		[RelativeSpan.Yesterday, addDays(today, -1)],
		[RelativeSpan.Previous7, addDays(today, -7)],
		[RelativeSpan.Previous30, addDays(today, -30)],
	];
}

/** Start (local time) of the span `time` falls into. `now` anchors `DateBucket.Relative`. */
export function bucketStart(time: number, bucket: DateBucket, now: number = Date.now()): number {
	if (bucket === DateBucket.Relative) {
		for (const [, start] of relativeStarts(now)) if (time >= start) return start;
		return bucketStart(time, DateBucket.Month);
	}
	const d = new Date(dayStart(time));
	switch (bucket) {
		case DateBucket.Week:
			// Weeks start on Monday.
			d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
			break;
		case DateBucket.Month:
			d.setDate(1);
			break;
		case DateBucket.Quarter:
			d.setMonth(d.getMonth() - (d.getMonth() % 3), 1);
			break;
		case DateBucket.Year:
			d.setMonth(0, 1);
			break;
	}
	return d.getTime();
}

/** The named span a `DateBucket.Relative` id stands for; months have none. */
export function relativeSpanOf(start: number, now: number = Date.now()): RelativeSpan | undefined {
	return relativeStarts(now).find(([, s]) => s === start)?.[0];
}

export interface BucketLabelOptions {
	locale?: string;
	now?: number;
	/** Names a relative span, e.g. through the grid's locale. Default: English. */
	relative?: (span: RelativeSpan) => string;
}

const RELATIVE_NAMES: Record<RelativeSpan, string> = {
	[RelativeSpan.Upcoming]: 'Upcoming',
	[RelativeSpan.Today]: 'Today',
	[RelativeSpan.Yesterday]: 'Yesterday',
	[RelativeSpan.Previous7]: 'Previous 7 days',
	[RelativeSpan.Previous30]: 'Previous 30 days',
};

export function bucketLabel(start: number, bucket: DateBucket, options: BucketLabelOptions = {}): string {
	const d = new Date(start);
	const { locale } = options;
	switch (bucket) {
		case DateBucket.Relative: {
			const span = relativeSpanOf(start, options.now);
			if (span) return options.relative?.(span) ?? RELATIVE_NAMES[span];
			return bucketLabel(start, DateBucket.Month, options);
		}
		case DateBucket.Year:
			return String(d.getFullYear());
		case DateBucket.Quarter:
			return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
		case DateBucket.Month:
			return d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
		default:
			return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
	}
}

/** Natural order of bucket ids: relative spans read latest first, the others chronologically. */
export function compareBuckets(bucket: DateBucket): (a: string, b: string) => number {
	return bucket === DateBucket.Relative ? (a, b) => Number(b) - Number(a) : (a, b) => Number(a) - Number(b);
}
