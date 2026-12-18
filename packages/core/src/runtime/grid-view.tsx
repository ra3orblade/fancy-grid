/**
 * GridView — the virtualised table: sticky header, body lines, sticky footer.
 * Rows are virtualised with @tanstack/react-virtual; columns are windowed by
 * hand so frozen columns can stay `position: sticky`.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import clsx from 'clsx';
import {
	type CSSProperties,
	type MouseEvent as ReactMouseEvent,
	memo,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { aggregatesFor, formatAggregate } from '../engine/aggregate';
import { bucketLabel } from '../engine/buckets';
import type { ColumnLayout } from '../engine/columns';
import { EMPTY_GROUP, groupSpecOf } from '../engine/group';
import type { Line, RecordLine } from '../engine/lines';
import { rangeBounds } from '../engine/navigation';
import { formatValue, getValue, resolveOptions } from '../engine/values';
import type { GridMetrics } from '../types/chrome';
import type { CellAddress } from '../types/context';
import {
	AggregateKind,
	Align,
	DateBucket,
	EditorKind,
	GridIcon,
	GridMenu,
	InsertPlacement,
	LineKind,
	PropertyKind,
	RowHeight,
	RowOpenTrigger,
} from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { GroupInfo } from '../types/source';
import { Tag, renderCellDisplay } from './cells/display';
import { renderCellEditor } from './cells/editor';
import { cellDomId, editorKindOf } from './cells/util';
import { DropZone, useDrag } from './drag';
import { DetailRow, RowTree } from './expansion';
import { FilterRow } from './filter-row';
import { HeaderRow } from './header';
import { useGridStore, useStoreState } from './hooks';
import { Glyph } from './icons';
import { handleCopy, handleGridKeyDown, handlePaste } from './keyboard';
import { useNativeDrag } from './native-drag';
import { RecordIcon } from './record-icon';
import { useRowScroll } from './scroll-target';
import type { EditingState, GridStore } from './store';

const COL_OVERSCAN = 2;

function lineHeight(line: Line, rowHeight: number, metrics: GridMetrics): number {
	switch (line.kind) {
		case LineKind.GroupHeader:
			return metrics.groupHeight;
		case LineKind.GroupFooter:
			return metrics.footerHeight;
		case LineKind.AddRow:
			return metrics.addRowHeight;
		default:
			return rowHeight;
	}
}

/** Indices of the unfrozen columns intersecting the viewport. */
function columnWindow(columns: ColumnLayout[], frozenCount: number, scrollLeft: number, width: number, gutter: number) {
	const frozenWidth = frozenCount ? columns[frozenCount - 1]!.left + columns[frozenCount - 1]!.width : 0;
	const from = scrollLeft + frozenWidth;
	const to = scrollLeft + width - gutter;
	let start = frozenCount;
	while (start < columns.length - 1 && columns[start]!.left + columns[start]!.width < from) start++;
	let end = start;
	while (end < columns.length - 1 && columns[end]!.left < to) end++;
	return {
		start: Math.max(frozenCount, start - COL_OVERSCAN),
		end: Math.min(columns.length - 1, end + COL_OVERSCAN),
	};
}

export interface VisibleColumns<TRecord = any> {
	frozen: ColumnLayout<TRecord>[];
	rest: ColumnLayout<TRecord>[];
	/** Width of the gap standing in for unrendered columns before `rest`. */
	spacer: number;
	/** Leading column (drag handle, row checkbox). */
	gutter: number;
	/** `Pin.Start` columns, right after the gutter. */
	pinStart: ColumnLayout<TRecord>[];
	/** Where the user's columns start: the gutter plus the start pins. */
	lead: number;
	/** `Pin.End` columns, inside the trailing column. */
	pinEnd: ColumnLayout<TRecord>[];
	/** Trailing column; 0 when it is off. */
	tail: number;
}

/** Display-only cells of pinned columns: never active, edited, copied or navigated to. */
export function PinnedCells<TRecord>({
	store,
	record,
	columns,
	offset,
}: {
	store: GridStore<TRecord>;
	/** Null in the header and footer, which leave pinned columns blank. */
	record: TRecord | null;
	columns: ColumnLayout<TRecord>[];
	/** Sticky left edge of the first column; undefined inside the tail. */
	offset?: number;
}) {
	return (
		<>
			{columns.map((column) => {
				const { property } = column;
				const style: CSSProperties = { width: column.width };
				if (offset !== undefined) style.left = offset + column.left;
				const value = record === null ? undefined : getValue(record, property);
				const extra = property.cell?.className;
				return (
					<div
						key={column.key}
						role={record === null ? 'presentation' : 'gridcell'}
						className={clsx(
							'fg-cell',
							'fg-pin-cell',
							record !== null && typeof extra === 'function'
								? (extra as (v: any, r: TRecord) => string | undefined)(value, record)
								: typeof extra === 'string'
									? extra
									: undefined
						)}
						style={style}
						data-pin={property.pin}
						data-pin-key={column.key}
						data-align={property.align}
					>
						{record === null ? null : renderCellDisplay(value, record, property, store.ctx)}
					</div>
				);
			})}
		</>
	);
}

/** The trailing column of a body or footer row: the end pins, or nothing. */
function Tail<TRecord>({
	store,
	record,
	columns,
}: { store: GridStore<TRecord>; record: TRecord | null; columns: VisibleColumns<TRecord> }) {
	if (!columns.tail || !columns.pinEnd.length) return null;
	return (
		<div className="fg-tail" style={{ width: columns.tail }} data-pinned="">
			<PinnedCells store={store} record={record} columns={columns.pinEnd} />
		</div>
	);
}

// ── Cells ───────────────────────────────────────────────────────────────

interface CellProps<TRecord> {
	store: GridStore<TRecord>;
	line: RecordLine<TRecord>;
	column: ColumnLayout<TRecord>;
	gutter: number;
	/** Prefix of the cell's DOM id; the grid points `aria-activedescendant` at it. */
	idPrefix: string;
	active: boolean;
	inRange: boolean;
	editing: EditingState | null;
	wrap: boolean;
	lastFrozen: boolean;
}

function Cell<TRecord>({
	store,
	line,
	column,
	gutter,
	idPrefix,
	active,
	inRange,
	editing,
	wrap,
	lastFrozen,
}: CellProps<TRecord>) {
	const { property } = column;
	const value = getValue(line.record, property);
	const editable = store.canEdit(line.record, column.key);
	const editor = editing ? renderCellEditor(store, line.record, property, value, editing.initialText) : null;
	const content = editor ?? renderCellDisplay(value, line.record, property, store.ctx);
	const align =
		column.view.align ?? property.align ?? (property.kind === PropertyKind.Number ? Align.Right : Align.Left);
	const extra = property.cell?.className;
	const style: CSSProperties = { width: column.width };
	if (column.frozen) style.left = gutter + column.left;
	const showOpen =
		property.primary && store.canOpen && store.features.rowOpen.trigger === RowOpenTrigger.Button && !editor;

	return (
		<div
			id={cellDomId(idPrefix, line.recordIndex, column.index)}
			role="gridcell"
			aria-colindex={column.index + 1}
			aria-selected={active || inRange || undefined}
			aria-readonly={!editable || undefined}
			className={clsx(
				'fg-cell',
				typeof extra === 'function'
					? (extra as (v: any, r: TRecord) => string | undefined)(value, line.record)
					: extra
			)}
			style={style}
			data-key={column.key}
			data-kind={property.kind}
			data-align={align}
			data-active={active || undefined}
			data-in-range={inRange || undefined}
			data-editing={editor ? '' : undefined}
			data-frozen={column.frozen || undefined}
			data-frozen-last={lastFrozen || undefined}
			data-readonly={!editable || undefined}
			data-wrap={(wrap && (store.view.wrap || column.view.wrap)) || undefined}
			data-primary={property.primary || undefined}
		>
			{property.primary ? <RowTree store={store} line={line} /> : null}
			{property.primary ? <RecordIcon store={store} record={line.record} /> : null}
			{content ??
				(active && editable && property.placeholder ? (
					<span className="fg-placeholder">{property.placeholder}</span>
				) : null)}
			{showOpen ? (
				<button
					type="button"
					className="fg-open"
					tabIndex={-1}
					onMouseDown={(e) => e.stopPropagation()}
					onClick={(e) => {
						e.stopPropagation();
						store.openRecord(line.recordId);
					}}
				>
					{store.t('open')}
				</button>
			) : null}
		</div>
	);
}

// ── Lines ───────────────────────────────────────────────────────────────

interface RowProps<TRecord> {
	store: GridStore<TRecord>;
	line: RecordLine<TRecord>;
	columns: VisibleColumns<TRecord>;
	idPrefix: string;
	width: number;
	top: number;
	height: number | undefined;
	index: number;
	activeKey: string | null;
	editing: EditingState | null;
	/** Column index bounds of the range on this row. */
	rangeFrom: number;
	rangeTo: number;
	selected: boolean;
	/** The record open beside the grid. */
	current: boolean;
	canDrag: boolean;
	wrap: boolean;
	className: string | undefined;
	measure: ((el: HTMLElement | null) => void) | undefined;
	dragging: boolean;
	/** Edge a dragged row would be dropped at. */
	drop: InsertPlacement | undefined;
}

function RecordRowInner<TRecord>(p: RowProps<TRecord>) {
	const { store, line, columns } = p;
	const { gutter } = columns;
	const { rowSelection } = store.features;
	const dnd = useDrag().useRecordDnd(store, line);
	const { measure } = p;
	const dndRef = dnd.ref;
	const ref = useCallback(
		(el: HTMLElement | null) => {
			dndRef(el);
			measure?.(el);
		},
		[dndRef, measure]
	);
	const cell = (column: ColumnLayout<TRecord>, lastFrozen = false) => (
		<Cell
			key={column.key}
			store={store}
			line={line}
			column={column}
			gutter={columns.lead}
			idPrefix={p.idPrefix}
			active={p.activeKey === column.key}
			inRange={column.index >= p.rangeFrom && column.index <= p.rangeTo}
			editing={p.editing && p.editing.cell.key === column.key ? p.editing : null}
			wrap={p.wrap}
			lastFrozen={lastFrozen}
		/>
	);
	return (
		<div
			ref={ref}
			role="row"
			aria-rowindex={line.recordIndex + 2}
			aria-selected={p.selected || undefined}
			aria-current={p.current || undefined}
			aria-expanded={line.expanded}
			className={clsx('fg-row', p.className)}
			style={{
				transform: `translateY(${p.top}px)`,
				width: p.width,
				height: p.height,
				minHeight: p.wrap ? store.metrics.rowHeights[RowHeight.Short] : undefined,
			}}
			data-line={line.id}
			data-index={p.index}
			data-selected={p.selected || undefined}
			data-current={p.current || undefined}
			data-dragging={p.dragging || undefined}
			data-drop={p.drop}
			data-openable={store.opensOnClick || undefined}
		>
			{gutter ? (
				<div className="fg-gutter" style={{ width: gutter }}>
					{store.config.chrome?.rowNumbers ? (
						<span className="fg-row-number" aria-hidden="true">
							{store.rowNumber(line.id)}
						</span>
					) : null}
					{p.canDrag ? (
						<span
							className="fg-handle"
							aria-hidden="true"
							{...dnd.listeners}
							onMouseDown={(e) => e.stopPropagation()}
							onClick={() => store.toggleSelection(line.recordId)}
						>
							<Glyph icons={store.config.icons} name={GridIcon.DragHandle} size={14} weight="bold" />
						</span>
					) : null}
					{rowSelection.enabled && rowSelection.checkboxColumn && !line.depth ? (
						<span
							role="checkbox"
							aria-checked={p.selected}
							aria-label={store.t('selected', { count: 1 })}
							className="fg-check fg-row-check"
							data-checked={p.selected || undefined}
							onMouseDown={(e) => e.stopPropagation()}
							onClick={(e) => {
								e.stopPropagation();
								store.toggleSelection(line.recordId, e.shiftKey);
							}}
						>
							{p.selected ? (
								<Glyph icons={store.config.icons} name={GridIcon.Check} size={12} weight="bold" />
							) : null}
						</span>
					) : null}
				</div>
			) : null}
			<PinnedCells store={store} record={line.record} columns={columns.pinStart} offset={gutter} />
			{columns.frozen.map((c, i) => cell(c, i === columns.frozen.length - 1))}
			{columns.spacer ? <div className="fg-spacer" style={{ width: columns.spacer }} /> : null}
			{columns.rest.map((c) => cell(c))}
			<Tail store={store} record={line.record} columns={columns} />
		</div>
	);
}

const RecordRow = memo(RecordRowInner) as typeof RecordRowInner;

export function groupLabel<TRecord>(store: GridStore<TRecord>, property: PropertySpec<TRecord>, group: GroupInfo) {
	const { id, value } = group;
	if (id === EMPTY_GROUP) return <span className="fg-muted">{store.t('noValue')}</span>;
	const spec = groupSpecOf(property);
	if (spec?.getLabel) return <span>{spec.getLabel(id, store.ctx)}</span>;
	if (property.kind === PropertyKind.Select || property.kind === PropertyKind.MultiSelect) {
		const option = resolveOptions(property, store.ctx).find((o) => o.id === id);
		return <Tag name={option?.name ?? id} color={option?.color} />;
	}
	if (property.kind === PropertyKind.Checkbox) return <span>{store.t(value ? 'checked' : 'unchecked')}</span>;
	if (property.kind === PropertyKind.Date && !spec?.getGroupId) {
		const bucket = store.view.groupBy?.dateBucket ?? DateBucket.Day;
		if (bucket === DateBucket.Day)
			return <span>{formatValue(value, { ...property, includeTime: false } as PropertySpec<TRecord>)}</span>;
		return (
			<span>
				{bucketLabel(Number(id), bucket, {
					locale: property.locale,
					relative: (span) => store.t(`relativeSpan.${span}`),
				})}
			</span>
		);
	}
	return <span>{formatValue(Array.isArray(value) ? value : value, property, undefined, store.ctx) || id}</span>;
}

interface FooterCellsProps<TRecord> {
	store: GridStore<TRecord>;
	columns: VisibleColumns<TRecord>;
	groupId?: string;
	/** Bumps when data or aggregate choices change. */
	version: unknown;
}

function FooterCells<TRecord>({ store, columns, groupId }: FooterCellsProps<TRecord>) {
	const { gutter, lead } = columns;
	const cell = (column: ColumnLayout<TRecord>, lastFrozen = false) => {
		const kind = column.view.aggregate ?? AggregateKind.None;
		const offered = aggregatesFor(column.property).length > 0;
		const raw = kind === AggregateKind.None ? null : store.aggregateValue(column.key, kind, groupId);
		const style: CSSProperties = { width: column.width };
		if (column.frozen) style.left = lead + column.left;
		return (
			<div
				key={column.key}
				className="fg-cell fg-foot-cell"
				style={style}
				data-frozen={column.frozen || undefined}
				data-frozen-last={lastFrozen || undefined}
				data-empty={kind === AggregateKind.None || undefined}
				data-disabled={!offered || undefined}
				onClick={(e) => offered && store.openMenu(GridMenu.Aggregate, e.currentTarget, { key: column.key })}
			>
				{kind === AggregateKind.None ? (
					offered ? (
						<span className="fg-foot-hint">{store.t('calculate')}</span>
					) : null
				) : (
					<>
						<span className="fg-foot-label">{store.t(`aggregate.${kind}`)}</span>
						<span className="fg-foot-value">{formatAggregate(raw, column.property, kind) || '–'}</span>
					</>
				)}
			</div>
		);
	};
	return (
		<>
			{gutter ? <div className="fg-gutter" style={{ width: gutter }} /> : null}
			<PinnedCells store={store} record={null} columns={columns.pinStart} offset={gutter} />
			{columns.frozen.map((c, i) => cell(c, i === columns.frozen.length - 1))}
			{columns.spacer ? <div className="fg-spacer" style={{ width: columns.spacer }} /> : null}
			{columns.rest.map((c) => cell(c))}
			<Tail store={store} record={null} columns={columns} />
		</>
	);
}

// ── GridView ────────────────────────────────────────────────────────────

export function GridView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const { RecordDnd } = useDrag();
	const state = useStoreState(store);
	const { features } = store;
	const view = store.view;
	const layout = store.layout;
	const lines = store.lines;
	const idPrefix = `fg${useId().replace(/[^\w-]/g, '')}`;
	const scrollerRef = useRef<HTMLDivElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	// A cell's press belongs to cell navigation, the handle's to the reorder drag.
	const nativeDrag = useNativeDrag(
		store,
		rootRef,
		(target) =>
			(store.features.cellNavigation && !!target.closest('[data-key]')) ||
			(store.canReorder && !!target.closest('.fg-handle'))
	);
	const bodyRef = useRef<HTMLDivElement>(null);

	const { metrics } = store;
	const gutter = store.gutterWidth;
	// The user's columns start after the gutter and the start pins; frozen offsets count from here.
	const lead = gutter + layout.pinStartWidth;
	const tail = layout.tailWidth;
	const width = lead + layout.totalWidth + tail;
	// A wrapping column makes rows as tall as their text, so they are measured.
	const wrap = features.wrap && (view.wrap || view.properties.some((p) => p.visible && p.wrap));
	const rowHeight = metrics.rowHeights[store.rowHeight];
	const showFooter = store.canAggregate;
	const filterRow = store.filterRowVisible;

	// ── Row virtualisation ──────────────────────────────────────────────
	// Rows scroll in the grid's own scroller, or with the page when the grid is as tall as its rows.
	const scroll = useRowScroll(store, scrollerRef, bodyRef);
	const { margin, page } = scroll;
	const headWrapRef = useRef<HTMLDivElement>(null);
	const footWrapRef = useRef<HTMLDivElement>(null);
	const virtualizer = useVirtualizer({
		...scroll.options,
		count: lines.length,
		estimateSize: (i) => {
			const line = lines[i]!;
			return line.kind === LineKind.Detail
				? (store.config.views?.expansion?.estimateHeight?.(line.record) ?? metrics.detailHeight)
				: lineHeight(line, rowHeight, metrics);
		},
		getItemKey: (i) => lines[i]!.id,
		overscan: 8,
		// Scroll offsets are measured from the body, which sits under the sticky header (and filter row).
		scrollPaddingStart: metrics.headerHeight + (filterRow ? metrics.filterRowHeight : 0),
		scrollPaddingEnd: showFooter ? metrics.footerHeight : 0,
	});
	// Fixed heights change with the row-height setting; cached sizes must follow.
	useLayoutEffect(() => {
		virtualizer.measure();
	}, [rowHeight, wrap, metrics, virtualizer]);
	const items = virtualizer.getVirtualItems();

	// ── Column windowing ────────────────────────────────────────────────
	const [viewport, setViewport] = useState({ left: 0, width: 1200 });
	useLayoutEffect(() => {
		const el = scrollerRef.current;
		if (!el) return;
		let frame = 0;
		const read = () => {
			frame = 0;
			setViewport((prev) =>
				prev.left === el.scrollLeft && prev.width === el.clientWidth
					? prev
					: { left: el.scrollLeft, width: el.clientWidth }
			);
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(read);
		};
		read();
		el.addEventListener('scroll', schedule, { passive: true });
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
		observer?.observe(el);
		return () => {
			el.removeEventListener('scroll', schedule);
			observer?.disconnect();
			if (frame) cancelAnimationFrame(frame);
		};
	}, []);

	// The page-scroll header and footer sit outside the scroller; keep them level with it.
	useLayoutEffect(() => {
		const el = scrollerRef.current;
		if (!el || !page) return;
		const sync = () => {
			if (headWrapRef.current) headWrapRef.current.scrollLeft = el.scrollLeft;
			if (footWrapRef.current) footWrapRef.current.scrollLeft = el.scrollLeft;
		};
		sync();
		el.addEventListener('scroll', sync, { passive: true });
		return () => el.removeEventListener('scroll', sync);
	}, [page]);

	// Flex columns share what the viewport leaves after the gutter.
	useLayoutEffect(() => {
		store.setSpace(viewport.width - gutter);
	}, [store, viewport.width, gutter]);

	const win = columnWindow(layout.columns, layout.frozenCount, viewport.left, viewport.width, lead);
	const columns = useMemo<VisibleColumns<TRecord>>(() => {
		const frozen = layout.columns.slice(0, layout.frozenCount);
		const rest = layout.columns.slice(win.start, win.end + 1);
		const first = rest[0];
		return {
			frozen,
			rest,
			spacer: first ? first.left - layout.frozenWidth : 0,
			gutter,
			pinStart: layout.pinStart,
			lead,
			pinEnd: layout.pinEnd,
			tail,
		};
	}, [layout, win.start, win.end, gutter, lead, tail]);

	// ── Store wiring ────────────────────────────────────────────────────
	useEffect(() => {
		store.setRoot(rootRef.current);
		store.setScrollHandler((cell: CellAddress) => {
			const line = store.lineOf(cell);
			const scroller = scrollerRef.current;
			if (!line || !scroller) return;
			const index = store.lines.indexOf(line);
			if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
			const column = store.layout.columns.find((c) => c.key === cell.key);
			if (!column || column.frozen) return;
			const g = lead;
			const left = g + column.left;
			const visibleFrom = scroller.scrollLeft + g + store.layout.frozenWidth;
			const visibleTo = scroller.scrollLeft + scroller.clientWidth;
			if (left < visibleFrom) scroller.scrollLeft = left - g - store.layout.frozenWidth;
			else if (left + column.width > visibleTo) scroller.scrollLeft = left + column.width - scroller.clientWidth;
		});
		return () => {
			store.setRoot(null);
			store.setScrollHandler(null);
		};
	}, [store, virtualizer, lead]);

	// A different view starts at the top-left, not wherever the last one was scrolled.
	useLayoutEffect(() => {
		scrollerRef.current?.scrollTo({ top: 0, left: 0 });
	}, [view.id]);
	useLayoutEffect(() => {
		if (state.scrollRev) scroll.toTop();
	}, [state.scrollRev]);

	// ── Infinite loading (remote sources) ───────────────────────────────
	const lastItem = items[items.length - 1];
	useEffect(() => {
		if (!store.paged || !lastItem) return;
		if (!state.groups) {
			if (lastItem.index >= lines.length - 10) store.loadMore();
			return;
		}
		// Grouped: load the next page of any group whose last loaded row is on screen.
		const seen = new Set<string>();
		for (const item of items) {
			const line = lines[item.index];
			const next = lines[item.index + 1];
			if (line?.kind !== LineKind.Record || line.groupId === undefined || seen.has(line.groupId)) continue;
			if (next?.kind === LineKind.Record && next.groupId === line.groupId) continue;
			seen.add(line.groupId);
			store.loadMore(line.groupId);
		}
	}, [store, lastItem?.index, lines, state.groups]);

	// ── Pointer: select, range-drag, edit ───────────────────────────────
	const cellFromEvent = (target: EventTarget | null): CellAddress | null => {
		const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-key]');
		const row = el?.closest<HTMLElement>('[data-line]');
		if (!el || !row || !bodyRef.current?.contains(el)) return null;
		const line = store.lineOf({ recordId: '', lineId: row.dataset.line! });
		return line ? { recordId: line.recordId, key: el.dataset.key!, lineId: line.id } : null;
	};
	/** The record row an event landed on, whether on a cell, a pinned cell or the gutter. */
	const recordFromEvent = (target: EventTarget | null): string | null => {
		const row = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-line]');
		if (!row || !bodyRef.current?.contains(row)) return null;
		return store.lineOf({ recordId: '', lineId: row.dataset.line! })?.recordId ?? null;
	};
	const dragAnchor = useRef<CellAddress | null>(null);

	// A control the host put in a cell keeps its clicks: no activation, range, open or edit.
	const ownsEvent = (e: ReactMouseEvent) => store.isInteractive(e.target, bodyRef.current);

	const onMouseDown = (e: ReactMouseEvent) => {
		if (e.button !== 0 || ownsEvent(e)) return;
		const cell = cellFromEvent(e.target);
		if (!cell) return;
		const current = store.getState();
		if (current.editing) {
			// Clicking elsewhere commits through the editor's blur.
			if (current.editing.cell.lineId === cell.lineId && current.editing.cell.key === cell.key) return;
		}
		if (!features.cellNavigation) return;
		const active = current.activeCell;
		const same = active && active.lineId === cell.lineId && active.key === cell.key;
		if (e.shiftKey && active && features.rangeSelection) {
			e.preventDefault();
			store.setRange({ anchor: active, focus: cell });
			rootRef.current?.focus({ preventScroll: true });
			return;
		}
		const property = store.getProperty(cell.key);
		const toggles = property && editorKindOf(property) === EditorKind.Toggle;
		if (same && !current.range && !toggles && !store.opensOnClick) {
			// Second click on the active cell enters it.
			e.preventDefault();
			store.activate(cell);
			return;
		}
		e.preventDefault();
		rootRef.current?.focus({ preventScroll: true });
		store.setActiveCell(cell);
		// A checkbox toggles on the first click, when the click lands on the box itself.
		if (toggles && (e.target as HTMLElement).closest('.fg-check')) store.activate(cell);
		dragAnchor.current = features.rangeSelection ? cell : null;
	};

	const onMouseOver = (e: ReactMouseEvent) => {
		const anchor = dragAnchor.current;
		if (!anchor || e.buttons !== 1) return;
		const cell = cellFromEvent(e.target);
		if (!cell) return;
		const range = store.getState().range;
		if (cell.lineId === anchor.lineId && cell.key === anchor.key) {
			if (range) store.setRange(null);
		} else if (!range || range.focus.lineId !== cell.lineId || range.focus.key !== cell.key) {
			store.setRange({ anchor, focus: cell });
		}
	};

	useEffect(() => {
		const up = () => {
			dragAnchor.current = null;
		};
		window.addEventListener('mouseup', up);
		return () => window.removeEventListener('mouseup', up);
	}, []);

	const onDoubleClick = (e: ReactMouseEvent) => {
		if (ownsEvent(e)) return;
		const cell = cellFromEvent(e.target);
		if (!cell) return;
		if (features.rowOpen.enabled && features.rowOpen.trigger === RowOpenTrigger.DoubleClick)
			return store.openRecord(cell.recordId);
		if (!store.getState().editing) store.activate(cell);
	};

	const onClick = (e: ReactMouseEvent) => {
		if (!features.rowOpen.enabled || e.button !== 0 || ownsEvent(e)) return;
		if (store.opensOnClick) {
			// A modified click selects or extends; a drag that made a range is not a click.
			if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || store.getState().range) return;
			if ((e.target as HTMLElement).closest('.fg-gutter')) return;
			const recordId = recordFromEvent(e.target);
			if (recordId) store.openRecord(recordId);
			return;
		}
		const cell = cellFromEvent(e.target);
		if (cell && features.rowOpen.trigger === RowOpenTrigger.PrimaryClick && store.getProperty(cell.key)?.primary)
			store.openRecord(cell.recordId);
	};

	const onContextMenu = (e: ReactMouseEvent) => {
		// Pinned cells have no cell address but still belong to their row.
		const cell = cellFromEvent(e.target);
		const recordId = cell?.recordId ?? recordFromEvent(e.target);
		if (recordId) store.openRecordMenu(recordId, e.nativeEvent, cell ?? undefined);
	};

	// ── Render ──────────────────────────────────────────────────────────
	const nav = store.nav;
	const navRange = store.navRange(state.range);
	const bounds = navRange ? rangeBounds(nav, navRange) : null;
	const selected = useMemo(() => new Set(state.selection), [state.selection]);
	const current = store.currentRecordId;
	const groupProperty = view.groupBy ? store.getProperty(view.groupBy.key) : undefined;
	const canDrag = store.canReorder;
	const rowClassName = store.config.chrome?.rowClassName;
	const measure = wrap ? virtualizer.measureElement : undefined;
	const empty = !state.loading && lines.every((l) => l.kind !== LineKind.Record && l.kind !== LineKind.GroupHeader);
	const emptyState = store.config.chrome?.emptyState;

	// Focus stays on the grid; assistive tech follows the active cell through its id.
	let activeId: string | undefined;
	if (state.activeCell) {
		const line = store.lineOf(state.activeCell);
		const column = layout.columns.find((c) => c.key === state.activeCell!.key);
		const lineIndex = line ? lines.indexOf(line) : -1;
		const rowShown = items.some((item) => item.index === lineIndex);
		const columnShown = !!column && (column.frozen || (column.index >= win.start && column.index <= win.end));
		if (line && column && rowShown && columnShown) activeId = cellDomId(idPrefix, line.recordIndex, column.index);
	}

	return (
		<RecordDnd store={store}>
			{(dnd) => (
				<div
					ref={rootRef}
					{...nativeDrag}
					className="fg-grid"
					role="grid"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a grid is a composite widget; it holds focus and points at the active cell
					tabIndex={0}
					aria-rowcount={(store.total ?? nav.rows.length) + 1}
					aria-colcount={layout.columns.length}
					aria-multiselectable={features.rowSelection.enabled || undefined}
					aria-busy={state.loading || undefined}
					aria-activedescendant={activeId}
					aria-label={view.name}
					data-dragging={dnd.ids.length ? '' : undefined}
					data-loading={state.loading || undefined}
					data-fits={store.autoHeight || undefined}
					data-page-scroll={page || undefined}
					data-text-select={!features.cellNavigation || undefined}
					onKeyDown={(e) => handleGridKeyDown(store, e)}
					onCopy={(e) => handleCopy(store, e)}
					onCut={(e) => handleCopy(store, e, true)}
					onPaste={(e) => handlePaste(store, e)}
				>
					{page ? (
						// Rows scroll with the page: the header sticks to it from outside the sideways scroller.
						<div
							ref={headWrapRef}
							className="fg-head-wrap"
							data-sticky={features.stickyHeader || undefined}
						>
							<div style={{ width }}>
								<HeaderRow columns={columns} sticky={false} />
								{filterRow ? <FilterRow columns={columns} sticky={false} /> : null}
							</div>
						</div>
					) : null}
					<div ref={scrollerRef} className="fg-scroller">
						<div className="fg-canvas" style={{ width }}>
							{page ? null : <HeaderRow columns={columns} sticky={features.stickyHeader} />}
							{filterRow && !page ? <FilterRow columns={columns} sticky={features.stickyHeader} /> : null}
							{/* biome-ignore lint/a11y/useKeyWithMouseEvents: range dragging is pointer-only; Shift+arrows is the keyboard path */}
							<div
								ref={bodyRef}
								className="fg-body"
								style={{ height: virtualizer.getTotalSize() }}
								onMouseDown={onMouseDown}
								onMouseOver={onMouseOver}
								onDoubleClick={onDoubleClick}
								onClick={onClick}
								onContextMenu={onContextMenu}
							>
								{items.map((item) => {
									const line = lines[item.index];
									if (!line) return null;
									const style: CSSProperties = {
										transform: `translateY(${item.start - margin}px)`,
										width,
										height: item.size,
									};

									if (line.kind === LineKind.Record) {
										const isActive = state.activeCell?.lineId === line.id;
										const inRows =
											!!bounds &&
											line.recordIndex >= bounds.top &&
											line.recordIndex <= bounds.bottom;
										return (
											<RecordRow
												key={line.id}
												store={store}
												line={line}
												columns={columns}
												idPrefix={idPrefix}
												width={width}
												top={item.start - margin}
												height={wrap ? undefined : item.size}
												index={item.index}
												activeKey={isActive ? state.activeCell!.key : null}
												editing={state.editing?.cell.lineId === line.id ? state.editing : null}
												rangeFrom={inRows ? bounds!.left : -1}
												rangeTo={inRows ? bounds!.right : -2}
												selected={selected.has(line.recordId)}
												current={line.recordId === current}
												canDrag={canDrag}
												wrap={wrap}
												className={rowClassName?.(line.record, store.ctx)}
												measure={measure}
												dragging={dnd.ids.includes(line.recordId)}
												drop={dnd.valid && dnd.lineId === line.id ? dnd.edge : undefined}
											/>
										);
									}

									if (line.kind === LineKind.GroupHeader) {
										return (
											<DropZone
												store={store}
												id={line.id}
												data={{
													lineId: line.id,
													groupId: line.group.id,
													placement: InsertPlacement.Start,
												}}
												state={dnd}
												key={line.id}
												className="fg-row fg-group"
												style={style}
												data-group-header={line.group.id}
												data-collapsed={line.collapsed || undefined}
											>
												<button
													type="button"
													className="fg-group-toggle"
													aria-expanded={!line.collapsed}
													onClick={() => store.toggleGroup(line.group.id)}
												>
													{line.collapsed ? (
														<Glyph
															icons={store.config.icons}
															name={GridIcon.GroupCollapsed}
															size={12}
															weight="bold"
														/>
													) : (
														<Glyph
															icons={store.config.icons}
															name={GridIcon.GroupExpanded}
															size={12}
															weight="bold"
														/>
													)}
													{groupProperty
														? groupLabel(store, groupProperty, line.group)
														: line.group.id}
													<span className="fg-group-count">{line.group.count}</span>
												</button>
											</DropZone>
										);
									}

									if (line.kind === LineKind.Detail) {
										return (
											<DetailRow
												key={line.id}
												store={store}
												line={line}
												index={item.index}
												measure={virtualizer.measureElement}
												style={{ transform: style.transform, width }}
												width={viewport.width}
											/>
										);
									}

									if (line.kind === LineKind.AddRow) {
										return (
											<DropZone
												store={store}
												id={line.id}
												data={{
													lineId: line.id,
													groupId: line.groupId,
													placement: InsertPlacement.End,
												}}
												state={dnd}
												key={line.id}
												className="fg-row fg-add"
												style={style}
											>
												<button
													type="button"
													className="fg-add-button"
													onClick={() =>
														void store.createRecord({}, { groupId: line.groupId })
													}
												>
													<Glyph icons={store.config.icons} name={GridIcon.Add} size={14} />
													{store.t('addRecord')}
												</button>
											</DropZone>
										);
									}

									return (
										<div key={line.id} className="fg-row fg-foot fg-group-foot" style={style}>
											<FooterCells
												store={store}
												columns={columns}
												groupId={line.groupId}
												version={state.buckets}
											/>
										</div>
									);
								})}
							</div>
							{empty ? (
								<div className="fg-empty">
									{typeof emptyState === 'function'
										? emptyState(store.ctx)
										: (emptyState ??
											store.t(
												state.search || view.filter.rules.length ? 'noResults' : 'noRecords'
											))}
								</div>
							) : null}
							{showFooter && !page ? (
								<div className="fg-row fg-foot fg-foot-sticky" style={{ width }}>
									<FooterCells store={store} columns={columns} version={state.buckets} />
								</div>
							) : null}
						</div>
					</div>
					{showFooter && page ? (
						<div ref={footWrapRef} className="fg-foot-wrap">
							<div className="fg-row fg-foot" style={{ width }}>
								<FooterCells store={store} columns={columns} version={state.buckets} />
							</div>
						</div>
					) : null}
					{state.loading ? (
						<div className="fg-loading" role="status">
							{store.t('loading')}
						</div>
					) : null}
				</div>
			)}
		</RecordDnd>
	);
}
