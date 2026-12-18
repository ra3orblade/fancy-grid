/**
 * Shared pieces of the card layouts (list, board, gallery): the card itself,
 * its fields, pointer handling and the store wiring every view body needs.
 *
 * A card view is still an ARIA grid: each card is a row, each field a cell,
 * so the keyboard, clipboard and cell menus of the table work unchanged.
 */

import clsx from 'clsx';
import {
	type CSSProperties,
	type MouseEvent as ReactMouseEvent,
	type RefObject,
	memo,
	useCallback,
	useEffect,
	useRef,
} from 'react';
import { coverUrl } from '../engine/cards';
import type { ColumnLayout } from '../engine/columns';
import type { Line, RecordLine } from '../engine/lines';
import { getValue } from '../engine/values';
import type { CellAddress } from '../types/context';
import { EditorKind, GridIcon, type InsertPlacement, LineKind, PropertyKind, RowOpenTrigger } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { GroupInfo } from '../types/source';
import type { RecordRender } from '../types/view';
import { renderCellDisplay } from './cells/display';
import { renderCellEditor } from './cells/editor';
import { cellDomId, editorKindOf, isEditor } from './cells/util';
import { useDrag } from './drag';
import { RowTree } from './expansion';
import { groupLabel } from './grid-view';
import { Glyph } from './icons';
import { RecordIcon } from './record-icon';
import type { EditingState, GridStore } from './store';

// ── Field ───────────────────────────────────────────────────────────────

interface FieldProps<TRecord> {
	store: GridStore<TRecord>;
	line: RecordLine<TRecord>;
	column: ColumnLayout<TRecord>;
	idPrefix: string;
	active: boolean;
	editing: EditingState | null;
	/** The field that titles the card; shown even when empty. */
	title?: boolean;
}

function Field<TRecord>({ store, line, column, idPrefix, active, editing, title }: FieldProps<TRecord>) {
	const { property } = column;
	const value = getValue(line.record, property);
	const editable = store.canEdit(line.record, column.key);
	const editor = editing ? renderCellEditor(store, line.record, property, value, editing.initialText) : null;
	const display = editor ?? renderCellDisplay(value, line.record, property, store.ctx);
	// A bare number or tick says nothing by itself, so those two carry their property's name.
	const labelled = !title && !editor && !!display && !property.cell?.render && !store.view.card?.hideLabels;
	// A card lists what its record has; an empty property appears only while the cursor is on it.
	if (!display && !title && !active) return null;
	return (
		<div
			id={cellDomId(idPrefix, line.recordIndex, column.index)}
			role="gridcell"
			aria-selected={active || undefined}
			aria-readonly={!editable || undefined}
			className="fg-field"
			title={editor ? undefined : property.name}
			data-key={column.key}
			data-kind={property.kind}
			data-active={active || undefined}
			data-editing={editor ? '' : undefined}
			data-readonly={!editable || undefined}
			data-title={title || undefined}
		>
			{title ? <RecordIcon store={store} record={line.record} /> : null}
			{labelled && property.kind === PropertyKind.Number ? (
				<span className="fg-field-label">{property.name}</span>
			) : null}
			{display ?? <span className="fg-placeholder">{title ? store.t('untitled') : property.name}</span>}
			{labelled && property.kind === PropertyKind.Checkbox ? (
				<span className="fg-field-label">{property.name}</span>
			) : null}
		</div>
	);
}

// ── Card ────────────────────────────────────────────────────────────────

export interface CardProps<TRecord> {
	store: GridStore<TRecord>;
	line: RecordLine<TRecord>;
	columns: ColumnLayout<TRecord>[];
	idPrefix: string;
	activeKey: string | null;
	editing: EditingState | null;
	selected: boolean;
	/** The record open beside the grid. */
	current?: boolean;
	className?: string;
	/** The cover image of a record; none reserves no cover area. */
	cover?: ((record: TRecord) => string | null) | null;
	dragging?: boolean;
	/** Edge a dragged card would be dropped at. */
	drop?: InsertPlacement;
	style?: CSSProperties;
	/** Host drawing of the content (`views.list` / `views.cards`). */
	render?: RecordRender<TRecord>;
	/** The virtualiser's measuring ref, for layouts whose rows are measured. */
	measure?: (el: HTMLElement | null) => void;
	/** Position among the virtualised items, for `measure`. */
	index?: number;
}

function CardInner<TRecord>(p: CardProps<TRecord>) {
	const { store, line, columns } = p;
	const { rowSelection, rowOpen } = store.features;
	const dnd = useDrag().useRecordDnd(store, line);
	const titleColumn = columns.find((c) => c.property.primary) ?? columns[0];
	const src = p.cover ? p.cover(line.record) : null;
	const field = (column: ColumnLayout<TRecord>, title = false) => (
		<Field
			key={column.key}
			store={store}
			line={line}
			column={column}
			idPrefix={p.idPrefix}
			active={p.activeKey === column.key}
			editing={p.editing && p.editing.cell.key === column.key ? p.editing : null}
			title={title}
		/>
	);
	const showOpen = store.canOpen && rowOpen.trigger === RowOpenTrigger.Button;
	const { measure } = p;
	const dndRef = dnd.ref;
	const ref = useCallback(
		(el: HTMLElement | null) => {
			dndRef(el);
			measure?.(el);
		},
		[dndRef, measure]
	);
	// A host drawing has no fields: the active cell points at the content instead.
	const activeColumn = p.activeKey === null ? undefined : columns.find((c) => c.key === p.activeKey);

	return (
		<div
			ref={ref}
			data-index={p.index}
			{...dnd.listeners}
			role="row"
			aria-rowindex={line.recordIndex + 1}
			aria-selected={p.selected || undefined}
			aria-current={p.current || undefined}
			aria-expanded={line.expanded}
			className={clsx('fg-card', p.className)}
			style={p.style}
			data-line={line.id}
			data-selected={p.selected || undefined}
			data-current={p.current || undefined}
			data-active={p.activeKey !== null || undefined}
			data-dragging={p.dragging || undefined}
			data-draggable={dnd.enabled || undefined}
			data-drop={p.drop}
			data-openable={store.opensOnClick || undefined}
		>
			{p.render ? null : p.cover ? (
				<div className="fg-card-cover" aria-hidden="true">
					{src ? <img src={src} alt="" loading="lazy" draggable={false} /> : null}
				</div>
			) : null}
			{rowSelection.enabled && rowSelection.checkboxColumn && !line.depth ? (
				<span
					role="checkbox"
					aria-checked={p.selected}
					aria-label={store.t('selected', { count: 1 })}
					className="fg-check fg-card-check"
					data-checked={p.selected || undefined}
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
			{p.render ? (
				<>
					<RowTree store={store} line={line} />
					<div
						className="fg-card-content"
						role="gridcell"
						id={activeColumn ? cellDomId(p.idPrefix, line.recordIndex, activeColumn.index) : undefined}
					>
						{p.render(line.record, store.ctx, { selected: p.selected, active: p.activeKey !== null })}
					</div>
				</>
			) : (
				<>
					<RowTree store={store} line={line} />
					<div className="fg-card-title">{titleColumn ? field(titleColumn, true) : null}</div>
					<div className="fg-card-fields">{columns.map((c) => (c === titleColumn ? null : field(c)))}</div>
				</>
			)}
			{showOpen ? (
				<button
					type="button"
					className="fg-open"
					tabIndex={-1}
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

export const Card = memo(CardInner) as typeof CardInner;

// ── Group header and add button ─────────────────────────────────────────

export function GroupToggle<TRecord>({
	store,
	group,
	collapsed,
	lane = false,
}: { store: GridStore<TRecord>; group: GroupInfo; collapsed: boolean; lane?: boolean }) {
	const property = lane ? store.laneProperty : store.getProperty(store.view.groupBy?.key ?? '');
	return (
		<button
			type="button"
			className="fg-group-toggle"
			aria-expanded={!collapsed}
			onClick={() => (lane ? store.toggleLane(group.id) : store.toggleGroup(group.id))}
		>
			{collapsed ? (
				<Glyph icons={store.config.icons} name={GridIcon.GroupCollapsed} size={12} weight="bold" />
			) : (
				<Glyph icons={store.config.icons} name={GridIcon.GroupExpanded} size={12} weight="bold" />
			)}
			{property ? groupLabel(store, property, group) : group.id}
			<span className="fg-group-count">{group.count}</span>
		</button>
	);
}

export function AddButton<TRecord>({
	store,
	groupId,
	laneId,
}: { store: GridStore<TRecord>; groupId?: string; laneId?: string }) {
	return (
		<button
			type="button"
			className="fg-add-button"
			onClick={() => void store.createRecord({}, { groupId, laneId })}
		>
			<Glyph icons={store.config.icons} name={GridIcon.Add} size={14} />
			{store.t('addRecord')}
		</button>
	);
}

// ── Pointer handling ────────────────────────────────────────────────────

/** The record line a DOM event landed on, when it is inside `root`. */
export function lineFromEvent<TRecord>(
	store: GridStore<TRecord>,
	root: HTMLElement | null,
	target: EventTarget | null
): RecordLine<TRecord> | null {
	const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-line]');
	if (!el || !root?.contains(el)) return null;
	return store.lineOf({ recordId: '', lineId: el.dataset.line! }) ?? null;
}

/**
 * Delegated mouse handlers for a card view's root. A click on a field puts
 * the cursor there and enters it; a click elsewhere on the card selects its title.
 */
export function cardHandlers<TRecord>(store: GridStore<TRecord>, rootRef: RefObject<HTMLElement | null>) {
	const { features } = store;

	return {
		onMouseDown: (e: ReactMouseEvent) => {
			if (e.button !== 0 || store.isInteractive(e.target) || isEditor(e.target)) return;
			if (!lineFromEvent(store, rootRef.current, e.target)) return;
			// Keep focus on the view; an open editor commits through its blur.
			e.preventDefault();
			rootRef.current?.focus({ preventScroll: true });
		},

		onClick: (e: ReactMouseEvent) => {
			if (e.button !== 0 || store.isInteractive(e.target) || isEditor(e.target)) return;
			const line = lineFromEvent(store, rootRef.current, e.target);
			if (!line) return;
			if (store.opensOnClick && !(e.shiftKey || e.metaKey || e.ctrlKey || e.altKey)) {
				store.openRecord(line.recordId);
				return;
			}
			const fieldEl = (e.target as HTMLElement).closest<HTMLElement>('[data-key]');
			const key = fieldEl?.dataset.key ?? store.primaryKey;
			const property = key ? store.getProperty(key) : undefined;
			if (!key || !property) return;
			if (fieldEl && property.primary && features.rowOpen.enabled) {
				if (features.rowOpen.trigger === RowOpenTrigger.PrimaryClick) {
					store.openRecord(line.recordId);
					return;
				}
			}
			const cell: CellAddress = { recordId: line.recordId, key, lineId: line.id };
			const editing = store.getState().editing;
			if (editing && editing.cell.lineId === cell.lineId && editing.cell.key === key) return;
			if (features.cellNavigation) store.setActiveCell(cell);
			if (!fieldEl) return;
			// A checkbox toggles only when the click lands on the box itself.
			const toggles = editorKindOf(property, store.config.menus) === EditorKind.Toggle;
			if (toggles && !(e.target as HTMLElement).closest('.fg-check')) return;
			store.activate(cell);
		},

		onDoubleClick: (e: ReactMouseEvent) => {
			if (!features.rowOpen.enabled || features.rowOpen.trigger !== RowOpenTrigger.DoubleClick) return;
			if (store.isInteractive(e.target)) return;
			const line = lineFromEvent(store, rootRef.current, e.target);
			if (line) store.openRecord(line.recordId);
		},

		onContextMenu: (e: ReactMouseEvent) => {
			const line = lineFromEvent(store, rootRef.current, e.target);
			if (!line) return;
			const key = store.primaryKey;
			const cell = key ? { recordId: line.recordId, key, lineId: line.id } : undefined;
			store.openRecordMenu(line.recordId, e.nativeEvent, cell);
		},
	};
}

// ── Store wiring ────────────────────────────────────────────────────────

/**
 * Register the view's root with the store (focus, menu anchors) and tell it
 * how to bring a cell on screen. `scrollToLine` handles the virtualised part.
 */
export function useViewWiring<TRecord>(
	store: GridStore<TRecord>,
	rootRef: RefObject<HTMLElement | null>,
	scrollToLine: (line: RecordLine<TRecord>) => void
): void {
	const scroll = useRef(scrollToLine);
	scroll.current = scrollToLine;
	useEffect(() => {
		let frame = 0;
		store.setRoot(rootRef.current);
		store.setScrollHandler((cell: CellAddress) => {
			const line = store.lineOf(cell);
			if (!line) return;
			scroll.current(line);
			// The card may only be mounted by that scroll; nudge the field in once it exists.
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const el = store.cellElement(cell);
				el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
			});
		});
		return () => {
			cancelAnimationFrame(frame);
			store.setRoot(null);
			store.setScrollHandler(null);
		};
	}, [store, rootRef]);
}

/** DOM id of the active cell, for `aria-activedescendant`. */
export function activeCellId<TRecord>(store: GridStore<TRecord>, idPrefix: string): string | undefined {
	const cell = store.getState().activeCell;
	const line = cell ? store.lineOf(cell) : undefined;
	const column = cell ? store.layout.columns.find((c) => c.key === cell.key) : undefined;
	return line && column ? cellDomId(idPrefix, line.recordIndex, column.index) : undefined;
}

/**
 * Infinite loading for remote sources: ask for the next page when the end of
 * the list — or of a group — is among the lines on screen.
 */
export function useLoadMore<TRecord>(
	store: GridStore<TRecord>,
	lines: Line<TRecord>[],
	visible: Line<TRecord>[],
	grouped: boolean
): void {
	const first = visible[0]?.id;
	const last = visible[visible.length - 1]?.id;
	const shown = useRef(visible);
	shown.current = visible;
	useEffect(() => {
		const current = shown.current;
		const tail = current[current.length - 1];
		if (!store.paged || !tail) return;
		if (!grouped) {
			if (lines.indexOf(tail) >= lines.length - 10) store.loadMore();
			return;
		}
		const seen = new Set<string>();
		for (const line of current) {
			if (line.kind !== LineKind.Record || line.groupId === undefined || seen.has(line.groupId)) continue;
			const next = lines[lines.indexOf(line) + 1];
			if (next?.kind === LineKind.Record && next.groupId === line.groupId) continue;
			seen.add(line.groupId);
			store.loadMore(line.groupId);
		}
	}, [store, lines, grouped, first, last]);
}
