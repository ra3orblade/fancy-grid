/**
 * Resolve `FeaturesConfig` (boolean | options) into flat, fully-defaulted flags.
 */

import { DEFAULT_FILTER_ROW_CONDITIONS } from '../engine/filter';
import { DEFAULT_DATE_BUCKETS, DEFAULT_GROUP_KINDS, DEFAULT_GROUP_ORDERS } from '../engine/group';
import {
	DateBucket,
	DragModifier,
	type FilterCondition,
	GroupOrder,
	HeaderClick,
	InsertPlacement,
	PropertyKind,
	RowHeight,
	RowOpenTrigger,
	SelectionMode,
	SortDirection,
	ViewKind,
} from '../types/enums';
import type { Feature, FeaturesConfig } from '../types/features';

export interface ResolvedFeatures {
	columnResize: boolean;
	columnReorder: boolean;
	columnRename: boolean;
	propertyEditing: { enabled: boolean; kinds: PropertyKind[] };
	columnVisibility: boolean;
	frozen: { enabled: boolean; count: number; max: number; userConfigurable: boolean };
	stickyHeader: boolean;
	rowSelection: { enabled: boolean; mode: SelectionMode; checkboxColumn: boolean };
	rowReorder: boolean;
	rowExpansion: boolean;
	externalDrag: { enabled: boolean; modifier: DragModifier; accept: string[] | undefined };
	cellNavigation: boolean;
	rangeSelection: boolean;
	clipboard: { copy: boolean; paste: boolean; cut: boolean; copyHeaders: boolean };
	editing: boolean;
	grouping: {
		enabled: boolean;
		allowedKinds: PropertyKind[];
		footers: boolean;
		showEmpty: boolean;
		dateBuckets: DateBucket[];
		orders: GroupOrder[];
		lanes: boolean;
	};
	aggregates: boolean;
	inlineCreate: { enabled: boolean; placement: InsertPlacement; shiftEnterCreatesBelow: boolean };
	search: { enabled: boolean; debounceMs: number; keys?: string[] };
	filtering: { enabled: boolean; nested: boolean; refs: boolean };
	filterRow: {
		enabled: boolean;
		visible: boolean;
		conditions: Partial<Record<PropertyKind, FilterCondition | false>>;
		debounceMs: number;
	};
	sorting: { enabled: boolean; multi: boolean; headerClick: HeaderClick; cycle: SortDirection[] };
	wrap: boolean;
	rowHeight: { enabled: boolean; options: RowHeight[]; default: RowHeight };
	views: {
		enabled: boolean;
		create: boolean;
		rename: boolean;
		duplicate: boolean;
		remove: boolean;
		reorder: boolean;
		kinds: ViewKind[];
	};
	rowOpen: { enabled: boolean; trigger: RowOpenTrigger };
	interactiveContent: { enabled: boolean; selector: string };
}

/** What counts as a control inside a cell or card, unless `interactiveContent.selector` says otherwise. */
export const DEFAULT_INTERACTIVE_SELECTOR =
	'button, a[href], input, textarea, select, [role="button"], [role="checkbox"]';
/** Marks any element as a control, whatever the selector. */
export const INTERACTIVE_ATTRIBUTE = 'data-fg-interactive';

export const DEFAULT_VIEW_KINDS = [
	ViewKind.Grid,
	ViewKind.List,
	ViewKind.Board,
	ViewKind.Gallery,
	ViewKind.Chart,
	ViewKind.Graph,
	ViewKind.Calendar,
	ViewKind.Timeline,
	ViewKind.Custom,
];

const on = (f: Feature<any> | undefined, dflt = true): boolean => (f === undefined ? dflt : f !== false);
const opts = <T extends object>(f: Feature<T> | undefined): Partial<T> => (typeof f === 'object' && f ? f : {});

/**
 * What the grid was built with (`createFancyGrid`). Features that need a
 * missing part resolve to off, and their UI disappears with them.
 */
export interface GridCapabilities {
	/** Layouts it can draw. Default: all. */
	kinds?: ViewKind[];
	/** It has a drag layer. Without one, row, column and view reordering are off. Default true. */
	drag?: boolean;
}

export function resolveFeatures(f: FeaturesConfig = {}, can: GridCapabilities = {}): ResolvedFeatures {
	const drag = can.drag !== false;
	const drawable = (kind: ViewKind) => kind === ViewKind.Custom || !can.kinds || can.kinds.includes(kind);
	const frozen = opts(f.frozen);
	const selection = opts(f.rowSelection);
	const clipboard = opts(f.clipboard);
	const clipboardOn = on(f.clipboard);
	const grouping = opts(f.grouping);
	const externalDrag = opts(f.externalDrag);
	const create = opts(f.inlineCreate);
	const search = opts(f.search);
	const rowHeight = opts(f.rowHeight);
	const views = opts(f.views);
	const viewsOn = on(f.views);
	const frozenMax = frozen.max ?? 3;
	const mode = selection.mode ?? SelectionMode.Multiple;

	return {
		columnResize: on(f.columnResize),
		columnReorder: drag && on(f.columnReorder),
		columnRename: on(f.columnRename),
		propertyEditing: {
			enabled: on(f.propertyEditing),
			kinds:
				opts(f.propertyEditing).kinds ?? Object.values(PropertyKind).filter((k) => k !== PropertyKind.Custom),
		},
		columnVisibility: on(f.columnVisibility),
		frozen: {
			enabled: on(f.frozen),
			count: on(f.frozen) ? Math.min(frozen.count ?? 1, frozenMax) : 0,
			max: on(f.frozen) ? frozenMax : 0,
			userConfigurable: on(f.frozen) && (frozen.userConfigurable ?? true),
		},
		stickyHeader: on(f.stickyHeader),
		rowSelection: {
			enabled: on(f.rowSelection) && mode !== SelectionMode.None,
			mode,
			checkboxColumn: selection.checkboxColumn ?? true,
		},
		rowReorder: drag && on(f.rowReorder),
		rowExpansion: on(f.rowExpansion),
		externalDrag: {
			enabled: on(f.externalDrag),
			modifier: externalDrag.modifier ?? DragModifier.Alt,
			accept: externalDrag.accept,
		},
		cellNavigation: on(f.cellNavigation),
		rangeSelection: on(f.rangeSelection) && on(f.cellNavigation),
		clipboard: {
			copy: clipboardOn && (clipboard.copy ?? true),
			paste: clipboardOn && (clipboard.paste ?? true),
			cut: clipboardOn && (clipboard.cut ?? true),
			copyHeaders: clipboard.copyHeaders ?? false,
		},
		editing: on(f.editing),
		grouping: {
			enabled: on(f.grouping),
			allowedKinds: grouping.allowedKinds ?? DEFAULT_GROUP_KINDS,
			footers: grouping.footers ?? false,
			showEmpty: grouping.showEmpty ?? true,
			dateBuckets: grouping.dateBuckets ?? DEFAULT_DATE_BUCKETS,
			orders: grouping.orders ?? DEFAULT_GROUP_ORDERS,
			lanes: grouping.lanes ?? true,
		},
		aggregates: on(f.aggregates),
		inlineCreate: {
			enabled: on(f.inlineCreate),
			placement: create.placement ?? InsertPlacement.End,
			shiftEnterCreatesBelow: create.shiftEnterCreatesBelow ?? true,
		},
		search: { enabled: on(f.search), debounceMs: search.debounceMs ?? 200, keys: search.keys },
		filtering: {
			enabled: on(f.filtering),
			nested: opts(f.filtering).nested ?? true,
			refs: opts(f.filtering).refs ?? true,
		},
		filterRow: {
			enabled: on(f.filtering) && on(f.filterRow),
			visible: opts(f.filterRow).visible ?? false,
			conditions: { ...DEFAULT_FILTER_ROW_CONDITIONS, ...opts(f.filterRow).conditions },
			debounceMs: opts(f.filterRow).debounceMs ?? 200,
		},
		sorting: {
			enabled: on(f.sorting),
			multi: opts(f.sorting).multi ?? true,
			headerClick: opts(f.sorting).headerClick ?? HeaderClick.Menu,
			cycle: opts(f.sorting).cycle ?? [SortDirection.Asc, SortDirection.Desc],
		},
		wrap: on(f.wrap),
		rowHeight: {
			enabled: on(f.rowHeight),
			options: rowHeight.options ?? [RowHeight.Short, RowHeight.Medium, RowHeight.Tall],
			default: rowHeight.default ?? RowHeight.Short,
		},
		views: {
			enabled: viewsOn,
			create: viewsOn && (views.create ?? true),
			rename: viewsOn && (views.rename ?? true),
			duplicate: viewsOn && (views.duplicate ?? true),
			remove: viewsOn && (views.remove ?? true),
			reorder: viewsOn && drag && (views.reorder ?? true),
			kinds: viewsOn ? (views.kinds ?? DEFAULT_VIEW_KINDS).filter(drawable) : [],
		},
		rowOpen: { enabled: on(f.rowOpen), trigger: opts(f.rowOpen).trigger ?? RowOpenTrigger.Button },
		interactiveContent: {
			enabled: on(f.interactiveContent),
			selector: `${opts(f.interactiveContent).selector ?? DEFAULT_INTERACTIVE_SELECTOR}, [${INTERACTIVE_ATTRIBUTE}]`,
		},
	};
}
