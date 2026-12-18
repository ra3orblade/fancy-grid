/**
 * The drag layer as the layouts see it: record drag and drop, and horizontal
 * sortable lists (header columns, view tabs). The dnd-kit implementation
 * (`dnd.tsx`, `dndKitDrag`) is passed to `createFancyGrid`; without one,
 * nothing drags, reordering is off, and dnd-kit stays out of the bundle.
 */

import {
	type CSSProperties,
	type HTMLAttributes,
	type ReactNode,
	createContext,
	createElement,
	useContext,
} from 'react';
import type { RecordLine } from '../engine/lines';
import type { InsertPlacement } from '../types/enums';
import type { GridStore } from './store';

type Edge = InsertPlacement.Before | InsertPlacement.After;

/** What a drop target tells the drag layer about itself. */
export interface DropData {
	/** The line this target is: a record, a group header or an add row. */
	lineId?: string;
	groupId?: string;
	/** Board lane of a column cell (`GroupByState.laneKey`). */
	laneId?: string;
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
	/** Board lane the drop would land in. */
	laneId?: string;
	/** True while a drop is possible at the pointer. */
	valid: boolean;
}

export const IDLE_DND: DndState = { ids: [], valid: false };

export interface RecordDndProps<TRecord> {
	store: GridStore<TRecord>;
	/** Cards flow left to right (gallery): the drop edge follows the pointer's x. */
	horizontal?: boolean;
	children: (state: DndState) => ReactNode;
}

export interface RecordDrag {
	/** Put on the line's element. */
	ref: (el: HTMLElement | null) => void;
	/** Put on whatever starts the drag (the element itself, or a handle). */
	listeners: HTMLAttributes<HTMLElement> | undefined;
	enabled: boolean;
}

export interface SortableProps {
	/** Ids of the items, in order. */
	items: string[];
	/** `from` was dropped on `to`'s place. */
	onMove: (from: string, to: string) => void;
	children: ReactNode;
}

export interface SortableItem {
	ref: (el: HTMLElement | null) => void;
	/** Transform and transition while it moves. */
	style: CSSProperties;
	/** ARIA and pointer props to spread on the item (no role or tabIndex: the item keeps its own). */
	props: HTMLAttributes<HTMLElement>;
	dragging: boolean;
}

export interface DragModule {
	/** Around a layout: the drag context, the drop logic and the ghost. */
	RecordDnd: <TRecord>(props: RecordDndProps<TRecord>) => ReactNode;
	/** Make a record line draggable and a drop target. A hook. */
	useRecordDnd: <TRecord>(store: GridStore<TRecord>, line: RecordLine<TRecord>) => RecordDrag;
	/** Make a group header, add row or board column a drop target. A hook. */
	useGroupDrop: <TRecord>(
		store: GridStore<TRecord>,
		id: string,
		data: Omit<DropData, 'element'>
	) => (el: HTMLElement | null) => void;
	/** A horizontal list whose items can be dragged into a new order. */
	Sortable: (props: SortableProps) => ReactNode;
	/** One item of a `Sortable`. A hook. */
	useSortableItem: (id: string, disabled: boolean) => SortableItem;
}

const noop = () => {};

/** No drag layer: nothing drags, and drop targets are plain elements. */
export const NO_DRAG: DragModule = {
	RecordDnd: ({ children }) => children(IDLE_DND),
	useRecordDnd: () => ({ ref: noop, listeners: undefined, enabled: false }),
	useGroupDrop: () => noop,
	Sortable: ({ children }) => children,
	useSortableItem: () => ({ ref: noop, style: {}, props: {}, dragging: false }),
};

/** The grid's drag layer; constant for the life of a grid, so its hooks keep their order. */
export const DragContext = createContext<DragModule>(NO_DRAG);

export function useDrag(): DragModule {
	return useContext(DragContext);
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
	const ref = useDrag().useGroupDrop(store, id, data);
	return createElement(
		'div',
		{ ref, 'data-drop': state.valid && state.lineId === id ? state.edge : undefined, ...rest },
		children
	);
}
