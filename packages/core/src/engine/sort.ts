/**
 * Sorting: per-kind comparators, multi-key sort, manual order.
 */

import { EmptyPlacement, PropertyKind, SortDirection } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { SortRule } from '../types/view';
import { formatValue, getValue, isEmptyValue, resolveOptions, toNumber, toTime } from './values';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Compare two non-empty values of a property. */
export function compareValues(a: any, b: any, property: PropertySpec, ctx?: any): number {
	if (typeof property.sort === 'object' && property.sort.compare)
		return (property.sort.compare as (x: any, y: any) => number)(a, b);
	switch (property.kind) {
		case PropertyKind.Number:
			return (toNumber(a) ?? 0) - (toNumber(b) ?? 0);
		case PropertyKind.Date:
			return (toTime(a) ?? 0) - (toTime(b) ?? 0);
		case PropertyKind.Checkbox:
			return Number(a === true) - Number(b === true);
		case PropertyKind.Select: {
			// Sort by option order so "To do / Doing / Done" stays meaningful.
			const options = resolveOptions(property, ctx);
			const ia = options.findIndex((o) => o.id === a);
			const ib = options.findIndex((o) => o.id === b);
			if (ia !== -1 && ib !== -1) return ia - ib;
			return collator.compare(String(a), String(b));
		}
		case PropertyKind.Custom:
			if (property.compare) return property.compare(a, b);
			return collator.compare(formatValue(a, property), formatValue(b, property));
		default:
			return collator.compare(formatValue(a, property, undefined, ctx), formatValue(b, property, undefined, ctx));
	}
}

export function compareRecords<TRecord>(
	a: TRecord,
	b: TRecord,
	sorts: SortRule[],
	properties: Map<string, PropertySpec<TRecord>>,
	ctx?: any
): number {
	for (const rule of sorts) {
		const property = properties.get(rule.key);
		if (!property || property.sort === false) continue;
		const va = getValue(a, property);
		const vb = getValue(b, property);
		// Checkbox false is a value, not "empty", for ordering purposes.
		const isCheckbox = property.kind === PropertyKind.Checkbox;
		const ea = !isCheckbox && isEmptyValue(va, property);
		const eb = !isCheckbox && isEmptyValue(vb, property);
		if (ea || eb) {
			if (ea && eb) continue;
			const emptyFirst = (rule.empty ?? EmptyPlacement.End) === EmptyPlacement.Start;
			return ea === emptyFirst ? -1 : 1;
		}
		const result = compareValues(va, vb, property, ctx);
		if (result !== 0) return rule.direction === SortDirection.Desc ? -result : result;
	}
	return 0;
}

/** Stable sort; returns a new array. */
export function sortRecords<TRecord>(
	records: TRecord[],
	sorts: SortRule[],
	properties: Map<string, PropertySpec<TRecord>>,
	ctx?: any
): TRecord[] {
	if (!sorts.length) return records;
	return records
		.map((record, index) => ({ record, index }))
		.sort((x, y) => compareRecords(x.record, y.record, sorts, properties, ctx) || x.index - y.index)
		.map((x) => x.record);
}

/** Apply a manual id order; records not listed keep their relative order at the end. */
export function applyManualOrder<TRecord>(
	records: TRecord[],
	order: string[] | undefined,
	getId: (record: TRecord) => string
): TRecord[] {
	if (!order?.length) return records;
	const rank = new Map(order.map((id, i) => [id, i]));
	return records
		.map((record, index) => ({ record, index, rank: rank.get(getId(record)) }))
		.sort((x, y) => {
			if (x.rank !== undefined && y.rank !== undefined) return x.rank - y.rank;
			if (x.rank !== undefined) return -1;
			if (y.rank !== undefined) return 1;
			return x.index - y.index;
		})
		.map((x) => x.record);
}

/** Move `ids` so they sit immediately before `beforeId` (or at the end when null). */
export function moveIds(order: string[], ids: string[], beforeId: string | null): string[] {
	const moving = new Set(ids);
	const rest = order.filter((id) => !moving.has(id));
	const at = beforeId === null ? -1 : rest.indexOf(beforeId);
	const picked = order.filter((id) => moving.has(id));
	// Preserve ids that were not in the order yet.
	for (const id of ids) if (!picked.includes(id)) picked.push(id);
	return at === -1 ? [...rest, ...picked] : [...rest.slice(0, at), ...picked, ...rest.slice(at)];
}

export interface HeaderSortOptions {
	/** Directions a header click steps through; after the last one the column is unsorted. */
	cycle: SortDirection[];
	/** Keep the other columns' sorts (Shift+click with multi-sort). */
	append: boolean;
	/** Empty placement of a new rule. */
	empty: EmptyPlacement;
	/** Id for a new rule. */
	id: () => string;
}

/** The sorts after a click on `key`'s header. */
export function nextHeaderSort(sorts: SortRule[], key: string, options: HeaderSortOptions): SortRule[] {
	const current = sorts.find((s) => s.key === key);
	const direction = options.cycle[current ? options.cycle.indexOf(current.direction) + 1 : 0];
	const others = options.append ? sorts.filter((s) => s.key !== key) : [];
	if (!direction) return others;
	const rule: SortRule = { id: current?.id ?? options.id(), key, direction, empty: current?.empty ?? options.empty };
	// Appending keeps a column where it already sits in the sort order.
	if (options.append && current) return sorts.map((s) => (s.key === key ? rule : s));
	return [...others, rule];
}
