/**
 * Header row: column titles, resize handles, drag-reorder, select-all.
 */

import { DndContext, type DragEndEvent, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { type ColumnLayout, defaultWidth, flexWeight } from '../engine/columns';
import { GridIcon, GridMenu, SortDirection } from '../types/enums';
import { PinnedCells, type VisibleColumns } from './grid-view';
import { useGridStore, useStoreState } from './hooks';
import { Glyph, PropertyIcon } from './icons';
import type { GridStore } from './store';

interface HeadCellProps<TRecord> {
	store: GridStore<TRecord>;
	column: ColumnLayout<TRecord>;
	gutter: number;
	lastFrozen: boolean;
	sortable: boolean;
}

function startResize<TRecord>(e: ReactPointerEvent, store: GridStore<TRecord>, column: ColumnLayout<TRecord>) {
	e.preventDefault();
	e.stopPropagation();
	const startX = e.clientX;
	const startWidth = column.width;
	let frame = 0;
	let latest = startWidth;
	const move = (ev: PointerEvent) => {
		latest = startWidth + ev.clientX - startX;
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			store.updateColumn(column.key, { width: latest });
		});
	};
	const end = () => {
		window.removeEventListener('pointermove', move);
		window.removeEventListener('pointerup', end);
		window.removeEventListener('pointercancel', end);
		if (frame) cancelAnimationFrame(frame);
		store.updateColumn(column.key, { width: latest });
		document.body.style.cursor = '';
	};
	document.body.style.cursor = 'col-resize';
	window.addEventListener('pointermove', move);
	window.addEventListener('pointerup', end);
	window.addEventListener('pointercancel', end);
}

function HeadCell<TRecord>({ store, column, gutter, lastFrozen, sortable }: HeadCellProps<TRecord>) {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: column.key,
		disabled: !sortable,
	});
	const sort = store.view.sorts.find((s) => s.key === column.key);
	const style: CSSProperties = {
		width: column.width,
		// Only translate: dnd-kit's scale would distort columns of different widths.
		transform: CSS.Translate.toString(transform),
		transition,
	};
	if (column.frozen) style.left = gutter + column.left;
	const { role: _role, tabIndex: _tabIndex, ...dragAttributes } = attributes;
	const sorts = store.sortsOnHeaderClick(column.key);
	const openMenu = (anchor: Element) => store.openMenu(GridMenu.PropertyEdit, anchor, { key: column.key });
	const hasMenu = store.config.menus?.[GridMenu.PropertyEdit] !== false;

	return (
		<div
			ref={setNodeRef}
			role="columnheader"
			aria-colindex={column.index + 1}
			aria-sort={sort ? (sort.direction === SortDirection.Asc ? 'ascending' : 'descending') : undefined}
			className="fg-cell fg-head-cell"
			style={style}
			data-key={column.key}
			data-frozen={column.frozen || undefined}
			data-frozen-last={lastFrozen || undefined}
			data-dragging={isDragging || undefined}
			data-sorts={sorts || undefined}
			{...dragAttributes}
			{...listeners}
			tabIndex={sorts ? 0 : undefined}
			onClick={(e) => (sorts ? store.sortByHeader(column.key, e.shiftKey) : openMenu(e.currentTarget))}
			onKeyDown={(e) => {
				if (!sorts || (e.key !== 'Enter' && e.key !== ' ')) return;
				e.preventDefault();
				e.stopPropagation();
				store.sortByHeader(column.key, e.shiftKey);
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				openMenu(e.currentTarget);
			}}
		>
			<PropertyIcon property={column.property} icons={store.config.icons} />
			<span className="fg-head-name">{column.property.name}</span>
			{sort ? (
				<span className="fg-head-sort" aria-hidden="true">
					{sort.direction === SortDirection.Asc ? (
						<Glyph icons={store.config.icons} name={GridIcon.SortAsc} size={12} />
					) : (
						<Glyph icons={store.config.icons} name={GridIcon.SortDesc} size={12} />
					)}
				</span>
			) : null}
			{sorts && hasMenu ? (
				<button
					type="button"
					className="fg-head-menu"
					aria-label={store.t('columnMenu', { name: column.property.name })}
					tabIndex={-1}
					onPointerDown={(e) => e.stopPropagation()}
					onClick={(e) => {
						e.stopPropagation();
						openMenu(e.currentTarget.parentElement!);
					}}
				>
					<Glyph icons={store.config.icons} name={GridIcon.HeaderMenu} size={12} />
				</button>
			) : null}
			{store.features.columnResize ? (
				<span
					className="fg-resize"
					aria-hidden="true"
					onPointerDown={(e) => startResize(e, store, column)}
					onClick={(e) => e.stopPropagation()}
					onDoubleClick={(e) => {
						e.stopPropagation();
						// A flex column goes back to sharing the leftover width.
						store.updateColumn(column.key, {
							width: flexWeight(column.property, store.metrics.columnWidth)
								? undefined
								: defaultWidth(column.property, store.metrics.columnWidth),
						});
					}}
				/>
			) : null}
		</div>
	);
}

export interface HeaderRowProps<TRecord> {
	columns: VisibleColumns<TRecord>;
	sticky: boolean;
}

export function HeaderRow<TRecord>({ columns, sticky }: HeaderRowProps<TRecord>) {
	const { gutter, lead, tail } = columns;
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const { features } = store;
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
	const rendered = [...columns.frozen, ...columns.rest];
	const rows = store.nav.rows;
	const loaded = new Set(rows.map((id) => store.lineOf({ recordId: '', lineId: id })!.recordId));
	const count = state.selection.filter((id) => loaded.has(id)).length;
	const all = loaded.size > 0 && count === loaded.size;

	const onDragEnd = (e: DragEndEvent) => {
		if (!e.over || e.active.id === e.over.id) return;
		const from = store.layout.columns.find((c) => c.key === e.active.id);
		const to = store.layout.columns.find((c) => c.key === e.over!.id);
		if (!from || !to) return;
		// Frozen and unfrozen columns do not swap places by dragging.
		if (from.frozen !== to.frozen) return;
		store.moveColumn(from.key, to.index);
	};

	const cell = (column: ColumnLayout<TRecord>, lastFrozen = false) => (
		<HeadCell
			key={column.key}
			store={store}
			column={column}
			gutter={lead}
			lastFrozen={lastFrozen}
			sortable={features.columnReorder && !column.property.primary}
		/>
	);

	return (
		<div className="fg-row fg-head" role="row" aria-rowindex={1} data-sticky={sticky || undefined}>
			{gutter ? (
				<div className="fg-gutter" style={{ width: gutter }}>
					{features.rowSelection.enabled && features.rowSelection.checkboxColumn ? (
						<span
							role="checkbox"
							aria-checked={all ? true : count ? 'mixed' : false}
							aria-label={store.t('selected', { count })}
							className="fg-check fg-row-check"
							data-checked={all || count > 0 || undefined}
							onClick={() => store.setSelection(all || count ? [] : [...loaded])}
						>
							{all ? (
								<Glyph icons={store.config.icons} name={GridIcon.Check} size={12} weight="bold" />
							) : count ? (
								<Glyph
									icons={store.config.icons}
									name={GridIcon.Indeterminate}
									size={12}
									weight="bold"
								/>
							) : null}
						</span>
					) : null}
				</div>
			) : null}
			<PinnedCells store={store} record={null} columns={columns.pinStart} offset={gutter} />
			<DndContext
				sensors={sensors}
				collisionDetection={closestCenter}
				modifiers={[restrictToHorizontalAxis]}
				onDragEnd={onDragEnd}
			>
				<SortableContext items={rendered.map((c) => c.key)} strategy={horizontalListSortingStrategy}>
					{columns.frozen.map((c, i) => cell(c, i === columns.frozen.length - 1))}
					{columns.spacer ? <div className="fg-spacer" style={{ width: columns.spacer }} /> : null}
					{columns.rest.map((c) => cell(c))}
				</SortableContext>
			</DndContext>
			{tail && !features.columnVisibility ? (
				<div className="fg-tail" style={{ width: tail }} data-pinned="" />
			) : null}
			{tail && features.columnVisibility ? (
				<button
					type="button"
					className="fg-head-add"
					style={{ width: tail }}
					data-pinned={columns.pinEnd.length ? '' : undefined}
					aria-label={store.t('properties')}
					onClick={(e) => store.openMenu(GridMenu.PropertyList, e.currentTarget)}
				>
					<Glyph icons={store.config.icons} name={GridIcon.HeaderTail} size={14} />
				</button>
			) : null}
		</div>
	);
}
