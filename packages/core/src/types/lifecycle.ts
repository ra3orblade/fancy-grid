/**
 * Lifecycle hooks and keyboard config. `onBefore*` hooks veto by returning false.
 */

import type { ShortcutBinding } from '@react-fancy-menus/core/types';
import type { KeyboardEvent } from 'react';
import type { AnalyticsEvent, CellAddress, CellRange, GridCtx } from './context';
import type { PropertyKind } from './enums';
import type { RecordPatch } from './source';
import type { ViewState } from './view';

/** Where a native drop landed. */
export interface DropTarget {
	recordId?: string;
	groupId?: string;
	/** Board lane (`GroupByState.laneKey`). */
	laneId?: string;
}

/** What the grid asks for when the user adds a property (`lifecycle.onPropertyCreate`). */
export interface PropertyCreateRequest {
	/** Name typed in `GridMenu.PropertyCreate`. */
	name: string;
	kind: PropertyKind;
	/** Column the new one goes after, in the current view. Unset: at the end. */
	afterKey?: string;
}

export interface LifecycleConfig<TRecord = any> {
	onBeforeCellEdit?: (cell: CellAddress, record: TRecord, ctx: GridCtx<TRecord>) => boolean | void;
	onCellChange?: (patch: RecordPatch<TRecord>, ctx: GridCtx<TRecord>) => void;
	onRecordCreate?: (record: TRecord, ctx: GridCtx<TRecord>) => void;
	onBeforeRecordsRemove?: (ids: string[], ctx: GridCtx<TRecord>) => boolean | void | Promise<boolean | void>;
	onRecordsRemove?: (ids: string[], ctx: GridCtx<TRecord>) => void;
	onRecordOpen?: (record: TRecord, ctx: GridCtx<TRecord>) => void;
	/** Veto a manual row reorder, e.g. to ask the user to clear sorts first. */
	onBeforeReorder?: (ids: string[], ctx: GridCtx<TRecord>) => boolean | void | Promise<boolean | void>;
	onSelectionChange?: (ids: string[], ctx: GridCtx<TRecord>) => void;
	/**
	 * A native drag of records out of the grid starts (`features.externalDrag`).
	 * Put what other apps read on `dataTransfer`; return `false` to cancel.
	 * `records` is the selection when the dragged record is part of it.
	 */
	onRecordDragStart?: (records: TRecord[], dataTransfer: DataTransfer, ctx: GridCtx<TRecord>) => boolean | void;
	/**
	 * A native drag was dropped on a record (a row or card) or a group (its
	 * header, a board column's head). The target is marked `data-drop-target`
	 * while the drag is over it.
	 */
	onRecordDrop?: (target: DropTarget, dataTransfer: DataTransfer, ctx: GridCtx<TRecord>) => void;
	/**
	 * A native drag was dropped anywhere else in the view, e.g. files from the
	 * OS. `target.groupId` is the group under the pointer, if any (a board
	 * column). Without `onRecordDrop`, drops on records come here too.
	 */
	onExternalDrop?: (dataTransfer: DataTransfer, target: DropTarget, ctx: GridCtx<TRecord>) => void;
	/**
	 * A record was right-clicked. `records` is the whole selection when the
	 * record is part of it, else the record alone. Return `true` to show your
	 * own menu instead of `GridMenu.RowContext`; the grid then suppresses the
	 * browser's menu. Called even when `menus[GridMenu.RowContext]` is `false`.
	 */
	onRecordContextMenu?: (records: TRecord[], event: MouseEvent, ctx: GridCtx<TRecord>) => boolean | void;
	/**
	 * The current record changed: a record was opened, or the cursor moved
	 * rows while `features.rowOpen.trigger` is `RowClick`. See `currentRecordId`.
	 */
	onCurrentRecordChange?: (id: string | null, ctx: GridCtx<TRecord>) => void;
	/**
	 * The user asked for a new property. Add it to `properties` and return its
	 * key: the grid shows it in the current view after `request.afterKey`,
	 * now or once the new `properties` arrive. Without this hook nothing
	 * offers to add a property.
	 */
	onPropertyCreate?: (
		request: PropertyCreateRequest,
		ctx: GridCtx<TRecord>
	) => string | void | Promise<string | void>;
	/** The user picked another kind for a property (`GridMenu.PropertyKind`). Pass the changed `properties` in. */
	onPropertyChangeKind?: (key: string, kind: PropertyKind, ctx: GridCtx<TRecord>) => void | Promise<void>;
	/** The user deleted a property from its menu. Ask to confirm if you need to, then pass the new `properties` in. */
	onPropertyDelete?: (key: string, ctx: GridCtx<TRecord>) => void | Promise<void>;
	onRangeChange?: (range: CellRange | null, ctx: GridCtx<TRecord>) => void;
	onViewChange?: (view: ViewState, ctx: GridCtx<TRecord>) => void;
	onError?: (error: unknown, ctx: GridCtx<TRecord>) => void;
	onAnalytics?: (event: AnalyticsEvent) => void;
}

export interface KeyboardDefaults {
	arrowNavigation?: boolean;
	tabNavigation?: boolean;
	enterToEdit?: boolean;
	typeToEdit?: boolean;
	escapeToCancel?: boolean;
	spaceToToggle?: boolean;
	deleteToClear?: boolean;
	shiftArrowToExtend?: boolean;
	selectAll?: boolean;
	/** After committing with Enter, move to the cell below. Default true. */
	enterMovesDown?: boolean;
	/** Alt+→ opens an expandable row, Alt+← closes it or goes to the parent row. Default true. */
	altArrowToExpand?: boolean;
}

export interface KeyboardConfig<TRecord = any> {
	disabled?: boolean;
	defaults?: KeyboardDefaults;
	shortcuts?: ShortcutBinding[];
	/** Return true to suppress the grid's default handling. */
	onKeyDown?: (e: KeyboardEvent, ctx: GridCtx<TRecord>) => boolean | void;
}
