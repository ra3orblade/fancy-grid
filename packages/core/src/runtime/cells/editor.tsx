/**
 * Inline cell editors. Menu editors live in `menus/`; toggles need no editor.
 */

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { formatValue, parseValue, toTime } from '../../engine/values';
import type { GridCtx } from '../../types/context';
import { EditorKind, InsertPlacement, NavDirection, PropertyKind } from '../../types/enums';
import type { PropertySpec } from '../../types/property';
import type { GridStore } from '../store';
import { editorKindOf } from './util';

interface InlineEditorProps<TRecord> {
	store: GridStore<TRecord>;
	record: TRecord;
	property: PropertySpec<TRecord>;
	value: any;
	initialText?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for `<input type="date|datetime-local">` in local time. */
function toInputDate(value: any, withTime: boolean): string {
	const t = toTime(value);
	if (t === null) return '';
	const d = new Date(t);
	const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	return withTime ? `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

function fromInputDate(text: string): string | null {
	if (!text) return null;
	// `YYYY-MM-DD` alone parses as UTC; anchor it to local midnight instead.
	const d = new Date(text.length === 10 ? `${text}T00:00` : text);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function inputType(kind: PropertyKind, withTime: boolean): string {
	switch (kind) {
		case PropertyKind.Number:
			return 'text';
		case PropertyKind.Date:
			return withTime ? 'datetime-local' : 'date';
		case PropertyKind.Email:
			return 'email';
		case PropertyKind.Url:
			return 'url';
		case PropertyKind.Phone:
			return 'tel';
		default:
			return 'text';
	}
}

function InlineEditor<TRecord>({ store, record, property, value, initialText }: InlineEditorProps<TRecord>) {
	const isDate = property.kind === PropertyKind.Date;
	const withTime = isDate && !!(property as { includeTime?: boolean }).includeTime;
	const multiline = property.kind === PropertyKind.LongText;
	const start = (): string => {
		if (initialText !== undefined && !isDate) return initialText;
		if (isDate) return toInputDate(value, withTime);
		if (property.kind === PropertyKind.Number) return value === null || value === undefined ? '' : String(value);
		return property.cell?.format ? formatValue(value, property, record, store.ctx) : String(value ?? '');
	};
	const [text, setText] = useState(start);
	const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	const done = useRef(false);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.focus({ preventScroll: true });
		// Type-to-edit keeps the caret after the typed character; Enter selects all.
		if (initialText === undefined && !isDate) el.select?.();
		else if (!isDate) el.setSelectionRange?.(el.value.length, el.value.length);
	}, []);

	const parsed = () => (isDate ? fromInputDate(text) : parseValue(text, property, record, store.ctx));
	const commit = () => {
		if (done.current) return;
		done.current = true;
		store.commitEdit(parsed());
	};
	const cancel = () => {
		done.current = true;
		store.cancelEdit();
	};

	const onKeyDown = (e: KeyboardEvent) => {
		e.stopPropagation();
		if (e.nativeEvent.isComposing) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			cancel();
			store.focusGrid();
		} else if (e.key === 'Enter') {
			// Alt+Enter inserts a newline in long text.
			if (multiline && e.altKey) return;
			e.preventDefault();
			const below = e.shiftKey && store.features.inlineCreate.shiftEnterCreatesBelow && store.canCreate;
			const cell = store.getState().editing?.cell;
			commit();
			store.focusGrid();
			if (below && cell) {
				const line = store.lineOf(cell);
				void store.createRecord(
					{},
					{ placement: InsertPlacement.After, anchorId: cell.recordId, groupId: line?.groupId }
				);
			} else if (store.config.keyboard?.defaults?.enterMovesDown !== false) store.move(NavDirection.Down);
		} else if (e.key === 'Tab') {
			e.preventDefault();
			commit();
			store.focusGrid();
			store.move(e.shiftKey ? NavDirection.Prev : NavDirection.Next);
		}
	};

	const common = {
		ref,
		className: 'fg-editor',
		value: text,
		placeholder: property.placeholder,
		'aria-label': property.name,
		onChange: (e: { target: { value: string } }) => setText(e.target.value),
		onBlur: commit,
		onKeyDown,
		onMouseDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
	};

	if (multiline) return <textarea {...common} rows={4} data-multiline="" />;
	return (
		<input
			{...common}
			type={inputType(property.kind, withTime)}
			inputMode={property.kind === PropertyKind.Number ? 'decimal' : undefined}
		/>
	);
}

/** Editor element for the cell being edited, or null when its editor is not inline. */
export function renderCellEditor<TRecord>(
	store: GridStore<TRecord>,
	record: TRecord,
	property: PropertySpec<TRecord>,
	value: any,
	initialText?: string
): ReactNode {
	const kind = editorKindOf(property, store.config.menus);
	if (kind === EditorKind.Custom && property.cell?.renderEditor) {
		const ctx: GridCtx<TRecord> = store.ctx;
		return (property.cell.renderEditor as (p: any) => ReactNode)({
			value,
			record,
			property,
			initialText,
			commit: store.commitEdit,
			cancel: store.cancelEdit,
			ctx,
		});
	}
	if (kind !== EditorKind.Inline) return null;
	return <InlineEditor store={store} record={record} property={property} value={value} initialText={initialText} />;
}
