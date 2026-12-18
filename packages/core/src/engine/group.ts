/**
 * Grouping: bucket records by a property.
 */

import { PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { GroupInfo } from '../types/source';
import type { GroupByState } from '../types/view';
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

export function canGroupBy(property: PropertySpec, allowed: PropertyKind[] = DEFAULT_GROUP_KINDS): boolean {
	if (property.group === false || !isOffered(property)) return false;
	if (typeof property.group === 'object' && property.group.getGroupId) return true;
	return allowed.includes(property.kind);
}

function dayStart(t: number): number {
	const d = new Date(t);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/** Group ids a value belongs to. Multi-select values land in every matching group. */
export function groupIdsOf(value: any, property: PropertySpec): string[] {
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
			return [t === null ? EMPTY_GROUP : String(dayStart(t))];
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
	ctx?: any
): Grouped<TRecord> {
	const byGroup = new Map<string, TRecord[]>();
	for (const record of records) {
		for (const id of groupIdsOf(getValue(record, property), property)) {
			const bucket = byGroup.get(id);
			if (bucket) bucket.push(record);
			else byGroup.set(id, [record]);
		}
	}

	let ids: string[];
	if (property.kind === PropertyKind.Select || property.kind === PropertyKind.MultiSelect) {
		// Declared options first, in their order, including empty ones.
		const optionIds = resolveOptions(property, ctx).map((o) => o.id);
		const extra = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP && !optionIds.includes(id));
		ids = [...optionIds, ...extra];
	} else if (property.kind === PropertyKind.Checkbox) {
		ids = ['false', 'true'];
	} else if (property.kind === PropertyKind.Date) {
		ids = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP).sort((a, b) => Number(a) - Number(b));
	} else {
		ids = [...byGroup.keys()].filter((id) => id !== EMPTY_GROUP).sort((a, b) => a.localeCompare(b));
	}
	if (byGroup.has(EMPTY_GROUP)) ids.push(EMPTY_GROUP);

	return {
		groups: ids.map((id) => ({ id, value: groupValue(id, property), count: byGroup.get(id)?.length ?? 0 })),
		byGroup,
	};
}

/** Apply the user's manual order and hidden list to natural-order groups. */
export function arrangeGroups(groups: GroupInfo[], state: GroupByState | undefined, showEmpty = true): GroupInfo[] {
	let out = groups;
	if (state?.order.length) {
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
	return out.filter((g) => !hidden.has(g.id) && (showEmpty || g.count > 0));
}
