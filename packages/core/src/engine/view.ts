/**
 * Normalise view state against the declared properties: fill defaults, drop
 * references to removed properties, append new ones.
 */

import type { ColumnWidthMetrics } from '../types/chrome';
import {
	AggregateKind,
	CalendarRange,
	CardAspect,
	CardCover,
	CardSize,
	ChartKind,
	ChartSort,
	DateBucket,
	GroupOrder,
	PropertyKind,
	RowHeight,
	TimelineScale,
	ViewKind,
} from '../types/enums';
import type { PropertySpec } from '../types/property';
import type {
	CalendarState,
	ChartState,
	CustomViewConfig,
	FilterGroup,
	FilterNode,
	GraphState,
	TimelineState,
	ViewInit,
	ViewProperty,
	ViewState,
} from '../types/view';
import { CHART_AGGREGATES, chartCategoryProperties, chartValueProperties } from './chart';
import { DEFAULT_COLUMN_WIDTHS, defaultWidth, flexWeight, isOffered } from './columns';
import { emptyFilter, isFilterGroup } from './filter';
import { defaultLinkKeys, graphColorProperties, graphLinkProperties } from './graph';
import { canLane } from './group';
import { timelineColorProperties, timelineDependencyProperties } from './timeline';

let seq = 0;
/** Short unique id for rules, views and groups. */
export function uid(prefix = 'id'): string {
	seq += 1;
	return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface NormalizeOptions {
	frozenCount?: number;
	/** Widths for columns the view does not size. Default `DEFAULT_COLUMN_WIDTHS`. */
	columnWidths?: ColumnWidthMetrics;
	frozenMax?: number;
	rowHeight?: RowHeight;
}

function pruneFilter(group: FilterGroup, keys: Set<string>): FilterGroup {
	const rules: FilterNode[] = [];
	for (const node of group.rules) {
		if (isFilterGroup(node)) rules.push(pruneFilter(node, keys));
		else if (keys.has(node.key)) rules.push(node);
	}
	return { ...group, rules };
}

/** A new column's width in a view: none for a flex column, which shares the leftover width. */
function startWidth(property: PropertySpec, widths: ColumnWidthMetrics): number | undefined {
	return flexWeight(property, widths) > 0 ? undefined : defaultWidth(property, widths);
}

export function normalizeProperties(
	listed: Array<Partial<ViewProperty> & { key: string }> | undefined,
	properties: PropertySpec[],
	widths: ColumnWidthMetrics = DEFAULT_COLUMN_WIDTHS
): ViewProperty[] {
	const usable = properties.filter(isOffered);
	const byKey = new Map(usable.map((p) => [p.key, p]));
	const out: ViewProperty[] = [];
	const seen = new Set<string>();

	for (const item of listed ?? []) {
		const property = byKey.get(item.key);
		if (!property || seen.has(item.key)) continue;
		seen.add(item.key);
		out.push({
			...item,
			key: item.key,
			visible: property.primary ? true : (item.visible ?? true),
			width: item.width ?? startWidth(property, widths),
		});
	}
	// Properties the view does not know yet: appended, visible unless a list was given or defaultHidden.
	for (const property of usable) {
		if (seen.has(property.key)) continue;
		const entry: ViewProperty = {
			key: property.key,
			visible: property.primary ? true : !property.defaultHidden && !listed?.length,
			width: startWidth(property, widths),
		};
		if (property.primary) out.unshift(entry);
		else out.push(entry);
	}
	return out;
}

const VIEW_KINDS = Object.values(ViewKind);
const CARD_SIZES = Object.values(CardSize);

/** Properties that can supply a card's cover image: files and links. */
export function coverProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && (p.kind === PropertyKind.File || p.kind === PropertyKind.Url));
}

const pick = <T>(list: T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);

/** Chart options with defaults filled in and removed properties dropped. */
export function normalizeChart(init: Partial<ChartState> | undefined, properties: PropertySpec[]): ChartState {
	const categories = chartCategoryProperties(properties);
	const values = chartValueProperties(properties);
	const has = (list: PropertySpec[], key: string | undefined) => !!key && list.some((p) => p.key === key);
	const fallback = categories.find((p) => p.kind === PropertyKind.Select) ?? categories[0];
	const xKey = has(categories, init?.xKey) ? init!.xKey : fallback?.key;
	return {
		kind: pick(Object.values(ChartKind), init?.kind, ChartKind.Bar),
		xKey,
		yKey: has(values, init?.yKey) ? init!.yKey : undefined,
		aggregate: pick(CHART_AGGREGATES, init?.aggregate, AggregateKind.Sum),
		seriesKey: has(categories, init?.seriesKey) && init!.seriesKey !== xKey ? init!.seriesKey : undefined,
		stacked: init?.stacked ?? true,
		dateBucket: pick(Object.values(DateBucket), init?.dateBucket, DateBucket.Month),
		sort: pick(Object.values(ChartSort), init?.sort, ChartSort.Natural),
		showValues: init?.showValues ?? false,
		showLegend: init?.showLegend ?? true,
		showEmpty: init?.showEmpty ?? true,
	};
}

/** Graph options with defaults filled in and removed properties dropped. */
export function normalizeGraph(init: Partial<GraphState> | undefined, properties: PropertySpec[]): GraphState {
	const links = new Set(graphLinkProperties(properties).map((p) => p.key));
	return {
		linkKeys: init?.linkKeys ? init.linkKeys.filter((key) => links.has(key)) : defaultLinkKeys(properties),
		colorKey: graphColorProperties(properties).some((p) => p.key === init?.colorKey) ? init!.colorKey : undefined,
		showLabels: init?.showLabels ?? true,
	};
}

/** Date properties a calendar can place records by. */
export function calendarProperties(properties: PropertySpec[]): PropertySpec[] {
	return properties.filter((p) => p.kind === PropertyKind.Date && isOffered(p));
}

/** Calendar options with defaults filled in and removed properties dropped. */
export function normalizeCalendar(init: Partial<CalendarState> | undefined, properties: PropertySpec[]): CalendarState {
	const dates = calendarProperties(properties);
	const has = (key: string | undefined) => !!key && dates.some((p) => p.key === key);
	const dateKey = has(init?.dateKey) ? init!.dateKey : dates[0]?.key;
	const weekStart = init?.weekStart;
	return {
		dateKey,
		endKey: has(init?.endKey) && init!.endKey !== dateKey ? init!.endKey : undefined,
		range: pick(Object.values(CalendarRange), init?.range, CalendarRange.Month),
		weekStart: Number.isInteger(weekStart) && weekStart! >= 0 && weekStart! <= 6 ? weekStart : undefined,
	};
}

/** Timeline options with defaults filled in and removed properties dropped. */
export function normalizeTimeline(init: Partial<TimelineState> | undefined, properties: PropertySpec[]): TimelineState {
	const dates = calendarProperties(properties);
	const date = (key: string | undefined) => !!key && dates.some((p) => p.key === key);
	const offered = properties.filter(isOffered);
	const of = (key: string | undefined, test: (p: PropertySpec) => boolean) =>
		key && offered.some((p) => p.key === key && test(p)) ? key : undefined;
	const among = (key: string | undefined, list: PropertySpec[]) =>
		key && list.some((p) => p.key === key) ? key : undefined;
	const startKey = date(init?.startKey) ? init!.startKey : dates[0]?.key;
	return {
		startKey,
		endKey: date(init?.endKey) && init!.endKey !== startKey ? init!.endKey : undefined,
		// Any property a record has one value of; the store also applies `features.grouping.allowedKinds`.
		laneKey: of(init?.laneKey, (p) => canLane(p, ALL_KINDS)),
		scale: pick(Object.values(TimelineScale), init?.scale, TimelineScale.Week),
		showToday: init?.showToday ?? true,
		showWeekends: init?.showWeekends ?? true,
		colorKey: among(init?.colorKey, timelineColorProperties(properties)),
		dependencyKey: among(init?.dependencyKey, timelineDependencyProperties(properties)),
	};
}

const ALL_KINDS = Object.values(PropertyKind);

export function normalizeView(init: ViewInit, properties: PropertySpec[], options: NormalizeOptions = {}): ViewState {
	const keys = new Set(properties.filter(isOffered).map((p) => p.key));
	const frozenMax = options.frozenMax ?? Number.POSITIVE_INFINITY;
	const groupBy = init.groupBy && keys.has(init.groupBy.key) ? init.groupBy : undefined;
	return {
		id: init.id,
		name: init.name ?? 'View',
		kind: VIEW_KINDS.includes(init.kind as ViewKind) ? (init.kind as ViewKind) : ViewKind.Grid,
		properties: normalizeProperties(init.properties, properties, options.columnWidths),
		filter: pruneFilter(init.filter ?? emptyFilter(), keys),
		sorts: (init.sorts ?? []).filter((s) => keys.has(s.key)),
		groupBy: groupBy && {
			key: groupBy.key,
			collapsed: groupBy.collapsed ?? [],
			hidden: groupBy.hidden ?? [],
			order: groupBy.order ?? [],
			dateBucket: pick<DateBucket | undefined>(Object.values(DateBucket), groupBy.dateBucket, undefined),
			orderMode: pick<GroupOrder | undefined>(Object.values(GroupOrder), groupBy.orderMode, undefined),
			hideEmpty: groupBy.hideEmpty || undefined,
			laneKey: groupBy.laneKey && keys.has(groupBy.laneKey) ? groupBy.laneKey : undefined,
			collapsedLanes: groupBy.collapsedLanes,
		},
		frozenCount: Math.max(0, Math.min(frozenMax, init.frozenCount ?? options.frozenCount ?? 1)),
		rowHeight: init.rowHeight ?? options.rowHeight ?? RowHeight.Short,
		wrap: init.wrap ?? false,
		filterRow: init.filterRow,
		manualOrder: init.manualOrder,
		expanded: init.expanded,
		customId: init.customId,
		card: {
			size: CARD_SIZES.includes(init.card?.size as CardSize) ? (init.card!.size as CardSize) : CardSize.Medium,
			coverKey: coverProperties(properties).some((p) => p.key === init.card?.coverKey)
				? init.card!.coverKey
				: undefined,
			cover: pick<CardCover | undefined>(Object.values(CardCover), init.card?.cover, undefined),
			aspect: pick<CardAspect | undefined>(Object.values(CardAspect), init.card?.aspect, undefined),
			hideLabels: init.card?.hideLabels,
		},
		chart: normalizeChart(init.chart, properties),
		graph: normalizeGraph(init.graph, properties),
		calendar: normalizeCalendar(init.calendar, properties),
		timeline: normalizeTimeline(init.timeline, properties),
	};
}

export function normalizeViews(
	inits: ViewInit[] | undefined,
	properties: PropertySpec[],
	options: NormalizeOptions = {}
): ViewState[] {
	const list = inits?.length ? inits : [{ id: 'default', name: 'All' }];
	return list.map((v) => normalizeView(v, properties, options));
}

/** Immutable update of one filter node by id. Returning null from `fn` removes it. */
export function updateFilterNode(
	group: FilterGroup,
	id: string,
	fn: (node: FilterNode) => FilterNode | null
): FilterGroup {
	const rules: FilterNode[] = [];
	for (const node of group.rules) {
		if (node.id === id) {
			const next = fn(node);
			if (next) rules.push(next);
		} else if (isFilterGroup(node)) rules.push(updateFilterNode(node, id, fn));
		else rules.push(node);
	}
	return { ...group, rules };
}

/** Immutable append of a node to the group with id `groupId` (the root included). */
export function appendFilterNode(group: FilterGroup, groupId: string, node: FilterNode): FilterGroup {
	if (group.id === groupId) return { ...group, rules: [...group.rules, node] };
	return {
		...group,
		rules: group.rules.map((child) => (isFilterGroup(child) ? appendFilterNode(child, groupId, node) : child)),
	};
}

/** How many group levels sit under `group`; 0 for a flat rule list. */
export function filterDepth(group: FilterGroup): number {
	let depth = 0;
	for (const node of group.rules) if (isFilterGroup(node)) depth = Math.max(depth, 1 + filterDepth(node));
	return depth;
}

/** Id a single `views.custom` config goes by. */
export const DEFAULT_CUSTOM_VIEW = 'custom';

export interface CustomViewEntry<TRecord = any> {
	id: string;
	config: CustomViewConfig<TRecord>;
}

/** `views.custom` as a list: one config, or a record of them keyed by host id. */
export function customViews<TRecord>(
	custom: CustomViewConfig<TRecord> | Record<string, CustomViewConfig<TRecord>> | undefined
): CustomViewEntry<TRecord>[] {
	if (!custom) return [];
	if (typeof (custom as CustomViewConfig).render === 'function')
		return [{ id: DEFAULT_CUSTOM_VIEW, config: custom as CustomViewConfig<TRecord> }];
	return Object.entries(custom as Record<string, CustomViewConfig<TRecord>>).map(([id, config]) => ({ id, config }));
}

/** The custom layout a view draws with: its `customId`, else the first; undefined when there is none. */
export function customViewOf<TRecord>(
	view: Pick<ViewState, 'customId'>,
	entries: CustomViewEntry<TRecord>[]
): CustomViewEntry<TRecord> | undefined {
	return entries.find((e) => e.id === view.customId) ?? entries[0];
}
