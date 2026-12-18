/**
 * TimelineView — a row per record with a bar along a time axis
 * (`ViewKind.Timeline`).
 *
 * A bar runs from `TimelineState.startKey` to `endKey`. Dragging it moves
 * the record by whole days; dragging either end resizes it. Rows are
 * virtualised down, and the axis is virtualised across by unit (day, week,
 * month or quarter). `laneKey` splits the rows into sections, `colorKey`
 * colours the bars by option, and `dependencyKey` draws an arrow from each
 * record a record waits for.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { type DaySpan, daysBetween, startOfDay } from '../engine/calendar';
import { type TimelineAxis, dayOffset, daysForPixels, draggedSpan } from '../engine/timeline';
import { Segmented } from '../menus/controls';
import { LineKind, TimelineEdge, TimelineScale } from '../types/enums';
import { tagColor } from './cells/util';
import { groupLabel } from './grid-view';
import { useGridStore, useStoreState } from './hooks';
import type { GridState, GridStore, TimelineModel } from './store';

/** Pixels a press must travel before it drags a bar instead of clicking it. */
const DRAG_THRESHOLD = 4;

interface DragState {
	recordId: string;
	edge: TimelineEdge;
	days: number;
}

function useTimelineDrag<TRecord>(store: GridStore<TRecord>, dayWidth: number) {
	const [drag, setDrag] = useState<DragState | null>(null);
	const start = (e: ReactPointerEvent, record: TRecord) => {
		if (e.button !== 0) return;
		const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-edge]');
		const edge = (handle?.dataset.edge as TimelineEdge | undefined) ?? TimelineEdge.Both;
		if (!store.canMoveOnTimeline(record, edge)) return;
		const recordId = store.adapter.getId(record);
		const x0 = e.clientX;
		let current: DragState | null = null;
		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - x0;
			if (!current && Math.abs(dx) < DRAG_THRESHOLD) return;
			const days = daysForPixels(dx, dayWidth);
			if (current?.days === days) return;
			current = { recordId, edge, days };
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
			store.moveOnTimeline(recordId, current.edge, current.days);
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

function unitLabel(unit: Date, scale: TimelineScale, locale: string | undefined, store: GridStore): string {
	switch (scale) {
		case TimelineScale.Day:
			// A day is narrow: its number, and the month where one begins. Weekends are shaded.
			return unit.getDate() === 1
				? unit.toLocaleDateString(locale, { month: 'short' })
				: unit.toLocaleDateString(locale, { day: 'numeric' });
		case TimelineScale.Week:
			return unit.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
		case TimelineScale.Month:
			return unit.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
		case TimelineScale.Quarter:
			return store.t('timelineQuarter', {
				quarter: Math.floor(unit.getMonth() / 3) + 1,
				year: unit.getFullYear(),
			});
	}
}

/** Days after the axis start until the first Saturday: where the weekend stripes begin. */
function weekendOffset(axis: TimelineAxis): number {
	return (6 - axis.from.getDay() + 7) % 7;
}

function TimelineBody<TRecord>({
	store,
	state,
	model,
	scale,
	todayRef,
}: {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	model: TimelineModel<TRecord>;
	scale: TimelineScale;
	/** Set to a function scrolling today into view, for the header's Today button. */
	todayRef: { current: (() => void) | null };
}) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const { metrics } = store;
	const dayWidth = metrics.timelineDayWidth[scale];
	const labelWidth = metrics.timelineLabelWidth;
	const rowHeight = metrics.timelineRowHeight;
	const headHeight = rowHeight;
	const { rows, axis, spans } = model;
	const timeline = store.timeline;
	const locale = store.calendarLocale;
	const totalDays = daysBetween(axis.from, axis.to);
	const width = labelWidth + totalDays * dayWidth;
	const height = headHeight + rows.length * rowHeight;
	const drag = useTimelineDrag(store, dayWidth);

	const rowVirtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => rowHeight,
		paddingStart: headHeight,
		overscan: 8,
	});
	const unitDays = (i: number) => daysBetween(axis.units[i]!, axis.units[i + 1] ?? axis.to);
	const unitVirtualizer = useVirtualizer({
		horizontal: true,
		count: axis.units.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: (i) => unitDays(i) * dayWidth,
		paddingStart: labelWidth,
		overscan: 4,
	});

	const today = startOfDay(new Date());
	const todayX = labelWidth + dayOffset(axis, today, dayWidth);
	const scrollToToday = () => {
		const el = scrollRef.current;
		if (el) el.scrollLeft = Math.max(0, todayX - labelWidth - (el.clientWidth - labelWidth) / 3);
	};
	// Open on today.
	useLayoutEffect(scrollToToday, [scale]);
	todayRef.current = scrollToToday;

	const dependencies = store.timelineDependencyProperty;
	// Row of each record, and the records waiting on each record.
	const { rowIndex, waiting } = useMemo(() => {
		const rowIndex = new Map<string, number>();
		const waiting = new Map<string, string[]>();
		rows.forEach((row, i) => {
			if (row.kind !== LineKind.Record) return;
			const id = store.adapter.getId(row.record);
			rowIndex.set(id, i);
			if (dependencies)
				for (const from of store.timelineDependencies(row.record))
					waiting.set(from, [...(waiting.get(from) ?? []), id]);
		});
		return { rowIndex, waiting };
	}, [rows, store, dependencies]);

	const shown = (recordId: string): DaySpan | undefined => {
		const span = spans.get(recordId);
		if (!span || drag.drag?.recordId !== recordId) return span;
		return draggedSpan(span, drag.drag.edge, drag.drag.days);
	};
	const barX = (span: DaySpan) => labelWidth + dayOffset(axis, span.start, dayWidth);
	const barWidth = (span: DaySpan) => (daysBetween(span.start, span.end) + 1) * dayWidth;

	const items = rowVirtualizer.getVirtualItems();
	const first = items[0]?.index ?? 0;
	const last = items[items.length - 1]?.index ?? -1;

	// Arrows into and out of the visible rows.
	const arrows: { key: string; d: string }[] = [];
	if (dependencies) {
		const seen = new Set<string>();
		const add = (fromId: string, toId: string) => {
			const key = `${fromId}>${toId}`;
			const a = shown(fromId);
			const b = shown(toId);
			const ia = rowIndex.get(fromId);
			const ib = rowIndex.get(toId);
			if (seen.has(key) || !a || !b || ia === undefined || ib === undefined) return;
			seen.add(key);
			const x1 = barX(a) + barWidth(a);
			const y1 = headHeight + ia * rowHeight + rowHeight / 2;
			const x2 = barX(b);
			const y2 = headHeight + ib * rowHeight + rowHeight / 2;
			arrows.push({ key, d: `M${x1} ${y1}H${x1 + 8}V${y2}H${x2 - 2}` });
		};
		for (let i = first; i <= last; i++) {
			const row = rows[i];
			if (row?.kind !== LineKind.Record) continue;
			const id = store.adapter.getId(row.record);
			for (const from of store.timelineDependencies(row.record)) add(from, id);
			for (const to of waiting.get(id) ?? []) add(id, to);
		}
	}

	const weekends = timeline.showWeekends && (scale === TimelineScale.Day || scale === TimelineScale.Week);
	const render = store.config.views?.timeline?.render;

	return (
		<div
			ref={scrollRef}
			className="fg-timeline-scroll"
			data-dragging={drag.drag ? '' : undefined}
			style={
				{
					'--fg-timeline-day': `${dayWidth}px`,
					'--fg-timeline-label-width': `${labelWidth}px`,
					'--fg-timeline-row-height': `${rowHeight}px`,
				} as CSSProperties
			}
		>
			<div className="fg-timeline-canvas" style={{ width, height }}>
				<div className="fg-timeline-axis" role="row" style={{ width, height: headHeight }}>
					<div className="fg-timeline-corner" />
					{unitVirtualizer.getVirtualItems().map((item) => {
						const unit = axis.units[item.index]!;
						const current = today >= unit && today < (axis.units[item.index + 1] ?? axis.to);
						return (
							<div
								key={item.key}
								className="fg-timeline-unit"
								role="columnheader"
								data-current={current || undefined}
								style={{ left: item.start, width: item.size }}
							>
								{unitLabel(unit, scale, locale, store)}
							</div>
						);
					})}
				</div>
				{weekends ? (
					<div
						className="fg-timeline-weekends"
						style={{
							left: labelWidth,
							top: headHeight,
							width: totalDays * dayWidth,
							height: rows.length * rowHeight,
							backgroundPositionX: weekendOffset(axis) * dayWidth,
						}}
					/>
				) : null}
				{unitVirtualizer.getVirtualItems().map((item) => (
					<div
						key={item.key}
						className="fg-timeline-gridline"
						style={{ left: item.start, top: headHeight, height: rows.length * rowHeight }}
					/>
				))}
				{timeline.showToday && today >= axis.from && today < axis.to ? (
					<div
						className="fg-timeline-today"
						style={{ left: todayX + dayWidth / 2, top: headHeight, height: rows.length * rowHeight }}
					/>
				) : null}
				{items.map((item) => {
					const row = rows[item.index]!;
					if (row.kind === LineKind.GroupHeader) {
						const lane = store.timelineLaneProperty;
						return (
							<div
								key={item.key}
								className="fg-timeline-row fg-timeline-section"
								role="row"
								style={{ top: item.start, width, height: rowHeight }}
							>
								<div className="fg-timeline-label">
									{lane ? groupLabel(store, lane, row.group) : row.group.id}
									<span className="fg-group-count">{row.group.count}</span>
								</div>
							</div>
						);
					}
					const id = store.adapter.getId(row.record);
					const title = store.recordTitle(row.record) || store.t('untitled');
					const span = shown(id);
					const color = tagColor(store.timelineColor(row.record));
					const resizable = !!store.timelineEndProperty;
					return (
						<div
							key={item.key}
							className="fg-timeline-row"
							role="row"
							data-record={id}
							data-selected={state.selection.includes(id) || undefined}
							style={{ top: item.start, width, height: rowHeight }}
						>
							<button
								type="button"
								className="fg-timeline-label"
								aria-current={id === store.currentRecordId || undefined}
								onClick={() => store.activateRecord(id)}
								onContextMenu={(e) => store.openRecordMenu(id, e.nativeEvent)}
							>
								<span className="fg-text">{title}</span>
							</button>
							{span ? (
								<div
									role="button"
									tabIndex={0}
									className="fg-timeline-bar"
									data-record={id}
									data-dragging={drag.drag?.recordId === id || undefined}
									aria-label={title}
									title={title}
									style={{
										left: barX(span),
										width: barWidth(span),
										...(color ? { '--fg-timeline-bar-bg': color } : {}),
									}}
									onPointerDown={(e) => drag.start(e, row.record)}
									onClick={() => store.activateRecord(id)}
									onKeyDown={(e) => {
										if (e.key === 'Enter') store.activateRecord(id);
									}}
									onContextMenu={(e) => store.openRecordMenu(id, e.nativeEvent)}
								>
									{resizable && store.canMoveOnTimeline(row.record, TimelineEdge.Start) ? (
										<span className="fg-timeline-handle" data-edge={TimelineEdge.Start} />
									) : null}
									{render ? render(row.record, store.ctx) : <span className="fg-text">{title}</span>}
									{resizable && store.canMoveOnTimeline(row.record, TimelineEdge.End) ? (
										<span className="fg-timeline-handle" data-edge={TimelineEdge.End} />
									) : null}
								</div>
							) : null}
						</div>
					);
				})}
				{arrows.length ? (
					<svg className="fg-timeline-arrows" width={width} height={height} aria-hidden="true">
						<defs>
							<marker
								id="fg-timeline-arrow"
								viewBox="0 0 6 6"
								refX="5"
								refY="3"
								markerWidth="6"
								markerHeight="6"
								orient="auto"
							>
								<path d="M0 0L6 3L0 6z" />
							</marker>
						</defs>
						{arrows.map((a) => (
							<path key={a.key} d={a.d} markerEnd="url(#fg-timeline-arrow)" />
						))}
					</svg>
				) : null}
			</div>
		</div>
	);
}

export function TimelineView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const scale = store.timeline.scale;
	const model = store.timelineModel;
	const todayRef = useRef<(() => void) | null>(null);

	if (!store.timelineStartProperty) {
		return (
			<div className="fg-grid fg-timeline">
				<div className="fg-empty">{store.t('timelineNeedsDate')}</div>
			</div>
		);
	}

	const scales = store.timelineScales;
	return (
		<div className="fg-grid fg-timeline" data-scale={scale} aria-busy={state.loading || undefined}>
			<div className="fg-calendar-head">
				<div className="fg-calendar-nav">
					<button type="button" className="fg-button" onClick={() => todayRef.current?.()}>
						{store.t('today')}
					</button>
				</div>
				<div className="fg-calendar-title" />
				{scales.length > 1 ? (
					<Segmented
						value={scale}
						label={store.t('timelineScale')}
						options={scales.map((s) => ({ value: s, label: store.t(`timelineScale.${s}`) }))}
						onChange={(s) => store.setTimeline({ scale: s })}
					/>
				) : null}
			</div>
			<TimelineBody key={scale} store={store} state={state} model={model} scale={scale} todayRef={todayRef} />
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
