/**
 * GridStore — one instance per <FancyGrid>. Owns view state, loaded data,
 * selection, focus and editing. Immutable updates (hard rule 7); React
 * subscribes through `useSyncExternalStore`.
 */

import { LocalStorageAdapter } from '@react-fancy-menus/core/runtime';
import type { StorageAdapter } from '@react-fancy-menus/core/types';
import { aggregate } from '../engine/aggregate';
import {
	type CalendarWindow,
	type DaySpan,
	calendarWindow,
	dayValue,
	daysBetween,
	shiftDateValue,
	spanOf,
	stepAnchor,
} from '../engine/calendar';
import { chartCategoryProperties } from '../engine/chart';
import { type ColumnsLayout, arrayMove, clampWidth, isOffered, layoutColumns } from '../engine/columns';
import {
	contextRefsChanged,
	defaultsFromFilter,
	filterRowCondition,
	filterRowRule,
	resolveContextRefs,
	setFilterRowValue,
} from '../engine/filter';
import { graphLinkProperties } from '../engine/graph';
import {
	type Lanes,
	arrangeGroups,
	canGroupBy,
	canLane,
	groupIdsOf,
	groupValue,
	laneGroups,
	moveToGroup,
} from '../engine/group';
import { type Line, type LineExpansion, type RecordLine, buildLines, keepLines, recordLines } from '../engine/lines';
import { type NavGrid, moveCell } from '../engine/navigation';
import { propertyMap } from '../engine/query';
import { moveIds, nextHeaderSort } from '../engine/sort';
import { type TimelineAxis, draggedSpan, timelineAxis } from '../engine/timeline';
import { formatValue, getValue, isEmptyValue, resolveOptions, setValue, toIdList } from '../engine/values';
import {
	type CustomViewEntry,
	calendarProperties,
	customViewOf,
	customViews,
	normalizeCalendar,
	normalizeProperties,
	normalizeTimeline,
	normalizeView,
	normalizeViews,
	uid,
} from '../engine/view';
import type { ColumnWidthMetrics, GridMetrics } from '../types/chrome';
import type { AnalyticsEvent, CellAddress, CellRange, GridCtx } from '../types/context';
import {
	AggregateKind,
	AnalyticsEventKind,
	CalendarRange,
	EditorKind,
	EmptyPlacement,
	FilterCondition,
	FilterOperator,
	GridHeight,
	GridMenu,
	HeaderClick,
	InsertPlacement,
	LineKind,
	NavDirection,
	PropertyKind,
	RowHeight,
	RowOpenTrigger,
	SelectionMode,
	SourceEventKind,
	TimelineEdge,
	TimelineScale,
	ViewKind,
} from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import type { PropertyCreateRequest } from '../types/lifecycle';
import { type LocaleStrings, defaultLocale } from '../types/locale';
import type { PropertySpec } from '../types/property';
import type { AggregateRequest, GridQuery, GroupInfo, InsertPosition, RecordPatch, SourceEvent } from '../types/source';
import type {
	CalendarState,
	ExpansionConfig,
	FilterGroup,
	GroupByState,
	SortRule,
	TimelineState,
	ViewInit,
	ViewProperty,
	ViewState,
} from '../types/view';
import { cellMenuOf, editorKindOf, isInteractive } from './cells/util';
import { type GridCapabilities, type ResolvedFeatures, resolveFeatures } from './features';
import { resolveMetrics } from './metrics';
import { type SourceAdapter, createAdapter, sourceShape } from './source';

export interface Bucket<TRecord = any> {
	records: TRecord[];
	total?: number;
	hasMore: boolean;
	loading: boolean;
}

export interface EditingState {
	cell: CellAddress;
	initialText?: string;
}

export interface GridState<TRecord = any> {
	views: ViewState[];
	activeViewId: string;
	search: string;
	/** Loaded records per group id; '' holds the ungrouped list. */
	buckets: Record<string, Bucket<TRecord>>;
	/** Groups in display order, or null when the view is not grouped. */
	groups: GroupInfo[] | null;
	/** Server-computed aggregates keyed `${groupId}|${propertyKey}`. */
	aggregates: Record<string, number | string | null>;
	loading: boolean;
	error: unknown;
	selection: string[];
	/** The current record when `GridConfig.currentRecordId` does not control it. */
	currentRecordId: string | null;
	/** Column whose header is being renamed. */
	renamingColumn: string | null;
	/** A day the calendar layout shows (its range is drawn around it). */
	calendarAnchor: number;
	activeCell: CellAddress | null;
	range: CellRange | null;
	editing: EditingState | null;
	/** Bumped when the query changes in a way that should return the view to the top. */
	scrollRev: number;
}

export interface StoreDeps {
	openMenu: (id: GridMenu, anchor: Element | DOMRect | null, data: Record<string, unknown>) => void;
	closeMenus: () => void;
	/** What the grid was built with; features needing a missing part are off. */
	capabilities?: GridCapabilities;
}

const UNGROUPED = '';
const EMPTY_BUCKET: Bucket = { records: [], hasMore: false, loading: false };

/** A timeline row: a lane's heading, or a record with the days its bar covers (null: no start date). */
export type TimelineRow<TRecord> =
	| { kind: LineKind.GroupHeader; group: GroupInfo }
	| { kind: LineKind.Record; record: TRecord; span: DaySpan | null };

export interface TimelineModel<TRecord> {
	rows: TimelineRow<TRecord>[];
	/** Record id → the days its bar covers. */
	spans: Map<string, DaySpan>;
	axis: TimelineAxis;
}

function memo<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
	let lastArgs: A | undefined;
	let last!: R;
	return (...args: A) => {
		if (!lastArgs || args.some((a, i) => a !== lastArgs![i])) {
			last = fn(...args);
			lastArgs = args;
		}
		return last;
	};
}

/** Same records (by object) in the same order. */
function sameRecords<T>(a: T[], b: T[]): boolean {
	return a.length === b.length && a.every((r, i) => r === b[i]);
}

/**
 * The buckets and groups of a reload, keeping each earlier bucket (and the
 * whole map, and the groups) that has not changed, so the lines and rows
 * built from them are kept too: a store that hands over an unchanged
 * snapshot redraws nothing.
 */
function keepUnchanged<TRecord>(
	before: Record<string, Bucket<TRecord>>,
	after: Record<string, Bucket<TRecord>>,
	groupsBefore: GroupInfo[] | null,
	groupsAfter: GroupInfo[] | null
): { buckets: Record<string, Bucket<TRecord>>; groups: GroupInfo[] | null } {
	let all = Object.keys(before).length === Object.keys(after).length;
	const buckets: Record<string, Bucket<TRecord>> = {};
	for (const [id, next] of Object.entries(after)) {
		const prev = before[id];
		const same =
			!!prev &&
			prev.total === next.total &&
			prev.hasMore === next.hasMore &&
			prev.loading === next.loading &&
			sameRecords(prev.records, next.records);
		buckets[id] = same ? prev : next;
		if (!same) all = false;
	}
	const sameGroups =
		groupsBefore === groupsAfter ||
		(!!groupsBefore &&
			!!groupsAfter &&
			groupsBefore.length === groupsAfter.length &&
			groupsBefore.every(
				(g, i) =>
					g.id === groupsAfter[i]!.id &&
					g.count === groupsAfter[i]!.count &&
					g.value === groupsAfter[i]!.value
			));
	return { buckets: all ? before : buckets, groups: sameGroups ? groupsBefore : groupsAfter };
}

export class GridStore<TRecord = any> {
	config: GridConfig<TRecord>;
	features: ResolvedFeatures;
	metrics: GridMetrics;
	adapter: SourceAdapter<TRecord>;
	readonly ctx: GridCtx<TRecord>;

	private state: GridState<TRecord>;
	private listeners = new Set<() => void>();
	private deps: StoreDeps;
	private propMap: Map<string, PropertySpec<TRecord>>;
	private rawGroups: GroupInfo[] | null = null;
	private abort: AbortController | null = null;
	private unsubscribeSource: (() => void) | null = null;
	private mounted = false;
	private scrollHandler: ((cell: CellAddress) => void) | null = null;
	private lastSelected: string | null = null;
	private root: HTMLElement | null = null;

	constructor(config: GridConfig<TRecord>, deps: StoreDeps) {
		this.config = config;
		this.deps = deps;
		this.features = resolveFeatures(config.features, this.deps.capabilities);
		this.metrics = resolveMetrics(config.chrome?.metrics);
		this.propMap = propertyMap(config.properties);
		this.adapter = this.makeAdapter();
		const views = this.initialViews();
		this.state = {
			views,
			activeViewId: config.views?.activeId ?? views[0]!.id,
			search: '',
			buckets: {},
			groups: null,
			aggregates: {},
			loading: false,
			error: null,
			selection: [],
			currentRecordId: null,
			calendarAnchor: Date.now(),
			renamingColumn: null,
			activeCell: null,
			range: null,
			editing: null,
			scrollRev: 0,
		};
		this.ctx = this.makeCtx();
	}

	// ── Subscription ────────────────────────────────────────────────────

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	getState = (): GridState<TRecord> => this.state;

	private set(patch: Partial<GridState<TRecord>>): void {
		this.state = { ...this.state, ...patch };
		for (const l of this.listeners) l();
	}

	/** Start loading and listening. Returns the cleanup. */
	mount(): () => void {
		this.loadStoredViews();
		this.reload();
		this.mounted = true;
		this.unsubscribeSource = this.adapter.subscribe?.((e) => this.onSourceEvent(e)) ?? null;
		return () => {
			this.mounted = false;
			this.abort?.abort();
			this.unsubscribeSource?.();
			this.unsubscribeSource = null;
		};
	}

	setDeps(deps: StoreDeps): void {
		this.deps = deps;
	}

	setScrollHandler(fn: ((cell: CellAddress) => void) | null): void {
		this.scrollHandler = fn;
	}

	/** The grid's root element; set by GridView. */
	setRoot(el: HTMLElement | null): void {
		this.root = el;
	}

	focusGrid = (): void => {
		this.root?.focus({ preventScroll: true });
	};

	cellElement(cell: CellAddress): HTMLElement | null {
		const line = this.lineOf(cell);
		if (!line || !this.root) return null;
		const sel = `[data-line="${cssEscape(line.id)}"] [data-key="${cssEscape(cell.key)}"]`;
		return this.root.querySelector<HTMLElement>(sel);
	}

	headElement(key: string): HTMLElement | null {
		return this.root?.querySelector<HTMLElement>(`.fg-head [data-key="${cssEscape(key)}"]`) ?? null;
	}

	/** Enter the cell: edit inline, toggle, or open its menu. */
	activate = (cell: CellAddress | null = this.state.activeCell, initialText?: string): void => {
		if (!cell) return;
		const line = this.lineOf(cell);
		const property = this.propMap.get(cell.key);
		if (!line || !property || !this.canEdit(line.record, cell.key)) return;
		const kind = editorKindOf(property, this.config.menus);
		if (kind === EditorKind.Toggle) {
			if (initialText === undefined)
				this.setValue(line.recordId, cell.key, getValue(line.record, property) !== true);
			return;
		}
		if (kind === EditorKind.Menu) {
			const menu = cellMenuOf(property);
			const full = { recordId: line.recordId, key: cell.key, lineId: line.id };
			if (this.config.lifecycle?.onBeforeCellEdit?.(full, line.record, this.ctx) === false) return;
			if (menu)
				this.openMenu(menu, this.cellElement(cell), {
					recordId: line.recordId,
					key: cell.key,
					filter: initialText,
				});
			return;
		}
		this.startEdit(cell, initialText);
	};

	/** Adopt a new config object (same grid). */
	setConfig(config: GridConfig<TRecord>): void {
		if (config === this.config) return;
		const prev = this.config;
		this.config = config;
		this.features = resolveFeatures(config.features, this.deps.capabilities);
		this.metrics = resolveMetrics(config.chrome?.metrics);
		let reload = false;
		if (config.properties !== prev.properties) {
			this.propMap = propertyMap(config.properties);
			this.syncViewProperties();
			reload = true;
		}
		// New context values change what context-bound rules ask for.
		if (
			config.filterContext !== prev.filterContext &&
			contextRefsChanged(this.view.filter, prev.filterContext, config.filterContext)
		) {
			reload = true;
		}
		if (config.source !== prev.source) {
			// A new kind, or a method added or taken away: the adapter is built for one shape.
			if (sourceShape(config.source) !== sourceShape(prev.source)) {
				this.adapter = this.makeAdapter();
				if (this.mounted) {
					this.unsubscribeSource?.();
					this.unsubscribeSource = this.adapter.subscribe?.((e) => this.onSourceEvent(e)) ?? null;
				}
				reload = true;
			} else if (this.adapter.adopt?.(config.source)) reload = true;
		}
		const controlled = config.views?.value;
		if (controlled && controlled !== this.state.views) {
			const before = this.view;
			this.state = {
				...this.state,
				views: controlled,
				activeViewId: config.views?.activeId ?? this.state.activeViewId,
			};
			if (this.queryChanged(before, this.view)) reload = true;
		} else if (config.views?.activeId && config.views.activeId !== this.state.activeViewId) {
			this.state = { ...this.state, activeViewId: config.views.activeId };
			reload = true;
		}
		if (reload) this.reload();
		else this.set({});
		// A record made current from outside (a link, a search) is brought into view.
		const current = config.currentRecordId;
		if (current && current !== prev.currentRecordId) this.revealRecord(current);
	}

	/** Scroll a loaded record into view without moving the cursor. */
	revealRecord(id: string): void {
		const line = this.lineOf({ recordId: id });
		const key = this.layout.columns[0]?.key;
		if (line && key) this.scrollHandler?.({ recordId: id, key, lineId: line.id });
	}

	private makeAdapter(): SourceAdapter<TRecord> {
		return createAdapter(this.config.source, {
			getProperties: () => this.config.properties,
			getSearchKeys: () => this.features.search.keys,
			getCtx: () => this.ctx,
		});
	}

	// ── Derived ─────────────────────────────────────────────────────────

	get view(): ViewState {
		const { views, activeViewId } = this.state;
		return views.find((v) => v.id === activeViewId) ?? views[0]!;
	}

	get storage(): StorageAdapter {
		return this.config.views?.storage?.adapter ?? this.config.storage ?? defaultStorage;
	}

	getProperty = (key: string): PropertySpec<TRecord> | undefined => this.propMap.get(key);

	private layoutMemo = memo(
		(
			props: ViewProperty[],
			map: Map<string, PropertySpec<TRecord>>,
			frozen: number,
			widths: ColumnWidthMetrics,
			tail: number,
			space: number | undefined
		): ColumnsLayout<TRecord> => layoutColumns(props, map, frozen, { widths, tail, space })
	);

	/** Width the grid view has for its pinned and data columns; flex columns share what is left. */
	private space: number | undefined;

	/** Called by the grid view as its viewport resizes. Redraws only when a column flexes. */
	setSpace = (space: number): void => {
		if (space === this.space) return;
		this.space = space;
		if (this.layout.flexible) this.set({});
	};

	/** `chrome.height: GridHeight.Auto`: the grid is as tall as its rows. */
	get autoHeight(): boolean {
		return this.config.chrome?.height === GridHeight.Auto;
	}

	/** Auto height with no max height: rows scroll with the page, virtualised against its scrolling ancestor. */
	get pageScroll(): boolean {
		return this.autoHeight && this.config.chrome?.maxHeight === undefined;
	}

	/** Leading column with the drag handle and row checkbox; 0 when neither is on. */
	get gutterWidth(): number {
		const { rowSelection, rowReorder } = this.features;
		const used =
			(rowSelection.enabled && rowSelection.checkboxColumn) || rowReorder || !!this.config.chrome?.rowNumbers;
		return used ? this.metrics.gutterWidth : 0;
	}

	/** This view's name for a column (`ViewProperty.label`), else the property's. */
	columnLabel = (key: string): string => {
		const label = this.view.properties.find((p) => p.key === key)?.label;
		return label || String(this.propMap.get(key)?.name ?? key);
	};

	/** Begin renaming a column in its header (`features.columnRename`). */
	startColumnRename = (key: string): void => {
		if (this.features.columnRename) this.set({ renamingColumn: key });
	};

	/** Commit a header rename: empty or the property's own name clears the label. */
	finishColumnRename = (key: string, value: string | null): void => {
		if (this.state.renamingColumn !== key) return;
		this.set({ renamingColumn: null });
		if (value === null) return;
		const name = value.trim();
		const own = String(this.propMap.get(key)?.name ?? '');
		this.updateColumn(key, { label: name && name !== own ? name : undefined });
	};

	/** Rows are numbered from 1 among top-level records; child rows have none. */
	rowNumber = (lineId: string): number | undefined => this.lineIndexMemo(this.lines).numbers.get(lineId);

	get layout(): ColumnsLayout<TRecord> {
		const view = this.view;
		return this.layoutMemo(
			view.properties,
			this.propMap,
			this.features.frozen.enabled ? view.frozenCount : 0,
			this.metrics.columnWidth,
			this.features.columnVisibility || this.canCreateProperty ? this.metrics.tailWidth : 0,
			this.space
		);
	}

	private linesMemo = memo(
		(
			buckets: Record<string, Bucket<TRecord>>,
			groups: GroupInfo[] | null,
			collapsed: string[] | undefined,
			addRow: boolean,
			footers: boolean,
			expansion: LineExpansion<TRecord> | undefined,
			lanes: Lanes | null,
			collapsedLanes: string[] | undefined
		): Line<TRecord>[] => {
			const getId = this.adapter.getId;
			const byGroup = groups ? new Map(Object.entries(buckets).map(([id, b]) => [id, b.records])) : undefined;
			if (byGroup && lanes) {
				// Board lanes: each column lists its cards lane by lane, as drawn, without collapsed lanes.
				const rank = new Map(lanes.lanes.map((lane, i) => [lane.id, i]));
				const hidden = new Set(collapsedLanes ?? []);
				const laneRank = (r: TRecord) => rank.get(lanes.laneOf.get(getId(r))!) ?? -1;
				for (const [id, records] of byGroup) {
					const kept = records.filter((r) => laneRank(r) !== -1 && !hidden.has(lanes.laneOf.get(getId(r))!));
					byGroup.set(
						id,
						kept
							.map((r, i) => ({ r, i, rank: laneRank(r) }))
							.sort((a, b) => a.rank - b.rank || a.i - b.i)
							.map((x) => x.r)
					);
				}
			}
			const built = groups
				? buildLines({ getId, groups, byGroup, collapsed, addRow, groupFooters: footers, expansion })
				: buildLines({ getId, records: buckets[UNGROUPED]?.records ?? [], addRow, expansion });
			// Unchanged lines keep their objects, so only the rows of changed records draw again.
			this.lastLines = keepLines(this.lastLines, built);
			return this.lastLines;
		}
	);
	private lastLines: Line<TRecord>[] = [];

	get lines(): Line<TRecord>[] {
		const s = this.state;
		return this.linesMemo(
			s.buckets,
			s.groups,
			this.view.groupBy?.collapsed,
			this.canCreate,
			this.features.aggregates && this.features.grouping.footers && this.view.kind === ViewKind.Grid,
			this.expansionMemo(this.config.views?.expansion, this.view.expanded, this.canExpandRows),
			this.lanes,
			this.view.groupBy?.collapsedLanes
		);
	}

	/** The board's lane property (`GroupByState.laneKey`), when it has one it can use. */
	get laneProperty(): PropertySpec<TRecord> | undefined {
		const groupBy = this.view.groupBy;
		const key = groupBy?.laneKey;
		const { grouping } = this.features;
		if (!key || key === groupBy.key || this.view.kind !== ViewKind.Board || !grouping.lanes || !this.state.groups)
			return undefined;
		const property = this.propMap.get(key);
		return property && canLane(property, grouping.allowedKinds) ? property : undefined;
	}

	private lanesMemo = memo(
		(
			buckets: Record<string, Bucket<TRecord>>,
			property: PropertySpec<TRecord> | undefined,
			groupBy: GroupByState | undefined,
			showEmpty: boolean
		): Lanes | null =>
			property
				? laneGroups(
						Object.values(buckets).flatMap((b) => b.records),
						property,
						this.adapter.getId,
						groupBy,
						{ ctx: this.ctx, showEmpty }
					)
				: null
	);

	/** Board lanes over the loaded records, or null without a lane property. */
	get lanes(): Lanes | null {
		return this.lanesMemo(
			this.state.buckets,
			this.laneProperty,
			this.view.groupBy,
			this.features.grouping.showEmpty
		);
	}

	/** The lane a loaded record sits in, when the board has lanes. */
	laneOf = (recordId: string): string | undefined => this.lanes?.laneOf.get(recordId);

	/** Split the board into lanes by a property, or (undefined) stop. */
	setLane = (key: string | undefined): void => {
		const groupBy = this.view.groupBy;
		if (!groupBy || !this.features.grouping.lanes) return;
		const property = key ? this.propMap.get(key) : undefined;
		if (key && (key === groupBy.key || !property || !canLane(property, this.features.grouping.allowedKinds)))
			return;
		this.updateView({ groupBy: { ...groupBy, laneKey: key, collapsedLanes: [] } });
	};

	toggleLane = (laneId: string): void => {
		const groupBy = this.view.groupBy;
		if (!groupBy) return;
		const collapsed = groupBy.collapsedLanes ?? [];
		this.updateView({
			groupBy: {
				...groupBy,
				collapsedLanes: collapsed.includes(laneId)
					? collapsed.filter((id) => id !== laneId)
					: [...collapsed, laneId],
			},
		});
	};

	/** Rows open in place: the feature is on, the config says how, and the layout draws rows. */
	get canExpandRows(): boolean {
		const config = this.config.views?.expansion;
		return (
			this.features.rowExpansion &&
			!!(config?.render || config?.getChildren) &&
			(this.view.kind === ViewKind.Grid || this.view.kind === ViewKind.List)
		);
	}

	private expansionMemo = memo(
		(
			config: ExpansionConfig<TRecord> | undefined,
			expanded: string[] | undefined,
			enabled: boolean
		): LineExpansion<TRecord> | undefined => {
			if (!enabled || !config) return undefined;
			const { render, getChildren, canExpand } = config;
			const children = getChildren && ((record: TRecord) => getChildren(record, this.ctx));
			return {
				expanded: new Set(expanded ?? []),
				detail: !!render,
				children,
				canExpand: canExpand
					? (record) => canExpand(record, this.ctx)
					: render
						? () => true
						: (record) => children!(record).length > 0,
			};
		}
	);

	/** Shown only as a child row (`views.expansion.getChildren`). */
	isChildRecord(recordId: string): boolean {
		return !!this.lineIndexMemo(this.lines).firstOfRecord.get(recordId)?.depth;
	}

	isExpanded = (recordId: string): boolean => !!this.view.expanded?.includes(recordId);

	/** Open or close a record in place; `open` omitted toggles. */
	toggleExpanded = (recordId: string, open?: boolean): void => {
		if (!this.canExpandRows) return;
		const expanded = this.view.expanded ?? [];
		const isOpen = expanded.includes(recordId);
		const next = open ?? !isOpen;
		if (next === isOpen) return;
		this.updateView({ expanded: next ? [...expanded, recordId] : expanded.filter((id) => id !== recordId) });
	};

	private navMemo = memo(
		(lines: Line<TRecord>[], layout: ColumnsLayout<TRecord>): NavGrid => ({
			rows: recordLines(lines).map((l) => l.id),
			cols: layout.columns.map((c) => c.key),
		})
	);

	/** Navigation matrix. Rows are line ids (a record can appear in several groups). */
	get nav(): NavGrid {
		return this.navMemo(this.lines, this.layout);
	}

	private lineIndexMemo = memo((lines: Line<TRecord>[]) => {
		const byId = new Map<string, RecordLine<TRecord>>();
		const firstOfRecord = new Map<string, RecordLine<TRecord>>();
		const numbers = new Map<string, number>();
		for (const line of recordLines(lines)) {
			byId.set(line.id, line);
			if (!firstOfRecord.has(line.recordId)) firstOfRecord.set(line.recordId, line);
			if (!line.depth) numbers.set(line.id, numbers.size + 1);
		}
		return { byId, firstOfRecord, numbers };
	});

	lineOf(cell: { recordId: string; lineId?: string }): RecordLine<TRecord> | undefined {
		const index = this.lineIndexMemo(this.lines);
		return (cell.lineId && index.byId.get(cell.lineId)) || index.firstOfRecord.get(cell.recordId);
	}

	getRecord = (id: string): TRecord | undefined => {
		const line = this.lineIndexMemo(this.lines).firstOfRecord.get(id);
		if (line) return line.record;
		// Records inside collapsed groups are loaded but have no line.
		for (const bucket of Object.values(this.state.buckets)) {
			const hit = bucket.records.find((r) => this.adapter.getId(r) === id);
			if (hit) return hit;
		}
		return undefined;
	};

	get records(): TRecord[] {
		return recordLines(this.lines).map((l) => l.record);
	}

	get total(): number | undefined {
		const s = this.state;
		if (s.groups) return s.groups.reduce((n, g) => n + g.count, 0);
		return s.buckets[UNGROUPED]?.total;
	}

	// Engine nav cells carry the line id in `recordId`.
	private toNav(cell: CellAddress | null): CellAddress | null {
		if (!cell) return null;
		const line = this.lineOf(cell);
		return line ? { recordId: line.id, key: cell.key } : null;
	}

	private fromNav(cell: CellAddress | null): CellAddress | null {
		if (!cell) return null;
		const line = this.lineIndexMemo(this.lines).byId.get(cell.recordId);
		return line ? { recordId: line.recordId, key: cell.key, lineId: line.id } : null;
	}

	navCell = (cell: CellAddress | null): CellAddress | null => this.toNav(cell);

	navRange(range: CellRange | null = this.state.range): CellRange | null {
		if (!range) return null;
		const anchor = this.toNav(range.anchor);
		const focus = this.toNav(range.focus);
		return anchor && focus ? { anchor, focus } : null;
	}

	// ── Capabilities ────────────────────────────────────────────────────

	get canCreate(): boolean {
		return this.features.editing && this.features.inlineCreate.enabled && !!this.adapter.create;
	}

	get canRemove(): boolean {
		return this.features.editing && !!this.adapter.remove;
	}

	get canReorder(): boolean {
		return this.features.rowReorder && this.view.sorts.length === 0 && !this.state.search;
	}

	get canGroup(): boolean {
		return this.features.grouping.enabled && !!this.adapter.groups;
	}

	/** An event target inside a control the host put in a cell or card (`features.interactiveContent`). */
	isInteractive = (target: EventTarget | null, within?: Element | null): boolean => {
		const { enabled, selector } = this.features.interactiveContent;
		return enabled && isInteractive(target, selector, within ?? this.root);
	};

	/** Row height of the active view, or the configured one when users cannot change it. */
	get rowHeight(): RowHeight {
		return this.features.rowHeight.enabled ? this.view.rowHeight : this.features.rowHeight.default;
	}

	get canAggregate(): boolean {
		return this.features.aggregates && (this.adapter.sync || !!this.adapter.aggregate);
	}

	canEdit = (record: TRecord, key: string): boolean => {
		const property = this.propMap.get(key);
		if (!property || !this.features.editing || !this.adapter.update) return false;
		if (editorKindOf(property, this.config.menus) === EditorKind.None) return false;
		// Child rows are the host's to show, not the source's to write.
		if (this.isChildRecord(this.adapter.getId(record))) return false;
		const ro = property.readonly;
		return !(typeof ro === 'function' ? (ro as (r: TRecord) => boolean)(record) : ro);
	};

	// ── Views ───────────────────────────────────────────────────────────

	private normalizeOptions() {
		return {
			frozenCount: this.features.frozen.count,
			frozenMax: this.features.frozen.max,
			rowHeight: this.features.rowHeight.default,
			columnWidths: this.metrics.columnWidth,
		};
	}

	private initialViews(): ViewState[] {
		const cfg = this.config.views;
		if (cfg?.value?.length) return cfg.value;
		return normalizeViews(cfg?.initial, this.config.properties, this.normalizeOptions());
	}

	private get storageKey(): string | null {
		const cfg = this.config.views;
		if (!cfg?.storage || cfg.value) return null;
		return cfg.storage.key ?? `fg.${this.config.id}.views`;
	}

	private loadStoredViews(): void {
		const key = this.storageKey;
		if (!key) return;
		const apply = (stored: any) => {
			if (!stored || !Array.isArray(stored.views) || !stored.views.length) return;
			const views = normalizeViews(stored.views, this.config.properties, this.normalizeOptions());
			const activeViewId = views.some((v) => v.id === stored.activeId) ? stored.activeId : views[0]!.id;
			this.state = { ...this.state, views, activeViewId };
		};
		try {
			const stored = this.storage.get(key);
			if (stored && typeof (stored as Promise<unknown>).then === 'function') {
				(stored as Promise<unknown>).then((value) => {
					apply(value);
					this.reload();
				});
			} else apply(stored);
		} catch (error) {
			this.reportError(error);
		}
	}

	/** Charts, graphs and calendars draw every record at once: they ignore grouping. */
	isFlat(view: ViewState = this.view): boolean {
		return (
			view.kind === ViewKind.Chart ||
			view.kind === ViewKind.Graph ||
			view.kind === ViewKind.Calendar ||
			view.kind === ViewKind.Timeline
		);
	}

	/** True while some records of the view are not loaded yet (remote and paged store sources). */
	get hasMore(): boolean {
		return Object.values(this.state.buckets).some((b) => b.hasMore);
	}

	/** The source hands records over in pages, so the layouts ask for more as they scroll. */
	get paged(): boolean {
		return !this.adapter.sync || !!this.adapter.more;
	}

	private queryChanged(a: ViewState, b: ViewState): boolean {
		return (
			(this.isFlat(a) !== this.isFlat(b) && !!(a.groupBy || b.groupBy)) ||
			a.id !== b.id ||
			a.filter !== b.filter ||
			a.sorts !== b.sorts ||
			a.groupBy?.key !== b.groupBy?.key ||
			a.groupBy?.dateBucket !== b.groupBy?.dateBucket ||
			a.manualOrder !== b.manualOrder ||
			(b.kind === ViewKind.Calendar &&
				(a.kind !== b.kind ||
					a.calendar?.dateKey !== b.calendar?.dateKey ||
					a.calendar?.endKey !== b.calendar?.endKey ||
					a.calendar?.range !== b.calendar?.range ||
					a.calendar?.weekStart !== b.calendar?.weekStart))
		);
	}

	private commitViews(views: ViewState[], activeViewId: string = this.state.activeViewId): void {
		const before = this.view;
		const controlled = !!this.config.views?.value;
		if (!controlled) this.state = { ...this.state, views, activeViewId };
		this.config.views?.onChange?.(views, activeViewId, this.ctx);
		const key = this.storageKey;
		if (key) {
			try {
				void this.storage.set(key, { version: 1, views, activeId: activeViewId });
			} catch (error) {
				this.reportError(error);
			}
		}
		if (controlled) return; // the host feeds the new value back through setConfig
		const after = this.view;
		this.config.lifecycle?.onViewChange?.(after, this.ctx);
		if (this.queryChanged(before, after)) {
			// Reordering rows keeps the scroll position; a new filter, sort or grouping does not.
			if (
				before.filter !== after.filter ||
				before.sorts !== after.sorts ||
				before.groupBy?.key !== after.groupBy?.key ||
				before.groupBy?.dateBucket !== after.groupBy?.dateBucket
			) {
				this.state = { ...this.state, scrollRev: this.state.scrollRev + 1 };
			}
			if (before.id !== after.id)
				this.state = { ...this.state, selection: [], activeCell: null, range: null, editing: null };
			this.reload();
		} else if (before.groupBy !== after.groupBy) {
			this.rearrangeGroups();
		} else {
			if (this.aggregateKey(before) !== this.aggregateKey(after)) void this.loadAggregates();
			this.set({});
		}
	}

	private aggregateKey(view: ViewState): string {
		return view.properties.map((p) => `${p.key}:${p.aggregate ?? ''}`).join(',');
	}

	updateView = (patch: Partial<ViewState>, viewId: string = this.view.id): void => {
		const views = this.state.views.map((v) => (v.id === viewId ? { ...v, ...patch, id: v.id } : v));
		this.commitViews(views);
	};

	/** Layouts a view can be switched to. */
	get viewKinds(): ViewKind[] {
		return this.features.views.kinds.filter((kind) => {
			if (kind === ViewKind.Board) return this.groupable.length > 0;
			if (kind === ViewKind.Custom) return this.customViews.length > 0;
			if (kind === ViewKind.Chart) return chartCategoryProperties(this.config.properties).length > 0;
			if (kind === ViewKind.Graph) return graphLinkProperties(this.config.properties).length > 0;
			if (kind === ViewKind.Calendar || kind === ViewKind.Timeline)
				return calendarProperties(this.config.properties).length > 0;
			return true;
		});
	}

	/** The host's layouts (`views.custom`), in order. */
	get customViews(): CustomViewEntry<TRecord>[] {
		return this.customMemo(this.config.views?.custom);
	}
	private customMemo = memo(customViews<TRecord>);

	/** The custom layout of a view; undefined when it is not a custom view or there is none. */
	customViewOf(view: ViewState = this.view): CustomViewEntry<TRecord> | undefined {
		return view.kind === ViewKind.Custom ? customViewOf(view, this.customViews) : undefined;
	}

	/** Properties the view can be grouped by; empty when grouping is off or unsupported. */
	get groupable(): PropertySpec<TRecord>[] {
		if (!this.canGroup) return [];
		return this.config.properties.filter((p) => canGroupBy(p, this.features.grouping.allowedKinds));
	}

	/** Switch a view's layout; `customId` picks one of `views.custom` for `ViewKind.Custom`. */
	setViewKind = (kind: ViewKind, viewId: string = this.view.id, customId?: string): void => {
		const view = this.state.views.find((v) => v.id === viewId);
		if (!view || !this.viewKinds.includes(kind)) return;
		const custom = kind === ViewKind.Custom ? customViewOf({ customId }, this.customViews)?.id : undefined;
		if (view.kind === kind && view.customId === custom) return;
		const patch: Partial<ViewState> = { kind, customId: custom };
		// A board is its groups: start from the first groupable property rather than an empty screen.
		if (kind === ViewKind.Board && !view.groupBy) {
			patch.groupBy = { key: this.groupable[0]!.key, collapsed: [], hidden: [], order: [] };
		}
		this.updateView(patch, viewId);
	};

	/** Key of the property that titles a record: the primary one, else the first column. */
	get primaryKey(): string | undefined {
		const columns = this.layout.columns;
		return (columns.find((c) => c.property.primary) ?? columns[0])?.key;
	}

	setActiveView = (id: string): void => {
		if (id === this.state.activeViewId || !this.state.views.some((v) => v.id === id)) return;
		this.commitViews(this.state.views, id);
		this.track(AnalyticsEventKind.ViewSwitch);
	};

	createView = (init: Partial<ViewInit> = {}): ViewState => {
		const view = normalizeView(
			{ name: this.t('newView'), ...init, id: init.id ?? uid('view') },
			this.config.properties,
			this.normalizeOptions()
		);
		this.commitViews([...this.state.views, view], view.id);
		this.track(AnalyticsEventKind.ViewCreate);
		return view;
	};

	duplicateView = (id: string): ViewState | undefined => {
		const source = this.state.views.find((v) => v.id === id);
		if (!source) return undefined;
		const copy: ViewState = { ...source, id: uid('view'), name: `${source.name} 2` };
		const at = this.state.views.indexOf(source) + 1;
		const views = [...this.state.views.slice(0, at), copy, ...this.state.views.slice(at)];
		this.commitViews(views, copy.id);
		return copy;
	};

	removeView = (id: string): void => {
		if (this.state.views.length <= 1) return;
		const views = this.state.views.filter((v) => v.id !== id);
		const active = this.state.activeViewId === id ? views[0]!.id : this.state.activeViewId;
		this.commitViews(views, active);
		this.track(AnalyticsEventKind.ViewRemove);
	};

	moveView = (id: string, toIndex: number): void => {
		const from = this.state.views.findIndex((v) => v.id === id);
		if (from !== -1) this.commitViews(arrayMove(this.state.views, from, toIndex));
	};

	// ── Properties ──────────────────────────────────────────────────────

	/** A property the user just added, to show once `properties` has it. */
	private pendingColumn: { key: string; afterKey?: string; viewId: string } | null = null;

	get canCreateProperty(): boolean {
		return this.features.propertyEditing.enabled && !!this.config.lifecycle?.onPropertyCreate;
	}

	canChangePropertyKind(key: string): boolean {
		const property = this.propMap.get(key);
		return (
			!!property &&
			property.kind !== PropertyKind.Custom &&
			this.features.propertyEditing.enabled &&
			!!this.config.lifecycle?.onPropertyChangeKind
		);
	}

	/** The primary property stays: every record needs a title. */
	canDeleteProperty(key: string): boolean {
		const property = this.propMap.get(key);
		return (
			!!property &&
			!property.primary &&
			this.features.propertyEditing.enabled &&
			!!this.config.lifecycle?.onPropertyDelete
		);
	}

	/** Ask the host for a new property, and show it after `afterKey` in this view. */
	createProperty = async (request: PropertyCreateRequest): Promise<void> => {
		const hook = this.config.lifecycle?.onPropertyCreate;
		if (!hook || !this.canCreateProperty) return;
		const viewId = this.view.id;
		try {
			const key = await hook(request, this.ctx);
			if (!key) return;
			this.pendingColumn = { key, afterKey: request.afterKey, viewId };
			// The host may already have passed the new properties in.
			if (this.propMap.has(key)) this.syncViewProperties();
		} catch (error) {
			this.reportError(error);
		}
	};

	changePropertyKind = async (key: string, kind: PropertyKind): Promise<void> => {
		if (!this.canChangePropertyKind(key) || this.propMap.get(key)!.kind === kind) return;
		try {
			await this.config.lifecycle!.onPropertyChangeKind!(key, kind, this.ctx);
		} catch (error) {
			this.reportError(error);
		}
	};

	deleteProperty = async (key: string): Promise<void> => {
		if (!this.canDeleteProperty(key)) return;
		try {
			await this.config.lifecycle!.onPropertyDelete!(key, this.ctx);
		} catch (error) {
			this.reportError(error);
		}
	};

	/**
	 * Bring every view's columns in line with `properties`: new ones join the
	 * end (hidden in a view that lists its own), removed ones leave. A property
	 * the user just added shows in the view it came from, after its anchor.
	 */
	private syncViewProperties(): void {
		const pending = this.pendingColumn && this.propMap.has(this.pendingColumn.key) ? this.pendingColumn : null;
		if (pending) this.pendingColumn = null;
		let changed = false;
		const views = this.state.views.map((view) => {
			let properties = normalizeProperties(view.properties, this.config.properties, this.metrics.columnWidth);
			if (pending?.viewId === view.id) {
				const entry = properties.find((p) => p.key === pending.key);
				if (entry) {
					properties = properties.filter((p) => p.key !== pending.key);
					const after = pending.afterKey ? properties.findIndex((p) => p.key === pending.afterKey) : -1;
					properties.splice(after === -1 ? properties.length : after + 1, 0, { ...entry, visible: true });
				}
			}
			if (JSON.stringify(properties) === JSON.stringify(view.properties)) return view;
			changed = true;
			return { ...view, properties };
		});
		if (changed) this.commitViews(views);
	}

	// ── Columns ─────────────────────────────────────────────────────────

	updateColumn = (key: string, patch: Partial<ViewProperty>): void => {
		const property = this.propMap.get(key);
		const next = { ...patch };
		if (next.width !== undefined) next.width = clampWidth(next.width, property, this.metrics.columnWidth);
		if (property?.primary) next.visible = true;
		this.updateView({ properties: this.view.properties.map((p) => (p.key === key ? { ...p, ...next, key } : p)) });
		if (patch.visible !== undefined) this.track(AnalyticsEventKind.ColumnToggle, { key });
	};

	/** `toIndex` counts visible columns. */
	moveColumn = (key: string, toIndex: number): void => {
		const props = this.view.properties;
		const from = props.findIndex((p) => p.key === key);
		const visible = this.layout.columns;
		const target = visible[Math.max(0, Math.min(visible.length - 1, toIndex))];
		const to = target ? props.findIndex((p) => p.key === target.key) : props.length - 1;
		if (from === -1 || to === -1 || from === to) return;
		this.updateView({ properties: arrayMove(props, from, to) });
		this.track(AnalyticsEventKind.ColumnReorder, { key });
	};

	setAggregate = (key: string, kind: AggregateKind): void => {
		this.updateColumn(key, { aggregate: kind === AggregateKind.None ? undefined : kind });
	};

	setFrozenCount = (count: number): void => {
		this.updateView({ frozenCount: Math.max(0, Math.min(this.features.frozen.max, count)) });
	};

	// ── Query ───────────────────────────────────────────────────────────

	setFilter = (filter: FilterGroup): void => {
		this.updateView({ filter });
		this.track(AnalyticsEventKind.FilterChange);
	};

	/** The grid view shows its filter row. */
	get filterRowVisible(): boolean {
		const { filterRow } = this.features;
		const view = this.view;
		return filterRow.enabled && view.kind === ViewKind.Grid && (view.filterRow ?? filterRow.visible);
	}

	showFilterRow = (visible = !this.filterRowVisible): void => {
		this.updateView({ filterRow: visible });
	};

	/** Condition the filter-row input of a column writes, or null when the column has none. */
	filterRowCondition(key: string): FilterCondition | null {
		const property = this.getProperty(key);
		if (!property || !isOffered(property)) return null;
		return filterRowCondition(property, this.features.filterRow.conditions);
	}

	/** Text a column's filter-row input shows: the value of its rule in the view's filter. */
	filterRowValue(key: string): string {
		const condition = this.filterRowCondition(key);
		const rule = condition ? filterRowRule(this.view.filter, key, condition) : undefined;
		return rule?.value === undefined || rule.value === null ? '' : String(rule.value);
	}

	setFilterRowValue = (key: string, value: string): void => {
		const condition = this.filterRowCondition(key);
		if (!condition) return;
		const filter = setFilterRowValue(this.view.filter, key, condition, value, () => uid('rule'));
		if (filter !== this.view.filter) this.setFilter(filter);
	};

	setSorts = (sorts: SortRule[]): void => {
		this.updateView({ sorts });
		this.track(AnalyticsEventKind.SortChange);
	};

	/** True when a click on this column's header sorts it (`features.sorting.headerClick`). */
	sortsOnHeaderClick = (key: string): boolean => {
		const { sorting } = this.features;
		const property = this.propMap.get(key);
		return sorting.enabled && sorting.headerClick === HeaderClick.Sort && !!property && property.sort !== false;
	};

	/** A header click: the next step of `features.sorting.cycle`. `append` keeps the other sorts. */
	sortByHeader = (key: string, append = false): void => {
		if (!this.sortsOnHeaderClick(key)) return;
		const { sorting } = this.features;
		this.setSorts(
			nextHeaderSort(this.view.sorts, key, {
				cycle: sorting.cycle,
				append: append && sorting.multi,
				empty: EmptyPlacement.End,
				id: () => uid('sort'),
			})
		);
	};

	setGroupBy = (key: string | undefined): void => {
		const property = key ? this.propMap.get(key) : undefined;
		if (key && (!property || !this.canGroup || !canGroupBy(property, this.features.grouping.allowedKinds))) return;
		// The order mode is the view's; the date bucket belongs to the property it was chosen for.
		// The view's own choices carry over: order mode, empty groups, and lanes by another property.
		const { orderMode, hideEmpty, laneKey } = this.view.groupBy ?? {};
		const lane = laneKey && laneKey !== key ? { laneKey, collapsedLanes: [] } : {};
		this.updateView({
			groupBy: key ? { key, collapsed: [], hidden: [], order: [], orderMode, hideEmpty, ...lane } : undefined,
		});
		this.track(AnalyticsEventKind.GroupChange, { key });
	};

	toggleGroup = (groupId: string): void => {
		const groupBy = this.view.groupBy;
		if (!groupBy) return;
		const collapsed = groupBy.collapsed.includes(groupId)
			? groupBy.collapsed.filter((id) => id !== groupId)
			: [...groupBy.collapsed, groupId];
		this.updateView({ groupBy: { ...groupBy, collapsed } });
	};

	/** Date bucket and group order of the grouped view; ignored when it is not grouped. */
	setGroupOptions = (patch: Partial<Pick<GroupByState, 'dateBucket' | 'orderMode' | 'hideEmpty'>>): void => {
		const { groupBy } = this.view;
		if (!groupBy) return;
		const { grouping } = this.features;
		if (patch.dateBucket !== undefined && !grouping.dateBuckets.includes(patch.dateBucket)) return;
		if (patch.orderMode !== undefined && !grouping.orders.includes(patch.orderMode)) return;
		// Other buckets are other groups: what was collapsed, hidden or moved no longer exists.
		const regroup = patch.dateBucket !== undefined && patch.dateBucket !== groupBy.dateBucket;
		this.updateView({
			groupBy: { ...groupBy, ...patch, ...(regroup ? { collapsed: [], hidden: [], order: [] } : {}) },
		});
	};

	setSearch = (search: string): void => {
		if (search === this.state.search) return;
		this.state = { ...this.state, search, scrollRev: this.state.scrollRev + 1 };
		this.reload();
	};

	/** The view's filter with `FilterRefKind.Context` refs replaced by `GridConfig.filterContext` values. */
	private resolvedFilterMemo = memo(resolveContextRefs);

	private get resolvedFilter(): FilterGroup {
		return this.resolvedFilterMemo(this.view.filter, this.config.filterContext);
	}

	private baseQuery(): GridQuery {
		const view = this.view;
		const grouped = this.canGroup && !this.isFlat(view) && view.groupBy && this.propMap.has(view.groupBy.key);
		const filter = this.features.filtering.enabled ? this.resolvedFilter : { ...view.filter, rules: [] };
		return {
			filter: this.calendarFilter(filter),
			sorts: this.features.sorting.enabled ? view.sorts : [],
			search: this.features.search.enabled ? this.state.search : '',
			groupBy: grouped ? view.groupBy!.key : undefined,
			dateBucket: grouped ? view.groupBy!.dateBucket : undefined,
			manualOrder: this.adapter.ownsOrder ? undefined : view.manualOrder,
			offset: 0,
			limit: this.adapter.pageSize,
		};
	}

	/** A calendar asks only for the records its days show: those starting before its end and ending in it or later. */
	private calendarFilter(filter: FilterGroup): FilterGroup {
		const date = this.calendarDateProperty;
		if (this.view.kind !== ViewKind.Calendar || !date) return filter;
		const { from, to } = this.calendarWindow;
		const end = this.calendarEndProperty;
		const rule = (key: string, condition: FilterCondition, day: Date) => ({
			id: `fg-calendar-${key}-${condition}`,
			key,
			condition,
			value: dayValue(day),
		});
		const startsBefore = rule(date.key, FilterCondition.Less, to);
		const reaches = rule(date.key, FilterCondition.GreaterOrEqual, from);
		return {
			id: 'fg-calendar',
			operator: FilterOperator.And,
			rules: [
				...(filter.rules.length ? [filter] : []),
				startsBefore,
				end
					? {
							id: 'fg-calendar-reach',
							operator: FilterOperator.Or,
							rules: [reaches, rule(end.key, FilterCondition.GreaterOrEqual, from)],
						}
					: reaches,
			],
		};
	}

	// ── Calendar ────────────────────────────────────────────────────────

	/** The view's calendar options, defaults filled in. */
	get calendar(): CalendarState {
		return this.view.calendar ?? normalizeCalendar(undefined, this.config.properties);
	}

	get calendarDateProperty(): PropertySpec<TRecord> | undefined {
		const key = this.calendar.dateKey;
		return key ? this.propMap.get(key) : undefined;
	}

	get calendarEndProperty(): PropertySpec<TRecord> | undefined {
		const key = this.calendar.endKey;
		return key ? this.propMap.get(key) : undefined;
	}

	/** 0 = Sunday … 6 = Saturday: the view's choice, else the date property's, else Monday. */
	get calendarWeekStart(): number {
		const date = this.calendarDateProperty as (PropertySpec & { weekStart?: number }) | undefined;
		return this.calendar.weekStart ?? date?.weekStart ?? 1;
	}

	/** Locale the calendar writes dates in: the date property's, like its cells. */
	get calendarLocale(): string | undefined {
		return (this.calendarDateProperty as { locale?: string } | undefined)?.locale;
	}

	/** Ranges the header offers (`views.calendar.ranges`). */
	get calendarRanges(): CalendarRange[] {
		return this.config.views?.calendar?.ranges ?? Object.values(CalendarRange);
	}

	get agendaDays(): number {
		return Math.max(1, this.config.views?.calendar?.agendaDays ?? 30);
	}

	private windowMemo = memo(
		(range: CalendarRange, anchor: number, weekStart: number, agendaDays: number): CalendarWindow =>
			calendarWindow(range, new Date(anchor), weekStart, agendaDays)
	);

	/** The days the calendar shows. */
	get calendarWindow(): CalendarWindow {
		return this.windowMemo(this.calendar.range, this.state.calendarAnchor, this.calendarWeekStart, this.agendaDays);
	}

	private spansMemo = memo(
		(
			records: TRecord[],
			date: PropertySpec<TRecord> | undefined,
			end: PropertySpec<TRecord> | undefined
		): Array<{ item: TRecord; span: DaySpan }> =>
			date
				? records.flatMap((record) => {
						const span = spanOf(getValue(record, date), end ? getValue(record, end) : undefined);
						return span ? [{ item: record, span }] : [];
					})
				: []
	);

	/** Loaded records with the days they cover, for the calendar. */
	get calendarSpans(): Array<{ item: TRecord; span: DaySpan }> {
		return this.spansMemo(this.records, this.calendarDateProperty, this.calendarEndProperty);
	}

	/** Records covering a day, in load order. */
	recordsOnDay = (day: Date): TRecord[] =>
		this.calendarSpans
			.filter(({ span }) => daysBetween(span.start, day) >= 0 && daysBetween(day, span.end) >= 0)
			.map(({ item }) => item);

	/** Show the range around another day. */
	setCalendarAnchor = (day: Date): void => {
		if (day.getTime() === this.state.calendarAnchor) return;
		this.state = { ...this.state, calendarAnchor: day.getTime() };
		if (this.view.kind === ViewKind.Calendar) this.reload();
		else this.set({});
	};

	/** Show the previous (-1) or next (+1) range. */
	stepCalendar = (step: number): void =>
		this.setCalendarAnchor(
			stepAnchor(this.calendar.range, new Date(this.state.calendarAnchor), step, this.agendaDays)
		);

	setCalendar = (patch: Partial<CalendarState>): void => {
		this.updateView({ calendar: normalizeCalendar({ ...this.calendar, ...patch }, this.config.properties) });
	};

	/** The record's start, and its end if the view has one, may change. */
	canMoveOnCalendar(record: TRecord): boolean {
		const date = this.calendarDateProperty;
		const end = this.calendarEndProperty;
		return !!date && this.canEdit(record, date.key) && (!end || this.canEdit(record, end.key));
	}

	/** Move a record by whole days, its end with it, so it keeps its length. */
	moveOnCalendar = (recordId: string, days: number): void => {
		const record = this.getRecord(recordId);
		if (!record || !this.canMoveOnCalendar(record)) return;
		this.shiftDates(recordId, this.calendarDateProperty, this.calendarEndProperty, days, days);
	};

	/**
	 * Shift a record's start and end values by whole days, each in its own
	 * format and keeping its time. An empty end starts from the start's
	 * value; when only the start moves, an empty end stays empty.
	 */
	private shiftDates(
		recordId: string,
		start: PropertySpec<TRecord> | undefined,
		end: PropertySpec<TRecord> | undefined,
		startDays: number,
		endDays: number
	): void {
		const record = this.getRecord(recordId);
		if (!record || !start || (!startDays && !endDays)) return;
		const from = getValue(record, start);
		const changes: Record<string, unknown> = {};
		if (startDays) changes[start.key] = shiftDateValue(from, startDays);
		if (end && endDays) {
			const value = getValue(record, end);
			changes[end.key] = shiftDateValue(isEmptyValue(value, end) ? from : value, endDays);
		}
		this.updateRecords([{ id: recordId, changes: changes as Partial<TRecord> }]);
	}

	// ── Timeline ────────────────────────────────────────────────────────

	/** The view's timeline options, defaults filled in. */
	get timeline(): TimelineState {
		return this.view.timeline ?? normalizeTimeline(undefined, this.config.properties);
	}

	get timelineStartProperty(): PropertySpec<TRecord> | undefined {
		const key = this.timeline.startKey;
		return key ? this.propMap.get(key) : undefined;
	}

	get timelineEndProperty(): PropertySpec<TRecord> | undefined {
		const key = this.timeline.endKey;
		return key ? this.propMap.get(key) : undefined;
	}

	/** The property the rows are split by, when lanes are on and its kind may group. */
	get timelineLaneProperty(): PropertySpec<TRecord> | undefined {
		const key = this.timeline.laneKey;
		const { grouping } = this.features;
		if (!key || !grouping.enabled || !grouping.lanes) return undefined;
		const property = this.propMap.get(key);
		return property && canLane(property, grouping.allowedKinds) ? property : undefined;
	}

	setTimeline = (patch: Partial<TimelineState>): void => {
		this.updateView({ timeline: normalizeTimeline({ ...this.timeline, ...patch }, this.config.properties) });
	};

	/** Property whose first option colours a record's bar, if any. */
	get timelineColorProperty(): PropertySpec<TRecord> | undefined {
		const key = this.timeline.colorKey;
		return key ? this.propMap.get(key) : undefined;
	}

	/** Property naming the records a record waits for, if any. */
	get timelineDependencyProperty(): PropertySpec<TRecord> | undefined {
		const key = this.timeline.dependencyKey;
		return key ? this.propMap.get(key) : undefined;
	}

	/** Option id → colour, of the colour property. */
	private timelineColorsMemo = memo((property: PropertySpec<TRecord> | undefined) => {
		const out = new Map<string, string | undefined>();
		if (property) for (const option of resolveOptions(property, this.ctx)) out.set(option.id, option.color);
		return out;
	});

	/** The colour of a record's bar: its colour option's, else none. */
	timelineColor(record: TRecord): string | undefined {
		const property = this.timelineColorProperty;
		if (!property) return undefined;
		const id = toIdList(getValue(record, property))[0];
		return id === undefined ? undefined : this.timelineColorsMemo(property).get(id);
	}

	/** Ids of the records a record waits for. */
	timelineDependencies(record: TRecord): string[] {
		const property = this.timelineDependencyProperty;
		return property ? toIdList(getValue(record, property)) : [];
	}

	/** Scales the header offers (`views.timeline.scales`). */
	get timelineScales(): TimelineScale[] {
		return this.config.views?.timeline?.scales ?? Object.values(TimelineScale);
	}

	private timelineMemo = memo(
		(
			records: TRecord[],
			start: PropertySpec<TRecord> | undefined,
			end: PropertySpec<TRecord> | undefined,
			lane: PropertySpec<TRecord> | undefined,
			scale: TimelineScale,
			weekStart: number
		): TimelineModel<TRecord> => {
			const spanOfRecord = (record: TRecord) =>
				start ? spanOf(getValue(record, start), end ? getValue(record, end) : undefined) : null;
			const rows: TimelineRow<TRecord>[] = [];
			const spans = new Map<string, DaySpan>();
			const add = (record: TRecord) => {
				const span = spanOfRecord(record);
				if (span) spans.set(this.adapter.getId(record), span);
				rows.push({ kind: LineKind.Record, record, span });
			};
			if (lane) {
				const { lanes, laneOf } = laneGroups(records, lane, this.adapter.getId, undefined, {
					ctx: this.ctx,
					showEmpty: false,
				});
				for (const group of lanes) {
					rows.push({ kind: LineKind.GroupHeader, group });
					for (const record of records) if (laneOf.get(this.adapter.getId(record)) === group.id) add(record);
				}
			} else for (const record of records) add(record);
			const axis = timelineAxis([...spans.values()], scale, { weekStart });
			return { rows, spans, axis };
		}
	);

	/** Rows, record spans and the time axis of the timeline, over the loaded records. */
	get timelineModel(): TimelineModel<TRecord> {
		const start = this.timelineStartProperty;
		const weekStart = (start as { weekStart?: number } | undefined)?.weekStart ?? 1;
		return this.timelineMemo(
			this.records,
			start,
			this.timelineEndProperty,
			this.timelineLaneProperty,
			this.timeline.scale,
			weekStart
		);
	}

	/** The record's start may change; for its end to move too, the end must as well. */
	canMoveOnTimeline(record: TRecord, edge: TimelineEdge): boolean {
		const start = this.timelineStartProperty;
		const end = this.timelineEndProperty;
		if (!start) return false;
		const startOk = this.canEdit(record, start.key);
		const endOk = !!end && this.canEdit(record, end.key);
		switch (edge) {
			case TimelineEdge.Start:
				return startOk && !!end;
			case TimelineEdge.End:
				return endOk;
			default:
				return startOk && (!end || endOk);
		}
	}

	/** Move a bar by days, or one of its ends; an end never passes the other. */
	moveOnTimeline = (recordId: string, edge: TimelineEdge, days: number): void => {
		const record = this.getRecord(recordId);
		const span = this.timelineModel.spans.get(recordId);
		if (!record || !span || !days || !this.canMoveOnTimeline(record, edge)) return;
		const next = draggedSpan(span, edge, days);
		const start = this.timelineStartProperty;
		const end = this.timelineEndProperty;
		this.shiftDates(
			recordId,
			start,
			end,
			daysBetween(span.start, next.start),
			end ? daysBetween(span.end, next.end) : 0
		);
	};

	/** A new record on a day. */
	createOnDay = (day: Date): Promise<TRecord | undefined> => {
		const date = this.calendarDateProperty;
		return this.createRecord(date ? ({ [date.key]: dayValue(day) } as Partial<TRecord>) : {});
	};

	/** A click on a record in a layout without cells: open it when something opens records, else select it. */
	activateRecord = (recordId: string): void => {
		if (this.canOpen) this.openRecord(recordId);
		else if (this.features.rowSelection.enabled) this.setSelection([recordId]);
	};

	/** The record's title, as text. */
	recordTitle = (record: TRecord): string => {
		const primary = this.primaryKey ? this.propMap.get(this.primaryKey) : undefined;
		return primary ? formatValue(getValue(record, primary), primary, record, this.ctx) : '';
	};

	private arrange(groups: GroupInfo[]): GroupInfo[] {
		return arrangeGroups(groups, this.view.groupBy, this.features.grouping.showEmpty);
	}

	private rearrangeGroups(): void {
		if (!this.rawGroups) {
			this.set({});
			return;
		}
		const groups = this.arrange(this.rawGroups);
		this.set({ groups });
		// A group expanded for the first time on a remote source has no bucket yet.
		if (!this.adapter.sync) {
			const collapsed = new Set(this.view.groupBy?.collapsed ?? []);
			for (const g of groups) if (!collapsed.has(g.id) && !this.state.buckets[g.id]) this.loadMore(g.id);
		}
	}

	refresh = (): void => this.reload();

	reload(): void {
		this.abort?.abort();
		const controller = new AbortController();
		this.abort = controller;
		const query = this.baseQuery();
		const { adapter } = this;

		if (adapter.sync) {
			try {
				const status = adapter.status?.() ?? {};
				const hasMore = !!status.hasMore && !!adapter.more;
				const buckets: Record<string, Bucket<TRecord>> = {};
				let groups: GroupInfo[] | null = null;
				if (query.groupBy) {
					this.rawGroups = adapter.groups!(query, controller.signal) as GroupInfo[];
					groups = this.arrange(this.rawGroups);
					for (const g of this.rawGroups) {
						const res = adapter.query({ ...query, groupId: g.id }, controller.signal) as {
							records: TRecord[];
							total?: number;
						};
						buckets[g.id] = { records: res.records, total: res.total, hasMore, loading: false };
					}
				} else {
					this.rawGroups = null;
					const res = adapter.query(query, controller.signal) as { records: TRecord[]; total?: number };
					buckets[UNGROUPED] = { records: res.records, total: res.total, hasMore, loading: false };
				}
				// A store that is fetching keeps what it has on screen; "Loading" only while there is nothing to draw.
				const empty = Object.values(buckets).every((b) => !b.records.length);
				const kept = keepUnchanged(this.state.buckets, buckets, this.state.groups, groups);
				this.set({
					...kept,
					loading: !!status.loading && empty,
					error: status.error ?? null,
					...this.pruned(buckets),
				});
			} catch (error) {
				this.set({ loading: false, error });
				this.reportError(error);
			}
			return;
		}

		this.set({ loading: true, error: null });
		const run = async () => {
			const buckets: Record<string, Bucket<TRecord>> = {};
			let groups: GroupInfo[] | null = null;
			if (query.groupBy) {
				this.rawGroups = await adapter.groups!(query, controller.signal);
				groups = this.arrange(this.rawGroups);
				const collapsed = new Set(this.view.groupBy?.collapsed ?? []);
				await Promise.all(
					groups
						.filter((g) => !collapsed.has(g.id))
						.map(async (g) => {
							const res = await adapter.query({ ...query, groupId: g.id }, controller.signal);
							buckets[g.id] = {
								records: res.records,
								total: res.total ?? g.count,
								hasMore: res.hasMore ?? res.records.length < (res.total ?? g.count),
								loading: false,
							};
						})
				);
			} else {
				this.rawGroups = null;
				const res = await adapter.query(query, controller.signal);
				buckets[UNGROUPED] = {
					records: res.records,
					total: res.total,
					hasMore: res.hasMore ?? (res.total !== undefined ? res.records.length < res.total : false),
					loading: false,
				};
			}
			if (controller.signal.aborted) return;
			this.set({ buckets, groups, loading: false });
			void this.loadAggregates();
		};
		run().catch((error) => {
			if (controller.signal.aborted) return;
			this.set({ loading: false, error });
			this.reportError(error);
		});
	}

	/** Drop selection / focus that points at records no longer loaded. */
	private pruned(buckets: Record<string, Bucket<TRecord>>): Partial<GridState<TRecord>> {
		const s = this.state;
		if (!s.selection.length && !s.activeCell) return {};
		const ids = new Set<string>();
		for (const b of Object.values(buckets)) for (const r of b.records) ids.add(this.adapter.getId(r));
		const selection = s.selection.filter((id) => ids.has(id));
		const patch: Partial<GridState<TRecord>> = {};
		if (selection.length !== s.selection.length) patch.selection = selection;
		if (s.activeCell && !ids.has(s.activeCell.recordId)) {
			patch.activeCell = null;
			patch.range = null;
			patch.editing = null;
		}
		return patch;
	}

	loadMore = (groupId: string = UNGROUPED): void => {
		const { adapter } = this;
		if (adapter.sync) {
			const status = adapter.status?.();
			if (status?.hasMore && !status.loading) adapter.more?.();
			return;
		}
		const bucket = this.state.buckets[groupId];
		if (bucket && (!bucket.hasMore || bucket.loading)) return;
		const signal = this.abort?.signal ?? new AbortController().signal;
		const offset = bucket?.records.length ?? 0;
		const patchBucket = (b: Bucket<TRecord>) => this.set({ buckets: { ...this.state.buckets, [groupId]: b } });
		patchBucket({ ...(bucket ?? EMPTY_BUCKET), loading: true });
		const query = { ...this.baseQuery(), offset, groupId: groupId === UNGROUPED ? undefined : groupId };
		Promise.resolve(adapter.query(query, signal))
			.then((res) => {
				if (signal.aborted) return;
				const prev = this.state.buckets[groupId]?.records ?? [];
				const records = [...prev, ...res.records];
				const total = res.total ?? bucket?.total;
				patchBucket({
					records,
					total,
					hasMore: res.hasMore ?? (total !== undefined ? records.length < total : res.records.length > 0),
					loading: false,
				});
			})
			.catch((error) => {
				if (signal.aborted) return;
				patchBucket({ ...(this.state.buckets[groupId] ?? EMPTY_BUCKET), loading: false });
				this.reportError(error);
			});
	};

	private async loadAggregates(): Promise<void> {
		const { adapter } = this;
		if (adapter.sync || !adapter.aggregate || !this.features.aggregates) return;
		const groupIds = this.features.grouping.footers && this.state.groups ? this.state.groups.map((g) => g.id) : [];
		const requests: AggregateRequest[] = [];
		for (const p of this.view.properties) {
			if (!p.visible || !p.aggregate) continue;
			requests.push({ key: p.key, kind: p.aggregate });
			for (const groupId of groupIds) requests.push({ key: p.key, kind: p.aggregate, groupId });
		}
		if (!requests.length) return this.set({ aggregates: {} });
		const signal = this.abort?.signal ?? new AbortController().signal;
		try {
			const results = await adapter.aggregate(this.baseQuery(), requests, signal);
			if (signal.aborted) return;
			const aggregates: Record<string, number | string | null> = {};
			for (const r of results) aggregates[`${r.groupId ?? ''}|${r.key}`] = r.value;
			this.set({ aggregates });
		} catch (error) {
			if (!signal.aborted) this.reportError(error);
		}
	}

	/** Raw aggregate value for a footer cell; null when it cannot be computed. */
	aggregateValue(key: string, kind: AggregateKind, groupId?: string): number | string | null {
		const property = this.propMap.get(key);
		if (!property || kind === AggregateKind.None) return null;
		if (!this.adapter.sync) return this.state.aggregates[`${groupId ?? ''}|${key}`] ?? null;
		let records: TRecord[];
		if (groupId !== undefined) records = this.state.buckets[groupId]?.records ?? [];
		else if (this.state.groups) {
			// Whole-view footer of a grouped view: each record once, hidden groups included.
			records = this.adapter.all!({ ...this.baseQuery(), groupBy: undefined });
		} else records = this.state.buckets[UNGROUPED]?.records ?? [];
		return aggregate(records, property, kind);
	}

	private onSourceEvent(event: SourceEvent<TRecord>): void {
		if (event.kind === SourceEventKind.Invalidate) {
			this.reload();
			return;
		}
		const getId = this.adapter.getId;
		const buckets: Record<string, Bucket<TRecord>> = {};
		if (event.kind === SourceEventKind.Remove) {
			const drop = new Set(event.ids);
			for (const [id, b] of Object.entries(this.state.buckets)) {
				buckets[id] = { ...b, records: b.records.filter((r) => !drop.has(getId(r))) };
			}
		} else {
			const byId = new Map(event.records.map((r) => [getId(r), r]));
			for (const [id, b] of Object.entries(this.state.buckets)) {
				buckets[id] = { ...b, records: b.records.map((r) => byId.get(getId(r)) ?? r) };
			}
		}
		this.set({ buckets });
	}

	// ── Records ─────────────────────────────────────────────────────────

	getValue = (record: TRecord, key: string): any => {
		const property = this.propMap.get(key);
		return property ? getValue(record, property) : undefined;
	};

	private replaceRecords(next: Map<string, TRecord>): Record<string, Bucket<TRecord>> {
		const getId = this.adapter.getId;
		const buckets: Record<string, Bucket<TRecord>> = {};
		for (const [id, b] of Object.entries(this.state.buckets)) {
			buckets[id] = b.records.some((r) => next.has(getId(r)))
				? { ...b, records: b.records.map((r) => next.get(getId(r)) ?? r) }
				: b;
		}
		return buckets;
	}

	setValue = (recordId: string, key: string, value: any): void => {
		this.updateRecords([{ id: recordId, changes: { [key]: value } }]);
	};

	updateRecords = (changes: Array<{ id: string; changes: Record<string, any> }>): void => {
		const update = this.adapter.update;
		if (!update) return;
		const patches: RecordPatch<TRecord>[] = [];
		const previous = new Map<string, TRecord>();
		for (const change of changes) {
			const record = this.getRecord(change.id);
			if (!record) continue;
			let next: TRecord = record;
			const applied: Record<string, any> = {};
			for (const [key, value] of Object.entries(change.changes)) {
				const property = this.propMap.get(key);
				if (!property || !this.canEdit(record, key)) continue;
				if (Object.is(getValue(record, property), value)) continue;
				next = setValue(next, property, value);
				applied[key] = value;
			}
			if (next === record) continue;
			previous.set(change.id, record);
			patches.push({ id: change.id, changes: applied, next });
		}
		if (!patches.length) return;

		const rollback = (error: unknown) => {
			this.set({ buckets: this.replaceRecords(previous) });
			this.reportError(error);
		};
		try {
			const result = update(patches);
			for (const patch of patches) this.config.lifecycle?.onCellChange?.(patch, this.ctx);
			this.track(AnalyticsEventKind.CellEdit, { count: patches.length });
			if (this.adapter.sync) {
				this.reload();
				// A store source may answer later; its adapter drops the pending edit by itself.
				void Promise.resolve(result).catch((error) => this.reportError(error));
				return;
			}
			this.set({ buckets: this.replaceRecords(new Map(patches.map((p) => [p.id, p.next]))) });
			void Promise.resolve(result).then(() => this.loadAggregates(), rollback);
		} catch (error) {
			rollback(error);
		}
	};

	createRecord = async (
		init: Partial<TRecord> = {},
		at: Partial<InsertPosition> = {}
	): Promise<TRecord | undefined> => {
		const create = this.adapter.create;
		if (!create || !this.canCreate) return undefined;
		const view = this.view;
		const position: InsertPosition = { placement: this.features.inlineCreate.placement, ...at };
		// Pre-fill so the new record satisfies the active filter and lands in its group.
		const seed: Record<string, any> = defaultsFromFilter(this.resolvedFilter, this.propMap);
		const groupProperty = view.groupBy ? this.propMap.get(view.groupBy.key) : undefined;
		if (groupProperty && position.groupId !== undefined) {
			seed[groupProperty.key] = groupValue(position.groupId, groupProperty);
		}
		const laneProperty = this.laneProperty;
		if (laneProperty && position.laneId !== undefined)
			seed[laneProperty.key] = groupValue(position.laneId, laneProperty);
		try {
			const record = await create({ ...seed, ...init } as Partial<TRecord>, position);
			const id = this.adapter.getId(record);
			if (this.adapter.sync) {
				// Keep the row where the user put it when the view has a manual order.
				if (!this.adapter.ownsOrder && view.manualOrder && !view.sorts.length) {
					const before =
						position.placement === InsertPlacement.Before
							? (position.anchorId ?? null)
							: position.placement === InsertPlacement.After && position.anchorId
								? (view.manualOrder[view.manualOrder.indexOf(position.anchorId) + 1] ?? null)
								: null;
					this.updateView({ manualOrder: moveIds(view.manualOrder, [id], before) });
				} else this.reload();
			} else this.insertLocal(record, position);
			this.config.lifecycle?.onRecordCreate?.(record, this.ctx);
			this.track(AnalyticsEventKind.RecordCreate);
			const primary = this.layout.columns.find((c) => c.property.primary) ?? this.layout.columns[0];
			if (primary && this.lineOf({ recordId: id })) {
				const cell = { recordId: id, key: primary.key, lineId: this.lineOf({ recordId: id })!.id };
				this.setActiveCell(cell);
				this.startEdit(cell);
			}
			return record;
		} catch (error) {
			this.reportError(error);
			return undefined;
		}
	};

	private insertLocal(record: TRecord, at: InsertPosition): void {
		const groupId = this.state.groups ? (at.groupId ?? UNGROUPED) : UNGROUPED;
		const bucket = this.state.buckets[groupId] ?? EMPTY_BUCKET;
		const records = [...bucket.records];
		const anchor = at.anchorId ? records.findIndex((r) => this.adapter.getId(r) === at.anchorId) : -1;
		if (at.placement === InsertPlacement.Start) records.unshift(record);
		else if (at.placement === InsertPlacement.Before && anchor !== -1) records.splice(anchor, 0, record);
		else if (at.placement === InsertPlacement.After && anchor !== -1) records.splice(anchor + 1, 0, record);
		else records.push(record);
		const total = bucket.total === undefined ? undefined : bucket.total + 1;
		const groups =
			this.state.groups?.map((g) => (g.id === groupId ? { ...g, count: g.count + 1 } : g)) ?? this.state.groups;
		this.set({ buckets: { ...this.state.buckets, [groupId]: { ...bucket, records, total } }, groups });
	}

	removeRecords = (ids: string[]): void => {
		const remove = this.adapter.remove;
		if (!remove || !this.canRemove || !ids.length) return;
		const run = async () => {
			const ok = await this.config.lifecycle?.onBeforeRecordsRemove?.(ids, this.ctx);
			if (ok === false) return;
			const drop = new Set(ids);
			const getId = this.adapter.getId;
			try {
				await remove(ids);
			} catch (error) {
				return this.reportError(error);
			}
			this.state = {
				...this.state,
				selection: this.state.selection.filter((id) => !drop.has(id)),
				editing: null,
				...(this.state.activeCell && drop.has(this.state.activeCell.recordId)
					? { activeCell: null, range: null }
					: {}),
			};
			if (this.adapter.sync) this.reload();
			else {
				const buckets: Record<string, Bucket<TRecord>> = {};
				for (const [id, b] of Object.entries(this.state.buckets)) {
					const records = b.records.filter((r) => !drop.has(getId(r)));
					const removed = b.records.length - records.length;
					buckets[id] = removed
						? { ...b, records, total: b.total === undefined ? undefined : b.total - removed }
						: b;
				}
				this.set({ buckets });
				void this.loadAggregates();
			}
			this.config.lifecycle?.onRecordsRemove?.(ids, this.ctx);
			this.track(AnalyticsEventKind.RecordRemove, { count: ids.length });
		};
		void run();
	};

	/** `afterId` wins over `beforeId`: place right after that record. */
	/**
	 * Move records in the manual order. With `groupId`, the records move into
	 * that group; `fromGroupId` is the group they were dragged from, so a
	 * record listed in several groups (tags) leaves only that one.
	 */
	reorderRecords = (
		ids: string[],
		beforeId: string | null,
		groupId?: string,
		afterId?: string,
		fromGroupId?: string,
		laneId?: string
	): void => {
		if (!this.canReorder || !ids.length) return;
		const run = async () => {
			const ok = await this.config.lifecycle?.onBeforeReorder?.(ids, this.ctx);
			if (ok === false) return;
			const view = this.view;
			// Start from what is on screen so an unordered view keeps its current order.
			const current = [
				...new Set([...(view.manualOrder ?? []), ...recordLines(this.lines).map((l) => l.recordId)]),
			];
			const displayed = recordLines(this.lines).map((l) => l.recordId);
			const ownsOrder = !!this.adapter.ownsOrder;
			const base = !ownsOrder && view.manualOrder?.length ? current : displayed;
			let before = beforeId;
			if (afterId !== undefined) {
				const rest = base.filter((id) => !ids.includes(id));
				before = rest[rest.indexOf(afterId) + 1] ?? null;
			}
			const manualOrder = moveIds(base, ids, before);

			// Dropping into another group changes the grouped property; into another lane, the lane property.
			const groupProperty = view.groupBy ? this.propMap.get(view.groupBy.key) : undefined;
			const changes = new Map<string, Record<string, unknown>>();
			const laneProperty = this.laneProperty;
			if (laneProperty && laneId !== undefined) {
				for (const id of ids) {
					if (this.laneOf(id) !== laneId)
						changes.set(id, { [laneProperty.key]: groupValue(laneId, laneProperty) });
				}
			}
			if (groupProperty && groupId !== undefined && groupId !== fromGroupId) {
				const moved = ids.flatMap((id) => {
					const record = this.getRecord(id);
					if (!record) return [];
					const value = getValue(record, groupProperty);
					// A record outside the source group (another selected one) only joins the target.
					const ids = groupIdsOf(value, groupProperty, { dateBucket: view.groupBy!.dateBucket });
					const inSource = fromGroupId !== undefined && ids.includes(fromGroupId);
					const next = moveToGroup(value, groupProperty, inSource ? fromGroupId : undefined, groupId);
					if (ids.includes(groupId) && !inSource) return [];
					return [{ id, next }];
				});
				for (const { id, next } of moved) changes.set(id, { ...changes.get(id), [groupProperty.key]: next });
			}
			if (changes.size) {
				this.updateRecords([...changes].map(([id, patch]) => ({ id, changes: patch as Partial<TRecord> })));
			}
			if (ownsOrder) {
				// The store keeps the order: hand the move over and draw what it answers.
				try {
					const result = this.adapter.reorder!(ids, before, groupId);
					this.reload();
					await result;
				} catch (error) {
					this.reportError(error);
				}
				return;
			}
			this.updateView({ manualOrder });
			if (!this.adapter.sync) {
				try {
					await this.adapter.reorder?.(ids, before, groupId);
				} catch (error) {
					this.reportError(error);
				}
			}
		};
		void run();
	};

	/** Opening a record does something: the host opens it, or follows the current record. */
	get canOpen(): boolean {
		const { config } = this;
		return (
			this.features.rowOpen.enabled &&
			(!!config.lifecycle?.onRecordOpen ||
				!!config.lifecycle?.onCurrentRecordChange ||
				config.currentRecordId !== undefined)
		);
	}

	/** A plain click on a row or card opens its record (`RowOpenTrigger.RowClick`). */
	get opensOnClick(): boolean {
		return this.canOpen && this.features.rowOpen.trigger === RowOpenTrigger.RowClick;
	}

	/**
	 * A right-click on a record: the cursor moves there (unless it is part of
	 * the selection), then the host's menu or `GridMenu.RowContext` opens.
	 * Returns whether a menu took the event (it is then default-prevented).
	 */
	openRecordMenu = (recordId: string, event: MouseEvent, cell?: CellAddress): boolean => {
		const { selection } = this.state;
		const inSelection = selection.includes(recordId);
		if (cell && !inSelection) this.setActiveCell(cell);
		const ids = inSelection ? selection : [recordId];
		const records = ids.flatMap((id) => this.getRecord(id) ?? []);
		if (this.config.lifecycle?.onRecordContextMenu?.(records, event, this.ctx) === true) {
			event.preventDefault();
			return true;
		}
		if (this.config.menus?.[GridMenu.RowContext] === false) return false;
		event.preventDefault();
		this.openMenu(GridMenu.RowContext, new DOMRect(event.clientX, event.clientY, 0, 0), { recordId });
		return true;
	};

	/** Opening makes the record current, then hands it to `onRecordOpen`. */
	openRecord = (id: string): void => {
		const record = this.getRecord(id);
		if (!record) return;
		this.setCurrentRecord(id);
		this.config.lifecycle?.onRecordOpen?.(record, this.ctx);
	};

	get currentRecordId(): string | null {
		const controlled = this.config.currentRecordId;
		return controlled !== undefined ? controlled : this.state.currentRecordId;
	}

	setCurrentRecord = (id: string | null): void => {
		if (id === this.currentRecordId) return;
		if (this.config.currentRecordId === undefined) this.set({ currentRecordId: id });
		this.config.lifecycle?.onCurrentRecordChange?.(id, this.ctx);
	};

	// ── Selection / focus / editing ─────────────────────────────────────

	setSelection = (ids: string[]): void => {
		if (!this.features.rowSelection.enabled) return;
		const next = this.features.rowSelection.mode === SelectionMode.Single ? ids.slice(-1) : ids;
		this.set({ selection: next });
		this.config.lifecycle?.onSelectionChange?.(next, this.ctx);
	};

	/** Checkbox / handle click. `range` (shift) selects from the last toggled row. */
	toggleSelection(recordId: string, range = false): void {
		const { selection } = this.state;
		if (range && this.lastSelected) {
			const rows = recordLines(this.lines).map((l) => l.recordId);
			const a = rows.indexOf(this.lastSelected);
			const b = rows.indexOf(recordId);
			if (a !== -1 && b !== -1) {
				const span = rows.slice(Math.min(a, b), Math.max(a, b) + 1);
				this.setSelection([...new Set([...selection, ...span])]);
				return;
			}
		}
		this.lastSelected = recordId;
		this.setSelection(
			selection.includes(recordId) ? selection.filter((id) => id !== recordId) : [...selection, recordId]
		);
	}

	setActiveCell = (cell: CellAddress | null): void => {
		const line = cell ? this.lineOf(cell) : undefined;
		const next = cell && line ? { recordId: line.recordId, key: cell.key, lineId: line.id } : null;
		this.set({ activeCell: next, range: null, editing: null });
		if (next) this.scrollHandler?.(next);
	};

	setRange = (range: CellRange | null): void => {
		if (range && !this.features.rangeSelection) return;
		this.set({ range, editing: null });
		this.config.lifecycle?.onRangeChange?.(range, this.ctx);
		if (range) this.scrollHandler?.(range.focus);
	};

	/** Move the cursor. Returns false when it could not move. */
	move(direction: NavDirection): boolean {
		const from = this.toNav(this.state.activeCell);
		const to = this.fromNav(moveCell(this.nav, from, direction));
		if (!to) return false;
		const moved = !from || to.lineId !== this.state.activeCell?.lineId || to.key !== this.state.activeCell?.key;
		this.setActiveCell(to);
		// Master/detail: the record beside the grid follows the keyboard from row to row.
		if (this.opensOnClick) this.setCurrentRecord(to.recordId);
		return moved;
	}

	extend(direction: NavDirection): void {
		const { activeCell, range } = this.state;
		if (!activeCell || !this.features.rangeSelection) return;
		const focus = this.fromNav(moveCell(this.nav, this.toNav(range?.focus ?? activeCell), direction));
		if (focus) this.setRange({ anchor: activeCell, focus });
	}

	startEdit = (cell: CellAddress | undefined = this.state.activeCell ?? undefined, initialText?: string): void => {
		if (!cell) return;
		const line = this.lineOf(cell);
		const property = this.propMap.get(cell.key);
		if (!line || !property || !this.canEdit(line.record, cell.key)) return;
		const full = { recordId: line.recordId, key: cell.key, lineId: line.id };
		if (this.config.lifecycle?.onBeforeCellEdit?.(full, line.record, this.ctx) === false) return;
		this.set({ activeCell: full, range: null, editing: { cell: full, initialText } });
	};

	commitEdit = (value: any): void => {
		const editing = this.state.editing;
		if (!editing) return;
		this.state = { ...this.state, editing: null };
		this.setValue(editing.cell.recordId, editing.cell.key, value);
		this.set({});
	};

	cancelEdit = (): void => {
		if (this.state.editing) this.set({ editing: null });
	};

	// ── Misc ────────────────────────────────────────────────────────────

	openMenu = (menu: GridMenu, anchor: Element | DOMRect | null, data: Record<string, unknown> = {}): void => {
		if (this.config.menus?.[menu] === false) return;
		this.deps.openMenu(menu, anchor, { ...data, grid: this.ctx });
	};

	closeMenus = (): void => this.deps.closeMenus();

	t = (key: string, vars?: Record<string, string | number>): string => {
		const template =
			(this.config.locale as Record<string, string> | undefined)?.[key] ??
			(defaultLocale as Record<string, string>)[key] ??
			key;
		return vars ? template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? '')) : template;
	};

	track(kind: AnalyticsEventKind, detail?: Record<string, unknown>): void {
		const event: AnalyticsEvent = { kind, gridId: this.config.id, viewId: this.state.activeViewId, detail };
		this.config.lifecycle?.onAnalytics?.(event);
	}

	reportError(error: unknown): void {
		if ((error as { name?: string } | null)?.name === 'AbortError') return;
		if (this.config.lifecycle?.onError) this.config.lifecycle.onError(error, this.ctx);
		else console.error('[fancy-grid]', error);
	}

	/** A live view over the store: property reads always return current values. */
	private makeCtx(): GridCtx<TRecord> {
		const store = this;
		const ctx = {
			get id() {
				return store.config.id;
			},
			get config() {
				return store.config;
			},
			get view() {
				return store.view;
			},
			get views() {
				return store.state.views;
			},
			get properties() {
				return store.config.properties;
			},
			get columns() {
				return store.layout.columns.map((c) => c.property);
			},
			get search() {
				return store.state.search;
			},
			get records() {
				return store.records;
			},
			get total() {
				return store.total;
			},
			get selection() {
				return store.state.selection;
			},
			get currentRecordId() {
				return store.currentRecordId;
			},
			get activeCell() {
				return store.state.activeCell;
			},
			get range() {
				return store.state.range;
			},
			get editingCell() {
				return store.state.editing?.cell ?? null;
			},
			get canCreate() {
				return store.canCreate;
			},
			get canRemove() {
				return store.canRemove;
			},
			get canReorder() {
				return store.canReorder;
			},
			get canGroup() {
				return store.canGroup;
			},
			get loading() {
				return store.state.loading;
			},
			get storage() {
				return store.storage;
			},
			get viewKinds() {
				return store.viewKinds;
			},
			setActiveView: store.setActiveView,
			updateView: store.updateView,
			setViewKind: store.setViewKind,
			createView: store.createView,
			duplicateView: store.duplicateView,
			removeView: store.removeView,
			moveView: store.moveView,
			getProperty: store.getProperty,
			updateColumn: store.updateColumn,
			moveColumn: store.moveColumn,
			setAggregate: store.setAggregate,
			setFrozenCount: store.setFrozenCount,
			setFilter: store.setFilter,
			setSorts: store.setSorts,
			setGroupBy: store.setGroupBy,
			setGroupOptions: store.setGroupOptions,
			toggleGroup: store.toggleGroup,
			setLane: store.setLane,
			toggleLane: store.toggleLane,
			setSearch: store.setSearch,
			refresh: store.refresh,
			getRecord: store.getRecord,
			getId: (record: TRecord) => store.adapter.getId(record),
			getValue: store.getValue,
			setValue: store.setValue,
			updateRecords: store.updateRecords,
			createRecord: store.createRecord,
			removeRecords: store.removeRecords,
			reorderRecords: store.reorderRecords,
			loadMore: store.loadMore,
			openRecord: store.openRecord,
			setSelection: store.setSelection,
			setCurrentRecord: store.setCurrentRecord,
			setActiveCell: store.setActiveCell,
			setRange: store.setRange,
			startEdit: store.startEdit,
			commitEdit: store.commitEdit,
			cancelEdit: store.cancelEdit,
			canEdit: store.canEdit,
			openMenu: store.openMenu,
			closeMenus: store.closeMenus,
			scrollToCell: (cell: CellAddress) => store.scrollHandler?.(cell),
			t: store.t,
		};
		return ctx as GridCtx<TRecord>;
	}
}

function cssEscape(value: string): string {
	return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value.replace(/["\\]/g, '\\$&');
}

const defaultStorage: StorageAdapter = new LocalStorageAdapter('fg:');

/** The store behind a ctx — for menus and custom renderers that need to subscribe. */
const stores = new WeakMap<object, GridStore<any>>();
export function registerStore(store: GridStore<any>): void {
	stores.set(store.ctx, store);
}
export function storeOf<TRecord = any>(ctx: GridCtx<TRecord>): GridStore<TRecord> {
	const store = stores.get(ctx);
	if (!store) throw new Error('[fancy-grid] ctx does not belong to a mounted grid');
	return store as GridStore<TRecord>;
}

export { UNGROUPED };
export type { LocaleStrings };
