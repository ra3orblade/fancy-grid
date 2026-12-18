/**
 * Header row: column titles, resize handles, drag-reorder, select-all.
 */

import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { type ColumnLayout, columnAlign, defaultWidth, flexWeight } from '../engine/columns';
import { GridIcon, GridMenu, SortDirection } from '../types/enums';
import { useDrag } from './drag';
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

/** The header's name as an input while the column is renamed (`features.columnRename`). */
function RenameInput<TRecord>({
	store,
	columnKey,
	label,
}: { store: GridStore<TRecord>; columnKey: string; label: string }) {
	return (
		<input
			className="fg-head-rename"
			defaultValue={label}
			aria-label={store.t('renameColumn')}
			// biome-ignore lint/a11y/noAutofocus: the user asked to rename this column
			autoFocus
			onFocus={(e) => e.currentTarget.select()}
			onClick={(e) => e.stopPropagation()}
			onPointerDown={(e) => e.stopPropagation()}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter') store.finishColumnRename(columnKey, e.currentTarget.value);
				else if (e.key === 'Escape') store.finishColumnRename(columnKey, null);
			}}
			onBlur={(e) => store.finishColumnRename(columnKey, e.currentTarget.value)}
		/>
	);
}

function HeadCell<TRecord>({ store, column, gutter, lastFrozen, sortable }: HeadCellProps<TRecord>) {
	const item = useDrag().useSortableItem(column.key, !sortable);
	const sort = store.view.sorts.find((s) => s.key === column.key);
	const style: CSSProperties = { width: column.width, ...item.style };
	if (column.frozen) style.left = gutter + column.left;
	const sorts = store.sortsOnHeaderClick(column.key);
	const openMenu = (anchor: Element) => store.openMenu(GridMenu.PropertyEdit, anchor, { key: column.key });
	const hasMenu = store.config.menus?.[GridMenu.PropertyEdit] !== false;
	const label = store.columnLabel(column.key);

	return (
		<div
			ref={item.ref}
			role="columnheader"
			aria-colindex={column.index + 1}
			aria-sort={sort ? (sort.direction === SortDirection.Asc ? 'ascending' : 'descending') : undefined}
			className="fg-cell fg-head-cell"
			style={style}
			data-key={column.key}
			data-align={columnAlign(column.view, column.property)}
			data-frozen={column.frozen || undefined}
			data-frozen-last={lastFrozen || undefined}
			data-dragging={item.dragging || undefined}
			data-sorts={sorts || undefined}
			title={column.view.iconOnly ? label : undefined}
			{...item.props}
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
			{store.getState().renamingColumn === column.key ? (
				<RenameInput store={store} columnKey={column.key} label={label} />
			) : (
				<span className="fg-head-name" data-icon-only={column.view.iconOnly || undefined}>
					{label}
				</span>
			)}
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
					aria-label={store.t('columnMenu', { name: label })}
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
	const { Sortable } = useDrag();
	const rendered = [...columns.frozen, ...columns.rest];
	const rows = store.nav.rows;
	const loaded = new Set(rows.map((id) => store.lineOf({ recordId: '', lineId: id })!.recordId));
	const count = state.selection.filter((id) => loaded.has(id)).length;
	const all = loaded.size > 0 && count === loaded.size;

	const onMove = (fromKey: string, toKey: string) => {
		const from = store.layout.columns.find((c) => c.key === fromKey);
		const to = store.layout.columns.find((c) => c.key === toKey);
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
			<Sortable items={rendered.map((c) => c.key)} onMove={onMove}>
				{columns.frozen.map((c, i) => cell(c, i === columns.frozen.length - 1))}
				{columns.spacer ? <div className="fg-spacer" style={{ width: columns.spacer }} /> : null}
				{columns.rest.map((c) => cell(c))}
			</Sortable>
			{tail && !features.columnVisibility && !store.canCreateProperty ? (
				<div className="fg-tail" style={{ width: tail }} data-pinned="" />
			) : null}
			{tail && (features.columnVisibility || store.canCreateProperty) ? (
				<button
					type="button"
					className="fg-head-add"
					style={{ width: tail }}
					data-pinned={columns.pinEnd.length ? '' : undefined}
					aria-label={store.t(features.columnVisibility ? 'properties' : 'newProperty')}
					// The list of properties ends with "New property"; without the list, add one straight away.
					onClick={(e) =>
						store.openMenu(
							features.columnVisibility ? GridMenu.PropertyList : GridMenu.PropertyCreate,
							e.currentTarget
						)
					}
				>
					<Glyph icons={store.config.icons} name={GridIcon.HeaderTail} size={14} />
				</button>
			) : null}
		</div>
	);
}
