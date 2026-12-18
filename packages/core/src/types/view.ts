/**
 * View state: plain, serialisable JSON that the end user edits at runtime.
 * Never holds functions (hard rule 2).
 */

import type { IconParam, StorageConfig } from '@react-fancy-menus/core/types';
import type { ReactNode } from 'react';
import type { GridCtx } from './context';
import type {
	AggregateKind,
	Align,
	CalendarRange,
	CardAspect,
	CardCover,
	CardSize,
	ChartKind,
	ChartSort,
	DateBucket,
	DateQuickOption,
	EmptyPlacement,
	FilterCondition,
	FilterOperator,
	FilterRefKind,
	GroupOrder,
	RowHeight,
	SortDirection,
	TimelineScale,
	ViewKind,
} from './enums';
import type { ChartData } from './viz';

export interface ViewProperty {
	key: string;
	visible: boolean;
	/** Fixed width. Left out, a `width.flex` property shares the leftover width. */
	width?: number;
	align?: Align;
	aggregate?: AggregateKind;
	/** This view's name for the column. Unset: the property's name. */
	label?: string;
	/** The header shows the property's icon alone (the name stays its tooltip and label). */
	iconOnly?: boolean;
	/** Wrap this column's text, whatever `ViewState.wrap` says; rows grow to fit. */
	wrap?: boolean;
}

export interface FilterRule {
	id: string;
	key: string;
	condition: FilterCondition;
	value?: any;
	/** Date filters: relative preset; `value` is then a day count where relevant. */
	quickOption?: DateQuickOption;
	/** Compare against this instead of `value`. */
	ref?: FilterRef;
}

export interface FilterRef {
	kind: FilterRefKind;
	/** The property (`Property`) or the `GridConfig.filterContext` entry (`Context`). */
	key?: string;
}

export interface FilterGroup {
	id: string;
	operator: FilterOperator;
	rules: FilterNode[];
}

export type FilterNode = FilterRule | FilterGroup;

export interface SortRule {
	id: string;
	key: string;
	direction: SortDirection;
	empty?: EmptyPlacement;
}

export interface GroupByState {
	key: string;
	/** Group ids the user collapsed. */
	collapsed: string[];
	/** Group ids the user hid. */
	hidden: string[];
	/** Manual group order; unknown groups follow in natural order. */
	order: string[];
	/** Span a date property is grouped by. Default `DateBucket.Day`. */
	dateBucket?: DateBucket;
	/** Default `GroupOrder.Manual`: the natural order, then `order`. */
	orderMode?: GroupOrder;
	/** Hide groups (and board lanes) with no records. Default false; `features.grouping.showEmpty: false` always hides them. */
	hideEmpty?: boolean;
	/** Board: split the columns into horizontal lanes by this single-valued property. */
	laneKey?: string;
	/** Lane ids the user collapsed. */
	collapsedLanes?: string[];
}

/** Card options of the board and gallery layouts. */
export interface CardState {
	size: CardSize;
	/** Where the gallery's cover comes from. Unset: `coverKey` if set, else `views.cards.getCover` if given, else none. */
	cover?: CardCover;
	/** File or URL property shown as the card's cover image (gallery). */
	coverKey?: string;
	aspect?: CardAspect;
	/** Hide the property names that cards print beside numbers and checkboxes. */
	hideLabels?: boolean;
}

/** Options of the chart layout. */
export interface ChartState {
	kind: ChartKind;
	/** Property whose values are the categories (the x axis, or the slices). */
	xKey?: string;
	/** Number property aggregated per category; none counts records. */
	yKey?: string;
	/** How `yKey` is aggregated: sum, average, median, min or max. */
	aggregate: AggregateKind;
	/** Property that splits every category into series. */
	seriesKey?: string;
	stacked: boolean;
	/** Span date categories are grouped into. */
	dateBucket: DateBucket;
	sort: ChartSort;
	/** Print each value next to its mark. */
	showValues: boolean;
	showLegend: boolean;
	/** Keep the category of records with no value. */
	showEmpty: boolean;
}

/** Options of the calendar layout. */
export interface CalendarState {
	/** Date property a record is placed on. Unset only when there is none. */
	dateKey?: string;
	/** Date property where a record ends; it then draws as a bar across its days. Unset: one day. */
	endKey?: string;
	range: CalendarRange;
	/** First day of the week, 0 = Sunday … 6 = Saturday. Unset: the date property's `weekStart`, else Monday. */
	weekStart?: number;
}

/** Options of the timeline layout. */
export interface TimelineState {
	/** Date property a bar starts on. Unset only when there is none. */
	startKey?: string;
	/** Date property a bar ends on. Unset: one day, and bars cannot be resized. */
	endKey?: string;
	/** Split the rows into sections by this single-valued property. */
	laneKey?: string;
	scale: TimelineScale;
	showToday: boolean;
	/** Shade Saturdays and Sundays (day and week scales). */
	showWeekends: boolean;
	/** Select property whose option colours the bars. */
	colorKey?: string;
	/** Reference property naming the records a record waits for: drawn as arrows. */
	dependencyKey?: string;
}

/** Options of the graph layout. */
export interface GraphState {
	/** Properties whose values become links. */
	linkKeys: string[];
	/** Select property that colours the record nodes. */
	colorKey?: string;
	showLabels: boolean;
}

export interface ViewState {
	id: string;
	name: string;
	kind: ViewKind;
	/** Order is column order. */
	properties: ViewProperty[];
	filter: FilterGroup;
	sorts: SortRule[];
	groupBy?: GroupByState;
	frozenCount: number;
	rowHeight: RowHeight;
	wrap: boolean;
	/** Grid layout: the filter row is shown. Unset: `features.filterRow.visible`. */
	filterRow?: boolean;
	/** Record ids in manual order; applied only while `sorts` is empty. */
	manualOrder?: string[];
	/** Ids of the records opened in place (`views.expansion`). */
	expanded?: string[];
	card?: CardState;
	/** `ViewKind.Custom`: which of `views.custom` draws the view. Unset: the first. */
	customId?: string;
	chart?: ChartState;
	graph?: GraphState;
	calendar?: CalendarState;
	timeline?: TimelineState;
}

/** Loose shape accepted in `views.initial`; normalised against the properties. */
export type ViewInit = Partial<
	Omit<ViewState, 'properties' | 'filter' | 'card' | 'chart' | 'graph' | 'calendar' | 'timeline'>
> & {
	id: string;
	card?: Partial<CardState>;
	chart?: Partial<ChartState>;
	graph?: Partial<GraphState>;
	calendar?: Partial<CalendarState>;
	timeline?: Partial<TimelineState>;
	properties?: Array<Partial<ViewProperty> & { key: string }>;
	filter?: FilterGroup;
};

/** Renderer behind `ViewKind.Custom`. */
export interface CustomViewConfig<TRecord = any> {
	/** Name shown in the layout picker. Default "Custom". */
	label?: string;
	icon?: IconParam;
	render: (view: ViewState, ctx: GridCtx<TRecord>) => ReactNode;
}

/** What a record renderer knows about the record's row or card. */
export interface RecordRenderState {
	selected: boolean;
	/** It holds the active cell. */
	active: boolean;
}

/**
 * Draws a list row's or card's content. Selection, the active state, drag
 * and keyboard navigation stay with the grid around it.
 */
export type RecordRender<TRecord = any> = (
	record: TRecord,
	ctx: GridCtx<TRecord>,
	state: RecordRenderState
) => ReactNode;

/** A host drawing of the records of a card layout (list rows, or board and gallery cards). */
export interface RecordViewConfig<TRecord = any> {
	render?: RecordRender<TRecord>;
	/** Height to assume before a drawn record is measured. Default: the layout's own estimate. */
	estimateHeight?: (record: TRecord) => number;
}

export interface CardsViewConfig<TRecord = any> extends RecordViewConfig<TRecord> {
	/** A cover image URL computed from the record (its first image, say); offered as `CardCover.Computed`. */
	getCover?: (record: TRecord, ctx: GridCtx<TRecord>) => string | null | undefined;
	/** Name of that cover in the gallery settings. Default: the locale's `coverComputed`. */
	coverLabel?: string;
}

/**
 * Rows that open in place, in the grid and list layouts
 * (`features.rowExpansion`): a detail panel under the row, child rows of the
 * same columns, or both. The expanded ids are `ViewState.expanded`.
 */
export interface ExpansionConfig<TRecord = any> {
	/** Drawn under an expanded row, across the view. */
	render?: (record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
	/** Height to assume for the panel before it is measured. Default `metrics.detailHeight`. */
	estimateHeight?: (record: TRecord) => number;
	/**
	 * Records drawn as indented, read-only rows of the same columns under an
	 * expanded row (a thread's messages). They have no grouping, sorting or
	 * filtering of their own. Pass a new config, or call `ctx.refresh()`, when
	 * children loaded later should show.
	 */
	getChildren?: (record: TRecord, ctx: GridCtx<TRecord>) => TRecord[];
	/** Which records can expand. Default: every record with `render`, else those with children. */
	canExpand?: (record: TRecord, ctx: GridCtx<TRecord>) => boolean;
}

/** Developer-side options of the chart layout. */
export interface ChartViewConfig<TRecord = any> {
	/** Makes `ChartKind.Custom` available: charts of that kind render through it. */
	render?: (data: ChartData, view: ViewState, ctx: GridCtx<TRecord>) => ReactNode;
	/** Name of the custom kind in the type picker. Default "Custom". */
	label?: string;
	/** Text for a value on axes, labels and tooltips. Default: compact number. */
	formatValue?: (value: number, view: ViewState, ctx: GridCtx<TRecord>) => string;
	/** Chart kinds offered to the user. Default: all built-in ones. */
	kinds?: ChartKind[];
}

/** Developer-side options of the graph layout. */
export interface GraphViewConfig {
	/**
	 * Creates the graph's worker. Set it when your bundler does not handle
	 * `new Worker(new URL(…, import.meta.url))` inside dependencies; point it at
	 * `@react-fancy-grid/core/graph.worker`.
	 */
	createWorker?: () => Worker;
}

/** Developer-side options of the calendar layout. */
export interface CalendarViewConfig<TRecord = any> {
	/** Days the agenda lists from its first day. Default 30. */
	agendaDays?: number;
	/** Ranges offered in the calendar's header. Default every `CalendarRange`; fewer than two hides the switch. */
	ranges?: CalendarRange[];
	/** Draws a record's bar or agenda entry instead of its title. */
	render?: (record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
}

/** Developer-side options of the timeline layout. */
export interface TimelineViewConfig<TRecord = any> {
	/** Scales offered in the timeline's header. Default every `TimelineScale`; fewer than two hides the switch. */
	scales?: TimelineScale[];
	/** Draws a record's bar instead of its title. */
	render?: (record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
}

export interface ViewsConfig<TRecord = any> {
	/** List rows drawn by the host. */
	list?: RecordViewConfig<TRecord>;
	/** Rows that open in place (grid and list). */
	expansion?: ExpansionConfig<TRecord>;
	/** Board and gallery cards drawn by the host, and computed covers. */
	cards?: CardsViewConfig<TRecord>;
	chart?: ChartViewConfig<TRecord>;
	graph?: GraphViewConfig;
	calendar?: CalendarViewConfig<TRecord>;
	timeline?: TimelineViewConfig<TRecord>;
	/**
	 * Makes `ViewKind.Custom` available: views of that kind render through it.
	 * Several host layouts: a record keyed by a host id; a view picks one with
	 * `ViewState.customId`, and each is offered under its own label and icon.
	 */
	custom?: CustomViewConfig<TRecord> | Record<string, CustomViewConfig<TRecord>>;
	/** Starting views when nothing is stored (uncontrolled). */
	initial?: ViewInit[];
	/** Controlled views. When set, the grid never keeps its own copy. */
	value?: ViewState[];
	/** Controlled active view id. */
	activeId?: string;
	onChange?: (views: ViewState[], activeId: string, ctx: GridCtx<TRecord>) => void;
	/** Persist uncontrolled views. Key defaults to `fg.<grid id>.views`. */
	storage?: StorageConfig;
}
