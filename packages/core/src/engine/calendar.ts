/**
 * Calendar maths for the date picker. Everything is in local time and works
 * on midnight-aligned `Date` values; no function mutates its argument.
 */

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
