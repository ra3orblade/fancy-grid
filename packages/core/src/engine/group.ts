/**
 * Grouping: bucket records by a property.
 */

import { DateBucket, GroupOrder, PropertyKind } from '../types/enums';
import type { GroupSpec, PropertySpec } from '../types/property';
import type { GroupInfo } from '../types/source';
import type { GroupByState } from '../types/view';
import { bucketStart, compareBuckets } from './buckets';
import { isOffered } from './columns';
import { getValue, isEmptyValue, resolveOptions, toIdList, toTime } from './values';

/** Id of the bucket holding records with no value. */
export const EMPTY_GROUP = '__empty__';

export const DEFAULT_GROUP_KINDS = [
	PropertyKind.Select,
	PropertyKind.MultiSelect,
	PropertyKind.Checkbox,
	PropertyKind.Date,
];

/** Spans offered for grouping a date property (`features.grouping.dateBuckets`). */
export const DEFAULT_DATE_BUCKETS: DateBucket[] = Object.values(DateBucket);

/** Group orders offered (`features.grouping.orders`). */
export const DEFAULT_GROUP_ORDERS: GroupOrder[] = Object.values(GroupOrder);

export function canGroupBy(property: PropertySpec, allowed: PropertyKind[] = DEFAULT_GROUP_KINDS): boolean {
	if (property.group === false || !isOffered(property)) return false;
	if (typeof property.group === 'object' && property.group.getGroupId) return true;
	return allowed.includes(property.kind);
}

/** How values fall into groups beyond the property itself: the view's choices. */
export interface GroupOptions {
	/** Span a date property is grouped by. Default `DateBucket.Day`. */
	dateBucket?: DateBucket;
	/** Anchors `DateBucket.Relative`. Default: now. */
	now?: number;
}

/** The property's `group` spec, when it has one. */
/**
 * Whether a property can split a board into lanes: it groups, and a record
 * has one value of it, so each card sits in one lane. Dates are left out:
 * their span belongs to the columns.
 */
export function canLane(property: PropertySpec, allowed: PropertyKind[] = DEFAULT_GROUP_KINDS): boolean {
	if (!canGroupBy(property, allowed)) return false;
	switch (property.kind) {
		case PropertyKind.Date:
		case PropertyKind.MultiSelect:
		case PropertyKind.File:
			return false;
		case PropertyKind.Reference:
			return property.maxCount === 1;
		default:
			return true;
	}
}

/** The lane a record sits in: its first group id under the lane property. */
export function laneIdOf<TRecord>(record: TRecord, property: PropertySpec<TRecord>): string {
	return groupIdsOf(getValue(record, property), property)[0] ?? EMPTY_GROUP;
}

export function groupSpecOf(property: PropertySpec): GroupSpec | undefined {
	return typeof property.group === 'object' ? property.group : undefined;
}

/** Group ids a value belongs to. Multi-select values land in every matching group. */
export function groupIdsOf(value: any, property: PropertySpec, options: GroupOptions = {}): string[] {
	if (typeof property.group === 'object' && property.group.getGroupId) {
		const ids = (property.group.getGroupId as (v: any) => string | string[])(value);
		const list = Array.isArray(ids) ? ids : [ids];
		return list.length ? list : [EMPTY_GROUP];
	}
	switch (property.kind) {
		case PropertyKind.Checkbox:
			return [value === true ? 'true' : 'false'];
		case PropertyKind.Date: {
			const t = toTime(value);
			return [
				t === null ? EMPTY_GROUP : String(bucketStart(t, options.dateBucket ?? DateBucket.Day, options.now)),
			];
		}
		case PropertyKind.Select:
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference: {
			const ids = toIdList(value);
			return ids.length ? ids : [EMPTY_GROUP];
		}
		default:
			return [isEmptyValue(value, property) ? EMPTY_GROUP : String(value)];
	}
}

/** Raw value a group id stands for — what a record dropped or created in the group receives. */
export function groupValue(groupId: string, property: PropertySpec): any {
	if (groupId === EMPTY_GROUP) {
		if (property.kind === PropertyKind.MultiSelect || property.kind === PropertyKind.Reference) return [];
		if (property.kind === PropertyKind.Checkbox) return false;
		return null;
	}
	switch (property.kind) {
		case PropertyKind.Checkbox:
			return groupId === 'true';
		case PropertyKind.Date:
			return new Date(Number(groupId)).toISOString();
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference:
			return [groupId];
		default:
			return groupId;
	}
}

const isListKind = (property: PropertySpec) =>
	property.kind === PropertyKind.MultiSelect || property.kind === PropertyKind.Reference;

/**
 * The value a record gets when it moves from one group to another. A record
 * of an array-valued property sits in one group per id, so the move swaps
 * the source id for the target id and keeps the rest. Without a source (a
 * new record, or a property whose groups come from `getGroupId`), the record
 * gets the target group's value.
 */
export function moveToGroup(
	value: any,
	property: PropertySpec,
	fromGroupId: string | undefined,
	toGroupId: string
): any {
	const custom = typeof property.group === 'object' && !!property.group.getGroupId;
	if (!isListKind(property) || custom || fromGroupId === undefined) return groupValue(toGroupId, property);
	const ids = toIdList(value).filter((id) => id !== fromGroupId);
	if (toGroupId !== EMPTY_GROUP && !ids.includes(toGroupId)) ids.push(toGroupId);
	return ids;
}

export interface Grouped<TRecord> {
	groups: GroupInfo[];
	byGroup: Map<string, TRecord[]>;
}

/** Bucket records (already filtered and sorted) and list groups in natural order. */
export function groupRecords<TRecord>(
	records: TRecord[],
	property: PropertySpec<TRecord>,
	ctx?: any,
	options: GroupOptions = {}
): Grouped<TRecord> {
	const byGroup = new Map<string, TRecord[]>();
	for (const record of records) {
		for (const id of groupIdsOf(getValue(record, property), property, options)) {
			const bucket = byGroup.get(id);
			if (bucket) bucket.push(record);
			else byGroup.set(id, [record]);
		}
	}

	let ids: string[];
	const compare = groupSpecOf(property)?.compare;
	if (compare) {
		ids = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP).sort(compare);
	} else if (property.kind === PropertyKind.Select || property.kind === PropertyKind.MultiSelect) {
		// Declared options first, in their order, including empty ones.
		const optionIds = resolveOptions(property, ctx).map((o) => o.id);
		const extra = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP && !optionIds.includes(id));
		ids = [...optionIds, ...extra];
	} else if (property.kind === PropertyKind.Checkbox) {
		ids = ['false', 'true'];
	} else if (property.kind === PropertyKind.Date) {
		ids = [...byGroup.keys()]
			.filter((id) => id !== EMPTY_GROUP)
			.sort(compareBuckets(options.dateBucket ?? DateBucket.Day));
	} else {
		ids = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP).sort((a, b) => a.localeCompare(b));
	}
	if (byGroup.has(EMPTY_GROUP)) ids.push(EMPTY_GROUP);

	return {
		groups: ids.map((id) => ({ id, value: groupValue(id, property), count: byGroup.get(id)?.length ?? 0 })),
		byGroup,
	};
}

/** Apply the view's group order (manual or by count) and hidden list to natural-order groups. */
export function arrangeGroups(groups: GroupInfo[], state: GroupByState | undefined, showEmpty = true): GroupInfo[] {
	let out = groups;
	const mode = state?.orderMode ?? GroupOrder.Manual;
	if (mode !== GroupOrder.Manual) {
		// Array.prototype.sort is stable: equal counts keep their natural order.
		const sign = mode === GroupOrder.CountAsc ? 1 : -1;
		out = [...groups].sort((a, b) => sign * (a.count - b.count));
	} else if (state?.order.length) {
		const rank = new Map(state.order.map((id, i) => [id, i]));
		out = groups
			.map((group, index) => ({ group, index, rank: rank.get(group.id) }))
			.sort((x, y) => {
				if (x.rank !== undefined && y.rank !== undefined) return x.rank - y.rank;
				if (x.rank !== undefined) return -1;
				if (y.rank !== undefined) return 1;
				return x.index - y.index;
			})
			.map((x) => x.group);
	}
	const hidden = new Set(state?.hidden ?? []);
	const keepEmpty = showEmpty && !state?.hideEmpty;
	return out.filter((g) => !hidden.has(g.id) && (keepEmpty || g.count > 0));
}

export interface Lanes {
	/** In the lane property's natural order; each `count` is that lane's loaded records. */
	lanes: GroupInfo[];
	/** Record id → lane id. */
	laneOf: Map<string, string>;
}

/** Board lanes over the loaded records (`GroupByState.laneKey`). */
export function laneGroups<TRecord>(
	records: TRecord[],
	property: PropertySpec<TRecord>,
	getId: (record: TRecord) => string,
	state: GroupByState | undefined,
	options: { ctx?: any; showEmpty?: boolean } = {}
): Lanes {
	const seen = new Set<string>();
	const unique = records.filter((r) => {
		const id = getId(r);
		if (seen.has(id)) return false;
		seen.add(id);
		return true;
	});
	const laneOf = new Map(unique.map((r) => [getId(r), laneIdOf(r, property)]));
	const keepEmpty = (options.showEmpty ?? true) && !state?.hideEmpty;
	const { groups } = groupRecords(unique, property, options.ctx);
	return { lanes: groups.filter((g) => keepEmpty || g.count > 0), laneOf };
}
