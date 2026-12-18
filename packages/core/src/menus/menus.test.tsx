import type { MenuConfig } from '@react-fancy-menus/core';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flattenRules } from '../engine/filter';
import { properties } from '../engine/fixtures';
import { GridView } from '../runtime/grid-view';
import { byText, change, cleanup, click, makeStore, press, render, texts, withStore } from '../test/dom';
import {
	AggregateKind,
	Align,
	CalendarRange,
	CardAspect,
	CardCover,
	CardSize,
	ChartKind,
	DateBucket,
	FilterCondition,
	FilterOperator,
	FilterRefKind,
	GridMenu,
	GroupOrder,
	PropertyKind,
	SortDirection,
	TimelineScale,
	ViewKind,
} from '../types/enums';
import type { FilterGroup } from '../types/view';
import {
	aggregateMenu,
	groupMenu,
	propertyEditMenu,
	propertyKindMenu,
	propertyListMenu,
	rowContextMenu,
} from './actions';
import { cellSelectMenu, filterMenu, filterValueMenu, propertyCreateMenu, sortMenu, viewSettingsMenu } from './editors';
import { type ActionItem, defaultMenus, gridMenus } from './index';

afterEach(cleanup);

type Made = ReturnType<typeof makeStore>;

/** Items of a list menu, as fancy-menus would ask for them. */
function items(menu: MenuConfig<any, any, any>, made: Made, data: Record<string, unknown> = {}): ActionItem[] {
	return (menu.body as any).source.getItems({ grid: made.store.ctx, ...data });
}

function run(list: ActionItem[], id: string, made: Made): void {
	const item = list.find((i) => i.id === id);
	if (!item?.run) throw new Error(`no runnable item "${id}" in [${list.map((i) => i.id).join(', ')}]`);
	item.run(made.store.ctx, { close: vi.fn() } as any, null);
}

/** Mount a custom menu body the way fancy-menus renders it. */
function body(menu: MenuConfig<any, any, any>, made: Made, data: Record<string, unknown> = {}) {
	const close = vi.fn();
	const el = render((menu.body as any).render({ data: { grid: made.store.ctx, ...data }, close }));
	return { el, close };
}

const idsOf = (list: ActionItem[]) => list.filter((i) => !i.divider).map((i) => i.id);

describe('gridMenus', () => {
	it('registers one config per GridMenu id', () => {
		expect(gridMenus().map((m) => m.id)).toEqual(Object.values(GridMenu));
	});

	it('drops disabled menus, patches with a function and pins the id of a replacement', () => {
		const replacement = { ...defaultMenus[GridMenu.Sort], id: 'mine' };
		const menus = gridMenus({
			[GridMenu.Group]: false,
			[GridMenu.Filter]: (dflt) => ({ ...dflt, group: 'patched' }),
			[GridMenu.Sort]: replacement,
		});
		expect(menus.some((m) => m.id === GridMenu.Group)).toBe(false);
		expect(menus.find((m) => m.id === GridMenu.Filter)!.group).toBe('patched');
		expect(menus.some((m) => m.id === 'mine')).toBe(false);
		expect(menus.find((m) => m.id === GridMenu.Sort)!.body).toBe(replacement.body);
	});
});

describe('column menu', () => {
	it('offers what the property supports', () => {
		const made = makeStore();
		expect(idsOf(items(propertyEditMenu, made, { key: 'points' }))).toEqual([
			'asc',
			'desc',
			'filter',
			'calculate',
			'rename',
			'icon-only',
			'wrap',
			'align-left',
			'align-center',
			'align-right',
			'hide',
		]);
		// Freezing is offered up to `frozen.max` (3) columns; points is the fourth.
		expect(idsOf(items(propertyEditMenu, made, { key: 'tags' }))).toContain('freeze');
		// The primary column cannot be hidden, and is already the frozen edge.
		const primary = idsOf(items(propertyEditMenu, made, { key: 'name' }));
		expect(primary).not.toContain('hide');
		expect(primary).toContain('unfreeze');
		// Only groupable kinds get "Group by".
		expect(idsOf(items(propertyEditMenu, made, { key: 'status' }))).toContain('group');
		expect(idsOf(items(propertyEditMenu, made, { key: 'points' }))).not.toContain('group');
	});

	it('renames a column for this view, shows it as an icon, and wraps it', () => {
		const made = makeStore();
		const { store } = made;
		const el = render(withStore(store, <GridView />));
		const head = () => el.querySelector<HTMLElement>('.fg-head-cell[data-key="points"]')!;
		act(() => run(items(propertyEditMenu, made, { key: 'points' }), 'rename', made));
		const input = head().querySelector<HTMLInputElement>('.fg-head-rename')!;
		expect(input.value).toBe('Points');
		input.value = 'Estimate';
		press(input, 'Enter');
		expect(store.view.properties.find((p) => p.key === 'points')!.label).toBe('Estimate');
		expect(head().querySelector('.fg-head-name')!.textContent).toBe('Estimate');
		// The property itself keeps its name; another view does not see the label.
		expect(store.getProperty('points')!.name).toBe('Points');
		// Escape keeps it; clearing it, or giving the property's own name, removes it.
		act(() => run(items(propertyEditMenu, made, { key: 'points' }), 'rename', made));
		press(head().querySelector('.fg-head-rename')!, 'Escape');
		expect(store.columnLabel('points')).toBe('Estimate');
		act(() => run(items(propertyEditMenu, made, { key: 'points' }), 'rename', made));
		const again = head().querySelector<HTMLInputElement>('.fg-head-rename')!;
		again.value = ' Points ';
		press(again, 'Enter');
		expect(store.view.properties.find((p) => p.key === 'points')!.label).toBeUndefined();

		act(() => run(items(propertyEditMenu, made, { key: 'points' }), 'icon-only', made));
		expect(head().querySelector('.fg-head-name[data-icon-only]')).not.toBeNull();
		expect(head().getAttribute('title')).toBe('Points');
		act(() => run(items(propertyEditMenu, made, { key: 'name' }), 'wrap', made));
		const row = el.querySelector<HTMLElement>('.fg-body > .fg-row[data-line]')!;
		expect(row.querySelector('[data-key="name"]')!.hasAttribute('data-wrap')).toBe(true);
		expect(row.querySelector('[data-key="points"]')!.hasAttribute('data-wrap')).toBe(false);
		// Wrapping rows are measured, not fixed.
		expect(row.style.height).toBe('');
	});

	it('loses the entries of features that are off', () => {
		const made = makeStore({
			features: {
				sorting: false,
				filtering: false,
				grouping: false,
				aggregates: false,
				frozen: false,
				columnVisibility: false,
				columnRename: false,
				wrap: false,
			},
		});
		expect(idsOf(items(propertyEditMenu, made, { key: 'status' }))).toEqual([
			'icon-only',
			'align-left',
			'align-center',
			'align-right',
		]);
	});

	it('sorts, toggles the same direction off, and replaces when multi-sort is off', () => {
		const made = makeStore();
		run(items(propertyEditMenu, made, { key: 'points' }), 'desc', made);
		expect(made.store.view.sorts).toMatchObject([{ key: 'points', direction: SortDirection.Desc }]);
		expect(items(propertyEditMenu, made, { key: 'points' }).find((i) => i.id === 'desc')!.checked).toBe(true);
		run(items(propertyEditMenu, made, { key: 'name' }), 'asc', made);
		expect(made.store.view.sorts.map((s) => s.key)).toEqual(['points', 'name']);
		run(items(propertyEditMenu, made, { key: 'points' }), 'desc', made);
		expect(made.store.view.sorts.map((s) => s.key)).toEqual(['name']);

		const single = makeStore({ features: { sorting: { multi: false } } });
		run(items(propertyEditMenu, single, { key: 'points' }), 'asc', single);
		run(items(propertyEditMenu, single, { key: 'name' }), 'asc', single);
		expect(single.store.view.sorts.map((s) => s.key)).toEqual(['name']);
	});

	it('adds a filter rule and opens its editor', () => {
		const made = makeStore();
		run(items(propertyEditMenu, made, { key: 'points' }), 'filter', made);
		const [rule] = flattenRules(made.store.view.filter);
		expect(rule).toMatchObject({ key: 'points', condition: FilterCondition.Equal });
		expect(made.openMenu.mock.calls[0]![0]).toBe(GridMenu.FilterValue);
		expect(made.openMenu.mock.calls[0]![2].ruleId).toBe(rule!.id);
	});

	it('groups, aligns, freezes and hides', () => {
		const made = makeStore();
		const { store } = made;
		run(items(propertyEditMenu, made, { key: 'status' }), 'group', made);
		expect(store.view.groupBy?.key).toBe('status');
		run(items(propertyEditMenu, made, { key: 'status' }), 'group', made);
		expect(store.view.groupBy).toBeUndefined();

		run(items(propertyEditMenu, made, { key: 'points' }), 'align-center', made);
		expect(store.view.properties.find((p) => p.key === 'points')!.align).toBe(Align.Center);

		run(items(propertyEditMenu, made, { key: 'status' }), 'freeze', made);
		expect(store.view.frozenCount).toBe(2);
		run(items(propertyEditMenu, made, { key: 'status' }), 'unfreeze', made);
		expect(store.view.frozenCount).toBe(0);

		run(items(propertyEditMenu, made, { key: 'tags' }), 'hide', made);
		expect(store.layout.columns.map((c) => c.key)).not.toContain('tags');
		// A hidden column has no menu.
		expect(items(propertyEditMenu, made, { key: 'tags' })).toEqual([]);
	});
});

describe('aggregate, group and row menus', () => {
	it('lists the aggregates of the property and applies the pick', () => {
		const made = makeStore();
		const list = items(aggregateMenu, made, { key: 'points' });
		expect(list[0]).toMatchObject({ id: AggregateKind.None, checked: true });
		expect(idsOf(list)).toContain(AggregateKind.Sum);
		expect(idsOf(items(aggregateMenu, made, { key: 'name' }))).not.toContain(AggregateKind.Sum);
		run(list, AggregateKind.Sum, made);
		expect(made.store.aggregateValue('points', AggregateKind.Sum)).toBe(30);
		expect(made.closeMenus).toHaveBeenCalled();
		expect(items(aggregateMenu, made, { key: 'points' }).find((i) => i.id === AggregateKind.Sum)!.checked).toBe(
			true
		);
	});

	it('offers groupable properties and "No grouping"', () => {
		const made = makeStore();
		const list = items(groupMenu, made);
		expect(idsOf(list)).toEqual(['__none__', 'status', 'tags', 'due', 'done']);
		expect(list[0]!.checked).toBe(true);
		run(list, 'tags', made);
		expect(made.store.view.groupBy?.key).toBe('tags');
		run(items(groupMenu, made), '__none__', made);
		expect(made.store.view.groupBy).toBeUndefined();
	});

	it('offers the date span and group order of the grouped view, and regroups with them', () => {
		const made = makeStore();
		const { store } = made;
		run(items(groupMenu, made), 'status', made);
		// Not a date: only the order.
		expect(idsOf(items(groupMenu, made)).slice(5)).toEqual([
			's-order',
			`order:${GroupOrder.Manual}`,
			`order:${GroupOrder.CountAsc}`,
			`order:${GroupOrder.CountDesc}`,
			'hide-empty',
		]);
		run(items(groupMenu, made), `order:${GroupOrder.CountDesc}`, made);
		const counts = store.getState().groups!.map((g) => g.count);
		expect(counts).toEqual([...counts].sort((a, b) => b - a));

		run(items(groupMenu, made), 'due', made);
		// The order mode belongs to the view and stays; the bucket starts at the day.
		expect(store.view.groupBy).toMatchObject({
			key: 'due',
			orderMode: GroupOrder.CountDesc,
		});
		expect(store.view.groupBy?.dateBucket).toBeUndefined();
		const list = items(groupMenu, made);
		expect(list.find((i) => i.id === `bucket:${DateBucket.Day}`)!.checked).toBe(true);
		const days = store.getState().groups!.length;
		store.toggleGroup(store.getState().groups![0]!.id);
		run(list, `bucket:${DateBucket.Month}`, made);
		expect(store.view.groupBy).toMatchObject({ dateBucket: DateBucket.Month, collapsed: [] });
		expect(store.getState().groups!.length).toBeLessThan(days);
	});

	it('offers lanes on a board, by properties a card has one value of', () => {
		const made = makeStore({
			views: {
				initial: [
					{
						id: 'v',
						name: 'B',
						kind: ViewKind.Board,
						groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
					},
				],
			},
		});
		const lanes = () => idsOf(items(groupMenu, made)).filter((id) => id.startsWith('lane:'));
		expect(lanes()).toEqual(['lane:', 'lane:done']);
		run(items(groupMenu, made), 'lane:done', made);
		expect(made.store.view.groupBy!.laneKey).toBe('done');
		// Grouping by another property keeps the lanes, unless it is the lane property.
		made.store.setGroupBy('tags');
		expect(made.store.view.groupBy!.laneKey).toBe('done');
		made.store.setGroupBy('done');
		expect(made.store.view.groupBy!.laneKey).toBeUndefined();

		run(items(groupMenu, made), 'hide-empty', made);
		expect(made.store.view.groupBy!.hideEmpty).toBe(true);
		expect(lanes()).toEqual(['lane:', 'lane:status']);
		// Not on other layouts, nor with the feature off.
		made.store.setViewKind(ViewKind.Grid);
		expect(lanes()).toEqual([]);
		const off = makeStore({
			features: { grouping: { lanes: false } },
			views: { initial: [{ id: 'v', name: 'B', kind: ViewKind.Board }] },
		});
		expect(idsOf(items(groupMenu, off)).filter((id) => id.startsWith('lane:'))).toEqual([]);
	});

	it('hides a group option offered once or not at all', () => {
		const made = makeStore({ features: { grouping: { dateBuckets: [DateBucket.Month], orders: [] } } });
		run(items(groupMenu, made), 'due', made);
		expect(idsOf(items(groupMenu, made))).toEqual(['__none__', 'status', 'tags', 'due', 'done', 'hide-empty']);
		// What a feature list leaves out cannot be set either.
		made.store.setGroupOptions({ dateBucket: DateBucket.Year, orderMode: GroupOrder.CountAsc });
		expect(made.store.view.groupBy?.dateBucket).toBeUndefined();
	});

	it('deletes the clicked row, or the whole selection when it is part of it', async () => {
		const made = makeStore();
		expect(idsOf(items(rowContextMenu, made, { recordId: 'a' }))).toEqual(['delete']);
		run(items(rowContextMenu, made, { recordId: 'a' }), 'delete', made);
		await act(async () => {});
		expect(made.store.records.map((r) => r.id)).toEqual(['b', 'c', 'd', 'e', 'f']);

		made.store.setSelection(['b', 'c']);
		const list = items(rowContextMenu, made, { recordId: 'c' });
		expect(list.find((i) => i.id === 'delete')!.name).toBe('Delete (2)');
		run(list, 'delete', made);
		await act(async () => {});
		expect(made.store.records.map((r) => r.id)).toEqual(['d', 'e', 'f']);
	});

	it('offers Open when the host handles it, and says so when there is nothing to do', () => {
		const onRecordOpen = vi.fn();
		const made = makeStore({ lifecycle: { onRecordOpen } });
		const list = items(rowContextMenu, made, { recordId: 'b' });
		expect(idsOf(list)).toEqual(['open', 'delete']);
		run(list, 'open', made);
		expect(onRecordOpen.mock.calls[0]![0].id).toBe('b');

		const readonly = makeStore({ features: { editing: false } });
		expect(items(rowContextMenu, readonly, { recordId: 'b' })).toMatchObject([{ section: true }]);
	});

	it('lists every non-hidden property for the column list, primary flagged', () => {
		const made = makeStore();
		made.store.updateColumn('tags', { visible: false });
		const list = items(propertyListMenu as MenuConfig<any, any, any>, made) as unknown as Array<
			Record<string, unknown>
		>;
		expect(list.map((i) => i.id)).toEqual([
			'name',
			'status',
			'tags',
			'points',
			'due',
			'done',
			'fg-divider',
			'fg-filter-row',
		]);
		expect(list.find((i) => i.id === 'tags')!.visible).toBe(false);
		expect(list.find((i) => i.id === 'name')!.primary).toBe(true);
	});

	it('ends with the filter-row switch, which the feature or a non-grid view removes', () => {
		const made = makeStore();
		const list = () =>
			items(propertyListMenu as MenuConfig<any, any, any>, made) as unknown as Array<Record<string, unknown>>;
		const toggle = () => list().find((i) => i.filterRow);
		expect(toggle()!.visible).toBe(false);
		made.store.showFilterRow(true);
		expect(toggle()!.visible).toBe(true);
		const row = (propertyListMenu.body as any).rows.find((r: any) => r.match?.(toggle()));
		row.onSwitch(toggle(), false, { data: { grid: made.store.ctx } });
		expect(made.store.filterRowVisible).toBe(false);

		expect(
			items(propertyListMenu as MenuConfig<any, any, any>, makeStore({ features: { filterRow: false } })).length
		).toBe(6);
		expect(
			items(propertyListMenu as MenuConfig<any, any, any>, makeStore({ features: { filtering: false } })).length
		).toBe(6);
	});
});

describe('filter menu', () => {
	it('adds, edits and removes rules', () => {
		const made = makeStore();
		const { el } = body(filterMenu, made);
		expect(el.querySelector('.fg-menu-hint')!.textContent).toBe('No filters applied to this view.');
		click(byText(el, '.fg-menu-action', 'Add filter'));
		expect(flattenRules(made.store.view.filter)).toMatchObject([
			{ key: 'name', condition: FilterCondition.Contains },
		]);

		const selects = () => [...el.querySelectorAll<HTMLSelectElement>('.fg-rule select')];
		change(selects()[0], 'points');
		expect(flattenRules(made.store.view.filter)[0]).toMatchObject({
			key: 'points',
			condition: FilterCondition.Equal,
		});
		change(selects()[1], FilterCondition.Greater);
		change(el.querySelector('.fg-rule-value input'), '5');
		expect(made.store.records.map((r) => r.id)).toEqual(['b', 'f']);

		// A condition without a value drops the value field.
		change(selects()[1], FilterCondition.Empty);
		expect(el.querySelector('.fg-rule-value input')).toBeNull();
		expect(made.store.records.map((r) => r.id)).toEqual(['c']);

		click(el.querySelector('.fg-rule .fg-menu-remove'));
		expect(made.store.view.filter.rules).toEqual([]);
	});

	it('compares with now or a context value, which the host can change', () => {
		const made = makeStore({ filterContext: { due: '2026-03-12' } });
		const { store } = made;
		const { el } = body(filterMenu, made);
		click(byText(el, '.fg-menu-action', 'Add filter'));
		change(el.querySelector('.fg-rule select'), 'due');
		const source = () => el.querySelector<HTMLSelectElement>('select[aria-label="Compare with"]');
		expect([...source()!.options].map((o) => o.textContent)).toEqual(['Value', 'Now', 'Context']);

		change(source(), FilterRefKind.Now);
		change(el.querySelectorAll('.fg-rule select')[1], FilterCondition.Less);
		expect(flattenRules(store.view.filter)[0]).toMatchObject({
			ref: { kind: FilterRefKind.Now },
			value: undefined,
		});
		// Every dated fixture lies before today.
		expect(store.records.map((r) => r.id)).toEqual(['a', 'b', 'd', 'e', 'f']);
		expect(el.querySelector('.fg-rule input')).toBeNull();

		change(source(), FilterRefKind.Context);
		change(el.querySelectorAll('.fg-rule select')[1], FilterCondition.Equal);
		expect(flattenRules(store.view.filter)[0]).toMatchObject({ ref: { kind: FilterRefKind.Context, key: 'due' } });
		expect(store.records.map((r) => r.id)).toEqual(['b']);
		// The host moves on to another day: the view reloads with it.
		act(() => store.setConfig({ ...store.config, filterContext: { due: '2026-03-10' } }));
		expect(store.records.map((r) => r.id)).toEqual(['a', 'd']);

		change(source(), 'value');
		expect(flattenRules(store.view.filter)[0]!.ref).toBeUndefined();
		expect(el.querySelector('.fg-rule input[type="date"]')).not.toBeNull();
	});

	it('offers another property of the same kind, and no source switch when refs are off', () => {
		const props = [...properties, { key: 'start', kind: PropertyKind.Date, name: 'Start' }];
		const made = makeStore({ properties: props as any });
		const { el } = body(filterMenu, made);
		click(byText(el, '.fg-menu-action', 'Add filter'));
		change(el.querySelector('.fg-rule select'), 'due');
		change(el.querySelector('select[aria-label="Compare with"]'), FilterRefKind.Property);
		const key = el.querySelector<HTMLSelectElement>('select[aria-label="Property"]')!;
		expect([...key.options].map((o) => o.textContent)).toEqual(['Start']);
		expect(flattenRules(made.store.view.filter)[0]!.ref).toEqual({ kind: FilterRefKind.Property, key: 'start' });
		cleanup();

		const off = makeStore({ features: { filtering: { refs: false } }, filterContext: { x: 1 } });
		const menu = body(filterMenu, off).el;
		click(byText(menu, '.fg-menu-action', 'Add filter'));
		change(menu.querySelector('.fg-rule select'), 'due');
		expect(menu.querySelector('select[aria-label="Compare with"]')).toBeNull();
	});

	it('switches between And and Or from the second rule', () => {
		const made = makeStore();
		const { el } = body(filterMenu, made);
		click(byText(el, '.fg-menu-action', 'Add filter'));
		expect(el.querySelector('.fg-rule-prefix select')).toBeNull();
		click(byText(el, '.fg-menu-action', 'Add filter'));
		click(byText(el, '.fg-menu-action', 'Add filter'));
		expect(texts(el, '.fg-rule-prefix').map((t) => t.slice(0, 5))).toEqual(['Where', 'AndOr', 'And']);
		change(el.querySelector('.fg-rule-prefix select'), FilterOperator.Or);
		expect(made.store.view.filter.operator).toBe(FilterOperator.Or);
		expect(texts(el, '.fg-rule-prefix')[2]).toBe('Or');
	});

	it('builds a nested group with its own operator and rules', () => {
		const made = makeStore();
		const { el } = body(filterMenu, made);
		click(byText(el, '.fg-menu-action', 'Add filter'));
		click(byText(el, '.fg-menu-action', 'Add group'));
		const group = () => made.store.view.filter.rules[1] as FilterGroup;
		expect(group()).toMatchObject({ operator: FilterOperator.Or, rules: [{ key: 'name' }] });

		// "Add filter" inside the frame extends the group, not the root.
		click(el.querySelector('.fg-rule-group .fg-menu-action'));
		expect(group().rules).toHaveLength(2);
		expect(made.store.view.filter.rules).toHaveLength(2);
		// One level only: the frame offers no "Add group".
		expect(byText(el.querySelector('.fg-rule-group')!, '.fg-menu-action', 'Add group')).toBeUndefined();

		change(el.querySelector('.fg-rule-group .fg-rule-prefix select'), FilterOperator.And);
		expect(group().operator).toBe(FilterOperator.And);
		expect(made.store.view.filter.operator).toBe(FilterOperator.And);

		// Removing an inner rule keeps the group; the group's own × removes it whole.
		click(el.querySelector('.fg-rule-group .fg-rule .fg-menu-remove'));
		expect(group().rules).toHaveLength(1);
		click(el.querySelector('.fg-rule[data-group] > .fg-menu-remove'));
		expect(made.store.view.filter.rules).toHaveLength(1);
		expect(el.querySelector('.fg-rule-group')).toBeNull();
	});

	it('filters with a nested group: done AND (name has "item" OR points > 5)', () => {
		const made = makeStore();
		made.store.setFilter({
			id: 'root',
			operator: FilterOperator.And,
			rules: [
				{ id: 'r1', key: 'done', condition: FilterCondition.Equal, value: true },
				{
					id: 'g',
					operator: FilterOperator.Or,
					rules: [
						{ id: 'r2', key: 'name', condition: FilterCondition.Contains, value: 'docs' },
						{ id: 'r3', key: 'points', condition: FilterCondition.Greater, value: 5 },
					],
				},
			],
		});
		expect(made.store.records.map((r) => r.id)).toEqual(['c', 'f']);
		const { el } = body(filterMenu, made);
		expect(el.querySelectorAll('.fg-rule-group .fg-rule')).toHaveLength(2);
		click(byText(el, '.fg-menu-action', 'Clear all'));
		expect(made.store.records).toHaveLength(6);
	});

	it('keeps stored groups editable but offers no new ones when nesting is off', () => {
		const made = makeStore({ features: { filtering: { nested: false } } });
		const { el } = body(filterMenu, made);
		expect(byText(el, '.fg-menu-action', 'Add group')).toBeUndefined();
		act(() =>
			made.store.setFilter({
				id: 'root',
				operator: FilterOperator.And,
				rules: [{ id: 'g', operator: FilterOperator.Or, rules: [] }],
			})
		);
		expect(el.querySelector('.fg-rule-group .fg-menu-hint')!.textContent).toBe('This group has no filters yet.');
		click(el.querySelector('.fg-rule-group .fg-menu-action'));
		expect(flattenRules(made.store.view.filter)).toHaveLength(1);
	});

	it('edits one rule from its chip and closes when the rule is gone', () => {
		const made = makeStore();
		made.store.setFilter({
			id: 'root',
			operator: FilterOperator.And,
			rules: [{ id: 'r1', key: 'status', condition: FilterCondition.AnyOf, value: [] }],
		});
		const { el, close } = body(filterValueMenu, made, { ruleId: 'r1' });
		click(byText(el, '.fg-menu-tag', 'Done'));
		expect(made.store.records.map((r) => r.id)).toEqual(['c', 'f']);
		expect(byText(el, '.fg-menu-tag', 'Done')!.getAttribute('aria-pressed')).toBe('true');
		click(el.querySelector('.fg-menu-remove'));
		expect(made.store.view.filter.rules).toEqual([]);
		expect(close).toHaveBeenCalled();
	});
});

describe('sort menu', () => {
	it('adds sorts on unused properties, flips direction and clears', () => {
		const made = makeStore();
		const { el } = body(sortMenu, made);
		click(byText(el, '.fg-menu-action', 'Add sort'));
		click(byText(el, '.fg-menu-action', 'Add sort'));
		expect(made.store.view.sorts.map((s) => s.key)).toEqual(['name', 'status']);
		// A property already sorted on is not offered to the other rule.
		const second = el.querySelectorAll<HTMLSelectElement>('.fg-rule select')[1]!;
		expect([...second.options].map((o) => o.value)).not.toContain('name');

		change(el.querySelector('.fg-rule select'), 'points');
		click(byText(el, '.fg-segmented button', 'Z → A'));
		expect(made.store.view.sorts[0]).toMatchObject({ key: 'points', direction: SortDirection.Desc });
		expect(made.store.records[0]!.id).toBe('f');

		click(el.querySelector('.fg-rule .fg-menu-remove'));
		expect(made.store.view.sorts.map((s) => s.key)).toEqual(['status']);
		click(byText(el, '.fg-menu-action', 'Clear all'));
		expect(made.store.view.sorts).toEqual([]);
	});

	it('allows a single sort when multi-sort is off', () => {
		const made = makeStore({ features: { sorting: { multi: false } } });
		const { el } = body(sortMenu, made);
		click(byText(el, '.fg-menu-action', 'Add sort'));
		expect(byText(el, '.fg-menu-action', 'Add sort')).toBeUndefined();
	});
});

describe('view settings menu', () => {
	const open = (made: Made) => body(viewSettingsMenu, made, { viewId: made.store.view.id });

	it('renames on Enter and ignores an empty name', () => {
		const made = makeStore();
		const { el, close } = open(made);
		const input = el.querySelector<HTMLInputElement>('.fg-menu-field input')!;
		change(input, 'Sprint');
		press(input, 'Enter');
		expect(made.store.view.name).toBe('Sprint');
		expect(close).toHaveBeenCalled();
		change(input, '   ');
		act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
		expect(made.store.view.name).toBe('Sprint');
	});

	it('switches layout; a board picks a property to group by', () => {
		const made = makeStore();
		const { el } = open(made);
		expect(texts(el, '.fg-segmented[data-fill] button')).toEqual([
			'Grid',
			'List',
			'Board',
			'Gallery',
			'Chart',
			'Graph',
			'Calendar',
			'Timeline',
		]);
		expect(byText(el, '.fg-menu-row span', 'Row height')).toBeDefined();

		click(byText(el, '.fg-segmented button', 'Board'));
		expect(made.store.view.kind).toBe(ViewKind.Board);
		expect(made.store.view.groupBy?.key).toBe('status');
		// Table-only settings make way for the card ones.
		expect(byText(el, '.fg-menu-row span', 'Row height')).toBeUndefined();
		expect(byText(el, '.fg-menu-row span', 'Card size')).toBeDefined();
		click(byText(el, '.fg-segmented button', 'Large'));
		expect(made.store.view.card?.size).toBe(CardSize.Large);

		click(byText(el, '.fg-segmented button', 'List'));
		expect(made.store.view.kind).toBe(ViewKind.List);
		expect(byText(el, '.fg-menu-row span', 'Card size')).toBeUndefined();
	});

	it('offers a cover only in the gallery, from file and link properties', () => {
		const made = makeStore({
			properties: [
				...makeStore().config.properties,
				{ key: 'shots', kind: PropertyKind.File, name: 'Shots' },
				{ key: 'site', kind: PropertyKind.Url, name: 'Site' },
			],
		});
		const { el } = open(made);
		click(byText(el, '.fg-segmented button', 'Gallery'));
		const select = el.querySelector<HTMLSelectElement>('.fg-menu-row select')!;
		expect([...select.options].map((o) => o.textContent)).toEqual(['None', 'Shots', 'Site']);
		change(select, 'shots');
		expect(made.store.view.card).toMatchObject({
			size: CardSize.Medium,
			cover: CardCover.Property,
			coverKey: 'shots',
		});
		change(select, CardCover.None);
		expect(made.store.view.card?.cover).toBe(CardCover.None);
	});

	it('offers a computed cover, its shape, and the property names on cards', () => {
		const made = makeStore({
			views: { cards: { getCover: () => 'data:image/png;base64,', coverLabel: 'First image' } },
		});
		const { el } = open(made);
		click(byText(el, '.fg-segmented button', 'Gallery'));
		const select = el.querySelector<HTMLSelectElement>('.fg-menu-row select')!;
		// Unset with getCover: the computed cover is the default.
		expect([...select.options].map((o) => o.textContent)).toEqual(['None', 'First image']);
		expect(select.value).toBe(CardCover.Computed);
		click(byText(el, '.fg-segmented button', 'Square'));
		expect(made.store.view.card?.aspect).toBe(CardAspect.Square);
		click(byText(el, '.fg-segmented button', 'Fixed'));
		expect(made.store.view.card?.aspect).toBeUndefined();
		const labels = [...el.querySelectorAll('.fg-menu-row')].find((r) =>
			r.textContent?.startsWith('Property names')
		)!;
		click(labels.querySelector('[role="switch"]'));
		expect(made.store.view.card?.hideLabels).toBe(true);
		change(select, CardCover.None);
		expect(texts(el, '.fg-menu-row > span').includes('Cover shape')).toBe(false);
	});

	it('limits layouts to `views.kinds`, hides the picker for one, and drops Board without grouping', () => {
		const two = makeStore({ features: { views: { kinds: [ViewKind.Grid, ViewKind.Gallery] } } });
		expect(texts(open(two).el, '.fg-segmented[data-fill] button')).toEqual(['Grid', 'Gallery']);
		two.store.setViewKind(ViewKind.List);
		expect(two.store.view.kind).toBe(ViewKind.Grid);

		const one = makeStore({ features: { views: { kinds: [ViewKind.Grid] } } });
		expect(open(one).el.querySelector('.fg-segmented[data-fill]')).toBeNull();

		const flat = makeStore({ features: { grouping: false } });
		expect(texts(open(flat).el, '.fg-segmented[data-fill] button')).toEqual([
			'Grid',
			'List',
			'Gallery',
			'Chart',
			'Graph',
			'Calendar',
			'Timeline',
		]);
	});

	it('offers every host layout of views.custom under its own label, and switches between them', () => {
		const made = makeStore({
			views: {
				custom: {
					calendar: { label: 'Calendar', render: () => null },
					timeline: { label: 'Timeline', render: () => null },
				},
			},
			features: { views: { kinds: [ViewKind.Grid, ViewKind.Custom] } },
		});
		const { el } = open(made);
		expect(texts(el, '.fg-segmented[data-fill] button')).toEqual(['Grid', 'Calendar', 'Timeline']);
		click(byText(el, '.fg-segmented[data-fill] button', 'Timeline'));
		expect(made.store.view).toMatchObject({ kind: ViewKind.Custom, customId: 'timeline' });
		made.store.setViewKind(ViewKind.Custom, made.store.view.id, 'calendar');
		expect(made.store.view.customId).toBe('calendar');
		made.store.setViewKind(ViewKind.Grid);
		expect(made.store.view.customId).toBeUndefined();
	});

	it('lists the custom layout under its label when a renderer is configured', () => {
		const made = makeStore({ views: { custom: { label: 'Timeline', render: () => null } } });
		expect(texts(open(made).el, '.fg-segmented[data-fill] button')).toEqual([
			'Grid',
			'List',
			'Board',
			'Gallery',
			'Chart',
			'Graph',
			'Calendar',
			'Timeline',
			'Timeline',
		]);
	});

	it('duplicates and deletes, never the last view', () => {
		const made = makeStore();
		const first = open(made);
		expect(byText(first.el, '.fg-menu-action', 'Delete')).toBeUndefined();
		click(byText(first.el, '.fg-menu-action', 'Duplicate'));
		expect(made.store.getState().views.map((v) => v.name)).toEqual(['All', 'All 2']);
		expect(first.close).toHaveBeenCalled();

		const second = open(made);
		click(byText(second.el, '.fg-menu-action', 'Delete'));
		expect(made.store.getState().views.map((v) => v.name)).toEqual(['All']);
	});
});

describe('select cell menu', () => {
	it('sets a single option and closes; picking it again clears', () => {
		const made = makeStore();
		const first = body(cellSelectMenu, made, { recordId: 'b', key: 'status' });
		expect(texts(first.el, '.fg-menu-option')).toEqual(['To do', 'Doing', 'Done']);
		expect(first.el.querySelector('[aria-selected="true"]')!.textContent).toBe('To do');
		click(byText(first.el, '.fg-menu-option', 'Done'));
		expect(made.store.getRecord('b')!.status).toBe('done');
		expect(first.close).toHaveBeenCalled();

		const second = body(cellSelectMenu, made, { recordId: 'b', key: 'status' });
		click(byText(second.el, '.fg-menu-option', 'Done'));
		expect(made.store.getRecord('b')!.status).toBeNull();
	});

	it('toggles several options and stays open for a multi-select', () => {
		const made = makeStore();
		const { el, close } = body(cellSelectMenu, made, { recordId: 'c', key: 'tags' });
		click(byText(el, '.fg-menu-option', 'UI'));
		click(byText(el, '.fg-menu-option', 'API'));
		expect(made.store.getRecord('c')!.tags).toEqual(['ui', 'api']);
		click(byText(el, '.fg-menu-option', 'UI'));
		expect(made.store.getRecord('c')!.tags).toEqual(['api']);
		expect(close).not.toHaveBeenCalled();
	});

	it('filters by the typed text and picks with the keyboard', () => {
		const made = makeStore();
		const { el } = body(cellSelectMenu, made, { recordId: 'c', key: 'status', filter: 'do' });
		expect(texts(el, '.fg-menu-option')).toEqual(['To do', 'Doing', 'Done']);
		change(el.querySelector('.fg-menu-search input'), 'doi');
		expect(texts(el, '.fg-menu-option')).toEqual(['Doing']);
		press(el.querySelector('.fg-menu-search input'), 'Enter');
		expect(made.store.getRecord('c')!.status).toBe('doing');
		change(el.querySelector('.fg-menu-search input'), 'zzz');
		expect(el.querySelector('.fg-menu-empty')!.textContent).toBe('Nothing found');
	});
});

describe('chart and graph settings', () => {
	const openFor = (kind: ViewKind, overrides = {}) => {
		const made = makeStore({ views: { initial: [{ id: 'v', name: 'V', kind }] }, ...overrides });
		const { el } = body(viewSettingsMenu, made, { viewId: 'v' });
		return { ...made, el };
	};
	const select = (el: HTMLElement, label: string) =>
		el.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);

	it('edits a chart: type, categories, values with their aggregate, split and switches', () => {
		const { el, store } = openFor(ViewKind.Chart);
		expect(store.view.chart).toMatchObject({ kind: ChartKind.Bar, xKey: 'status', aggregate: AggregateKind.Sum });
		expect(select(el, 'Calculate')).toBeNull();
		change(select(el, 'Values'), 'points');
		expect(select(el, 'Calculate')).not.toBeNull();
		change(select(el, 'Calculate'), AggregateKind.Average);
		change(select(el, 'Split by'), 'tags');
		expect(store.view.chart).toMatchObject({ yKey: 'points', aggregate: AggregateKind.Average, seriesKey: 'tags' });

		// The split property cannot also be the category.
		change(select(el, 'Categories'), 'tags');
		expect(store.view.chart).toMatchObject({ xKey: 'tags', seriesKey: undefined });
		change(select(el, 'Categories'), 'due');
		change(select(el, 'Group dates by'), DateBucket.Year);
		expect(store.view.chart!.dateBucket).toBe(DateBucket.Year);

		change(select(el, 'Chart type'), ChartKind.Donut);
		expect(select(el, 'Split by')).toBeNull();
		click(el.querySelector('[role="switch"][aria-label="Legend"]'));
		expect(store.view.chart).toMatchObject({ kind: ChartKind.Donut, showLegend: false });
		// No custom renderer, so no custom type.
		expect(texts(el, 'select[aria-label="Chart type"] option')).not.toContain('Custom');
	});

	it('offers the custom chart type under its label when a renderer is configured', () => {
		const { el } = openFor(ViewKind.Chart, {
			views: { initial: [{ id: 'v', kind: ViewKind.Chart }], chart: { label: 'Funnel', render: () => null } },
		});
		expect(texts(el, 'select[aria-label="Chart type"] option')).toContain('Funnel');
	});

	it('edits a graph: link properties, colour and labels', () => {
		const { el, store } = openFor(ViewKind.Graph);
		expect(store.view.graph).toEqual({ linkKeys: ['status', 'tags'], colorKey: undefined, showLabels: true });
		click(el.querySelector('[role="switch"][aria-label="Status"]'));
		expect(store.view.graph!.linkKeys).toEqual(['tags']);
		click(el.querySelector('[role="switch"][aria-label="Status"]'));
		expect(store.view.graph!.linkKeys).toEqual(['status', 'tags']);
		change(select(el, 'Colour by'), 'status');
		click(el.querySelector('[role="switch"][aria-label="Labels"]'));
		expect(store.view.graph).toMatchObject({ colorKey: 'status', showLabels: false });
	});

	it('edits a calendar: date, end and the first day of the week', () => {
		const props = [
			...properties,
			{ key: 'start', kind: PropertyKind.Date, name: 'Start', weekStart: 0 },
		] as typeof properties;
		const { el, store } = openFor(ViewKind.Calendar, { properties: props });
		expect(store.view.calendar).toMatchObject({ dateKey: 'due', endKey: undefined, range: CalendarRange.Month });
		expect(texts(el, 'select[aria-label="End date"] option')).toEqual(['None (one day)', 'Start']);
		expect(select(el, 'Week starts on')!.value).toBe('1');
		change(select(el, 'Date'), 'start');
		// The end cannot be the date itself; the week now starts where Start's does.
		expect(texts(el, 'select[aria-label="End date"] option')).toEqual(['None (one day)', 'Due']);
		expect(select(el, 'Week starts on')!.value).toBe('0');
		change(select(el, 'End date'), 'due');
		change(select(el, 'Week starts on'), '3');
		expect(store.view.calendar).toEqual({
			dateKey: 'start',
			endKey: 'due',
			range: CalendarRange.Month,
			weekStart: 3,
		});
		expect(store.calendarWeekStart).toBe(3);
	});

	it('edits a timeline: dates, sections, colour, arrows and switches', () => {
		const props = [
			...properties,
			{ key: 'start', kind: PropertyKind.Date, name: 'Start' },
			{ key: 'blockedBy', kind: PropertyKind.Reference, name: 'Blocked by', options: [] },
		] as typeof properties;
		const { el, store } = openFor(ViewKind.Timeline, { properties: props });
		expect(store.view.timeline).toMatchObject({ startKey: 'due', endKey: undefined, scale: TimelineScale.Week });
		change(select(el, 'Start date'), 'start');
		change(select(el, 'End date'), 'due');
		change(select(el, 'Sections by'), 'status');
		change(select(el, 'Colour by'), 'status');
		change(select(el, 'Arrows from'), 'blockedBy');
		// Only single-valued kinds that may group make sections; only selects colour.
		expect(texts(el, 'select[aria-label="Sections by"] option')).not.toContain('Tags');
		expect(texts(el, 'select[aria-label="Colour by"] option')).toEqual(['None', 'Status']);
		click(el.querySelector('[role="switch"][aria-label="Shade weekends"]'));
		expect(store.view.timeline).toMatchObject({
			startKey: 'start',
			endKey: 'due',
			laneKey: 'status',
			colorKey: 'status',
			dependencyKey: 'blockedBy',
			showWeekends: false,
			showToday: true,
		});
		// No sections when grouping is off.
		cleanup();
		const off = openFor(ViewKind.Timeline, { properties: props, features: { grouping: false } });
		expect(select(off.el, 'Sections by')).toBeNull();
	});
});

describe('property editing (lifecycle hooks)', () => {
	const hooks = () => ({
		onPropertyCreate: vi.fn((_request: unknown): string | undefined => 'estimate'),
		onPropertyChangeKind: vi.fn(),
		onPropertyDelete: vi.fn(),
	});

	it('offers nothing without hooks, and only what the hooks allow with them', () => {
		const bare = makeStore();
		expect(idsOf(items(propertyEditMenu, bare, { key: 'points' }))).not.toContain('kind');
		expect(bare.store.canCreateProperty).toBe(false);
		const list = (made: Made) =>
			(items(propertyListMenu as MenuConfig<any, any, any>, made) as unknown as Array<{ id: string }>).map(
				(i) => i.id
			);
		expect(list(bare)).not.toContain('fg-create');

		const lifecycle = hooks();
		const made = makeStore({ lifecycle });
		expect(idsOf(items(propertyEditMenu, made, { key: 'points' })).slice(-3)).toEqual([
			'kind',
			'insert-right',
			'delete-property',
		]);
		// The title stays.
		expect(idsOf(items(propertyEditMenu, made, { key: 'name' }))).not.toContain('delete-property');
		expect(list(made)).toContain('fg-create');
		// Turned off, the hooks are not offered.
		const off = makeStore({ lifecycle, features: { propertyEditing: false } });
		expect(idsOf(items(propertyEditMenu, off, { key: 'points' }))).not.toContain('kind');
		expect(list(off)).not.toContain('fg-create');
	});

	it('changes a kind and deletes through the hooks', async () => {
		const lifecycle = hooks();
		const made = makeStore({
			lifecycle,
			features: { propertyEditing: { kinds: [PropertyKind.Text, PropertyKind.Number] } },
		});
		const kinds = items(propertyKindMenu, made, { key: 'points' });
		expect(kinds.map((k) => [k.id, k.name, !!k.checked])).toEqual([
			[PropertyKind.Text, 'Text', false],
			[PropertyKind.Number, 'Number', true],
		]);
		run(kinds, PropertyKind.Text, made);
		run(items(propertyEditMenu, made, { key: 'points' }), 'delete-property', made);
		await act(async () => {});
		expect(lifecycle.onPropertyChangeKind.mock.calls[0]!.slice(0, 2)).toEqual(['points', PropertyKind.Text]);
		expect(lifecycle.onPropertyDelete.mock.calls[0]![0]).toBe('points');
	});

	it('creates a property from a name and a kind, and shows it after its anchor once it arrives', async () => {
		const lifecycle = hooks();
		const made = makeStore({ lifecycle });
		const { el, close } = body(propertyCreateMenu, made, { afterKey: 'status' });
		change(el.querySelector('input'), 'Estimate');
		click(byText(el, '.fg-menu-option', 'Number'));
		await act(async () => {});
		expect(close).toHaveBeenCalled();
		expect(lifecycle.onPropertyCreate.mock.calls[0]![0]).toEqual({
			name: 'Estimate',
			kind: PropertyKind.Number,
			afterKey: 'status',
		});
		// The host passes the new property in afterwards.
		const columns = () => made.store.view.properties.map((p) => `${p.key}${p.visible ? '' : '-'}`);
		expect(columns()).not.toContain('estimate');
		act(() =>
			made.store.setConfig({
				...made.store.config,
				properties: [
					...made.store.config.properties,
					{ key: 'estimate', kind: PropertyKind.Number, name: 'Estimate' },
				],
			})
		);
		expect(columns()).toEqual(['name', 'status', 'estimate', 'tags', 'points', 'due', 'done']);
		// Removed from properties, it leaves the view.
		act(() =>
			made.store.setConfig({
				...made.store.config,
				properties: made.store.config.properties.filter((p) => p.key !== 'status'),
			})
		);
		expect(columns()).toEqual(['name', 'estimate', 'tags', 'points', 'due', 'done']);
	});

	it('lets Enter create with the highlighted kind and an empty name fall back to the kind', async () => {
		const lifecycle = hooks();
		lifecycle.onPropertyCreate.mockReturnValue(undefined);
		const made = makeStore({ lifecycle });
		const { el } = body(propertyCreateMenu, made);
		press(el.querySelector('input'), 'ArrowDown');
		press(el.querySelector('input'), 'Enter');
		await act(async () => {});
		expect(lifecycle.onPropertyCreate.mock.calls[0]![0]).toEqual({
			name: 'Long text',
			kind: PropertyKind.LongText,
			afterKey: undefined,
		});
	});
});
