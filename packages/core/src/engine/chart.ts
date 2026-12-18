/**
 * Chart data: records bucketed by a category property, optionally split into
 * series by a second one, each cell aggregated to a number.
 */

import { AggregateKind, ChartSort, DateBucket, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { ChartCategory, ChartData, ChartSeries } from '../types/viz';
import { aggregate } from './aggregate';
import { isOffered } from './columns';
import { EMPTY_GROUP, groupIdsOf } from './group';
import { getValue, resolveOptions, toTime } from './values';

/** The palette has eight slots; a ninth series folds into "Other". */
export const MAX_CHART_SERIES = 8;
export const MAX_CHART_CATEGORIES = 40;
export const OTHER_SERIES = '__other__';
export const VALUE_SERIES = '__value__';

/** Aggregates a chart can plot for a number property. */
export const CHART_AGGREGATES = [
	AggregateKind.Sum,
	AggregateKind.Average,
	AggregateKind.Median,
	AggregateKind.Min,
	AggregateKind.Max,
];

const CATEGORY_KINDS = [
	PropertyKind.Select,
	PropertyKind.MultiSelect,
	PropertyKind.Checkbox,
	PropertyKind.Date,
	PropertyKind.Number,
	PropertyKind.Reference,
];

/** Properties whose values can be a chart's categories or series. */
export function chartCategoryProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter(
		(p) =>
			isOffered(p) && (CATEGORY_KINDS.includes(p.kind) || (typeof p.group === 'object' && !!p.group.getGroupId))
	);
}

/** Properties a chart can aggregate. */
export function chartValueProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && p.kind === PropertyKind.Number);
}

/** Start (local time) of the span `time` falls into. */
export function bucketStart(time: number, bucket: DateBucket): number {
	const d = new Date(time);
	d.setHours(0, 0, 0, 0);
	switch (bucket) {
		case DateBucket.Week:
			// Weeks start on Monday.
			d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
			break;
		case DateBucket.Month:
			d.setDate(1);
			break;
		case DateBucket.Quarter:
			d.setMonth(d.getMonth() - (d.getMonth() % 3), 1);
			break;
		case DateBucket.Year:
			d.setMonth(0, 1);
			break;
	}
	return d.getTime();
}

export function bucketLabel(start: number, bucket: DateBucket, locale?: string): string {
	const d = new Date(start);
	switch (bucket) {
		case DateBucket.Year:
			return String(d.getFullYear());
		case DateBucket.Quarter:
			return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
		case DateBucket.Month:
			return d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
		default:
			return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
	}
}

function idsOf(value: any, property: PropertySpec, bucket: DateBucket): string[] {
	if (property.kind === PropertyKind.Date && !(typeof property.group === 'object' && property.group.getGroupId)) {
		const t = toTime(value);
		return [t === null ? EMPTY_GROUP : String(bucketStart(t, bucket))];
	}
	return groupIdsOf(value, property);
}

export interface ChartLabels {
	/** Records with no value. */
	empty: string;
	/** Series folded together past the eighth. */
	other: string;
	/** The value when no property is aggregated. */
	count: string;
	checked: string;
	unchecked: string;
	/** Names an aggregate, e.g. "Sum". */
	aggregate: (kind: AggregateKind) => string;
}

interface Dimension<TRecord> {
	ids: string[];
	label: (id: string) => string;
	byId: Map<string, TRecord[]>;
}

function dimension<TRecord>(
	records: TRecord[],
	property: PropertySpec<TRecord>,
	bucket: DateBucket,
	showEmpty: boolean,
	labels: ChartLabels,
	ctx: any
): Dimension<TRecord> {
	const byId = new Map<string, TRecord[]>();
	for (const record of records) {
		for (const id of idsOf(getValue(record, property), property, bucket)) {
			const list = byId.get(id);
			if (list) list.push(record);
			else byId.set(id, [record]);
		}
	}
	const present = [...byId.keys()].filter((id) => id !== EMPTY_GROUP);
	const names = new Map<string, string>();
	let ids: string[];

	switch (property.kind) {
		case PropertyKind.Select:
		case PropertyKind.MultiSelect: {
			const options = resolveOptions(property, ctx);
			for (const o of options) names.set(o.id, o.name);
			const known = options.map((o) => o.id);
			ids = [...known.filter((id) => byId.has(id)), ...present.filter((id) => !known.includes(id))];
			break;
		}
		case PropertyKind.Checkbox:
			names.set('true', labels.checked);
			names.set('false', labels.unchecked);
			ids = ['false', 'true'].filter((id) => byId.has(id));
			break;
		case PropertyKind.Date:
			ids = present.sort((a, b) => Number(a) - Number(b));
			for (const id of ids) if (Number.isFinite(Number(id))) names.set(id, bucketLabel(Number(id), bucket));
			break;
		case PropertyKind.Number:
			ids = present.sort((a, b) => Number(a) - Number(b));
			break;
		case PropertyKind.Reference: {
			for (const item of property.resolve(present, ctx)) names.set(item.id, item.name);
			ids = present.sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b));
			break;
		}
		default:
			ids = present.sort((a, b) => a.localeCompare(b));
	}
	if (showEmpty && byId.has(EMPTY_GROUP)) {
		ids.push(EMPTY_GROUP);
		names.set(EMPTY_GROUP, labels.empty);
	}
	return { ids, label: (id) => names.get(id) ?? id, byId };
}

export interface ChartInput<TRecord = any> {
	records: TRecord[];
	x: PropertySpec<TRecord>;
	/** Aggregated property; none counts records. */
	y?: PropertySpec<TRecord>;
	aggregate?: AggregateKind;
	series?: PropertySpec<TRecord>;
	dateBucket?: DateBucket;
	sort?: ChartSort;
	showEmpty?: boolean;
	labels: ChartLabels;
	ctx?: any;
	maxCategories?: number;
	maxSeries?: number;
}

export function buildChart<TRecord>(input: ChartInput<TRecord>): ChartData {
	const { records, x, y, series, labels, ctx } = input;
	const bucket = input.dateBucket ?? DateBucket.Month;
	const showEmpty = input.showEmpty ?? true;
	const kind = y ? (input.aggregate ?? AggregateKind.Sum) : AggregateKind.Count;
	const measure = (list: TRecord[]): number | null => {
		if (!list.length) return null;
		return y ? aggregate(list, y, kind) : list.length;
	};

	const cats = dimension(records, x, bucket, showEmpty, labels, ctx);
	let categories: ChartCategory[] = cats.ids.map((id) => ({ id, label: cats.label(id) }));
	const valueLabel = y ? `${labels.aggregate(kind)} · ${String(y.name)}` : labels.count;

	let out: ChartSeries[];
	if (!series || series.key === x.key) {
		out = [
			{
				id: VALUE_SERIES,
				label: valueLabel,
				slot: 0,
				values: cats.ids.map((id) => measure(cats.byId.get(id) ?? [])),
			},
		];
	} else {
		const dim = dimension(records, series, bucket, showEmpty, labels, ctx);
		const max = input.maxSeries ?? MAX_CHART_SERIES;
		let kept = dim.ids;
		let folded: string[] = [];
		if (dim.ids.length > max) {
			// Keep the biggest ones, in their natural order, so a colour stays with its series.
			const biggest = new Set(
				[...dim.ids]
					.sort((a, b) => (dim.byId.get(b)?.length ?? 0) - (dim.byId.get(a)?.length ?? 0))
					.slice(0, max - 1)
			);
			kept = dim.ids.filter((id) => biggest.has(id));
			folded = dim.ids.filter((id) => !biggest.has(id));
		}
		const cell = (ids: string[], categoryId: string): number | null => {
			const inCategory = new Set(cats.byId.get(categoryId) ?? []);
			const seen = new Set<TRecord>();
			for (const id of ids) for (const r of dim.byId.get(id) ?? []) if (inCategory.has(r)) seen.add(r);
			return measure([...seen]);
		};
		// Records with no value are not an entity of their own: they take the neutral colour, not a slot.
		let slot = 0;
		out = kept.map((id) => ({
			id,
			label: dim.label(id),
			slot: id === EMPTY_GROUP ? -1 : slot++,
			values: cats.ids.map((categoryId) => cell([id], categoryId)),
		}));
		if (folded.length) {
			out.push({
				id: OTHER_SERIES,
				label: labels.other,
				slot: -1,
				values: cats.ids.map((categoryId) => cell(folded, categoryId)),
			});
		}
	}

	// Order and trim the categories, carrying every series' values along.
	let order = categories.map((_, i) => i);
	const sort = input.sort ?? ChartSort.Natural;
	if (sort !== ChartSort.Natural) {
		const totals = categories.map((_, i) => out.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
		const dir = sort === ChartSort.ValueAsc ? 1 : -1;
		order = [...order].sort((a, b) => (totals[a]! - totals[b]!) * dir || a - b);
	}
	const maxCategories = input.maxCategories ?? MAX_CHART_CATEGORIES;
	const truncated = Math.max(0, order.length - maxCategories);
	order = order.slice(0, maxCategories);
	categories = order.map((i) => categories[i]!);
	out = out.map((s) => ({ ...s, values: order.map((i) => s.values[i] ?? null) }));

	return { categories, series: out, valueLabel, categoryLabel: String(x.name), truncated };
}

/** Largest and smallest plotted value; stacked charts measure whole stacks. */
export function chartExtent(data: ChartData, stacked = false): { min: number; max: number } {
	let min = 0;
	let max = 0;
	if (stacked) {
		for (let i = 0; i < data.categories.length; i++) {
			let up = 0;
			let down = 0;
			for (const s of data.series) {
				const v = s.values[i] ?? 0;
				if (v >= 0) up += v;
				else down += v;
			}
			max = Math.max(max, up);
			min = Math.min(min, down);
		}
	} else {
		for (const s of data.series)
			for (const v of s.values) {
				if (v === null) continue;
				max = Math.max(max, v);
				min = Math.min(min, v);
			}
	}
	return { min, max };
}

export interface ChartSlice {
	id: string;
	label: string;
	slot: number;
	value: number;
}

/** Slices of a pie: the first series, positive values only, the smallest folded into "Other". */
export function chartSlices(data: ChartData, otherLabel: string, max = MAX_CHART_SERIES): ChartSlice[] {
	const first = data.series[0];
	if (!first) return [];
	const all = data.categories
		.map((c, i) => ({ id: c.id, label: c.label, value: first.values[i] ?? 0 }))
		.filter((s) => s.value > 0);
	if (all.length <= max) return all.map((s, slot) => ({ ...s, slot }));
	const biggest = new Set([...all].sort((a, b) => b.value - a.value).slice(0, max - 1));
	const kept = all.filter((s) => biggest.has(s)).map((s, slot) => ({ ...s, slot }));
	const rest = all.filter((s) => !biggest.has(s)).reduce((sum, s) => sum + s.value, 0);
	return [...kept, { id: OTHER_SERIES, label: otherLabel, slot: -1, value: rest }];
}

/** Short text for a value: 1,284 · 12.9K · 4.2M. */
export function compactNumber(value: number): string {
	const abs = Math.abs(value);
	if (abs >= 1e9) return `${trim(value / 1e9)}B`;
	if (abs >= 1e6) return `${trim(value / 1e6)}M`;
	if (abs >= 1e4) return `${trim(value / 1e3)}K`;
	if (Number.isInteger(value)) return value.toLocaleString('en-US');
	return String(Math.round(value * 100) / 100);
}

function trim(n: number): string {
	return String(Math.round(n * 10) / 10);
}
