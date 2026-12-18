import { MenuProvider } from '@react-fancy-menus/core';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Task, properties, tasks } from '../engine/fixtures';
import { cleanup, click, makeStore, press, render, withStore } from '../test/dom';
import {
	Align,
	CardAspect,
	CardCover,
	CardSize,
	DateBucket,
	FilterCondition,
	GridHeight,
	GridIcon,
	GridMenu,
	HeaderClick,
	Pin,
	PropertyKind,
	RelativeSpan,
	RowHeight,
	RowOpenTrigger,
	SortDirection,
	SourceKind,
	ViewKind,
} from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import type { PropertySpec } from '../types/property';
import { BoardView } from './board-view';
import { FancyGrid } from './full';
import { GalleryView } from './gallery-view';
import { GridView } from './grid-view';
import { ListView } from './list-view';
import { DEFAULT_METRICS, metricsTokens, resolveMetrics } from './metrics';

afterEach(cleanup);

type Overrides = Parameters<typeof makeStore>[0];

function mount(overrides: Overrides = {}) {
	const made = makeStore(overrides);
	const el = render(withStore(made.store, <GridView />));
	return { ...made, el };
}

const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')];

describe('metrics', () => {
	it('merge with the defaults key by key', () => {
		const m = resolveMetrics({
			rowHeights: { [RowHeight.Short]: 28 },
			columnWidth: { kinds: { [PropertyKind.Text]: 90 } },
		});
		expect(m.rowHeights).toEqual({ ...DEFAULT_METRICS.rowHeights, [RowHeight.Short]: 28 });
		expect(m.columnWidth.kinds[PropertyKind.Text]).toBe(90);
		expect(m.columnWidth.kinds[PropertyKind.Number]).toBe(DEFAULT_METRICS.columnWidth.kinds[PropertyKind.Number]);
		expect(m.headerHeight).toBe(DEFAULT_METRICS.headerHeight);
	});

	it('become the tokens the stylesheet reads', () => {
		const tokens = metricsTokens(resolveMetrics({ headerHeight: 30 }), RowHeight.Short) as Record<string, string>;
		expect(tokens['--fg-head-height']).toBe('30px');
		expect(tokens['--fg-row-height']).toBe(`${DEFAULT_METRICS.rowHeights[RowHeight.Short]}px`);
	});

	it('size the rows, gutter and columns of the grid', () => {
		const { el, store } = mount({
			chrome: {
				metrics: {
					rowHeights: { [RowHeight.Short]: 24 },
					gutterWidth: 30,
					columnWidth: { default: 111, kinds: { [PropertyKind.Number]: 77 } },
				},
			},
		});
		const [first, second] = rows(el);
		expect(first!.style.height).toBe('24px');
		expect(second!.style.transform).toBe('translateY(24px)');
		expect(el.querySelector<HTMLElement>('.fg-body .fg-gutter')!.style.width).toBe('30px');
		const width = (key: string) => store.layout.columns.find((c) => c.key === key)!.width;
		expect(width('points')).toBe(77);
		expect(width('tags')).toBe(111);
	});
});

describe('icons', () => {
	const Mark = (name: string) => (props: { size?: number | string }) => <svg data-icon={name} width={props.size} />;

	it('replace built-in glyphs by role, and a property icon by its kind', () => {
		const { el, store } = mount({
			icons: {
				[GridIcon.SortAsc]: { icon: Mark('up') },
				[GridIcon.KindNumber]: { icon: Mark('hash'), size: 20 },
				[GridIcon.HeaderTail]: { icon: Mark('tail') },
			},
		});
		act(() => store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Asc }]));
		const head = (key: string) => el.querySelector<HTMLElement>(`.fg-head-cell[data-key="${key}"]`)!;
		expect(head('points').querySelector('.fg-head-sort [data-icon="up"]')).not.toBeNull();
		expect(head('points').querySelector('.fg-icon [data-icon="hash"]')?.getAttribute('width')).toBe('20');
		expect(el.querySelector('.fg-head-add [data-icon="tail"]')).not.toBeNull();
		// Roles the host leaves out keep the default set.
		expect(head('name').querySelector('.fg-icon svg:not([data-icon])')).not.toBeNull();
	});
});

describe('interactive content in cells', () => {
	const actions = (onPress: (id: string) => void): PropertySpec => ({
		key: 'actions',
		kind: PropertyKind.Custom,
		name: 'Actions',
		getValue: (t: { id: string }) => t.id,
		cell: {
			render: (id: string) => (
				<>
					<button type="button" className="probe-button" onClick={() => onPress(id)}>
						Release
					</button>
					<span className="probe-marked" data-fg-interactive="">
						copy
					</span>
				</>
			),
		},
	});
	const cellOf = (el: HTMLElement, line: number, key: string) =>
		el
			.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')
			[line]!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;

	it('lets a button in a cell take its click without activating the cell', () => {
		const pressed: string[] = [];
		const { el, store } = mount({ properties: [...properties, actions((id) => pressed.push(id))] });
		click(cellOf(el, 1, 'actions').querySelector('.probe-button'));
		expect(pressed).toEqual(['b']);
		expect(store.getState().activeCell).toBeNull();

		click(cellOf(el, 1, 'actions').querySelector('.probe-marked'));
		expect(store.getState().activeCell).toBeNull();

		// A click on the cell around it still activates it.
		click(cellOf(el, 1, 'actions'));
		expect(store.getState().activeCell?.key).toBe('actions');
	});

	it('leaves keys pressed on a control in a cell to the control', () => {
		const { el, store } = mount({ properties: [...properties, actions(() => {})] });
		click(cellOf(el, 0, 'name'));
		const before = store.getState().activeCell;
		press(cellOf(el, 0, 'actions').querySelector('.probe-button'), 'ArrowDown');
		expect(store.getState().activeCell).toEqual(before);
		press(el.querySelector('.fg-grid'), 'ArrowDown');
		expect(store.getState().activeCell?.recordId).not.toBe(before?.recordId);
	});

	it('treats controls like any cell content when the feature is off', () => {
		const { el, store } = mount({
			properties: [...properties, actions(() => {})],
			features: { interactiveContent: false },
		});
		click(cellOf(el, 1, 'actions').querySelector('.probe-button'));
		expect(store.getState().activeCell?.key).toBe('actions');
	});

	it('takes its selector from the config', () => {
		const { el, store } = mount({
			properties: [...properties, actions(() => {})],
			features: { interactiveContent: { selector: '.probe-button' } },
		});
		click(cellOf(el, 1, 'actions').querySelector('.probe-button'));
		expect(store.getState().activeCell).toBeNull();
	});

	it('works the same in a card layout', () => {
		const made = makeStore({
			properties: [...properties, actions(() => {})],
			views: { initial: [{ id: 'v', name: 'List', kind: ViewKind.List }] },
		});
		const el = render(withStore(made.store, <ListView />));
		const button = el.querySelector('.probe-button');
		expect(button).not.toBeNull();
		click(button);
		expect(made.store.getState().activeCell).toBeNull();
	});
});

describe('RowOpenTrigger.RowClick', () => {
	const withOpen = (extra: Overrides = {}) => {
		const opened: string[] = [];
		const made = mount({
			properties: [
				...properties,
				{
					key: 'go',
					kind: PropertyKind.Custom,
					name: 'Go',
					cell: { render: () => <button type="button">go</button> },
				},
			],
			features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
			lifecycle: { onRecordOpen: (r: { id: string }) => opened.push(r.id) },
			...extra,
		});
		const cell = (line: number, key: string) =>
			made.el
				.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')
				[line]!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
		return { ...made, opened, cell };
	};

	it('opens the record on a plain click anywhere on the row', () => {
		const { opened, cell, el } = withOpen();
		click(cell(0, 'points'));
		click(cell(2, 'status'));
		expect(opened).toEqual(['a', 'c']);
		expect(el.querySelector('.fg-body > .fg-row[data-openable]')).not.toBeNull();
	});

	it('does not open on a modified click, on a control, or on a second click into the cell', () => {
		const { opened, cell, store } = withOpen();
		const target = cell(1, 'points');
		act(() => {
			target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true }));
			target.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, shiftKey: true }));
		});
		click(cell(1, 'go').querySelector('button'));
		expect(opened).toEqual([]);
		click(target);
		click(target);
		expect(opened).toEqual(['b', 'b']);
		expect(store.getState().editing).toBeNull();
	});

	it('marks nothing openable without onRecordOpen', () => {
		const { el } = withOpen({ lifecycle: {} });
		expect(el.querySelector('[data-openable]')).toBeNull();
	});

	it('opens from a card too', () => {
		const opened: string[] = [];
		const made = makeStore({
			views: { initial: [{ id: 'v', name: 'List', kind: ViewKind.List }] },
			features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
			lifecycle: { onRecordOpen: (r: { id: string }) => opened.push(r.id) },
		});
		const el = render(withStore(made.store, <ListView />));
		click(el.querySelectorAll('.fg-card')[1]!.querySelector('[data-key="points"]'));
		expect(opened).toEqual(['b']);
		expect(made.store.getState().editing).toBeNull();
	});
});

describe('current record (master/detail)', () => {
	const currentRows = (el: HTMLElement) =>
		[...el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[aria-current="true"]')].map((r) => r.dataset.line);
	const cell = (el: HTMLElement, line: number, key = 'points') =>
		el
			.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')
			[line]!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;

	it('follows a click, then the arrow keys, when rows open on click; the hook alone is enough', () => {
		const changes: (string | null)[] = [];
		const { el, store } = mount({
			features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
			lifecycle: { onCurrentRecordChange: (id) => changes.push(id) },
		});
		click(cell(el, 1));
		expect(currentRows(el)).toHaveLength(1);
		expect(el.querySelector('.fg-row[data-current]')!.getAttribute('data-line')).toBe(currentRows(el)[0]);
		press(el.querySelector('.fg-grid')!, 'ArrowDown');
		expect(changes).toEqual(['b', 'c']);
		expect(store.ctx.currentRecordId).toBe('c');
		// Moving along the row keeps it.
		press(el.querySelector('.fg-grid')!, 'ArrowRight');
		expect(changes).toEqual(['b', 'c']);
	});

	it('is the host’s when currentRecordId is set: asks through the hook, shows what it is given', () => {
		const changes: (string | null)[] = [];
		const { el, store, config } = mount({
			currentRecordId: 'b',
			features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
			lifecycle: { onCurrentRecordChange: (id) => changes.push(id) },
		});
		expect(store.getRecord('b')).toBeDefined();
		expect(currentRows(el)).toEqual([store.lineOf({ recordId: 'b' })!.id]);
		click(cell(el, 3));
		expect(changes).toEqual(['d']);
		// Not yet: the host has not fed it back.
		expect(currentRows(el)).toEqual([store.lineOf({ recordId: 'b' })!.id]);
		act(() => store.setConfig({ ...config, currentRecordId: 'd' }));
		expect(currentRows(el)).toEqual([store.lineOf({ recordId: 'd' })!.id]);
		act(() => store.setConfig({ ...config, currentRecordId: null }));
		expect(currentRows(el)).toEqual([]);
	});

	it('only follows opening, not the cursor, with the open button', () => {
		const changes: (string | null)[] = [];
		const { el } = mount({ lifecycle: { onCurrentRecordChange: (id) => changes.push(id) } });
		click(cell(el, 1));
		press(el.querySelector('.fg-grid')!, 'ArrowDown');
		expect(changes).toEqual([]);
		click(el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line] .fg-open')[0]!);
		expect(changes).toEqual(['a']);
		expect(currentRows(el)).toHaveLength(1);
	});
});

describe('header alignment', () => {
	const cell = (el: HTMLElement, selector: string, key: string) =>
		el.querySelector<HTMLElement>(`${selector}[data-key="${key}"]`)!.getAttribute('data-align');

	it('follows the column, as the body cells and the filter row do', () => {
		const { el } = mount({ features: { filterRow: { visible: true } } });
		expect(cell(el, '.fg-head-cell', 'points')).toBe('right');
		expect(cell(el, '.fg-body .fg-cell', 'points')).toBe('right');
		expect(el.querySelector('.fg-filter-row [data-key="points"] input')!.getAttribute('data-align')).toBe('right');
		expect(cell(el, '.fg-head-cell', 'name')).toBe('left');
	});

	it('moves with the body when the view changes the alignment', () => {
		const { el, store } = mount();
		act(() => store.updateColumn('points', { align: Align.Left }));
		expect(cell(el, '.fg-head-cell', 'points')).toBe('left');
		expect(cell(el, '.fg-body .fg-cell', 'points')).toBe('left');
		act(() => store.updateColumn('name', { align: Align.Center }));
		expect(cell(el, '.fg-head-cell', 'name')).toBe('center');
	});
});

describe('HeaderClick.Sort', () => {
	const sorting = (extra: object = {}) => ({ sorting: { headerClick: HeaderClick.Sort, ...extra } });
	const head = (el: HTMLElement, key: string) => el.querySelector<HTMLElement>(`.fg-head-cell[data-key="${key}"]`)!;
	const sorts = (store: { view: { sorts: { key: string; direction: SortDirection }[] } }) =>
		store.view.sorts.map((s) => `${s.key}:${s.direction}`);

	it('cycles a column through asc, desc and none', () => {
		const { el, store, openMenu } = mount({ features: sorting() });
		click(head(el, 'points'));
		expect(sorts(store)).toEqual(['points:asc']);
		click(head(el, 'points'));
		expect(sorts(store)).toEqual(['points:desc']);
		click(head(el, 'points'));
		expect(sorts(store)).toEqual([]);
		expect(openMenu).not.toHaveBeenCalled();
		expect(head(el, 'points').getAttribute('aria-sort')).toBeNull();
	});

	it('replaces the sort on a click and appends on Shift+click', () => {
		const { el, store } = mount({ features: sorting() });
		click(head(el, 'points'));
		click(head(el, 'name'));
		expect(sorts(store)).toEqual(['name:asc']);
		act(() => {
			head(el, 'points').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
		});
		expect(sorts(store)).toEqual(['name:asc', 'points:asc']);
	});

	it('follows the configured cycle', () => {
		const { el, store } = mount({ features: sorting({ cycle: [SortDirection.Desc] }) });
		click(head(el, 'points'));
		expect(sorts(store)).toEqual(['points:desc']);
		click(head(el, 'points'));
		expect(sorts(store)).toEqual([]);
	});

	it('moves the column menu to a caret and right-click', () => {
		const { el, openMenu, store } = mount({ features: sorting() });
		click(head(el, 'points').querySelector('.fg-head-menu'));
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.PropertyEdit);
		expect(store.view.sorts).toEqual([]);
		act(() => {
			head(el, 'name').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		});
		expect(openMenu).toHaveBeenCalledTimes(2);
	});

	it('sorts from the keyboard', () => {
		const { el, store } = mount({ features: sorting() });
		expect(head(el, 'points').tabIndex).toBe(0);
		press(head(el, 'points'), 'Enter');
		press(head(el, 'points'), ' ');
		expect(sorts(store)).toEqual(['points:desc']);
	});

	it('leaves a column with sort: false, and the default mode, to the menu', () => {
		const unsortable = properties.map((p) => (p.key === 'points' ? { ...p, sort: false as const } : p));
		const { el, store, openMenu } = mount({ properties: unsortable, features: sorting() });
		click(head(el, 'points'));
		expect(store.view.sorts).toEqual([]);
		expect(openMenu).toHaveBeenCalledTimes(1);
		expect(head(el, 'points').querySelector('.fg-head-menu')).toBeNull();

		const plain = mount();
		click(head(plain.el, 'points'));
		expect(plain.store.view.sorts).toEqual([]);
		expect(plain.openMenu.mock.calls[0]![0]).toBe(GridMenu.PropertyEdit);
		expect(head(plain.el, 'points').querySelector('.fg-head-menu')).toBeNull();
	});
});

describe('flex columns', () => {
	const flexName = properties.map((p) => (p.key === 'name' ? { ...p, width: { flex: 1 } } : p));
	const headWidth = (el: HTMLElement, key: string) =>
		el.querySelector<HTMLElement>(`.fg-head-cell[data-key="${key}"]`)!.style.width;

	it('fill what the fixed columns leave', () => {
		// 1200 viewport − 44 gutter − 48 tail − 726 fixed columns.
		const { el } = mount({ properties: flexName });
		expect(headWidth(el, 'name')).toBe('382px');
		expect(el.querySelector<HTMLElement>('.fg-canvas')!.style.width).toBe('1200px');
	});

	it('take a fixed width when resized, and flex again when reset', () => {
		const { el, store } = mount({ properties: flexName });
		act(() => store.updateColumn('name', { width: 300 }));
		expect(headWidth(el, 'name')).toBe('300px');
		act(() => {
			el.querySelector('.fg-head-cell[data-key="name"] .fg-resize')!.dispatchEvent(
				new MouseEvent('dblclick', { bubbles: true })
			);
		});
		expect(headWidth(el, 'name')).toBe('382px');
		expect(store.view.properties.find((p) => p.key === 'name')!.width).toBeUndefined();
	});
});

describe('pinned columns', () => {
	const withPins = (extra: Overrides = {}) => {
		const opened: string[] = [];
		const made = mount({
			properties: [
				{
					key: 'dot',
					kind: PropertyKind.Custom,
					name: 'State',
					pin: Pin.Start,
					width: { default: 24 },
					getValue: (t: { done: boolean }) => t.done,
					cell: { render: (done: boolean) => <span className="dot" data-done={done || undefined} /> },
				},
				...properties,
				{
					key: 'menu',
					kind: PropertyKind.Custom,
					name: 'Row menu',
					pin: Pin.End,
					width: { default: 34 },
					cell: {
						render: () => (
							<button type="button" className="more">
								⋯
							</button>
						),
					},
				},
			],
			features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
			lifecycle: { onRecordOpen: (r: { id: string }) => opened.push(r.id) },
			...extra,
		});
		return { ...made, opened };
	};
	const row = (el: HTMLElement, i: number) => el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')[i]!;

	it('draw at the edges, outside the columns, without a header label', () => {
		const { el, store } = withPins();
		expect(store.layout.columns.map((c) => c.key)).not.toContain('dot');
		expect(store.view.properties.map((p) => p.key)).not.toContain('menu');
		const first = row(el, 0);
		const start = first.querySelector<HTMLElement>('.fg-pin-cell[data-pin="start"]')!;
		expect(start.querySelector('.dot')).not.toBeNull();
		expect(start.style.left).toBe('44px');
		expect(first.querySelector('.fg-tail[data-pinned] .fg-pin-cell[data-pin="end"] .more')).not.toBeNull();
		// The frozen primary column now starts after the gutter and the start pin.
		expect(first.querySelector<HTMLElement>('[data-key="name"]')!.style.left).toBe('68px');
		const head = el.querySelector('.fg-head')!;
		expect(head.querySelector('.fg-pin-cell[data-pin="start"]')!.textContent).toBe('');
		expect(head.querySelector('.fg-head-add[data-pinned]')).not.toBeNull();
		expect(el.querySelector('.fg-head-cell[data-key="dot"]')).toBeNull();
	});

	it('are never the active cell, but a click on one still opens the row', () => {
		const { el, store, opened } = withPins();
		click(row(el, 1).querySelector('.fg-pin-cell[data-pin="start"]'));
		expect(store.getState().activeCell).toBeNull();
		expect(opened).toEqual(['b']);
		click(row(el, 1).querySelector('.more'));
		expect(opened).toEqual(['b']);
	});

	it('keep the tail when the property list is off', () => {
		const { el } = withPins({ features: { columnVisibility: false } });
		expect(el.querySelector('.fg-head .fg-head-add')).toBeNull();
		expect(el.querySelector<HTMLElement>('.fg-head .fg-tail[data-pinned]')!.style.width).toBe('34px');
	});
});

describe('auto height', () => {
	const auto = (chrome: GridConfig['chrome']) => {
		const made = makeStore({ chrome });
		const el = render(
			<MenuProvider>
				<FancyGrid config={made.store.config} />
			</MenuProvider>
		);
		return { ...made, el };
	};

	it('fills the parent by default', () => {
		const { el } = auto(undefined);
		expect(el.querySelector('.fg-root')!.getAttribute('data-height')).toBeNull();
		expect(el.querySelector('.fg-grid')!.hasAttribute('data-page-scroll')).toBe(false);
	});

	it('scrolls with the page without a max height, with the header and footer outside the scroller', () => {
		const { el } = auto({ height: GridHeight.Auto });
		const root = el.querySelector<HTMLElement>('.fg-root')!;
		expect(root.dataset.height).toBe(GridHeight.Auto);
		expect(root.style.height).toBe('');
		const grid = el.querySelector<HTMLElement>('.fg-grid')!;
		expect(grid.hasAttribute('data-page-scroll')).toBe(true);
		expect(grid.querySelector(':scope > .fg-head-wrap[data-sticky] .fg-head')).not.toBeNull();
		expect(grid.querySelector('.fg-scroller .fg-head')).toBeNull();
		// Rows still virtualise, now against the window.
		expect(rows(el).length).toBeGreaterThan(0);
	});

	it('grows up to a max height and then scrolls inside', () => {
		const { el } = auto({ height: GridHeight.Auto, maxHeight: 400 });
		const root = el.querySelector<HTMLElement>('.fg-root')!;
		expect(root.style.getPropertyValue('--fg-max-height')).toBe('400px');
		const grid = el.querySelector<HTMLElement>('.fg-grid')!;
		expect(grid.hasAttribute('data-fits')).toBe(true);
		expect(grid.hasAttribute('data-page-scroll')).toBe(false);
		expect(grid.querySelector('.fg-scroller .fg-head')).not.toBeNull();
	});

	it('keeps a fixed height as given', () => {
		const { el } = auto({ height: 320 });
		expect(el.querySelector<HTMLElement>('.fg-root')!.style.height).toBe('320px');
	});
});

describe('filter row', () => {
	const input = (el: HTMLElement, key: string) =>
		el.querySelector<HTMLInputElement>(`.fg-filter-row [data-key="${key}"] input`);
	const type = (el: HTMLInputElement, value: string) =>
		act(() => {
			const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
			set.call(el, value);
			el.dispatchEvent(new Event('input', { bubbles: true }));
		});

	it('is hidden until shown, and gone with the feature or in other layouts', () => {
		const { el, store } = mount();
		expect(el.querySelector('.fg-filter-row')).toBeNull();
		act(() => store.showFilterRow(true));
		expect(el.querySelector('.fg-filter-row')).not.toBeNull();
		expect(store.view.filterRow).toBe(true);
		expect(mount({ features: { filterRow: { visible: true } } }).el.querySelector('.fg-filter-row')).not.toBeNull();
		expect(mount({ features: { filterRow: false } }).store.filterRowVisible).toBe(false);
		expect(mount({ features: { filtering: false, filterRow: { visible: true } } }).store.filterRowVisible).toBe(
			false
		);
	});

	it('has an input for each column with a condition, under the sticky header', () => {
		const { el } = mount({ features: { filterRow: { visible: true } } });
		const row = el.querySelector<HTMLElement>('.fg-filter-row')!;
		expect(row.previousElementSibling!.classList.contains('fg-head')).toBe(true);
		expect(row.hasAttribute('data-sticky')).toBe(true);
		expect(input(el, 'name')!.getAttribute('aria-label')).toBe('Filter Name');
		expect(input(el, 'points')).not.toBeNull();
		expect(input(el, 'status')).toBeNull();
		expect(input(el, 'done')).toBeNull();
		expect(row.querySelector<HTMLElement>('[data-key="name"]')!.style.left).toBe('44px');
	});

	it('writes a rule into the view filter, which the input follows', () => {
		const { el, store } = mount({ features: { filterRow: { visible: true, debounceMs: 0 } } });
		type(input(el, 'name')!, 'b');
		expect(store.view.filter.rules).toMatchObject([
			{ key: 'name', condition: FilterCondition.Contains, value: 'b' },
		]);
		expect(rows(el).length).toBeLessThan(6);
		type(input(el, 'points')!, '3');
		expect(store.view.filter.rules).toHaveLength(2);
		// Escape clears the input and drops its rule.
		press(input(el, 'name'), 'Escape');
		expect(store.view.filter.rules).toMatchObject([{ key: 'points', value: '3' }]);
		expect(input(el, 'name')!.value).toBe('');
		// A change elsewhere (the filter menu, clear all) shows in the input.
		act(() => store.setFilter({ ...store.view.filter, rules: [] }));
		expect(input(el, 'points')!.value).toBe('');
	});

	it('waits out the debounce before filtering', async () => {
		const { el, store } = mount({ features: { filterRow: { visible: true, debounceMs: 20 } } });
		type(input(el, 'name')!, 'fix');
		expect(store.view.filter.rules).toHaveLength(0);
		expect(input(el, 'name')!.value).toBe('fix');
		await act(() => new Promise((r) => setTimeout(r, 40)));
		expect(store.view.filter.rules).toHaveLength(1);
	});

	it('keeps keys in the input instead of moving the active cell', () => {
		const { el, store } = mount({ features: { filterRow: { visible: true } } });
		act(() => store.setActiveCell({ recordId: 'a', key: 'name' }));
		press(input(el, 'name'), 'ArrowDown');
		expect(store.getState().activeCell).toMatchObject({ recordId: 'a' });
	});
});

describe('a store source under polling', () => {
	type Task = (typeof tasks)[number];
	const polled = (isEqual?: (a: Task, b: Task) => boolean) => {
		let snapshot: Task[] = tasks.map((t) => ({ ...t }));
		const listeners = new Set<() => void>();
		const renders: string[] = [];
		const made = mount({
			properties: properties.map((p) =>
				p.key === 'name'
					? {
							...p,
							kind: PropertyKind.Custom,
							cell: {
								render: (v: string, t: Task) => {
									renders.push(t.id);
									return v;
								},
							},
						}
					: p
			),
			source: {
				kind: SourceKind.Store,
				getId: (t: Task) => t.id,
				getSnapshot: () => snapshot,
				subscribe: (fn: () => void) => {
					listeners.add(fn);
					return () => listeners.delete(fn);
				},
				isEqual,
			},
		});
		const poll = (change?: (t: Task) => Task) =>
			act(() => {
				snapshot = snapshot.map((t) => (change ? change({ ...t }) : { ...t, tags: [...t.tags] }));
				for (const l of listeners) l();
			});
		return { ...made, renders, poll };
	};

	it('keeps the active cell, range and open menu through new copies of the same records', () => {
		const { store, el, poll, openMenu, closeMenus } = polled();
		act(() => store.setActiveCell({ recordId: 'b', lineId: store.lines[1]!.id, key: 'status' }));
		act(() => store.openMenu(GridMenu.RowContext, null, { recordId: 'b' }));
		const scroller = el.querySelector<HTMLElement>('.fg-scroller')!;
		scroller.scrollTop = 30;
		for (let i = 0; i < 10; i++) poll();
		expect(store.getState().activeCell).toMatchObject({ recordId: 'b', key: 'status' });
		expect(openMenu).toHaveBeenCalledTimes(1);
		expect(closeMenus).not.toHaveBeenCalled();
		expect(scroller.scrollTop).toBe(30);
	});

	it('draws only the rows a state change touches', () => {
		const { renders, store } = polled();
		renders.length = 0;
		act(() => store.setActiveCell({ recordId: 'b', key: 'status' }));
		expect(renders).toEqual(['b']);
		renders.length = 0;
		act(() => store.setActiveCell({ recordId: 'd', key: 'status' }));
		expect(renders.sort()).toEqual(['b', 'd']);
	});

	it('with isEqual, re-renders only the rows whose record changed', () => {
		const { renders, poll, store } = polled((a, b) => JSON.stringify(a) === JSON.stringify(b));
		const before = store.lines.map((l) => (l as { record?: unknown }).record);
		renders.length = 0;
		for (let i = 0; i < 10; i++) poll();
		expect(renders).toEqual([]);
		// The records keep their objects, so whatever the host compares by identity holds.
		const records = () => store.lines.map((l) => (l as { record?: unknown }).record);
		expect(records().every((r, i) => r === before[i])).toBe(true);
		poll((t) => (t.id === 'c' ? { ...t, name: 'Changed' } : t));
		expect(renders).toEqual(['c']);
	});
});

describe('host record renderers', () => {
	const drawn = (
		record: { id: string; name: string },
		_ctx: unknown,
		state: { selected: boolean; active: boolean }
	) => (
		<span className="mine" data-selected={state.selected || undefined} data-active={state.active || undefined}>
			{record.name}
		</span>
	);

	it('draw list rows, keeping selection, focus and measured heights with the grid', () => {
		const { store } = makeStore({
			views: {
				list: { render: drawn, estimateHeight: () => 64 },
				initial: [{ id: 'v', name: 'V', kind: ViewKind.List }],
			},
		});
		const el = render(withStore(store, <ListView />));
		const first = el.querySelector<HTMLElement>('.fg-list-row')!;
		expect(first.querySelector('.fg-card-content .mine')!.textContent).toBe(tasks[0]!.name);
		expect(first.querySelector('.fg-card-fields')).toBeNull();
		// Measured, not fixed: no inline height, and the body follows the drawn rows
		// (the test DOM makes every element 100px tall) rather than the 64px estimate.
		expect(first.style.height).toBe('');
		expect(el.querySelector<HTMLElement>('.fg-body')!.style.height).toBe(
			`${100 * tasks.length + DEFAULT_METRICS.addRowHeight}px`
		);
		act(() => store.setActiveCell({ recordId: 'a', key: 'name' }));
		act(() => store.toggleSelection('a'));
		const mine = el.querySelector<HTMLElement>('.fg-list-row .mine')!;
		expect([mine.dataset.selected, mine.dataset.active]).toEqual(['true', 'true']);
		// aria-activedescendant points at the drawn content.
		const id = el.querySelector('.fg-list')!.getAttribute('aria-activedescendant');
		expect(id && el.querySelector(`#${id}`)!.classList.contains('fg-card-content')).toBe(true);
	});

	it('draw board cards, with the checkbox kept by the grid', () => {
		const { store } = makeStore({
			views: {
				cards: { render: drawn },
				initial: [
					{
						id: 'b',
						name: 'B',
						kind: ViewKind.Board,
						groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
					},
				],
			},
		});
		const el = render(withStore(store, <BoardView />));
		const card = el.querySelector<HTMLElement>('.fg-board .fg-card')!;
		expect(card.querySelector('.fg-card-content .mine')).not.toBeNull();
		expect(card.querySelector('.fg-card-check')).not.toBeNull();
		expect(card.querySelector('.fg-card-title')).toBeNull();
	});

	it('leave the grid layout alone', () => {
		const { el } = mount({ views: { list: { render: drawn }, cards: { render: drawn } } });
		expect(el.querySelector('.mine')).toBeNull();
	});
});

describe('group headings', () => {
	const headings = (el: HTMLElement) =>
		[...el.querySelectorAll('.fg-group-toggle')].map((b) =>
			b.textContent!.slice(0, -b.querySelector('.fg-group-count')!.textContent!.length)
		);

	it('come from group.getLabel, in group.compare order', () => {
		const { el } = mount({
			properties: properties.map((p) =>
				p.key === 'points'
					? ({
							...p,
							group: {
								getGroupId: (v: number | null) => (v === null ? [] : v >= 5 ? 'large' : 'small'),
								getLabel: (id: string) => (id === 'large' ? 'Large tasks' : 'Small tasks'),
								compare: (a: string, b: string) => b.localeCompare(a),
							},
						} as PropertySpec<Task>)
					: p
			),
			views: {
				initial: [{ id: 'v', name: 'V', groupBy: { key: 'points', collapsed: [], hidden: [], order: [] } }],
			},
		});
		expect(headings(el)).toEqual(['Small tasks', 'Large tasks', 'No value']);
	});

	it('name date spans: months, and relative spans through the locale', () => {
		const grouped = (dateBucket: DateBucket) => ({
			locale: { [`relativeSpan.${RelativeSpan.Previous30}`]: 'Last month or so' },
			views: {
				initial: [
					{ id: 'v', name: 'V', groupBy: { key: 'due', collapsed: [], hidden: [], order: [], dateBucket } },
				],
			},
		});
		expect(headings(mount(grouped(DateBucket.Year)).el)).toEqual(['2025', '2026', 'No value']);
		cleanup();
		vi.useFakeTimers({ now: new Date('2026-04-02T12:00:00'), toFake: ['Date'] });
		try {
			expect(headings(mount(grouped(DateBucket.Relative)).el)).toEqual([
				'Yesterday',
				'Last month or so',
				'Dec 2025',
				'No value',
			]);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('onRecordContextMenu', () => {
	const rightClick = (target: Element) => {
		const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 });
		act(() => {
			target.dispatchEvent(event);
		});
		return event;
	};
	const cell = (el: HTMLElement, line: number) =>
		el.querySelectorAll('.fg-body > .fg-row[data-line]')[line]!.querySelector('[data-key="points"]')!;

	it('gets the whole selection when the record is in it, and can take over the menu', () => {
		const calls: string[][] = [];
		const { el, store, openMenu } = mount({
			lifecycle: {
				onRecordContextMenu: (records) => {
					calls.push(records.map((r) => r.id));
					return true;
				},
			},
		});
		act(() => store.setSelection(['b', 'c']));
		const event = rightClick(cell(el, 2));
		expect(calls).toEqual([['b', 'c']]);
		expect(event.defaultPrevented).toBe(true);
		expect(openMenu).not.toHaveBeenCalled();
		rightClick(cell(el, 0));
		expect(calls[1]).toEqual(['a']);
		// The cursor moves to a record outside the selection, as for the built-in menu.
		expect(store.getState().activeCell?.recordId).toBe('a');
	});

	it('falls back to the row menu unless it returns true, and runs with that menu off', () => {
		const seen: number[] = [];
		const { el, openMenu } = mount({
			lifecycle: { onRecordContextMenu: (records) => void seen.push(records.length) },
		});
		rightClick(cell(el, 1));
		expect(seen).toEqual([1]);
		expect(openMenu).toHaveBeenCalledWith(
			GridMenu.RowContext,
			expect.anything(),
			expect.objectContaining({ recordId: 'b' })
		);
		cleanup();

		const off = mount({ menus: { [GridMenu.RowContext]: false }, lifecycle: { onRecordContextMenu: () => true } });
		expect(rightClick(cell(off.el, 1)).defaultPrevented).toBe(true);
		cleanup();
		// Neither: the browser keeps its own menu.
		const none = mount({ menus: { [GridMenu.RowContext]: false } });
		expect(rightClick(cell(none.el, 1)).defaultPrevented).toBe(false);
	});

	it('works the same on list rows and cards', () => {
		const calls: string[][] = [];
		const { store } = makeStore({
			views: { initial: [{ id: 'v', name: 'V', kind: ViewKind.List }] },
			lifecycle: { onRecordContextMenu: (records) => calls.push(records.map((r) => r.id)) > 0 },
		});
		const el = render(withStore(store, <ListView />));
		rightClick(el.querySelectorAll('.fg-list-row')[3]!);
		expect(calls).toEqual([['d']]);
	});
});

describe('record icons and card covers', () => {
	const icon = (t: { id: string }) => (t.id === 'c' ? null : <b className="ico">{t.id}</b>);

	it('put the record icon before the title in grid, list and cards', () => {
		const { el } = mount({ chrome: { getRecordIcon: icon } });
		const primaries = [...el.querySelectorAll('.fg-body > .fg-row[data-line] [data-primary]')];
		expect(primaries[0]!.querySelector('.fg-record-icon .ico')!.textContent).toBe('a');
		expect(primaries[2]!.querySelector('.fg-record-icon')).toBeNull();
		expect(el.querySelectorAll('[data-key="points"] .fg-record-icon')).toHaveLength(0);
		cleanup();
		const { store } = makeStore({
			chrome: { getRecordIcon: icon },
			views: { initial: [{ id: 'v', name: 'V', kind: ViewKind.List }] },
		});
		const list = render(withStore(store, <ListView />));
		expect(list.querySelector('.fg-list-row [data-title] .fg-record-icon .ico')!.textContent).toBe('a');
	});

	it('draw a computed cover in its shape, and hide the property names when asked', () => {
		const { store } = makeStore({
			views: {
				cards: { getCover: (t: { id: string }) => (t.id === 'a' ? 'https://example.test/a.png' : null) },
				initial: [
					{
						id: 'v',
						name: 'V',
						kind: ViewKind.Gallery,
						card: { size: CardSize.Medium, aspect: CardAspect.Square },
					},
				],
			},
		});
		const el = render(withStore(store, <GalleryView />));
		expect(el.querySelector('.fg-gallery')!.getAttribute('data-aspect')).toBe(CardAspect.Square);
		const covers = el.querySelectorAll('.fg-card-cover');
		expect(covers.length).toBe(tasks.length);
		expect(covers[0]!.querySelector('img')!.getAttribute('src')).toBe('https://example.test/a.png');
		expect(covers[1]!.querySelector('img')).toBeNull();
		expect(el.querySelectorAll('.fg-field-label').length).toBeGreaterThan(0);
		act(() => store.updateView({ card: { size: CardSize.Medium, hideLabels: true, cover: CardCover.None } }));
		expect(el.querySelectorAll('.fg-field-label')).toHaveLength(0);
		expect(el.querySelector('.fg-card-cover')).toBeNull();
		expect(el.querySelector('.fg-gallery')!.hasAttribute('data-aspect')).toBe(false);
	});
});

describe('chrome.rowNumbers', () => {
	it('numbers top-level rows in the gutter, child rows not', () => {
		const { el, store } = mount({
			chrome: { rowNumbers: true },
			features: { rowSelection: false, rowReorder: false },
			views: {
				expansion: { getChildren: (t: { id: string }) => (t.id === 'a' ? [{ ...tasks[1]!, id: 'a1' }] : []) },
			},
		});
		expect(store.gutterWidth).toBeGreaterThan(0);
		act(() => store.toggleExpanded('a'));
		const numbers = [...el.querySelectorAll('.fg-body > .fg-row[data-line] .fg-gutter')].map((g) => g.textContent);
		expect(numbers.slice(0, 4)).toEqual(['1', '', '2', '3']);
	});

	it('leaves the gutter out when nothing uses it', () => {
		const { store } = mount({ features: { rowSelection: false, rowReorder: false } });
		expect(store.gutterWidth).toBe(0);
	});
});
