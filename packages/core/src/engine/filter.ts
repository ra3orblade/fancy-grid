/**
 * Filter evaluation and the per-kind condition tables.
 */

import { DateQuickOption, FilterCondition, FilterOperator, FilterRefKind, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { FilterGroup, FilterNode, FilterRef, FilterRule } from '../types/view';
import { formatValue, getValue, isEmptyValue, isTextKind, toIdList, toNumber, toTime } from './values';

const C = FilterCondition;
const TEXT = [C.Contains, C.NotContains, C.Equal, C.NotEqual, C.Empty, C.NotEmpty];
const LIST = [C.AnyOf, C.AllOf, C.NoneOf, C.Empty, C.NotEmpty];
const ORDERED = [C.Equal, C.NotEqual, C.Greater, C.Less, C.GreaterOrEqual, C.LessOrEqual, C.Empty, C.NotEmpty];

/** Conditions offered for a property, honouring `property.filter.conditions`. */
export function conditionsFor(property: PropertySpec): FilterCondition[] {
	if (property.filter === false) return [];
	if (property.filter?.conditions) return property.filter.conditions;
	switch (property.kind) {
		case PropertyKind.Number:
			return ORDERED;
		case PropertyKind.Date:
			return [C.Equal, C.Greater, C.Less, C.GreaterOrEqual, C.LessOrEqual, C.Empty, C.NotEmpty];
		case PropertyKind.Checkbox:
			return [C.Equal, C.NotEqual];
		case PropertyKind.Select:
			return [C.AnyOf, C.NoneOf, C.Empty, C.NotEmpty];
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference:
		case PropertyKind.File:
			return LIST;
		default:
			return TEXT;
	}
}

export function conditionNeedsValue(condition: FilterCondition): boolean {
	return condition !== C.Empty && condition !== C.NotEmpty;
}

// ── Filter row ──────────────────────────────────────────────────────────

/** Condition a filter-row input writes, by property kind. Kinds left out get no input. */
export const DEFAULT_FILTER_ROW_CONDITIONS: Partial<Record<PropertyKind, FilterCondition | false>> = {
	[PropertyKind.Text]: C.Contains,
	[PropertyKind.LongText]: C.Contains,
	[PropertyKind.Url]: C.Contains,
	[PropertyKind.Email]: C.Contains,
	[PropertyKind.Phone]: C.Contains,
	[PropertyKind.Custom]: C.Contains,
	[PropertyKind.Number]: C.Equal,
};

/**
 * Condition the filter-row input of a property writes, or null for no
 * input: `property.filter.row`, else the kind's entry in `conditions`. It
 * must be one the property offers and one that takes a value.
 */
export function filterRowCondition(
	property: PropertySpec,
	conditions: Partial<Record<PropertyKind, FilterCondition | false>> = DEFAULT_FILTER_ROW_CONDITIONS
): FilterCondition | null {
	if (property.filter === false) return null;
	const wanted = property.filter?.row ?? conditions[property.kind];
	if (!wanted || !conditionNeedsValue(wanted)) return null;
	return conditionsFor(property).includes(wanted) ? wanted : null;
}

/** The rule a filter-row input shows: a top-level rule of an AND filter, on that key, with that condition. */
export function filterRowRule(filter: FilterGroup, key: string, condition: FilterCondition): FilterRule | undefined {
	if (filter.operator !== FilterOperator.And) return undefined;
	return filter.rules.find((n): n is FilterRule => !isFilterGroup(n) && n.key === key && n.condition === condition);
}

/**
 * The filter after a filter-row input changes: its rule takes the new value,
 * or goes when the value is blank, or is added. An OR filter with rules is
 * kept whole as a group and ANDed with the new rule.
 */
export function setFilterRowValue(
	filter: FilterGroup,
	key: string,
	condition: FilterCondition,
	value: string,
	makeId: () => string
): FilterGroup {
	const blank = !value.trim();
	const existing = filterRowRule(filter, key, condition);
	if (existing)
		return {
			...filter,
			rules: blank
				? filter.rules.filter((n) => n !== existing)
				: filter.rules.map((n) => (n === existing ? { ...existing, value } : n)),
		};
	if (blank) return filter;
	const rule: FilterRule = { id: makeId(), key, condition, value };
	if (filter.operator === FilterOperator.And || !filter.rules.length)
		return { ...filter, operator: FilterOperator.And, rules: [...filter.rules, rule] };
	return { id: filter.id, operator: FilterOperator.And, rules: [{ ...filter, id: makeId() }, rule] };
}

export function isFilterGroup(node: FilterNode): node is FilterGroup {
	return (node as FilterGroup).rules !== undefined;
}

export function emptyFilter(): FilterGroup {
	return { id: 'root', operator: FilterOperator.And, rules: [] };
}

/** Flat list of every rule in the tree. */
export function flattenRules(group: FilterGroup): FilterRule[] {
	const out: FilterRule[] = [];
	for (const node of group.rules) {
		if (isFilterGroup(node)) out.push(...flattenRules(node));
		else out.push(node);
	}
	return out;
}

const DAY = 86_400_000;

function startOfDay(t: number): number {
	const d = new Date(t);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

function addDays(t: number, days: number): number {
	const d = new Date(t);
	d.setDate(d.getDate() + days);
	return d.getTime();
}

/** Inclusive-exclusive `[from, to)` range a date rule compares against. */
export function dateRange(rule: FilterRule, now: number = Date.now()): [number, number] | null {
	const today = startOfDay(now);
	const d = new Date(today);
	const n = toNumber(rule.value) ?? 0;
	const day = (t: number): [number, number] => [t, addDays(t, 1)];
	const weekStart = addDays(today, -((d.getDay() + 6) % 7)); // Monday
	const month = (offset: number): [number, number] => [
		new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime(),
		new Date(d.getFullYear(), d.getMonth() + offset + 1, 1).getTime(),
	];
	const year = (offset: number): [number, number] => [
		new Date(d.getFullYear() + offset, 0, 1).getTime(),
		new Date(d.getFullYear() + offset + 1, 0, 1).getTime(),
	];
	switch (rule.quickOption ?? DateQuickOption.ExactDate) {
		case DateQuickOption.Yesterday:
			return day(addDays(today, -1));
		case DateQuickOption.Today:
			return day(today);
		case DateQuickOption.Tomorrow:
			return day(addDays(today, 1));
		case DateQuickOption.LastWeek:
			return [addDays(weekStart, -7), weekStart];
		case DateQuickOption.CurrentWeek:
			return [weekStart, addDays(weekStart, 7)];
		case DateQuickOption.NextWeek:
			return [addDays(weekStart, 7), addDays(weekStart, 14)];
		case DateQuickOption.LastMonth:
			return month(-1);
		case DateQuickOption.CurrentMonth:
			return month(0);
		case DateQuickOption.NextMonth:
			return month(1);
		case DateQuickOption.LastYear:
			return year(-1);
		case DateQuickOption.CurrentYear:
			return year(0);
		case DateQuickOption.NextYear:
			return year(1);
		case DateQuickOption.DaysAgo:
			return day(addDays(today, -n));
		case DateQuickOption.DaysFromNow:
			return day(addDays(today, n));
		case DateQuickOption.LastNDays:
			return n >= 1 ? [addDays(today, 1 - n), addDays(today, 1)] : null;
		case DateQuickOption.NextNDays:
			return n >= 1 ? [today, addDays(today, n)] : null;
		default: {
			const t = toTime(rule.value);
			return t === null ? null : day(startOfDay(t));
		}
	}
}

function matchOrdered(condition: FilterCondition, a: number, from: number, to: number): boolean {
	// `to` is exclusive; for plain numbers from === to - 0 so callers pass to = from.
	switch (condition) {
		case C.Equal:
			return to > from ? a >= from && a < to : a === from;
		case C.NotEqual:
			return to > from ? a < from || a >= to : a !== from;
		case C.Greater:
			return to > from ? a >= to : a > from;
		case C.Less:
			return a < from;
		case C.GreaterOrEqual:
			return a >= from;
		case C.LessOrEqual:
			return to > from ? a < to : a <= from;
		default:
			return true;
	}
}

export interface FilterEnv<TRecord = any> {
	now?: number;
	ctx?: any;
	/** Properties `FilterRefKind.Property` rules read. `matchFilter` fills it in. */
	properties?: Map<string, PropertySpec<TRecord>>;
	/** `GridConfig.filterContext`, for `FilterRefKind.Context` rules not resolved before the query. */
	context?: Record<string, unknown>;
}

const UNRESOLVED = Symbol('unresolved');

/**
 * The value a rule's `ref` points at for this record. `UNRESOLVED` when the
 * ref cannot be followed (a removed property, a missing context key): the
 * rule is then ignored, like an incomplete one.
 */
function refValue<TRecord>(record: TRecord, ref: FilterRef, env: FilterEnv<TRecord>): unknown {
	switch (ref.kind) {
		case FilterRefKind.Property: {
			const other = ref.key ? env.properties?.get(ref.key) : undefined;
			return other ? getValue(record, other) : UNRESOLVED;
		}
		case FilterRefKind.Now:
			return env.now ?? Date.now();
		case FilterRefKind.Context:
			return ref.key && env.context && ref.key in env.context ? env.context[ref.key] : UNRESOLVED;
		default:
			return UNRESOLVED;
	}
}

/** Whether a context key the filter's rules point at has a different value in `b` than in `a`. */
export function contextRefsChanged(
	group: FilterGroup,
	a: Record<string, unknown> | undefined,
	b: Record<string, unknown> | undefined
): boolean {
	return flattenRules(group).some((rule) => {
		const key = rule.ref?.kind === FilterRefKind.Context ? rule.ref.key : undefined;
		return !!key && (a?.[key] !== b?.[key] || (!!a && key in a) !== (!!b && key in b));
	});
}

/**
 * Rules whose ref is the host's context become plain rules with that value,
 * so a data source sees ordinary values. Returns the same group when nothing
 * changes.
 */
export function resolveContextRefs(group: FilterGroup, context: Record<string, unknown> | undefined): FilterGroup {
	let changed = false;
	const rules = group.rules.map((node): FilterNode => {
		if (isFilterGroup(node)) {
			const next = resolveContextRefs(node, context);
			if (next !== node) changed = true;
			return next;
		}
		if (node.ref?.kind !== FilterRefKind.Context) return node;
		changed = true;
		const key = node.ref.key;
		const { ref: _ref, quickOption: _quick, ...rule } = node;
		// A missing key leaves the rule without a value, so it is ignored.
		return { ...rule, value: key && context && key in context ? context[key] : undefined };
	});
	return changed ? { ...group, rules } : group;
}

export function matchRule<TRecord>(
	record: TRecord,
	rule: FilterRule,
	property: PropertySpec<TRecord> | undefined,
	env: FilterEnv = {}
): boolean {
	if (!property) return true; // rule on a removed property is ignored
	const value = getValue(record, property);
	const empty = isEmptyValue(value, property);
	if (rule.condition === C.Empty) return empty;
	if (rule.condition === C.NotEmpty) return !empty;
	if (rule.ref) {
		const other = refValue(record, rule.ref, env);
		if (other === UNRESOLVED) return true;
		// Compared with an empty value, only "is not" holds.
		if (other === null || other === undefined || other === '' || (Array.isArray(other) && !other.length))
			return rule.condition === C.NotEqual || rule.condition === C.NoneOf;
		return matchRule(
			record,
			{ id: rule.id, key: rule.key, condition: rule.condition, value: other },
			property,
			env
		);
	}

	switch (property.kind) {
		case PropertyKind.Number: {
			const b = toNumber(rule.value);
			if (b === null) return true; // incomplete rule
			const a = toNumber(value);
			if (a === null) return rule.condition === C.NotEqual;
			return matchOrdered(rule.condition, a, b, b);
		}
		case PropertyKind.Date: {
			const range = dateRange(rule, env.now);
			if (!range) return true;
			const a = toTime(value);
			if (a === null) return rule.condition === C.NotEqual;
			return matchOrdered(rule.condition, a, range[0], range[1]);
		}
		case PropertyKind.Checkbox: {
			const want = rule.value === true || rule.value === 'true';
			return rule.condition === C.NotEqual ? (value === true) !== want : (value === true) === want;
		}
		case PropertyKind.Select:
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference:
		case PropertyKind.File: {
			const want = toIdList(rule.value);
			if (!want.length) return true;
			const have = new Set(toIdList(value));
			switch (rule.condition) {
				case C.AnyOf:
				case C.Equal:
					return want.some((id) => have.has(id));
				case C.AllOf:
					return want.every((id) => have.has(id));
				case C.NoneOf:
				case C.NotEqual:
					return !want.some((id) => have.has(id));
				default:
					return true;
			}
		}
		default: {
			const needle = String(rule.value ?? '')
				.trim()
				.toLowerCase();
			if (!needle) return true;
			const hay = (
				isTextKind(property.kind) ? String(value ?? '') : formatValue(value, property, record, env.ctx)
			)
				.trim()
				.toLowerCase();
			switch (rule.condition) {
				case C.Contains:
					return hay.includes(needle);
				case C.NotContains:
					return !hay.includes(needle);
				case C.Equal:
					return hay === needle;
				case C.NotEqual:
					return hay !== needle;
				default:
					return true;
			}
		}
	}
}

export function matchFilter<TRecord>(
	record: TRecord,
	group: FilterGroup,
	properties: Map<string, PropertySpec<TRecord>>,
	env: FilterEnv = {}
): boolean {
	if (!group.rules.length) return true;
	const withProps = env.properties ? env : { ...env, properties };
	const test = (node: FilterNode): boolean =>
		isFilterGroup(node)
			? matchFilter(record, node, properties, withProps)
			: matchRule(record, node, properties.get(node.key), withProps);
	return group.operator === FilterOperator.Or ? group.rules.some(test) : group.rules.every(test);
}

/** Case-insensitive search across the given properties. */
export function matchSearch<TRecord>(
	record: TRecord,
	search: string,
	properties: PropertySpec<TRecord>[],
	ctx?: any
): boolean {
	const needle = search.trim().toLowerCase();
	if (!needle) return true;
	return properties.some((p) => formatValue(getValue(record, p), p, record, ctx).toLowerCase().includes(needle));
}

/** Values a new record needs so it passes simple equality rules of an AND filter. */
export function defaultsFromFilter<TRecord>(
	group: FilterGroup,
	properties: Map<string, PropertySpec<TRecord>>
): Record<string, any> {
	const out: Record<string, any> = {};
	if (group.operator !== FilterOperator.And) return out;
	for (const node of group.rules) {
		if (isFilterGroup(node) || node.ref) continue; // a ref depends on the record or the moment
		const property = properties.get(node.key);
		if (!property) continue;
		const ids = toIdList(node.value);
		if (property.kind === PropertyKind.Checkbox && node.condition === C.Equal) out[node.key] = node.value === true;
		else if (property.kind === PropertyKind.Select && node.condition === C.AnyOf && ids.length === 1)
			out[node.key] = ids[0];
		else if (
			property.kind === PropertyKind.MultiSelect &&
			(node.condition === C.AllOf || node.condition === C.AnyOf)
		)
			out[node.key] = node.condition === C.AllOf ? ids : ids.slice(0, 1);
		else if (isTextKind(property.kind) && node.condition === C.Equal) out[node.key] = node.value;
	}
	return out;
}

export { DAY };
