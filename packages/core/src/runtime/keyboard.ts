/**
 * Grid-level keyboard and clipboard handling. Runs while the grid root has
 * focus; inline editors stop propagation and handle their own keys.
 */

import type { ClipboardEvent, KeyboardEvent } from 'react';
import { planPaste, serializeRange } from '../engine/clipboard';
import { isSingleCell, rangeBounds } from '../engine/navigation';
import { getValue } from '../engine/values';
import { AnalyticsEventKind, EditorKind, InsertPlacement, NavDirection, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { editorKindOf } from './cells/util';
import type { GridStore } from './store';

const ARROWS: Record<string, NavDirection> = {
	ArrowUp: NavDirection.Up,
	ArrowDown: NavDirection.Down,
	ArrowLeft: NavDirection.Left,
	ArrowRight: NavDirection.Right,
};

function matchShortcut(e: KeyboardEvent, keys: string): boolean {
	return keys.split(',').some((combo) => {
		const parts = combo.trim().toLowerCase().split('+');
		const key = parts.pop();
		const mod = e.metaKey || e.ctrlKey;
		return (
			e.key.toLowerCase() === key &&
			parts.includes('shift') === e.shiftKey &&
			parts.includes('alt') === e.altKey &&
			(parts.includes('cmd') || parts.includes('ctrl') || parts.includes('mod')) === mod
		);
	});
}

function emptyValueOf(property: PropertySpec): any {
	switch (property.kind) {
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference:
		case PropertyKind.File:
			return [];
		case PropertyKind.Checkbox:
			return false;
		case PropertyKind.Text:
		case PropertyKind.LongText:
		case PropertyKind.Url:
		case PropertyKind.Email:
		case PropertyKind.Phone:
			return '';
		default:
			return null;
	}
}

/** Records × properties covered by the range, or by the active cell alone. */
function selectedBlock<TRecord>(store: GridStore<TRecord>) {
	const { activeCell, range } = store.getState();
	const nav = store.nav;
	const navRange =
		store.navRange(range) ??
		(activeCell ? { anchor: store.navCell(activeCell)!, focus: store.navCell(activeCell)! } : null);
	if (!navRange?.anchor || !navRange.focus) return null;
	const bounds = rangeBounds(nav, navRange);
	if (!bounds) return null;
	const lines = nav.rows
		.slice(bounds.top, bounds.bottom + 1)
		.map((id) => store.lineOf({ recordId: '', lineId: id })!);
	const columns = store.layout.columns.slice(bounds.left, bounds.right + 1);
	return { bounds, lines, columns };
}

function clearSelected<TRecord>(store: GridStore<TRecord>): void {
	const block = selectedBlock(store);
	if (!block) return;
	store.updateRecords(
		block.lines.map((line) => ({
			id: line.recordId,
			changes: Object.fromEntries(block.columns.map((c) => [c.key, emptyValueOf(c.property)])),
		}))
	);
}

export function handleGridKeyDown<TRecord>(store: GridStore<TRecord>, e: KeyboardEvent): void {
	const config = store.config.keyboard;
	if (config?.disabled || e.nativeEvent.isComposing) return;
	if (config?.onKeyDown?.(e, store.ctx) === true) return;
	for (const binding of config?.shortcuts ?? []) {
		if (!matchShortcut(e, binding.keys)) continue;
		if (binding.preventDefault !== false) e.preventDefault();
		binding.handler(e);
		return;
	}

	// Keys pressed on a control inside a cell or card belong to that control.
	if (e.target !== e.currentTarget && store.isInteractive(e.target)) return;

	const { features } = store;
	const d = config?.defaults ?? {};
	const state = store.getState();
	const mod = e.metaKey || e.ctrlKey;
	const done = () => {
		e.preventDefault();
		e.stopPropagation();
	};

	if (mod && e.key.toLowerCase() === 'a' && d.selectAll !== false && features.rowSelection.enabled) {
		done();
		store.setSelection(store.nav.rows.map((id) => store.lineOf({ recordId: '', lineId: id })!.recordId));
		return;
	}

	if (e.key === 'Escape' && d.escapeToCancel !== false) {
		if (state.range) {
			store.setRange(null);
			return;
		}
		if (state.selection.length) {
			store.setSelection([]);
			return;
		}
		if (state.activeCell) {
			store.setActiveCell(null);
			return;
		}
		return;
	}

	if (!features.cellNavigation) return;
	const active = state.activeCell;

	// Alt+→ / Alt+←: open a row in place, close it, or go up to the parent row.
	if (
		e.altKey &&
		!mod &&
		(e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
		d.altArrowToExpand !== false &&
		active &&
		store.canExpandRows
	) {
		const line = store.lineOf(active);
		if (!line) return;
		done();
		if (e.key === 'ArrowRight') {
			if (line.expanded === false) store.toggleExpanded(line.recordId, true);
		} else if (line.expanded) {
			store.toggleExpanded(line.recordId, false);
		} else if (line.parentId) {
			const parent = store.lineOf({ recordId: line.parentId });
			if (parent) store.setActiveCell({ recordId: parent.recordId, key: active.key, lineId: parent.id });
		}
		return;
	}

	const arrow = ARROWS[e.key];
	if (arrow && d.arrowNavigation !== false) {
		done();
		if (e.shiftKey && d.shiftArrowToExtend !== false) {
			store.extend(arrow);
			return;
		}
		if (mod) {
			const jump = {
				ArrowUp: NavDirection.GridStart,
				ArrowDown: NavDirection.GridEnd,
				ArrowLeft: NavDirection.RowStart,
				ArrowRight: NavDirection.RowEnd,
			}[e.key]!;
			// Cmd+Up/Down keep the column.
			if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
				const rows = store.nav.rows;
				const lineId = e.key === 'ArrowUp' ? rows[0] : rows[rows.length - 1];
				const line = lineId ? store.lineOf({ recordId: '', lineId }) : undefined;
				if (line && active) store.setActiveCell({ recordId: line.recordId, key: active.key, lineId: line.id });
				return;
			}
			store.move(jump);
			return;
		}
		store.move(arrow);
		return;
	}

	switch (e.key) {
		case 'Tab':
			if (d.tabNavigation === false || !active) return;
			// Let focus leave the grid at either end.
			if (!store.move(e.shiftKey ? NavDirection.Prev : NavDirection.Next)) return;
			done();
			return;
		case 'Home':
			done();
			store.move(mod ? NavDirection.GridStart : NavDirection.RowStart);
			return;
		case 'End':
			done();
			store.move(mod ? NavDirection.GridEnd : NavDirection.RowEnd);
			return;
		case 'PageUp':
			done();
			store.move(NavDirection.PageUp);
			return;
		case 'PageDown':
			done();
			store.move(NavDirection.PageDown);
			return;
	}

	if (!active) return;

	if (e.key === 'Enter' || e.key === 'F2') {
		if (d.enterToEdit === false) return;
		done();
		if (e.key === 'Enter' && e.shiftKey && features.inlineCreate.shiftEnterCreatesBelow && store.canCreate) {
			const line = store.lineOf(active);
			void store.createRecord(
				{},
				{ placement: InsertPlacement.After, anchorId: active.recordId, groupId: line?.groupId }
			);
			return;
		}
		store.activate(active);
		return;
	}

	if (e.key === ' ' && d.spaceToToggle !== false) {
		done();
		const property = store.getProperty(active.key);
		if (property && editorKindOf(property) === EditorKind.Toggle) {
			store.activate(active);
			return;
		}
		if (features.rowSelection.enabled) {
			store.toggleSelection(active.recordId, e.shiftKey);
			return;
		}
		return;
	}

	if ((e.key === 'Backspace' || e.key === 'Delete') && d.deleteToClear !== false) {
		done();
		clearSelected(store);
		return;
	}

	// Type-to-edit: a printable key starts editing with that character.
	if (d.typeToEdit !== false && e.key.length === 1 && !mod && !e.altKey) {
		const property = store.getProperty(active.key);
		const line = store.lineOf(active);
		if (!property || !line || !store.canEdit(line.record, active.key)) return;
		const kind = editorKindOf(property, store.config.menus);
		if (kind === EditorKind.Inline || kind === EditorKind.Menu) {
			done();
			store.activate(active, e.key);
		}
	}
}

export function handleCopy<TRecord>(store: GridStore<TRecord>, e: ClipboardEvent, cut = false): void {
	const { clipboard } = store.features;
	if (cut ? !clipboard.cut : !clipboard.copy) return;
	if (store.getState().editing) return;
	const block = selectedBlock(store);
	if (!block) return;
	const text = serializeRange(
		block.lines.map((l) => l.record),
		block.columns.map((c) => c.property),
		{ headers: clipboard.copyHeaders, ctx: store.ctx }
	);
	e.clipboardData.setData('text/plain', text);
	e.preventDefault();
	store.track(AnalyticsEventKind.Copy, { rows: block.lines.length, cols: block.columns.length });
	if (cut) clearSelected(store);
}

export function handlePaste<TRecord>(store: GridStore<TRecord>, e: ClipboardEvent): void {
	if (!store.features.clipboard.paste || store.getState().editing) return;
	const text = e.clipboardData.getData('text/plain');
	const block = selectedBlock(store);
	if (!text || !block) return;
	e.preventDefault();
	const nav = store.nav;
	const single = isSingleCell(store.getState().range);
	const plan = planPaste(text, {
		records: nav.rows.slice(block.bounds.top).map((id) => store.lineOf({ recordId: '', lineId: id })!.record),
		properties: store.layout.columns.slice(block.bounds.left).map((c) => c.property),
		getId: store.adapter.getId,
		canEdit: (record, property) => store.canEdit(record, property.key),
		fill: single ? undefined : { rows: block.lines.length, cols: block.columns.length },
		ctx: store.ctx,
	});
	if (plan.changes.length) store.updateRecords(plan.changes);
	store.track(AnalyticsEventKind.Paste, { rows: plan.changes.length });
}

export { getValue };
