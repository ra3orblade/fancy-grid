import { describe, expect, it } from 'vitest';
import {
	AggregateKind,
	DateQuickOption,
	EmptyPlacement,
	FilterCondition,
	FilterOperator,
	FilterRefKind,
	PropertyKind,
	SortDirection,
} from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { FilterGroup, FilterNode, FilterRule } from '../types/view';
import { aggregate, aggregatesFor, formatAggregate } from './aggregate';
import {
	conditionsFor,
	contextRefsChanged,
	dateRange,
	defaultsFromFilter,
	filterRowCondition,
	filterRowRule,
	flattenRules,
	matchFilter,
	resolveContextRefs,
	setFilterRowValue,
} from './filter';
import { type Task, getId, ids, properties, tasks } from './fixtures';
import {
	EMPTY_GROUP,
	arrangeGroups,
	canGroupBy,
	canLane,
	groupRecords,
	laneGroups,
	laneIdOf,
	moveToGroup,
} from './group';
import { propertyMap, runGroups, runQuery, selectRecords } from './query';
import { applyManualOrder, moveIds, nextHeaderSort, sortRecords } from './sort';

const map = propertyMap(properties);
const prop = (key: string) => map.get(key)!;
const NOW = new Date('2026-03-10T12:00:00').getTime(); // a Tuesday
const and = (...rules: FilterNode[]): FilterGroup => ({ id: 'root', operator: FilterOperator.And, rules });
const or = (...rules: FilterNode[]): FilterGroup => ({ id: 'or', operator: FilterOperator.Or, rules });
const rule = (key: string, condition: FilterCondition, value?: any, quickOption?: DateQuickOption) => ({
	id: `${key}-${condition}`,
	key,
	condition,
	value,
	quickOption,
});
const filter = (group: FilterGroup) => ids(tasks.filter((t) => matchFilter(t, group, map, { now: NOW })));
const env = { properties, getId, now: NOW };

describe('filter', () => {
	it('text conditions are case-insensitive', () => {
		expect(filter(and(rule('name', FilterCondition.Contains, 'API')))).toBe('d');
		expect(filter(and(rule('name', FilterCondition.NotContains, 'item')))).toBe('abcd');
		expect(filter(and(rule('name', FilterCondition.Equal, 'fix login')))).toBe('a');
	});

	it('number conditions, with empty never matching a comparison', () => {
		expect(filter(and(rule('points', FilterCondition.Greater, 5)))).toBe('bf');
		expect(filter(and(rule('points', FilterCondition.LessOrEqual, 3)))).toBe('ae');
		expect(filter(and(rule('points', FilterCondition.NotEqual, 3)))).toBe('bcdef');
		expect(filter(and(rule('points', FilterCondition.Empty)))).toBe('c');
	});

	it('list conditions', () => {
		expect(filter(and(rule('tags', FilterCondition.AnyOf, ['bug', 'ui'])))).toBe('abef');
		expect(filter(and(rule('tags', FilterCondition.AllOf, ['bug', 'ui'])))).toBe('f');
		expect(filter(and(rule('tags', FilterCondition.NoneOf, ['bug'])))).toBe('bcd');
		expect(filter(and(rule('status', FilterCondition.AnyOf, ['todo'])))).toBe('be');
		expect(filter(and(rule('status', FilterCondition.Empty)))).toBe('d');
	});

	it('checkbox', () => {
		expect(filter(and(rule('done', FilterCondition.Equal, true)))).toBe('cdf');
		expect(filter(and(rule('done', FilterCondition.NotEqual, true)))).toBe('abe');
	});

	it('dates compare by whole day', () => {
		expect(filter(and(rule('due', FilterCondition.Equal, '2026-03-10')))).toBe('ad');
		expect(filter(and(rule('due', FilterCondition.Greater, '2026-03-10')))).toBe('be');
		expect(filter(and(rule('due', FilterCondition.LessOrEqual, '2026-03-10')))).toBe('adf');
		expect(filter(and(rule('due', FilterCondition.Equal, undefined, DateQuickOption.Today)))).toBe('ad');
		expect(filter(and(rule('due', FilterCondition.Equal, undefined, DateQuickOption.CurrentWeek)))).toBe('abd');
		expect(filter(and(rule('due', FilterCondition.Equal, undefined, DateQuickOption.LastYear)))).toBe('f');
		expect(filter(and(rule('due', FilterCondition.Equal, 2, DateQuickOption.DaysFromNow)))).toBe('b');
	});

	it('week starts on Monday', () => {
		const [from, to] = dateRange(rule('due', FilterCondition.Equal, undefined, DateQuickOption.CurrentWeek), NOW)!;
		expect(new Date(from).getDay()).toBe(1);
		expect((to - from) / 86_400_000).toBe(7);
	});

	it('nested groups and incomplete rules', () => {
		const g = and(
			rule('done', FilterCondition.Equal, false),
			or(rule('points', FilterCondition.Greater, 5), rule('tags', FilterCondition.AnyOf, ['api']))
		);
		expect(filter(g)).toBe('ab');
		expect(flattenRules(g)).toHaveLength(3);
		// A rule with no value yet, or on a removed property, filters nothing out.
		expect(filter(and(rule('points', FilterCondition.Greater, undefined)))).toBe('abcdef');
		expect(filter(and(rule('gone', FilterCondition.Equal, 'x')))).toBe('abcdef');
	});

	it('offers conditions per kind and derives defaults for new records', () => {
		expect(conditionsFor(prop('done'))).toEqual([FilterCondition.Equal, FilterCondition.NotEqual]);
		expect(conditionsFor(prop('name'))).toContain(FilterCondition.Contains);
		expect(conditionsFor({ ...prop('name'), filter: false })).toEqual([]);
		const defaults = defaultsFromFilter(
			and(
				rule('status', FilterCondition.AnyOf, ['doing']),
				rule('done', FilterCondition.Equal, true),
				rule('points', FilterCondition.Greater, 2)
			),
			map
		);
		expect(defaults).toEqual({ status: 'doing', done: true });
	});
});

describe('filter refs and day ranges', () => {
	const ref = (r: ReturnType<typeof rule>, kind: FilterRefKind, key?: string): FilterRule => ({
		...r,
		ref: { kind, key },
	});
	const starts: Record<string, string> = {
		a: '2026-03-11T09:00:00',
		b: '2026-03-01T09:00:00',
		e: '2026-04-01T20:00:00',
	};
	const withStart = tasks.map((t) => ({ ...t, start: starts[t.id] ?? null }));
	const map2 = propertyMap<any>([...properties, { key: 'start', kind: PropertyKind.Date, name: 'Start' }]);
	const run = (group: FilterGroup, context?: Record<string, unknown>) =>
		ids(withStart.filter((t) => matchFilter(t, group, map2, { now: NOW, context })));

	it('the last and next N days are ranges that include today', () => {
		expect(filter(and(rule('due', FilterCondition.Equal, 7, DateQuickOption.LastNDays)))).toBe('ad');
		expect(filter(and(rule('due', FilterCondition.Equal, 3, DateQuickOption.NextNDays)))).toBe('abd');
		expect(filter(and(rule('due', FilterCondition.Less, 7, DateQuickOption.LastNDays)))).toBe('f');
		expect(filter(and(rule('due', FilterCondition.Greater, 3, DateQuickOption.NextNDays)))).toBe('e');
		const [from, to] = dateRange(rule('due', FilterCondition.Equal, 7, DateQuickOption.LastNDays), NOW)!;
		expect(Math.round((to - from) / 86_400_000)).toBe(7);
		// No day count yet: the rule waits.
		expect(filter(and(rule('due', FilterCondition.Equal, undefined, DateQuickOption.NextNDays)))).toBe('abcdef');
	});

	it('compares with another property of the same record', () => {
		// Due before Start, by day; an empty Start only satisfies "is not".
		expect(run(and(ref(rule('due', FilterCondition.Less), FilterRefKind.Property, 'start')))).toBe('a');
		expect(run(and(ref(rule('due', FilterCondition.Equal), FilterRefKind.Property, 'start')))).toBe('e');
		expect(run(and(ref(rule('due', FilterCondition.NotEqual), FilterRefKind.Property, 'start')))).toBe('abcdf');
		// A removed property, or none chosen, filters nothing out.
		expect(run(and(ref(rule('due', FilterCondition.Less), FilterRefKind.Property, 'gone')))).toBe('abcdef');
		expect(run(and(ref(rule('due', FilterCondition.Less), FilterRefKind.Property)))).toBe('abcdef');
	});

	it('compares with now, by day', () => {
		expect(filter(and(ref(rule('due', FilterCondition.Less), FilterRefKind.Now)))).toBe('f');
		expect(filter(and(ref(rule('due', FilterCondition.Equal), FilterRefKind.Now)))).toBe('ad');
	});

	it('compares with a context value, and resolves it for data sources', () => {
		const mine = and(ref(rule('status', FilterCondition.AnyOf), FilterRefKind.Context, 'status'));
		expect(run(mine, { status: 'todo' })).toBe('be');
		expect(run(mine, { status: ['todo', 'done'] })).toBe('bcef');
		expect(run(mine, {})).toBe('abcdef');

		const resolved = resolveContextRefs(mine, { status: 'todo' });
		expect(resolved.rules[0]).toEqual({
			id: 'status-anyOf',
			key: 'status',
			condition: FilterCondition.AnyOf,
			value: 'todo',
		});
		expect(filter(resolved)).toBe('be');
		// New records take the context value on.
		expect(defaultsFromFilter(resolved, map)).toEqual({ status: 'todo' });
		expect(defaultsFromFilter(mine, map)).toEqual({});
		// Nothing to resolve: the same group comes back.
		const plain = and(rule('done', FilterCondition.Equal, true));
		expect(resolveContextRefs(plain, { status: 'todo' })).toBe(plain);

		expect(contextRefsChanged(mine, { status: 'todo' }, { status: 'todo', other: 1 })).toBe(false);
		expect(contextRefsChanged(mine, { status: 'todo' }, { status: 'done' })).toBe(true);
		expect(contextRefsChanged(mine, { status: 'todo' }, {})).toBe(true);
		expect(contextRefsChanged(plain, { status: 'todo' }, { status: 'done' })).toBe(false);
	});
});

describe('filter row', () => {
	let n = 0;
	const id = () => `r${++n}`;
	const C = FilterCondition;

	it('picks a condition by kind, by property, or none', () => {
		expect(filterRowCondition(prop('name'))).toBe(C.Contains);
		expect(filterRowCondition(prop('points'))).toBe(C.Equal);
		// Kinds left out of the table get no input.
		expect(filterRowCondition(prop('status'))).toBeNull();
		expect(filterRowCondition(prop('done'))).toBeNull();
		expect(filterRowCondition(prop('name'), { [PropertyKind.Text]: false })).toBeNull();
		expect(filterRowCondition({ ...prop('name'), filter: { row: C.Equal } })).toBe(C.Equal);
		expect(filterRowCondition({ ...prop('name'), filter: { row: false } })).toBeNull();
		expect(filterRowCondition({ ...prop('name'), filter: false })).toBeNull();
		// A condition the property does not offer, or one without a value, is no input.
		expect(filterRowCondition({ ...prop('name'), filter: { conditions: [C.Equal] } })).toBeNull();
		expect(filterRowCondition({ ...prop('name'), filter: { row: C.Empty } })).toBeNull();
	});

	it('adds, changes and removes its rule in an AND filter', () => {
		const start = and(rule('done', C.Equal, true));
		const added = setFilterRowValue(start, 'name', C.Contains, 'fix', id);
		expect(added.rules).toHaveLength(2);
		expect(filterRowRule(added, 'name', C.Contains)!.value).toBe('fix');
		const changed = setFilterRowValue(added, 'name', C.Contains, 'fix l', id);
		expect(changed.rules).toHaveLength(2);
		expect(filterRowRule(changed, 'name', C.Contains)!.value).toBe('fix l');
		expect(filterRowRule(added, 'name', C.Contains)!.value).toBe('fix');
		const removed = setFilterRowValue(changed, 'name', C.Contains, '  ', id);
		expect(removed.rules).toEqual(start.rules);
		expect(setFilterRowValue(start, 'name', C.Contains, '', id)).toBe(start);
	});

	it('keeps an OR filter whole and ANDs the new rule with it', () => {
		const either = or(rule('done', C.Equal, true), rule('points', C.Greater, 5));
		const next = setFilterRowValue(either, 'name', C.Contains, 'fix', id);
		expect(next.operator).toBe(FilterOperator.And);
		expect(next.id).toBe(either.id);
		expect(next.rules[0]).toMatchObject({ operator: FilterOperator.Or, rules: either.rules });
		expect(filterRowRule(next, 'name', C.Contains)!.value).toBe('fix');
		// An empty OR filter just becomes an AND one.
		expect(setFilterRowValue(or(), 'name', C.Contains, 'fix', id).rules).toHaveLength(1);
		// Rules nested in a group are not the filter row's.
		expect(filterRowRule(either, 'done', C.Equal)).toBeUndefined();
	});
});

describe('sort', () => {
	const sort = (key: string, direction = SortDirection.Asc, empty?: EmptyPlacement) =>
		ids(sortRecords(tasks, [{ id: key, key, direction, empty }], map));

	it('sorts text naturally and numbers numerically', () => {
		expect(sort('name')).toBe('dbafec'); // api cleanup, Design grid, Fix login, Item 9, Item 10, Write docs
		expect(sort('points')).toBe('eadbfc');
		expect(sort('points', SortDirection.Desc)).toBe('fbdaec');
	});

	it('places empties at the end by default, regardless of direction', () => {
		expect(sort('points', SortDirection.Asc, EmptyPlacement.Start)).toBe('ceadbf');
		expect(sort('due', SortDirection.Desc)).toBe('ebdafc');
	});

	it('sorts selects by option order and is stable across keys', () => {
		expect(sort('status')).toBe('beacfd');
		const multi = sortRecords(
			tasks,
			[
				{ id: '1', key: 'done', direction: SortDirection.Asc },
				{ id: '2', key: 'points', direction: SortDirection.Desc },
			],
			map
		);
		expect(ids(multi)).toBe('baefdc');
	});

	it('manual order and moveIds', () => {
		expect(ids(applyManualOrder(tasks, ['f', 'a'], getId))).toBe('fabcde');
		expect(moveIds(['a', 'b', 'c', 'd'], ['d', 'a'], 'c')).toEqual(['b', 'a', 'd', 'c']);
		expect(moveIds(['a', 'b', 'c'], ['a'], null)).toEqual(['b', 'c', 'a']);
		expect(moveIds(['a', 'b'], ['z'], 'b')).toEqual(['a', 'z', 'b']);
	});
});

describe('group', () => {
	it('groups selects in option order with an empty bucket last', () => {
		const { groups, byGroup } = groupRecords(tasks, prop('status'));
		expect(groups.map((g) => `${g.id}:${g.count}`)).toEqual(['todo:2', 'doing:1', 'done:2', `${EMPTY_GROUP}:1`]);
		expect(ids(byGroup.get('done')!)).toBe('cf');
	});

	it('puts multi-select records in every matching group', () => {
		const { groups } = groupRecords(tasks, prop('tags'));
		expect(groups.map((g) => `${g.id}:${g.count}`)).toEqual(['bug:3', 'ui:2', 'api:2', `${EMPTY_GROUP}:1`]);
	});

	it('groups checkbox and dates', () => {
		expect(groupRecords(tasks, prop('done')).groups.map((g) => g.count)).toEqual([3, 3]);
		const byDay = groupRecords(tasks, prop('due')).groups;
		expect(byDay).toHaveLength(5); // 4 distinct days + empty
		expect(byDay[1]!.count).toBe(2);
	});

	it('arranges by manual order, hidden and showEmpty', () => {
		const { groups } = groupRecords(tasks, prop('status'));
		const state = { key: 'status', collapsed: [], hidden: ['todo'], order: ['done'] };
		expect(arrangeGroups(groups, state).map((g) => g.id)).toEqual(['done', 'doing', EMPTY_GROUP]);
		const none = groupRecords([] as Task[], prop('status')).groups;
		expect(arrangeGroups(none, undefined, false)).toEqual([]);
		expect(canGroupBy(prop('status'))).toBe(true);
		expect(canGroupBy(prop('name'))).toBe(false);
	});
});

describe('aggregate', () => {
	const agg = (key: string, kind: AggregateKind) => aggregate(tasks, prop(key), kind);

	it('counts', () => {
		expect(agg('points', AggregateKind.Count)).toBe(6);
		expect(agg('points', AggregateKind.CountEmpty)).toBe(1);
		expect(agg('points', AggregateKind.CountNotEmpty)).toBe(5);
		expect(agg('tags', AggregateKind.CountValues)).toBe(7);
		expect(agg('tags', AggregateKind.CountDistinct)).toBe(3);
		expect(agg('done', AggregateKind.CountNotEmpty)).toBe(3);
		expect(agg('points', AggregateKind.PercentEmpty)).toBeCloseTo(16.667, 2);
	});

	it('maths ignores empties', () => {
		expect(agg('points', AggregateKind.Sum)).toBe(30);
		expect(agg('points', AggregateKind.Average)).toBe(6);
		expect(agg('points', AggregateKind.Median)).toBe(5);
		expect(agg('points', AggregateKind.Min)).toBe(1);
		expect(agg('points', AggregateKind.Max)).toBe(13);
		expect(agg('points', AggregateKind.Range)).toBe(12);
		expect(aggregate([] as Task[], prop('points'), AggregateKind.Sum)).toBeNull();
	});

	it('formats and offers per kind', () => {
		expect(formatAggregate(16.6667, prop('points'), AggregateKind.PercentEmpty)).toBe('16.7%');
		expect(formatAggregate(agg('due', AggregateKind.Range), prop('due'), AggregateKind.Range)).toBe('91d');
		expect(aggregatesFor(prop('points'))).toContain(AggregateKind.Sum);
		expect(aggregatesFor(prop('name'))).not.toContain(AggregateKind.Sum);
		expect(aggregatesFor({ ...prop('name'), aggregates: false })).toEqual([]);
	});
});

describe('query', () => {
	const base = { filter: and(), sorts: [], search: '', offset: 0, limit: 100 };

	it('searches text properties and pages', () => {
		expect(ids(selectRecords(tasks, { ...base, search: 'item' }, env))).toBe('ef');
		const page = runQuery(tasks, { ...base, offset: 2, limit: 2 }, env);
		expect(ids(page.records)).toBe('cd');
		expect(page.total).toBe(6);
		expect(page.hasMore).toBe(true);
	});

	it('restricts to a group and lists groups after filtering', () => {
		const q = { ...base, filter: and(rule('done', FilterCondition.Equal, false)), groupBy: 'status' };
		expect(ids(runQuery(tasks, { ...q, groupId: 'todo' }, env).records)).toBe('be');
		expect(runGroups(tasks, q, env).map((g) => g.count)).toEqual([2, 1, 0]);
	});

	it('uses manual order only without sorts', () => {
		const manualOrder = ['f', 'e'];
		expect(ids(selectRecords(tasks, { ...base, manualOrder }, env))).toBe('feabcd');
		const sorts = [{ id: 's', key: 'points', direction: SortDirection.Asc }];
		expect(ids(selectRecords(tasks, { ...base, manualOrder, sorts }, env))).toBe('eadbfc');
	});
});

describe('lanes', () => {
	const prop = (key: string) => properties.find((p) => p.key === key)!;

	it('takes single-valued grouping properties, not dates or lists', () => {
		expect(['status', 'tags', 'due', 'done', 'points'].filter((k) => canLane(prop(k)))).toEqual(['status', 'done']);
		const owner = {
			key: 'owner',
			kind: PropertyKind.Reference,
			name: 'Owner',
			maxCount: 1,
			search: () => [],
			resolve: () => [],
		} satisfies PropertySpec;
		expect(canLane(owner, [PropertyKind.Reference])).toBe(true);
		expect(canLane({ ...owner, maxCount: 3 }, [PropertyKind.Reference])).toBe(false);
	});

	it('lists lanes in natural order over the loaded records, without duplicates', () => {
		const { lanes, laneOf } = laneGroups([...tasks, tasks[0]!], prop('status'), getId, undefined);
		expect(lanes.map((l) => [l.id, l.count])).toEqual([
			['todo', 2],
			['doing', 1],
			['done', 2],
			['__empty__', 1],
		]);
		expect(laneOf.get('d')).toBe('__empty__');
		expect(laneIdOf(tasks[0]!, prop('done'))).toBe('false');
		const few = tasks.filter((t) => t.status !== 'doing');
		const state = { key: 'done', collapsed: [], hidden: [], order: [] };
		expect(laneGroups(few, prop('status'), getId, state).lanes.map((l) => l.id)).toContain('doing');
		expect(
			laneGroups(few, prop('status'), getId, { ...state, hideEmpty: true }).lanes.map((l) => l.id)
		).not.toContain('doing');
		expect(
			laneGroups(few, prop('status'), getId, state, { showEmpty: false }).lanes.map((l) => l.id)
		).not.toContain('doing');
	});

	it('hides empty groups when the view asks', () => {
		const groups = [
			{ id: 'a', value: 'a', count: 2 },
			{ id: 'b', value: 'b', count: 0 },
		];
		const state = { key: 'k', collapsed: [], hidden: [], order: [] };
		expect(arrangeGroups(groups, state).map((g) => g.id)).toEqual(['a', 'b']);
		expect(arrangeGroups(groups, { ...state, hideEmpty: true }).map((g) => g.id)).toEqual(['a']);
	});
});

describe('moveToGroup', () => {
	const tags = properties.find((p) => p.key === 'tags')!;
	const status = properties.find((p) => p.key === 'status')!;

	it('swaps the source id for the target id in an array value, keeping the rest', () => {
		expect(moveToGroup(['a', 'b'], tags, 'a', 'c')).toEqual(['b', 'c']);
		expect(moveToGroup(['b', 'a', 'd'], tags, 'a', 'c')).toEqual(['b', 'd', 'c']);
	});

	it('drops only the source id when the target already holds the record', () => {
		expect(moveToGroup(['a', 'c'], tags, 'a', 'c')).toEqual(['c']);
	});

	it('handles the empty group on either side', () => {
		expect(moveToGroup([], tags, EMPTY_GROUP, 'c')).toEqual(['c']);
		expect(moveToGroup(['a', 'b'], tags, 'a', EMPTY_GROUP)).toEqual(['b']);
	});

	it('seeds the target value without a source, and for single-valued kinds', () => {
		expect(moveToGroup(['a', 'b'], tags, undefined, 'c')).toEqual(['c']);
		expect(moveToGroup('todo', status, 'todo', 'done')).toBe('done');
	});

	it('leaves groups from getGroupId to the target value', () => {
		const custom = {
			...tags,
			group: { getGroupId: (v: string[]) => v.map((id) => id.toUpperCase()) },
		} as PropertySpec;
		expect(moveToGroup(['a', 'b'], custom, 'A', 'C')).toEqual(['C']);
	});
});

describe('nextHeaderSort', () => {
	const opts = {
		cycle: [SortDirection.Asc, SortDirection.Desc],
		append: false,
		empty: EmptyPlacement.End,
		id: () => 'new',
	};
	const rule = (key: string, direction: SortDirection, id = key) => ({
		id,
		key,
		direction,
		empty: EmptyPlacement.End,
	});

	it('steps one column through asc, desc and none', () => {
		const one = nextHeaderSort([], 'points', opts);
		expect(one).toEqual([rule('points', SortDirection.Asc, 'new')]);
		const two = nextHeaderSort(one, 'points', opts);
		expect(two).toEqual([rule('points', SortDirection.Desc, 'new')]);
		expect(nextHeaderSort(two, 'points', opts)).toEqual([]);
	});

	it('replaces other sorts, or keeps them in place when appending', () => {
		const sorts = [rule('name', SortDirection.Asc), rule('points', SortDirection.Asc)];
		expect(nextHeaderSort(sorts, 'due', opts)).toEqual([rule('due', SortDirection.Asc, 'new')]);
		const appended = nextHeaderSort(sorts, 'name', { ...opts, append: true });
		expect(appended).toEqual([rule('name', SortDirection.Desc), rule('points', SortDirection.Asc)]);
		expect(nextHeaderSort(sorts, 'due', { ...opts, append: true }).map((s) => s.key)).toEqual([
			'name',
			'points',
			'due',
		]);
	});

	it('follows a custom cycle', () => {
		const desc = { ...opts, cycle: [SortDirection.Desc] };
		expect(nextHeaderSort([], 'points', desc)[0]!.direction).toBe(SortDirection.Desc);
		expect(nextHeaderSort([rule('points', SortDirection.Desc)], 'points', desc)).toEqual([]);
	});
});
