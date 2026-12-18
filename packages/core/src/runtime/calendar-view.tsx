/**
 * CalendarView — records placed on their dates (`ViewKind.Calendar`).
 *
 * Month, week and day draw rows of days with each record as a bar across the
 * days it covers (`CalendarState.dateKey` to `endKey`); a cell stacks up to
 * `metrics.calendarMaxBars` in a month and lists the rest under "+N more".
 * The year shows twelve small months, the agenda the coming days as a
 * virtualised list. Dragging a bar to another day moves the record, its end
 * with it; the "+" of a day makes a record on it.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, type PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from 'react';
import {
	type Bar,
	type DaySpan,
	addCalendarDays,
	daysBetween,
	isSameDay,
	monthMatrix,
	packBars,
	startOfDay,
} from '../engine/calendar';
import { Segmented } from '../menus/controls';
import { CalendarRange, GridIcon, GridMenu, LineKind } from '../types/enums';
import { useGridStore, useStoreState } from './hooks';
import { Glyph } from './icons';
import type { GridState, GridStore } from './store';

/** Pixels a press must travel before it drags a bar instead of clicking it. */
const DRAG_THRESHOLD = 4;

type Span<TRecord> = { item: TRecord; span: DaySpan };

interface DragState {
	recordId: string;
	/** Day under the pointer when the bar was grabbed, and now. */
	from: number;
	over: number;
}

// ── Bars ────────────────────────────────────────────────────────────────

function useBarDrag<TRecord>(store: GridStore<TRecord>) {
	const [drag, setDrag] = useState<DragState | null>(null);
	// Bars lie over the days: look through them to the day underneath.
	const dayAt = (x: number, y: number): number | null => {
		const el = document.elementsFromPoint?.(x, y).find((e) => e instanceof HTMLElement && e.dataset.day);
		return el ? Number((el as HTMLElement).dataset.day) : null;
	};
	const start = (e: ReactPointerEvent, record: TRecord) => {
		if (e.button !== 0 || !store.canMoveOnCalendar(record)) return;
		const from = dayAt(e.clientX, e.clientY);
		if (from === null) return;
		const recordId = store.adapter.getId(record);
		const x0 = e.clientX;
		const y0 = e.clientY;
		let current: DragState | null = null;
		const move = (ev: PointerEvent) => {
			if (!current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_THRESHOLD) return;
			const over = dayAt(ev.clientX, ev.clientY) ?? current?.over ?? from;
			if (current?.over === over) return;
			current = { recordId, from, over };
			setDrag(current);
		};
		const end = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', end);
			window.removeEventListener('pointercancel', cancel);
			if (!current) return;
			// A drag is not a click: swallow the click the release may cause, and only that one.
			const swallow = (ev: MouseEvent) => ev.stopPropagation();
			window.addEventListener('click', swallow, { capture: true, once: true });
			setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
			setDrag(null);
			store.moveOnCalendar(recordId, daysBetween(new Date(current.from), new Date(current.over)));
		};
		const cancel = () => {
			current = null;
			setDrag(null);
			end();
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', end);
		window.addEventListener('pointercancel', cancel);
	};
	return { drag, start };
}

function BarButton<TRecord>({
	store,
	state,
	bar,
	length,
	top,
	dragging,
	onPointerDown,
}: {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	bar: Bar<TRecord>;
	length: number;
	top: number;
	dragging: boolean;
	onPointerDown: (e: ReactPointerEvent, record: TRecord) => void;
}) {
	const record = bar.item;
	const id = store.adapter.getId(record);
	const render = store.config.views?.calendar?.render;
	const title = store.recordTitle(record) || store.t('untitled');
	return (
		<button
			type="button"
			className="fg-calendar-bar"
			data-record={id}
			data-clipped-start={bar.clippedStart || undefined}
			data-clipped-end={bar.clippedEnd || undefined}
			data-selected={state.selection.includes(id) || undefined}
			data-dragging={dragging || undefined}
			aria-current={id === store.currentRecordId || undefined}
			title={title}
			style={{
				left: `calc(${(bar.col / length) * 100}% + 2px)`,
				width: `calc(${(bar.span / length) * 100}% - 4px)`,
				top,
				height: store.metrics.calendarBarHeight - 2,
			}}
			onPointerDown={(e) => onPointerDown(e, record)}
			onClick={() => store.activateRecord(id)}
			onContextMenu={(e) => store.openRecordMenu(id, e.nativeEvent)}
		>
			{render ? render(record, store.ctx) : <span className="fg-text">{title}</span>}
		</button>
	);
}

// ── A row of days (month week, week, day) ──────────────────────────────

function DayRow<TRecord>({
	store,
	state,
	days,
	spans,
	cap,
	month,
	drag,
}: {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	days: Date[];
	spans: Span<TRecord>[];
	/** Bars a day stacks before "+N more". */
	cap: number;
	/** The month a month view shows; days outside it are dimmed. */
	month?: number;
	drag: ReturnType<typeof useBarDrag<TRecord>>;
}) {
	const first = days[0]!;
	const bars = useMemo(() => packBars(spans, first, days.length), [spans, first, days.length]);
	const rows = bars.reduce((n, b) => Math.max(n, b.row + 1), 0);
	const { calendarBarHeight: barHeight } = store.metrics;
	// Per day: bars beyond the cap.
	const hidden = days.map((_, i) => bars.filter((b) => b.row >= cap && b.col <= i && i < b.col + b.span).length);
	const shown = Math.min(rows, cap);
	const today = new Date();
	const dragged = drag.drag;
	const target = dragged ? daysBetween(new Date(dragged.from), new Date(dragged.over)) : 0;
	const locale = store.calendarLocale;

	return (
		<div
			className="fg-calendar-row"
			role="row"
			style={{
				['--fg-calendar-bars' as string]: shown,
				['--fg-calendar-columns' as string]: days.length,
				['--fg-calendar-bar-height' as string]: `${barHeight}px`,
			}}
		>
			{days.map((day, i) => {
				const over = dragged && dragged.over === day.getTime();
				return (
					<div
						key={day.getTime()}
						className="fg-calendar-day"
						role="gridcell"
						data-day={day.getTime()}
						data-today={isSameDay(day, today) || undefined}
						data-outside={(month !== undefined && day.getMonth() !== month) || undefined}
						data-drop-target={over ? '' : undefined}
						aria-label={day.toLocaleDateString(locale, { dateStyle: 'full' })}
					>
						<div className="fg-calendar-day-head">
							{/* The week's header and the day's title already name the date. */}
							{month !== undefined ? (
								<span className="fg-calendar-date">
									{day.getDate() === 1
										? day.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
										: day.getDate()}
								</span>
							) : (
								<span />
							)}
							{store.canCreate ? (
								<button
									type="button"
									className="fg-calendar-add"
									aria-label={store.t('addRecordOn', {
										day: day.toLocaleDateString(locale, { dateStyle: 'medium' }),
									})}
									onClick={() => void store.createOnDay(day)}
								>
									<Glyph icons={store.config.icons} name={GridIcon.Add} size={12} />
								</button>
							) : null}
						</div>
						{hidden[i] ? (
							<button
								type="button"
								className="fg-calendar-more"
								onClick={(e) =>
									store.openMenu(GridMenu.CalendarDay, e.currentTarget, { day: day.getTime() })
								}
							>
								{store.t('moreRecords', { count: hidden[i]! })}
							</button>
						) : null}
					</div>
				);
			})}
			<div className="fg-calendar-bars">
				{bars.map((bar) =>
					bar.row < cap ? (
						<BarButton
							key={store.adapter.getId(bar.item)}
							store={store}
							state={state}
							bar={
								dragged && dragged.recordId === store.adapter.getId(bar.item)
									? movedBar(bar, target, days.length)
									: bar
							}
							length={days.length}
							top={bar.row * barHeight}
							dragging={dragged?.recordId === store.adapter.getId(bar.item)}
							onPointerDown={drag.start}
						/>
					) : null
				)}
			</div>
		</div>
	);
}

/** Where a bar being dragged shows: shifted by the days so far, kept inside the row. */
function movedBar<T>(bar: Bar<T>, days: number, length: number): Bar<T> {
	const col = Math.min(length - 1, Math.max(0, bar.col + days));
	return { ...bar, col, span: Math.max(1, Math.min(bar.span, length - col)) };
}

// ── Year ────────────────────────────────────────────────────────────────

function YearGrid<TRecord>({
	store,
	year,
	spans,
}: { store: GridStore<TRecord>; year: number; spans: Span<TRecord>[] }) {
	const counts = useMemo(() => {
		const out = new Map<number, number>();
		for (const { span } of spans) {
			for (let d = span.start; d <= span.end; d = addCalendarDays(d, 1)) {
				const t = d.getTime();
				out.set(t, (out.get(t) ?? 0) + 1);
			}
		}
		return out;
	}, [spans]);
	const weekStart = store.calendarWeekStart;
	const locale = store.calendarLocale;
	const ranges = store.calendarRanges;
	const open = (day: Date) => {
		store.setCalendarAnchor(day);
		const next = ranges.includes(CalendarRange.Day) ? CalendarRange.Day : ranges[0];
		if (next && next !== CalendarRange.Year) store.setCalendar({ range: next });
	};
	const today = new Date();
	return (
		<div className="fg-calendar-year">
			{Array.from({ length: 12 }, (_, month) => (
				<div key={month} className="fg-calendar-mini">
					<div className="fg-calendar-mini-title">
						{new Date(year, month, 1).toLocaleDateString(locale, { month: 'long' })}
					</div>
					<div className="fg-calendar-mini-days">
						{monthMatrix(year, month, weekStart)
							.flat()
							.map((day) => {
								const count = counts.get(day.getTime()) ?? 0;
								const outside = day.getMonth() !== month;
								return (
									<button
										key={day.getTime()}
										type="button"
										className="fg-calendar-mini-day"
										data-outside={outside || undefined}
										data-today={isSameDay(day, today) || undefined}
										data-count={count ? Math.min(count, 4) : undefined}
										aria-label={`${day.toLocaleDateString(locale, { dateStyle: 'medium' })}: ${store.t('recordCount', { count })}`}
										tabIndex={outside ? -1 : undefined}
										onClick={() => open(day)}
									>
										{day.getDate()}
									</button>
								);
							})}
					</div>
				</div>
			))}
		</div>
	);
}

// ── Agenda ──────────────────────────────────────────────────────────────

type AgendaLine<TRecord> =
	| { kind: LineKind.GroupHeader; day: Date }
	| { kind: LineKind.Record; day: Date; record: TRecord };

function Agenda<TRecord>({
	store,
	state,
	from,
	days,
	spans,
}: {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	from: Date;
	days: number;
	spans: Span<TRecord>[];
}) {
	const lines = useMemo(() => {
		const out: AgendaLine<TRecord>[] = [];
		for (let i = 0; i < days; i++) {
			const day = addCalendarDays(from, i);
			const on = spans.filter(({ span }) => span.start <= day && day <= span.end);
			if (!on.length) continue;
			out.push({ kind: LineKind.GroupHeader, day });
			for (const { item } of on) out.push({ kind: LineKind.Record, day, record: item });
		}
		return out;
	}, [from, days, spans]);
	const scrollRef = useRef<HTMLDivElement>(null);
	const virtualizer = useVirtualizer({
		count: lines.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: (i) => (lines[i]!.kind === LineKind.GroupHeader ? 36 : store.metrics.listRowHeight),
		overscan: 8,
	});
	const locale = store.calendarLocale;
	const render = store.config.views?.calendar?.render;
	const date = store.calendarDateProperty;

	if (!lines.length) return <div className="fg-empty">{store.t('noRecords')}</div>;
	return (
		<div ref={scrollRef} className="fg-calendar-agenda">
			<div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
				{virtualizer.getVirtualItems().map((item) => {
					const line = lines[item.index]!;
					const style = { transform: `translateY(${item.start}px)` };
					if (line.kind === LineKind.GroupHeader) {
						return (
							<div
								key={item.key}
								ref={virtualizer.measureElement}
								data-index={item.index}
								className="fg-calendar-agenda-day"
								data-today={isSameDay(line.day, new Date()) || undefined}
								style={style}
							>
								{line.day.toLocaleDateString(locale, {
									weekday: 'long',
									month: 'long',
									day: 'numeric',
								})}
							</div>
						);
					}
					const id = store.adapter.getId(line.record);
					const value = date ? (line.record as Record<string, unknown>)[date.key] : undefined;
					const time = timeOf(value, locale);
					return (
						<button
							key={item.key}
							ref={virtualizer.measureElement}
							data-index={item.index}
							type="button"
							className="fg-calendar-agenda-item"
							data-record={id}
							data-selected={state.selection.includes(id) || undefined}
							aria-current={id === store.currentRecordId || undefined}
							style={style}
							onClick={() => store.activateRecord(id)}
							onContextMenu={(e) => store.openRecordMenu(id, e.nativeEvent)}
						>
							{time ? <span className="fg-calendar-time">{time}</span> : null}
							{render ? (
								render(line.record, store.ctx)
							) : (
								<span className="fg-text">{store.recordTitle(line.record) || store.t('untitled')}</span>
							)}
						</button>
					);
				})}
			</div>
		</div>
	);
}

/** The clock time of a date value, when it has one other than midnight. */
function timeOf(value: unknown, locale: string | undefined): string | null {
	if (typeof value !== 'string' || !value.includes('T')) return null;
	const d = new Date(value);
	if (Number.isNaN(d.getTime()) || (d.getHours() === 0 && d.getMinutes() === 0)) return null;
	return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

// ── View ────────────────────────────────────────────────────────────────

function title<TRecord>(store: GridStore<TRecord>, range: CalendarRange, from: Date, to: Date): string {
	const locale = store.calendarLocale;
	const last = addCalendarDays(to, -1);
	switch (range) {
		case CalendarRange.Day:
			return from.toLocaleDateString(locale, { dateStyle: 'full' });
		case CalendarRange.Year:
			return String(from.getFullYear());
		case CalendarRange.Month: {
			const anchor = new Date(store.getState().calendarAnchor);
			return anchor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
		}
		default:
			return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).formatRange(
				from,
				last
			);
	}
}

export function CalendarView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const calendar = store.calendar;
	const { range } = calendar;
	const { from, to } = store.calendarWindow;
	const spans = store.calendarSpans;
	const drag = useBarDrag(store);
	const anchor = new Date(state.calendarAnchor);
	const weekdays = useMemo(() => {
		const start = store.calendarWeekStart;
		const sunday = new Date(2024, 0, 7); // a Sunday
		return Array.from({ length: 7 }, (_, i) =>
			addCalendarDays(sunday, (start + i) % 7).toLocaleDateString(store.calendarLocale, { weekday: 'short' })
		);
	}, [store, store.calendarWeekStart, store.calendarLocale]);

	if (!store.calendarDateProperty) {
		return (
			<div className="fg-grid fg-calendar">
				<div className="fg-empty">{store.t('calendarNeedsDate')}</div>
			</div>
		);
	}

	let body: ReactNode;
	switch (range) {
		case CalendarRange.Year:
			body = <YearGrid store={store} year={from.getFullYear()} spans={spans} />;
			break;
		case CalendarRange.Agenda:
			body = <Agenda store={store} state={state} from={from} days={daysBetween(from, to)} spans={spans} />;
			break;
		case CalendarRange.Month: {
			const weeks = monthMatrix(anchor.getFullYear(), anchor.getMonth(), store.calendarWeekStart);
			body = (
				<div className="fg-calendar-month" role="grid" aria-label={title(store, range, from, to)}>
					<Weekdays names={weekdays} />
					{weeks.map((week) => (
						<DayRow
							key={week[0]!.getTime()}
							store={store}
							state={state}
							days={week}
							spans={spans}
							cap={store.metrics.calendarMaxBars}
							month={anchor.getMonth()}
							drag={drag}
						/>
					))}
				</div>
			);
			break;
		}
		default: {
			const days = Array.from({ length: daysBetween(from, to) }, (_, i) => addCalendarDays(from, i));
			body = (
				<div
					className="fg-calendar-days"
					data-range={range}
					role="grid"
					aria-label={title(store, range, from, to)}
				>
					{range === CalendarRange.Week ? <Weekdays names={weekdays} days={days} /> : null}
					<DayRow
						store={store}
						state={state}
						days={days}
						spans={spans}
						cap={Number.POSITIVE_INFINITY}
						drag={drag}
					/>
				</div>
			);
		}
	}

	const ranges = store.calendarRanges;
	return (
		<div
			className="fg-grid fg-calendar"
			data-range={range}
			data-dragging={drag.drag ? '' : undefined}
			aria-busy={state.loading || undefined}
		>
			<div className="fg-calendar-head">
				<div className="fg-calendar-nav">
					<button
						type="button"
						className="fg-icon-button"
						aria-label={store.t('previous')}
						onClick={() => store.stepCalendar(-1)}
					>
						<Glyph icons={store.config.icons} name={GridIcon.Previous} size={14} />
					</button>
					<button
						type="button"
						className="fg-button"
						onClick={() => store.setCalendarAnchor(startOfDay(new Date()))}
					>
						{store.t('today')}
					</button>
					<button
						type="button"
						className="fg-icon-button"
						aria-label={store.t('next')}
						onClick={() => store.stepCalendar(1)}
					>
						<Glyph icons={store.config.icons} name={GridIcon.Next} size={14} />
					</button>
				</div>
				<div className="fg-calendar-title" aria-live="polite">
					{title(store, range, from, to)}
				</div>
				{ranges.length > 1 ? (
					<Segmented
						value={range}
						label={store.t('calendarRange')}
						options={ranges.map((r) => ({ value: r, label: store.t(`calendarRange.${r}`) }))}
						onChange={(r) => store.setCalendar({ range: r })}
					/>
				) : null}
			</div>
			<div className="fg-calendar-body">{body}</div>
			{store.hasMore ? (
				<div className="fg-chart-note">
					<span>{store.t('partialRecords', { count: store.records.length, total: store.total ?? '…' })}</span>
					<button type="button" className="fg-button" onClick={() => store.loadMore()}>
						{store.t('loadMore')}
					</button>
				</div>
			) : null}
		</div>
	);
}

function Weekdays({ names, days }: { names: string[]; days?: Date[] }) {
	return (
		<div className="fg-calendar-weekdays" role="row">
			{names.map((name, i) => (
				<div
					key={name}
					className="fg-calendar-weekday"
					role="columnheader"
					data-today={(days && isSameDay(days[i], new Date())) || undefined}
				>
					{name}
					{days ? <span className="fg-calendar-weekday-date">{days[i]!.getDate()}</span> : null}
				</div>
			))}
		</div>
	);
}
