/**
 * Record drag and drop, shared by every layout. Built on dnd-kit: each record
 * line is a draggable and a drop target; group headers, add rows and board
 * columns are drop targets too. A drop reorders, and moves between groups.
 *
 * Lines are virtualised and positioned with transforms, so drop targets are
 * hit-tested against their live DOM rects rather than dnd-kit's cached ones.
 */

import {
	type CollisionDetection,
	DndContext,
	type DragEndEvent,
	type DragMoveEvent,
	DragOverlay,
	type DragStartEvent,
	PointerSensor,
	type PointerSensorOptions,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
} from '@dnd-kit/core';
import { snapCenterToCursor } from '@dnd-kit/modifiers';
import { type HTMLAttributes, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type RecordLine, recordLines } from '../engine/lines';
import { formatValue, getValue } from '../engine/values';
import { InsertPlacement } from '../types/enums';
import { isEditor } from './cells/util';
import type { GridStore } from './store';

type Edge = InsertPlacement.Before | InsertPlacement.After;

/** What a drop target tells the drag layer about itself. */
export interface DropData {
	/** The line this target is: a record, a group header or an add row. */
	lineId?: string;
	groupId?: string;
	/** Not a record: the start (group header) or the end (add row, board column) of a group. */
	placement?: InsertPlacement.Start | InsertPlacement.End;
	element: () => HTMLElement | null;
}

/** Drag state the layouts render from. */
export interface DndState {
	/** Record ids being dragged; empty when idle. */
	ids: string[];
	/** Line the drop indicator sits next to. */
	lineId?: string;
	edge?: Edge;
	/** Group the drop would land in. */
	groupId?: string;
	/** True while a drop is possible at the pointer. */
	valid: boolean;
}

// The ghost is a small chip, not a copy of the row: keep it under the cursor.
const GHOST_MODIFIERS = [snapCenterToCursor];

const IDLE: DndState = { ids: [], valid: false };

interface Resolved {
	lineId?: string;
	edge?: Edge;
	groupId?: string;
	/** Record line the dragged records are placed next to; none = end of the group. */
	anchor?: RecordLine<any>;
	anchorEdge: Edge;
}

type RecordSensorOptions = PointerSensorOptions & { isInteractive: (target: EventTarget | null) => boolean };

/** Starts a drag from anywhere on a record except its controls and editors. */
class RecordSensor extends PointerSensor {
	static activators: typeof PointerSensor.activators = [
		{
			eventName: 'onPointerDown',
			handler: ({ nativeEvent: event }, options) =>
				event.isPrimary &&
				event.button === 0 &&
				!(options as RecordSensorOptions).isInteractive(event.target) &&
				!isEditor(event.target),
		},
	];
}

/** The smallest drop target under the pointer: a card wins over the column it sits in. */
const underPointer: CollisionDetection = ({ droppableContainers, pointerCoordinates }) => {
	if (!pointerCoordinates) return [];
	const { x, y } = pointerCoordinates;
	let best: (typeof droppableContainers)[number] | null = null;
	let bestArea = Number.POSITIVE_INFINITY;
	for (const container of droppableContainers) {
		const rect = (container.data.current as DropData | undefined)?.element()?.getBoundingClientRect();
		if (!rect || container.disabled) continue;
		if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
		const area = rect.width * rect.height;
		if (area < bestArea) {
			best = container;
			bestArea = area;
		}
	}
	return best ? [{ id: best.id, data: { droppableContainer: best, value: bestArea } }] : [];
};

function resolve<TRecord>(
	store: GridStore<TRecord>,
	data: DropData,
	pointer: { x: number; y: number },
	horizontal: boolean
): Resolved | null {
	const before = (el: HTMLElement) => {
		const rect = el.getBoundingClientRect();
		return horizontal ? pointer.x < rect.left + rect.width / 2 : pointer.y < rect.top + rect.height / 2;
	};
	const element = data.element();
	if (!element) return null;

	if (data.lineId && !data.placement) {
		const line = store.lineOf({ recordId: '', lineId: data.lineId });
		if (!line) return null;
		const edge = before(element) ? InsertPlacement.Before : InsertPlacement.After;
		return { lineId: line.id, edge, groupId: line.groupId, anchor: line, anchorEdge: edge };
	}

	const inGroup = recordLines(store.lines).filter((l) => l.groupId === data.groupId);
	if (data.placement === InsertPlacement.Start) {
		// A group header: the top of that group.
		return {
			lineId: data.lineId,
			edge: InsertPlacement.After,
			groupId: data.groupId,
			anchor: inGroup[0],
			anchorEdge: InsertPlacement.Before,
		};
	}
	if (data.lineId) {
		// An add row: the end of its group.
		return {
			lineId: data.lineId,
			edge: InsertPlacement.Before,
			groupId: data.groupId,
			anchor: inGroup[inGroup.length - 1],
			anchorEdge: InsertPlacement.After,
		};
	}
	// A board column, with the pointer between or below its cards.
	for (const card of element.querySelectorAll<HTMLElement>('[data-line]')) {
		if (!before(card)) continue;
		const line = store.lineOf({ recordId: '', lineId: card.dataset.line! });
		if (line)
			return {
				lineId: line.id,
				edge: InsertPlacement.Before,
				groupId: data.groupId,
				anchor: line,
				anchorEdge: InsertPlacement.Before,
			};
	}
	const last = inGroup[inGroup.length - 1];
	return {
		lineId: last?.id,
		edge: InsertPlacement.After,
		groupId: data.groupId,
		anchor: last,
		anchorEdge: InsertPlacement.After,
	};
}

export interface RecordDndProps<TRecord> {
	store: GridStore<TRecord>;
	/** Cards flow left to right (gallery): the drop edge follows the pointer's x. */
	horizontal?: boolean;
	children: (state: DndState) => ReactNode;
}

export function RecordDnd<TRecord>({ store, horizontal = false, children }: RecordDndProps<TRecord>) {
	// Stable options: new ones would give dnd-kit new activators, and every draggable row would draw again.
	const sensorOptions = useMemo<RecordSensorOptions>(
		() => ({ activationConstraint: { distance: 6 }, isInteractive: (target) => store.isInteractive(target) }),
		[store]
	);
	const sensors = useSensors(useSensor(RecordSensor, sensorOptions));
	const [state, setState] = useState<DndState>(IDLE);
	const target = useRef<Resolved | null>(null);
	const origin = useRef<RecordLine<TRecord> | null>(null);
	const pointer = useRef({ x: 0, y: 0 });

	// The real pointer position; dnd-kit's own coordinates lag behind auto-scroll.
	const dragging = state.ids.length > 0;
	useEffect(() => {
		if (!dragging) return;
		const track = (e: PointerEvent) => {
			pointer.current = { x: e.clientX, y: e.clientY };
		};
		window.addEventListener('pointermove', track, true);
		return () => window.removeEventListener('pointermove', track, true);
	}, [dragging]);

	const onDragStart = useCallback(
		(e: DragStartEvent) => {
			const line = store.lineOf({ recordId: '', lineId: String(e.active.id) });
			if (!line) return;
			const start = e.activatorEvent as PointerEvent;
			pointer.current = { x: start.clientX, y: start.clientY };
			origin.current = line;
			target.current = null;
			const selection = store.getState().selection;
			setState({ ids: selection.includes(line.recordId) ? selection : [line.recordId], valid: false });
		},
		[store]
	);

	const onDragMove = useCallback(
		(e: DragMoveEvent) => {
			const data = e.over?.data.current as DropData | undefined;
			const next = data ? resolve(store, data, pointer.current, horizontal) : null;
			target.current = next;
			setState((prev) => {
				if (!prev.ids.length) return prev;
				if (
					prev.valid === !!next &&
					prev.lineId === next?.lineId &&
					prev.edge === next?.edge &&
					prev.groupId === next?.groupId
				)
					return prev;
				return { ids: prev.ids, lineId: next?.lineId, edge: next?.edge, groupId: next?.groupId, valid: !!next };
			});
		},
		[store, horizontal]
	);

	const finish = useCallback(
		(e: DragEndEvent | null) => {
			const drop = e ? target.current : null;
			const from = origin.current;
			const ids = state.ids;
			target.current = null;
			origin.current = null;
			setState(IDLE);
			if (!drop || !from || !ids.length) return;
			let anchor = drop.anchor;
			if (anchor && ids.includes(anchor.recordId)) {
				// Dropped onto itself in its own group: nothing moves.
				if (anchor.groupId === from.groupId) return;
				anchor = undefined;
			}
			if (anchor && drop.anchorEdge === InsertPlacement.Before)
				store.reorderRecords(ids, anchor.recordId, drop.groupId, undefined, from.groupId);
			else store.reorderRecords(ids, null, drop.groupId, anchor?.recordId, from.groupId);
		},
		[store, state.ids]
	);

	const ghost = origin.current && dragging ? origin.current : null;
	const primary = store.primaryKey ? store.getProperty(store.primaryKey) : undefined;
	const title =
		ghost && primary ? formatValue(getValue(ghost.record, primary), primary, ghost.record, store.ctx) : '';

	return (
		<DndContext
			sensors={sensors}
			collisionDetection={underPointer}
			onDragStart={onDragStart}
			onDragMove={onDragMove}
			onDragOver={onDragMove}
			onDragEnd={finish}
			onDragCancel={() => finish(null)}
		>
			{children(state)}
			<DragOverlay dropAnimation={null} modifiers={GHOST_MODIFIERS} className="fg-drag-overlay">
				{ghost ? (
					<div className="fg-drag-ghost">
						<span className="fg-text">{title || store.t('untitled')}</span>
						{state.ids.length > 1 ? <span className="fg-badge">{state.ids.length}</span> : null}
					</div>
				) : null}
			</DragOverlay>
		</DndContext>
	);
}

/**
 * Make a record line draggable and a drop target. Put `ref` on the line's
 * element and `listeners` on whatever starts the drag (the element itself, or a handle).
 */
export function useRecordDnd<TRecord>(store: GridStore<TRecord>, line: RecordLine<TRecord>) {
	const element = useRef<HTMLElement | null>(null);
	const disabled = !store.canReorder;
	const drag = useDraggable({ id: line.id, disabled });
	const drop = useDroppable({
		id: line.id,
		disabled,
		data: { lineId: line.id, groupId: line.groupId, element: () => element.current } satisfies DropData,
	});
	const setDrag = drag.setNodeRef;
	const setDrop = drop.setNodeRef;
	const ref = useCallback(
		(el: HTMLElement | null) => {
			element.current = el;
			setDrag(el);
			setDrop(el);
		},
		[setDrag, setDrop]
	);
	return { ref, listeners: disabled ? undefined : drag.listeners, enabled: !disabled };
}

/** Make a group header, add row or board column a drop target. */
export function useGroupDrop<TRecord>(
	store: GridStore<TRecord>,
	id: string,
	data: Omit<DropData, 'element'>
): (el: HTMLElement | null) => void {
	const element = useRef<HTMLElement | null>(null);
	const { setNodeRef } = useDroppable({
		id,
		disabled: !store.canReorder,
		data: { ...data, element: () => element.current } satisfies DropData,
	});
	return useCallback(
		(el: HTMLElement | null) => {
			element.current = el;
			setNodeRef(el);
		},
		[setNodeRef]
	);
}

/** A `div` that is a drop target for a whole group; shows the indicator through `data-drop`. */
export function DropZone<TRecord>({
	store,
	id,
	data,
	state,
	children,
	...rest
}: {
	store: GridStore<TRecord>;
	id: string;
	data: Omit<DropData, 'element'>;
	state: DndState;
} & HTMLAttributes<HTMLDivElement>) {
	const ref = useGroupDrop(store, id, data);
	return (
		<div ref={ref} data-drop={state.valid && state.lineId === id ? state.edge : undefined} {...rest}>
			{children}
		</div>
	);
}
