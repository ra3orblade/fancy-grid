/**
 * Everything around the grid body: toolbar, filter bar, selection bar,
 * empty and loading states.
 */

import type { IconParam } from '@react-fancy-menus/core/types';
import type { ReactNode } from 'react';
import type { GridCtx } from './context';
import type { CardSize, GridHeight, PropertyKind, RowHeight, TimelineScale, ToolbarItemKind } from './enums';

interface ToolbarItemBase {
	/** Stable key; defaults to the kind. */
	id?: string;
	className?: string;
}

export interface BuiltinToolbarItem extends ToolbarItemBase {
	kind:
		| ToolbarItemKind.ViewTabs
		| ToolbarItemKind.Search
		| ToolbarItemKind.Filter
		| ToolbarItemKind.Sort
		| ToolbarItemKind.Group
		| ToolbarItemKind.Properties
		| ToolbarItemKind.ViewSettings
		| ToolbarItemKind.New
		| ToolbarItemKind.Spacer;
	/** Override the label (New, Filter, Sort…). */
	label?: string;
	icon?: IconParam;
}

export interface CustomToolbarItem<TRecord = any> extends ToolbarItemBase {
	kind: ToolbarItemKind.Custom;
	render: (ctx: GridCtx<TRecord>) => ReactNode;
}

export type ToolbarItem<TRecord = any> = BuiltinToolbarItem | CustomToolbarItem<TRecord>;

export interface ToolbarConfig<TRecord = any> {
	left?: ToolbarItem<TRecord>[];
	right?: ToolbarItem<TRecord>[];
	className?: string;
}

export interface SelectionAction<TRecord = any> {
	id: string;
	label: string;
	icon?: IconParam;
	danger?: boolean;
	hidden?: (ids: string[], ctx: GridCtx<TRecord>) => boolean;
	onClick: (ids: string[], ctx: GridCtx<TRecord>) => void | Promise<void>;
}

/** Column widths used where a property sets none. */
export interface ColumnWidthMetrics {
	/** Narrowest any column may get. */
	min: number;
	/** Widest any column may get. */
	max: number;
	/** Width of a column whose kind has no entry in `kinds`. */
	default: number;
	/** Width of the primary column. */
	primary: number;
	/** Width per property kind. */
	kinds: Partial<Record<PropertyKind, number>>;
	/**
	 * Flex weight of every column without a `width.default` or `width.flex`
	 * of its own; such columns share the leftover width. Default 0: fixed.
	 */
	flex?: number;
}

/**
 * Pixel sizes of the layouts. The virtualisers need them as numbers, so they
 * are set here rather than in CSS; the grid writes the heights to `--fg-*`
 * tokens so the stylesheet follows.
 */
export interface GridMetrics {
	/** Grid row height for each `RowHeight` setting. */
	rowHeights: Record<RowHeight, number>;
	/** Record row height of the list layout. */
	listRowHeight: number;
	headerHeight: number;
	/** The row of filter inputs under the header. */
	filterRowHeight: number;
	groupHeight: number;
	footerHeight: number;
	addRowHeight: number;
	/** Leading column with the drag handle and row checkbox. */
	gutterWidth: number;
	/** Trailing column with the property-list button. */
	tailWidth: number;
	columnWidth: ColumnWidthMetrics;
	/** Board column width per card size. */
	boardColumnWidth: Record<CardSize, number>;
	/** Narrowest a gallery card may get, per card size. */
	galleryCardWidth: Record<CardSize, number>;
	/**
	 * With `chrome.height: GridHeight.Auto` and no `maxHeight`: the height of
	 * layouts that cannot grow with their content (board, chart, graph, custom).
	 */
	fallbackHeight: number;
	/** Height assumed for an expanded row's detail before it is measured (`views.expansion`). */
	detailHeight: number;
	/** Indent per level of child rows (`views.expansion.getChildren`). */
	indentWidth: number;
	/** Height of a record's bar in the calendar's day, week and month views. */
	calendarBarHeight: number;
	/** Bars a month or week cell stacks before the rest go under "+N more". */
	calendarMaxBars: number;
	/** Height of a timeline row. */
	timelineRowHeight: number;
	/** Width of the timeline's column of record titles. */
	timelineLabelWidth: number;
	/** Pixels a day takes on the timeline at each scale. */
	timelineDayWidth: Record<TimelineScale, number>;
}

/** `chrome.metrics`: any subset; nested records merge with the defaults key by key. */
export type MetricsInit = {
	[K in keyof GridMetrics]?: GridMetrics[K] extends object ? Partial<GridMetrics[K]> : GridMetrics[K];
};

export interface ChromeConfig<TRecord = any> {
	/** `false` hides the toolbar. Omit for the default layout. */
	toolbar?: false | ToolbarConfig<TRecord>;
	/** Chips row listing active filters and sorts. Default true. */
	filterBar?: boolean;
	/** Replaces the toolbar while rows are selected. `actions` defaults to Delete. */
	selectionBar?: false | { actions?: SelectionAction<TRecord>[] };
	emptyState?: ReactNode | ((ctx: GridCtx<TRecord>) => ReactNode);
	loading?: ReactNode | ((ctx: GridCtx<TRecord>) => ReactNode);
	className?: string;
	rowClassName?: (record: TRecord, ctx: GridCtx<TRecord>) => string | undefined;
	/** Number the rows in the gutter (grid layout). Default false. */
	rowNumbers?: boolean;
	/** An icon or emoji before a record's title: the primary cell, list rows and cards. */
	getRecordIcon?: (record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
	/** Height of the grid: `GridHeight.Fill` (default), `GridHeight.Auto`, or a fixed number or CSS length. */
	height?: number | string | GridHeight;
	/** With `GridHeight.Auto`: grow up to this height, then scroll inside. */
	maxHeight?: number | string;
	/** Row, header and column sizes. Default `DEFAULT_METRICS`. */
	metrics?: MetricsInit;
}
