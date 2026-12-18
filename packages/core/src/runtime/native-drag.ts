/**
 * Native (HTML5) drag and drop across the grid's edge, beside the dnd-kit
 * reorder layer: records dragged out to other apps
 * (`lifecycle.onRecordDragStart`), and drags from outside — files, other
 * apps' objects, or the grid's own rows — dropped on a record or group
 * (`onRecordDrop`) or anywhere else in the view (`onExternalDrop`).
 * A layout spreads the handlers on its root. It needs no drag module, so the
 * grid-only entry has it too.
 */

import {
	type DragEvent as ReactDragEvent,
	type MouseEvent as ReactMouseEvent,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useRef,
} from 'react';
import type { RecordLine } from '../engine/lines';
import { DragModifier } from '../types/enums';
import type { DropTarget } from '../types/lifecycle';
import { isEditor } from './cells/util';
import type { GridStore } from './store';

/** Attribute on the record, group or view a native drop would land on. */
export const DROP_TARGET_ATTR = 'data-drop-target';

function held(e: { altKey: boolean; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }, key: DragModifier) {
	switch (key) {
		case DragModifier.Alt:
			return e.altKey;
		case DragModifier.Shift:
			return e.shiftKey;
		case DragModifier.Meta:
			return e.metaKey;
		case DragModifier.Ctrl:
			return e.ctrlKey;
		case DragModifier.None:
			return false;
	}
}

export interface NativeDragHandlers {
	onPointerDownCapture?: (e: ReactPointerEvent) => void;
	onMouseDownCapture?: (e: ReactMouseEvent) => void;
	onDragStart?: (e: ReactDragEvent) => void;
	onDragEnd?: () => void;
	onDragOver?: (e: ReactDragEvent) => void;
	onDragLeave?: (e: ReactDragEvent) => void;
	onDrop?: (e: ReactDragEvent) => void;
}

/**
 * `ownsPress` says whether the layout's own gesture (cell navigation, range
 * selection, a dnd-kit reorder) claims a press on `target`; there a native
 * drag needs `features.externalDrag.modifier`.
 */
export function useNativeDrag<TRecord>(
	store: GridStore<TRecord>,
	rootRef: RefObject<HTMLElement | null>,
	ownsPress: (target: HTMLElement) => boolean
): NativeDragHandlers {
	/** The record element made draggable by the current press. */
	const claimed = useRef<HTMLElement | null>(null);
	/** The element marked as the drop target. */
	const marked = useRef<HTMLElement | null>(null);

	const release = () => {
		if (claimed.current) claimed.current.draggable = false;
		claimed.current = null;
	};
	const mark = (el: HTMLElement | null) => {
		if (marked.current === el) return;
		marked.current?.removeAttribute(DROP_TARGET_ATTR);
		el?.setAttribute(DROP_TARGET_ATTR, '');
		marked.current = el;
	};
	useEffect(() => {
		// A press that never became a drag gives the element back.
		const up = () => release();
		window.addEventListener('pointerup', up);
		return () => {
			window.removeEventListener('pointerup', up);
			release();
			mark(null);
		};
	}, []);

	const { externalDrag } = store.features;
	const lifecycle = store.config.lifecycle;
	if (!externalDrag.enabled) return {};
	const out = !!lifecycle?.onRecordDragStart;
	const into = !!(lifecycle?.onRecordDrop || lifecycle?.onExternalDrop);
	if (!out && !into) return {};

	const inRoot = (el: Element | null | undefined): el is HTMLElement => !!el && !!rootRef.current?.contains(el);
	const recordAt = (target: EventTarget | null): { el: HTMLElement; line: RecordLine<TRecord> } | null => {
		const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-line]');
		if (!inRoot(el)) return null;
		const line = store.lineOf({ recordId: '', lineId: el.dataset.line! });
		return line ? { el, line } : null;
	};
	/** A record, a group's header (the group itself), or the view, with the group under the pointer. */
	const dropAt = (target: EventTarget | null): { el: HTMLElement | null; at: DropTarget; onRecord: boolean } => {
		const record = recordAt(target);
		if (record)
			return {
				el: record.el,
				at: {
					recordId: record.line.recordId,
					groupId: record.line.groupId,
					laneId: store.laneOf(record.line.recordId),
				},
				onRecord: true,
			};
		const header = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-group-header]');
		if (inRoot(header)) return { el: header, at: { groupId: header.dataset.groupHeader }, onRecord: true };
		const column = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-board-group]');
		const cell = inRoot(column) ? column : null;
		return {
			el: rootRef.current,
			at: { groupId: cell?.dataset.boardGroup, laneId: cell?.dataset.boardLane },
			onRecord: false,
		};
	};
	const accepts = (dt: DataTransfer) => !externalDrag.accept || externalDrag.accept.some((t) => dt.types.includes(t));

	const handlers: NativeDragHandlers = {};
	if (out) {
		handlers.onPointerDownCapture = (e) => {
			release();
			if (e.button !== 0) return;
			const target = e.target as HTMLElement;
			if (store.isInteractive(target) || isEditor(target)) return;
			const record = recordAt(target);
			if (!record || (!held(e, externalDrag.modifier) && ownsPress(target))) return;
			// Claim the press: no cell, range or reorder gesture starts under the native drag.
			record.el.draggable = true;
			claimed.current = record.el;
			e.stopPropagation();
		};
		// The layouts' mousedown handlers prevent the default, which would stop the native drag.
		handlers.onMouseDownCapture = (e) => {
			if (claimed.current) e.stopPropagation();
		};
		handlers.onDragStart = (e) => {
			const el = claimed.current;
			// A link or image inside a row drags as itself.
			if (!el || e.target !== el) return;
			const record = recordAt(el);
			if (!record) return;
			const { selection } = store.getState();
			const ids = selection.includes(record.line.recordId) ? selection : [record.line.recordId];
			const records = ids.flatMap((id) => store.getRecord(id) ?? []);
			if (lifecycle!.onRecordDragStart!(records, e.dataTransfer, store.ctx) === false) {
				e.preventDefault();
				release();
			}
		};
		handlers.onDragEnd = () => {
			release();
			mark(null);
		};
	}
	if (into) {
		handlers.onDragOver = (e) => {
			if (!accepts(e.dataTransfer)) return;
			const drop = dropAt(e.target);
			const toRecord = drop.onRecord && !!lifecycle?.onRecordDrop;
			if (!toRecord && !lifecycle?.onExternalDrop) {
				mark(null);
				return;
			}
			// Allowing the drop is what preventDefault means here.
			e.preventDefault();
			mark(toRecord ? drop.el : rootRef.current);
		};
		handlers.onDragLeave = (e) => {
			if (!inRoot(e.relatedTarget as Element | null)) mark(null);
		};
		handlers.onDrop = (e) => {
			mark(null);
			if (!accepts(e.dataTransfer)) return;
			const drop = dropAt(e.target);
			if (drop.onRecord && lifecycle?.onRecordDrop) {
				e.preventDefault();
				lifecycle.onRecordDrop(drop.at, e.dataTransfer, store.ctx);
			} else if (lifecycle?.onExternalDrop) {
				e.preventDefault();
				lifecycle.onExternalDrop(e.dataTransfer, drop.at, store.ctx);
			}
		};
	}
	return handlers;
}
