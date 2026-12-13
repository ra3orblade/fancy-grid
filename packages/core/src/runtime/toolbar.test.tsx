import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tasks } from '../engine/fixtures';
import { byText, change, cleanup, click, makeStore, press, render, texts, withStore } from '../test/dom';
import {
	FilterCondition,
	FilterOperator,
	GridMenu,
	SortDirection,
	SourceKind,
	ToolbarItemKind,
	ViewKind,
} from '../types/enums';
import type { FilterGroup } from '../types/view';
import { FilterBar, Toolbar } from './toolbar';

afterEach(cleanup);

const mount = (overrides: Parameters<typeof makeStore>[0] = {}) => {
	const made = makeStore(overrides);
	const el = render(
		withStore(
			made.store,
			<>
				<Toolbar />
				<FilterBar />
			</>
		)
	);
	return { ...made, el };
};

const nested: FilterGroup = {
	id: 'root',
	operator: FilterOperator.And,
	rules: [
		{ id: 'r1', key: 'done', condition: FilterCondition.Equal, value: true },
		{
			id: 'g',
			operator: FilterOperator.Or,
			rules: [
				{ id: 'r2', key: 'name', condition: FilterCondition.Contains, value: 'item' },
				{ id: 'r3', key: 'points', condition: FilterCondition.Greater, value: 5 },
			],
		},
	],
};

describe('Toolbar', () => {
	it('shows the default controls and opens their menus', () => {
		const { el, openMenu } = mount();
		expect(texts(el, '.fg-toolbar-side[data-side="right"] .fg-button span:not(.fg-badge)')).toEqual([
			'Filter',
			'Sort',
			'Group',
			'Properties',
			'New',
		]);
		click(byText(el, '.fg-button', 'Filter'));
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.Filter);
		click(byText(el, '.fg-button', 'Sort'));
		click(byText(el, '.fg-button', 'Group'));
		click(byText(el, '.fg-button', 'Properties'));
		expect(openMenu.mock.calls.map((c) => c[0])).toEqual([
			GridMenu.Filter,
			GridMenu.Sort,
			GridMenu.Group,
			GridMenu.PropertyList,
		]);
		// Every menu is handed the grid it belongs to.
		expect(openMenu.mock.calls[0]![2].grid).toBeDefined();
	});

	it('drops the control of every feature that is off', () => {
		const { el } = mount({
			features: {
				filtering: false,
				sorting: false,
				grouping: false,
				columnVisibility: false,
				search: false,
				inlineCreate: false,
				views: false,
			},
		});
		expect(texts(el, '.fg-button span')).toEqual([]);
		expect(el.querySelector('.fg-tabs')).toBeNull();
		expect(el.querySelector('[aria-label="Search"]')).toBeNull();
		// View settings stay: they are not a feature switch.
		expect(el.querySelector('[aria-label="Settings"]')).not.toBeNull();
	});

	it('hides New and Group when the source cannot create or group', () => {
		const { el } = mount({
			source: { kind: SourceKind.Remote, getId: (t) => t.id, query: async () => ({ records: tasks, total: 6 }) },
		});
		expect(byText(el, '.fg-button', 'New')).toBeUndefined();
		expect(byText(el, '.fg-button', 'Group')).toBeUndefined();
		expect(byText(el, '.fg-button', 'Filter')).toBeDefined();
	});

	it('renders nothing when the toolbar is disabled, and custom items when declared', () => {
		expect(mount({ chrome: { toolbar: false } }).el.querySelector('.fg-toolbar')).toBeNull();
		const { el } = mount({
			chrome: {
				toolbar: {
					left: [
						{ kind: ToolbarItemKind.Custom, render: (ctx) => <b className="mine">{ctx.records.length}</b> },
					],
					right: [{ kind: ToolbarItemKind.Filter, label: 'Narrow' }],
				},
			},
		});
		expect(el.querySelector('.mine')!.textContent).toBe('6');
		expect(texts(el, '.fg-button span')).toEqual(['Narrow']);
	});

	it('counts rules, nested ones included, on the Filter button', () => {
		const { el, store } = mount();
		expect(el.querySelector('.fg-badge')).toBeNull();
		act(() => store.setFilter(nested));
		expect(byText(el, '.fg-button', 'Filter3')).toBeDefined();
		act(() => store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]));
		expect(texts(el, '.fg-badge')).toEqual(['3', '1']);
	});

	it('creates a record from New', async () => {
		const { el, store } = mount();
		click(byText(el, '.fg-button', 'New'));
		await act(async () => {});
		expect(store.records).toHaveLength(7);
	});

	it('searches after the debounce and clears on Escape', () => {
		vi.useFakeTimers();
		try {
			const { el, store } = mount({ features: { search: { debounceMs: 50 } } });
			click(el.querySelector('[aria-label="Search"]'));
			const input = el.querySelector<HTMLInputElement>('.fg-search input')!;
			change(input, 'item');
			expect(store.getState().search).toBe('');
			act(() => void vi.advanceTimersByTime(60));
			expect(store.getState().search).toBe('item');
			expect(store.records.map((r) => r.id)).toEqual(['e', 'f']);
			press(input, 'Escape');
			expect(store.getState().search).toBe('');
			expect(el.querySelector('.fg-search')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('view tabs', () => {
	const views = {
		initial: [
			{ id: 'a', name: 'Table' },
			{ id: 'b', name: 'Cards', kind: ViewKind.Gallery },
		],
	};

	it('switches views, and opens settings from the active tab', () => {
		const { el, store, openMenu } = mount({ views });
		expect(texts(el, '.fg-tab')).toEqual(['Table', 'Cards']);
		click(byText(el, '.fg-tab', 'Cards'));
		expect(store.view.id).toBe('b');
		expect(byText(el, '.fg-tab', 'Cards')!.getAttribute('aria-selected')).toBe('true');
		expect(openMenu).not.toHaveBeenCalled();
		click(byText(el, '.fg-tab', 'Cards'));
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.ViewSettings);
		expect(openMenu.mock.calls[0]![2].viewId).toBe('b');
	});

	it('adds a view, unless creating views is off', () => {
		const { el, store } = mount({ views });
		click(el.querySelector('[aria-label="Add view"]'));
		expect(store.getState().views).toHaveLength(3);
		expect(store.view.name).toBe('New view');
		expect(texts(el, '.fg-tab')).toEqual(['Table', 'Cards', 'New view']);

		const off = mount({ views, features: { views: { create: false } } });
		expect(off.el.querySelector('[aria-label="Add view"]')).toBeNull();
	});
});

describe('selection bar', () => {
	it('replaces the toolbar while rows are selected and deletes them', async () => {
		const { el, store } = mount();
		act(() => store.setSelection(['a', 'b']));
		expect(el.querySelector('.fg-selection-count')!.textContent).toBe('2 selected');
		expect(byText(el, '.fg-button', 'Filter')).toBeUndefined();
		click(byText(el, '.fg-button', 'Delete'));
		await act(async () => {});
		expect(store.records.map((r) => r.id)).toEqual(['c', 'd', 'e', 'f']);
		expect(el.querySelector('.fg-selection-bar')).toBeNull();
	});

	it('runs custom actions, honours `hidden`, and can be switched off', () => {
		const onClick = vi.fn();
		const { el, store } = mount({
			chrome: {
				selectionBar: {
					actions: [
						{ id: 'tag', label: 'Tag', onClick },
						{ id: 'never', label: 'Never', hidden: () => true, onClick },
					],
				},
			},
		});
		act(() => store.setSelection(['c']));
		expect(texts(el, '.fg-selection-bar .fg-button')).toEqual(['Tag', 'Deselect']);
		click(byText(el, '.fg-button', 'Tag'));
		expect(onClick.mock.calls[0]![0]).toEqual(['c']);
		click(byText(el, '.fg-button', 'Deselect'));
		expect(store.getState().selection).toEqual([]);

		const off = mount({ chrome: { selectionBar: false } });
		act(() => off.store.setSelection(['a']));
		expect(off.el.querySelector('.fg-selection-bar')).toBeNull();
		expect(byText(off.el, '.fg-button', 'Filter')).toBeDefined();
	});
});

describe('FilterBar', () => {
	it('lists a chip per sort and per rule, nested rules included', () => {
		const { el, store } = mount();
		expect(el.querySelector('.fg-filter-bar')).toBeNull();
		act(() => {
			store.setFilter(nested);
			store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]);
		});
		expect(texts(el, '.fg-chip[data-kind="sort"] .fg-chip-body')).toEqual(['Points']);
		expect(texts(el, '.fg-chip[data-kind="filter"] .fg-chip-body')).toEqual([
			'Doneis checked',
			'Namecontains item',
			'Pointsis greater than 5',
		]);
	});

	it('opens the rule editor from a chip and removes single rules', () => {
		const { el, store, openMenu } = mount();
		act(() => store.setFilter(nested));
		click(el.querySelectorAll('.fg-chip[data-kind="filter"] .fg-chip-body')[1]);
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.FilterValue);
		expect(openMenu.mock.calls[0]![2].ruleId).toBe('r2');
		// Removing a nested rule leaves its group and siblings in place.
		click(el.querySelectorAll('.fg-chip[data-kind="filter"] .fg-chip-remove')[1]);
		expect((store.view.filter.rules[1] as FilterGroup).rules.map((r) => r.id)).toEqual(['r3']);
	});

	it('clears filters and sorts together', () => {
		const { el, store } = mount();
		act(() => {
			store.setFilter(nested);
			store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]);
		});
		click(el.querySelector('.fg-chip-clear'));
		expect(store.view.filter.rules).toEqual([]);
		expect(store.view.sorts).toEqual([]);
		expect(el.querySelector('.fg-filter-bar')).toBeNull();
	});

	it('is hidden when the chrome says so', () => {
		const { el, store } = mount({ chrome: { filterBar: false } });
		act(() => store.setFilter(nested));
		expect(el.querySelector('.fg-filter-bar')).toBeNull();
	});
});
