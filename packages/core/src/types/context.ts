/**
 * GridCtx — handed to every callback. The only way config code, menus and
 * custom renderers read or change the grid.
 */

import type { StorageAdapter } from '@react-fancy-menus/core/types';
import type { AggregateKind, AnalyticsEventKind, GridMenu, ViewKind } from './enums';
import type { GridConfig } from './grid-config';
import type { PropertySpec } from './property';
import type { InsertPosition } from './source';
import type { FilterGroup, GroupByState, SortRule, ViewInit, ViewProperty, ViewState } from './view';

export interface CellAddress {
	recordId: string;
	key: string;
	/** Disambiguates a record shown in several groups. Defaults to its first line. */
	lineId?: string;
}

/** Rectangle of cells between two corners, inclusive. */
export interface CellRange {
	anchor: CellAddress;
	focus: CellAddress;
}

export interface AnalyticsEvent {
	kind: AnalyticsEventKind;
	gridId: string;
	viewId: string;
	detail?: Record<string, unknown>;
}

export interface GridCtx<TRecord = any> {
	id: string;
	config: GridConfig<TRecord>;

	// ── Views ───────────────────────────────────────────────────────────
	view: ViewState;
	views: ViewState[];
	setActiveView: (id: string) => void;
	updateView: (patch: Partial<ViewState>, viewId?: string) => void;
	/** Layouts a view can be switched to: the `views.kinds` feature ∧ what the grid supports. */
	viewKinds: ViewKind[];
	/** Switch a view's layout. A board without grouping picks the first groupable property. */
	/** `customId` picks one of `views.custom` for `ViewKind.Custom`. */
	setViewKind: (kind: ViewKind, viewId?: string, customId?: string) => void;
	createView: (init?: Partial<ViewInit>) => ViewState;
	duplicateView: (id: string) => ViewState | undefined;
	removeView: (id: string) => void;
	moveView: (id: string, toIndex: number) => void;

	// ── Columns ─────────────────────────────────────────────────────────
	properties: PropertySpec<TRecord>[];
	getProperty: (key: string) => PropertySpec<TRecord> | undefined;
	/** Visible properties in column order. */
	columns: PropertySpec<TRecord>[];
	updateColumn: (key: string, patch: Partial<ViewProperty>) => void;
	moveColumn: (key: string, toIndex: number) => void;
	setAggregate: (key: string, kind: AggregateKind) => void;
	setFrozenCount: (count: number) => void;

	// ── Query ───────────────────────────────────────────────────────────
	setFilter: (filter: FilterGroup) => void;
	setSorts: (sorts: SortRule[]) => void;
	setGroupBy: (key: string | undefined) => void;
	/** Date bucket and group order of the grouped view. */
	setGroupOptions: (patch: Partial<Pick<GroupByState, 'dateBucket' | 'orderMode' | 'hideEmpty'>>) => void;
	toggleGroup: (groupId: string) => void;
	/** Board: split into lanes by a single-valued property (`GroupByState.laneKey`); undefined stops. */
	setLane: (key: string | undefined) => void;
	toggleLane: (laneId: string) => void;
	search: string;
	setSearch: (text: string) => void;
	refresh: () => void;

	// ── Records ─────────────────────────────────────────────────────────
	/** Loaded records in display order. */
	records: TRecord[];
	total: number | undefined;
	getRecord: (id: string) => TRecord | undefined;
	getId: (record: TRecord) => string;
	getValue: (record: TRecord, key: string) => any;
	setValue: (recordId: string, key: string, value: any) => void;
	updateRecords: (changes: Array<{ id: string; changes: Record<string, any> }>) => void;
	createRecord: (init?: Partial<TRecord>, at?: Partial<InsertPosition>) => Promise<TRecord | undefined>;
	removeRecords: (ids: string[]) => void;
	/** Manual reorder: place `ids` before `beforeId` (null = end), optionally into another group. */
	reorderRecords: (
		ids: string[],
		beforeId: string | null,
		groupId?: string,
		afterId?: string,
		fromGroupId?: string
	) => void;
	loadMore: (groupId?: string) => void;
	openRecord: (id: string) => void;

	// ── Selection / focus / editing ─────────────────────────────────────
	selection: string[];
	setSelection: (ids: string[]) => void;
	/** The record open beside the grid (`GridConfig.currentRecordId`). */
	currentRecordId: string | null;
	setCurrentRecord: (id: string | null) => void;
	activeCell: CellAddress | null;
	setActiveCell: (cell: CellAddress | null) => void;
	range: CellRange | null;
	setRange: (range: CellRange | null) => void;
	editingCell: CellAddress | null;
	startEdit: (cell?: CellAddress, initialText?: string) => void;
	commitEdit: (value: any) => void;
	cancelEdit: () => void;

	// ── Capabilities (features ∧ source support) ────────────────────────
	canEdit: (record: TRecord, key: string) => boolean;
	canCreate: boolean;
	canRemove: boolean;
	canReorder: boolean;
	canGroup: boolean;
	loading: boolean;

	// ── Misc ────────────────────────────────────────────────────────────
	openMenu: (menu: GridMenu, anchor: Element | DOMRect | null, data?: Record<string, unknown>) => void;
	closeMenus: () => void;
	scrollToCell: (cell: CellAddress) => void;
	storage: StorageAdapter;
	t: (key: string, vars?: Record<string, string | number>) => string;
}
