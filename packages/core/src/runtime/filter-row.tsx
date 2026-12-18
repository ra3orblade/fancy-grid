/**
 * The filter row (`features.filterRow`): one input under the grid header per
 * column that has a filter-row condition. Each input writes one rule into
 * the view's filter, so the state stays JSON and shows in the filter menu
 * and filter bar too.
 */

import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type ColumnLayout, columnAlign } from '../engine/columns';
import { PinnedCells, type VisibleColumns } from './grid-view';
import { useGridStore } from './hooks';
import type { GridStore } from './store';

export interface FilterRowProps<TRecord> {
	columns: VisibleColumns<TRecord>;
	sticky: boolean;
}

export function FilterRow<TRecord>({ columns, sticky }: FilterRowProps<TRecord>) {
	const store = useGridStore<TRecord>();
	const { gutter, lead, tail } = columns;
	const cell = (column: ColumnLayout<TRecord>, lastFrozen = false) => {
		const style: CSSProperties = { width: column.width };
		if (column.frozen) style.left = lead + column.left;
		const condition = store.filterRowCondition(column.key);
		return (
			<div
				key={column.key}
				role="columnheader"
				className="fg-cell fg-filter-cell"
				style={style}
				data-key={column.key}
				data-frozen={column.frozen || undefined}
				data-frozen-last={lastFrozen || undefined}
			>
				{condition ? (
					<FilterInput store={store} column={column} value={store.filterRowValue(column.key)} />
				) : null}
			</div>
		);
	};
	return (
		<div className="fg-row fg-filter-row" role="row" data-sticky={sticky || undefined}>
			{gutter ? <div className="fg-gutter" style={{ width: gutter }} /> : null}
			<PinnedCells store={store} record={null} columns={columns.pinStart} offset={gutter} />
			{columns.frozen.map((c, i) => cell(c, i === columns.frozen.length - 1))}
			{columns.spacer ? <div className="fg-spacer" style={{ width: columns.spacer }} /> : null}
			{columns.rest.map((c) => cell(c))}
			{tail ? (
				<div className="fg-tail" style={{ width: tail }} data-pinned={columns.pinEnd.length ? '' : undefined} />
			) : null}
		</div>
	);
}

interface FilterInputProps<TRecord> {
	store: GridStore<TRecord>;
	column: ColumnLayout<TRecord>;
	/** The value of the column's rule in the view's filter. */
	value: string;
}

/** Keeps what is typed while the write waits out `filterRow.debounceMs`; follows the filter otherwise. */
function FilterInput<TRecord>({ store, column, value }: FilterInputProps<TRecord>) {
	const [text, setText] = useState(value);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pending = useRef(false);

	// The rule can change elsewhere (filter menu, clear all, another view).
	useEffect(() => {
		if (!pending.current) setText(value);
	}, [value]);
	useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);

	const write = (next: string) => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
		pending.current = false;
		store.setFilterRowValue(column.key, next);
	};
	const onChange = (next: string) => {
		setText(next);
		pending.current = true;
		if (timer.current) clearTimeout(timer.current);
		const wait = store.features.filterRow.debounceMs;
		if (wait <= 0) write(next);
		else timer.current = setTimeout(() => write(next), wait);
	};
	const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'Enter') write(text);
		else if (e.key === 'Escape' && text) {
			e.stopPropagation();
			setText('');
			write('');
		}
	};

	return (
		<input
			className="fg-filter-input"
			type="search"
			value={text}
			placeholder={store.t('filterRowPlaceholder')}
			aria-label={store.t('filterRowLabel', { name: column.property.name })}
			data-align={columnAlign(column.view, column.property)}
			onChange={(e) => onChange(e.target.value)}
			onKeyDown={onKeyDown}
			onBlur={() => pending.current && write(text)}
		/>
	);
}
