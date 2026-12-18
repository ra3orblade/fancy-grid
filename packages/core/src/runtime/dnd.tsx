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
	closestCenter,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
} from '@dnd-kit/core';
import { restrictToHorizontalAxis, snapCenterToCursor } from '@dnd-kit/modifiers';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { type HTMLAttributes, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type RecordLine, recordLines } from '../engine/lines';
import { formatValue, getValue } from '../engine/values';
import { InsertPlacement } from '../types/enums';
import { isEditor } from './cells/util';
import {
	type DndState,
	type DragModule,
	type DropData,
	IDLE_DND,
	type RecordDndProps,
	type RecordDrag,
	type SortableItem,
	type SortableProps,
} from './drag';
import type { GridStore } from './store';

type Edge = InsertPlacement.Before | InsertPlacement.After;

// The ghost is a small chip, not a copy of the row: keep it under the cursor.
const GHOST_MODIFIERS = [snapCenterToCursor];

const IDLE: DndState = IDLE_DND;

interface Resolved {
	lineId?: string;
	edge?: Edge;
	groupId?: string;
	laneId?: string;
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

/**
 * The drop target under the pointer: the innermost one, so a card wins over
 * the column it sits in. It is hit-tested (`elementsFromPoint`), so a card
 * scrolled out of a cell's view, whose box still lies under the pointer,
 * is not chosen. `live` gives the real pointer: dnd-kit's coordinates drift
 * once a container has auto-scrolled.
 */
const underPointer =
	(live: () => { x: number; y: number }): CollisionDetection =>
	({ droppableContainers, pointerCoordinates }) => {
		if (!pointerCoordinates) return [];
		const { x, y } = live();
		const byElement = new Map<Element, (typeof droppableContainers)[number]>();
		for (const container of droppableContainers) {
			const el = (container.data.current as DropData | undefined)?.element();
			if (el && !container.disabled) byElement.set(el, container);
		}
		const hit = (best: (typeof droppableContainers)[number]) => [
			{ id: best.id, data: { droppableContainer: best, value: 0 } },
		];
		if (typeof document.elementsFromPoint === 'function') {
			for (const top of document.elementsFromPoint(x, y)) {
				for (let el: Element | null = top; el; el = el.parentElement) {
					const container = byElement.get(el);
					if (container) return hit(container);
				}
			}
			return [];
		}
		// No hit testing (a test DOM): the smallest box around the pointer.
		let best: (typeof droppableContainers)[number] | null = null;
		let bestArea = Number.POSITIVE_INFINITY;
		for (const [el, container] of byElement) {
			const rect = el.getBoundingClientRect();
			if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
			const area = rect.width * rect.height;
			if (area < bestArea) {
				best = container;
				bestArea = area;
			}
		}
		return best ? hit(best) : [];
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
		return {
			lineId: line.id,
			edge,
			groupId: line.groupId,
			laneId: store.laneOf(line.recordId),
			anchor: line,
			anchorEdge: edge,
		};
	}

	// In a board lane, the cell's own cards; else the whole group's.
	const { laneId } = data;
	const inGroup = recordLines(store.lines).filter(
		(l) => l.groupId === data.groupId && (laneId === undefined || store.laneOf(l.recordId) === laneId)
	);
	if (data.placement === InsertPlacement.Start) {
		// A group header: the top of that group.
		return {
			lineId: data.lineId,
			edge: InsertPlacement.After,
			groupId: data.groupId,
			laneId,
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
			laneId,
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
				laneId,
				anchor: line,
				anchorEdge: InsertPlacement.Before,
			};
	}
	const last = inGroup[inGroup.length - 1];
	return {
		lineId: last?.id,
		edge: InsertPlacement.After,
		groupId: data.groupId,
		laneId,
		anchor: last,
		anchorEdge: InsertPlacement.After,
	};
}

function RecordDnd<TRecord>({ store, horizontal = false, children }: RecordDndProps<TRecord>) {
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
	const collide = useMemo(() => underPointer(() => pointer.current), []);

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
					prev.groupId === next?.groupId &&
					prev.laneId === next?.laneId
				)
					return prev;
				return {
					ids: prev.ids,
					lineId: next?.lineId,
					edge: next?.edge,
					groupId: next?.groupId,
					laneId: next?.laneId,
					valid: !!next,
				};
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
				// Dropped onto itself in its own group and lane: nothing moves.
				if (anchor.groupId === from.groupId && drop.laneId === store.laneOf(from.recordId)) return;
				anchor = undefined;
			}
			if (anchor && drop.anchorEdge === InsertPlacement.Before)
				store.reorderRecords(ids, anchor.recordId, drop.groupId, undefined, from.groupId, drop.laneId);
			else store.reorderRecords(ids, null, drop.groupId, anchor?.recordId, from.groupId, drop.laneId);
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
			collisionDetection={collide}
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
function useRecordDnd<TRecord>(store: GridStore<TRecord>, line: RecordLine<TRecord>): RecordDrag {
	const element = useRef<HTMLElement | null>(null);
	// Child rows belong to their parent; they do not move on their own.
	const disabled = !store.canReorder || !!line.depth;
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
	return {
		ref,
		listeners: disabled ? undefined : (drag.listeners as HTMLAttributes<HTMLElement> | undefined),
		enabled: !disabled,
	};
}

/** Make a group header, add row or board column a drop target. */
function useGroupDrop<TRecord>(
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

// ── Sortable lists (header columns, view tabs) ──────────────────────────

const SORTABLE_MODIFIERS = [restrictToHorizontalAxis];
const SORTABLE_SENSOR = { activationConstraint: { distance: 8 } };

function Sortable({ items, onMove, children }: SortableProps) {
	const sensors = useSensors(useSensor(PointerSensor, SORTABLE_SENSOR));
	const onDragEnd = (e: DragEndEvent) => {
		if (e.over && e.active.id !== e.over.id) onMove(String(e.active.id), String(e.over.id));
	};
	return (
		<DndContext
			sensors={sensors}
			collisionDetection={closestCenter}
			modifiers={SORTABLE_MODIFIERS}
			onDragEnd={onDragEnd}
		>
			<SortableContext items={items} strategy={horizontalListSortingStrategy}>
				{children}
			</SortableContext>
		</DndContext>
	);
}

function useSortableItem(id: string, disabled: boolean): SortableItem {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
	const { role: _role, tabIndex: _tabIndex, ...aria } = attributes;
	return {
		ref: setNodeRef,
		// Only translate: dnd-kit's scale would distort items of different widths.
		style: { transform: CSS.Translate.toString(transform), transition },
		props: { ...aria, ...listeners },
		dragging: isDragging,
	};
}

/** The drag layer built on dnd-kit. */
export const dndKitDrag: DragModule = { RecordDnd, useRecordDnd, useGroupDrop, Sortable, useSortableItem };
