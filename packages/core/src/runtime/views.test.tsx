import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tasks } from '../engine/fixtures';
import { byText, cleanup, click, makeStore, press, render, texts, withStore } from '../test/dom';
import { CardSize, ChartKind, DateBucket, GridMenu, RowOpenTrigger, SourceKind, ViewKind } from '../types/enums';
import type { ChartState, ViewInit } from '../types/view';
import type { ChartData } from '../types/viz';
import { BoardView } from './board-view';
import { ChartView } from './chart-view';
import { GalleryView } from './gallery-view';
import { GraphView } from './graph-view';
import { ListView } from './list-view';

afterEach(cleanup);

type Overrides = Parameters<typeof makeStore>[0];

function mount(view: Partial<ViewInit>, node: React.ReactNode, overrides: Overrides = {}) {
	const made = makeStore({ views: { initial: [{ id: 'v', name: 'Cards', ...view }] }, ...overrides });
	const el = render(withStore(made.store, node));
	return { ...made, el };
}

const titles = (root: ParentNode) => texts(root, '.fg-card [data-title]');
const card = (root: ParentNode, title: string) =>
	[...root.querySelectorAll<HTMLElement>('.fg-card')].find(
		(c) => c.querySelector('[data-title]')?.textContent === title
	)!;

describe('view kinds in the store', () => {
	it('switches kind and gives a board something to group by', () => {
		const { store } = makeStore();
		expect(store.viewKinds).toEqual([
			ViewKind.Grid,
			ViewKind.List,
			ViewKind.Board,
			ViewKind.Gallery,
			ViewKind.Chart,
			ViewKind.Graph,
		]);
		store.setViewKind(ViewKind.Board);
		expect(store.view).toMatchObject({ kind: ViewKind.Board, groupBy: { key: 'status' } });
		expect(store.getState().groups!.map((g) => g.id)).toEqual(['todo', 'doing', 'done', '__empty__']);
		// An existing grouping is kept.
		store.setGroupBy('done');
		store.setViewKind(ViewKind.Gallery);
		store.setViewKind(ViewKind.Board);
		expect(store.view.groupBy?.key).toBe('done');
	});

	it('refuses kinds the grid cannot show', () => {
		const flat = makeStore({ features: { grouping: false } }).store;
		flat.setViewKind(ViewKind.Board);
		expect(flat.view.kind).toBe(ViewKind.Grid);
		flat.setViewKind(ViewKind.Custom);
		expect(flat.view.kind).toBe(ViewKind.Grid);

		const custom = makeStore({ views: { custom: { render: () => null } } }).store;
		expect(custom.viewKinds).toContain(ViewKind.Custom);
		custom.setViewKind(ViewKind.Custom);
		expect(custom.view.kind).toBe(ViewKind.Custom);
	});

	it('normalises card options and unknown kinds from stored views', () => {
		const { store } = makeStore({
			views: {
				initial: [
					{ id: 'a', kind: 'kanban' as ViewKind, card: { size: 'huge' as CardSize, coverKey: 'name' } },
					{ id: 'b', kind: ViewKind.Gallery, card: { size: CardSize.Large } },
				],
			},
		});
		const [a, b] = store.getState().views;
		expect(a).toMatchObject({ kind: ViewKind.Grid, card: { size: CardSize.Medium, coverKey: undefined } });
		expect(b).toMatchObject({ kind: ViewKind.Gallery, card: { size: CardSize.Large } });
	});

	it('keeps group footers to the table', () => {
		const { store } = makeStore({ features: { grouping: { footers: true } } });
		store.setGroupBy('status');
		const footers = () => store.lines.filter((l) => l.id.startsWith('__foot__')).length;
		expect(footers()).toBe(4);
		store.setViewKind(ViewKind.List);
		expect(footers()).toBe(0);
	});
});

describe('ListView', () => {
	it('renders a row per record with its filled properties', () => {
		const { el } = mount({ kind: ViewKind.List }, <ListView />);
		expect(el.querySelector('[role="grid"]')!.getAttribute('aria-label')).toBe('Cards');
		expect(titles(el)).toEqual(['Fix login', 'Design grid', 'Write docs', 'api cleanup', 'Item 10', 'Item 9']);
		// "Write docs" has no tags, points or due date: only status and the tick show.
		expect(
			[...card(el, 'Write docs').querySelectorAll('.fg-card-fields .fg-field')].map((f) =>
				f.getAttribute('data-key')
			)
		).toEqual(['status', 'done']);
		expect(card(el, 'Fix login').querySelector('[data-key="points"]')!.textContent).toBe('Points3');
		expect(byText(el, '.fg-add-button', 'New record')).toBeDefined();
	});

	it('shows group headers and collapses them', () => {
		const { el, store } = mount(
			{ kind: ViewKind.List, groupBy: { key: 'status', collapsed: [], hidden: [], order: [] } },
			<ListView />
		);
		expect(texts(el, '.fg-group-toggle')).toEqual(['To do2', 'Doing1', 'Done2', 'No value1']);
		click(el.querySelector('.fg-group-toggle'));
		expect(store.view.groupBy!.collapsed).toEqual(['todo']);
		expect(titles(el)).not.toContain('Design grid');
	});

	it('edits a title in place on click', () => {
		const { el, store } = mount({ kind: ViewKind.List }, <ListView />);
		click(card(el, 'Design grid').querySelector('[data-title]'));
		const input = el.querySelector<HTMLInputElement>('.fg-field[data-editing] input')!;
		expect(input.value).toBe('Design grid');
		expect(store.getState().activeCell).toMatchObject({ recordId: 'b', key: 'name' });
		act(() => store.commitEdit('Design list'));
		expect(store.getRecord('b')!.name).toBe('Design list');
		expect(titles(el)).toContain('Design list');
	});

	it('opens the cell menu for a select and toggles a checkbox only on its box', () => {
		const { el, store, openMenu } = mount({ kind: ViewKind.List }, <ListView />);
		click(card(el, 'Fix login').querySelector('[data-key="status"]'));
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.CellSelect);
		expect(openMenu.mock.calls[0]![2]).toMatchObject({ recordId: 'a', key: 'status' });

		click(card(el, 'Fix login').querySelector('[data-key="done"] .fg-field-label'));
		expect(store.getRecord('a')!.done).toBe(false);
		click(card(el, 'Fix login').querySelector('[data-key="done"] .fg-check'));
		expect(store.getRecord('a')!.done).toBe(true);
	});

	it('moves the cursor with the keyboard and points assistive tech at it', () => {
		const { el, store } = mount({ kind: ViewKind.List }, <ListView />);
		const root = el.querySelector<HTMLElement>('[role="grid"]')!;
		expect(root.getAttribute('aria-activedescendant')).toBeNull();
		act(() => store.setActiveCell({ recordId: 'a', key: 'name' }));
		press(root, 'ArrowDown');
		expect(store.getState().activeCell).toMatchObject({ recordId: 'b', key: 'name' });
		const id = root.getAttribute('aria-activedescendant')!;
		expect(el.querySelector(`#${id}`)!.textContent).toBe('Design grid');
		// An empty property shows up, named, while the cursor is on it.
		act(() => store.setActiveCell({ recordId: 'c', key: 'points' }));
		expect(card(el, 'Write docs').querySelector('[data-key="points"]')!.textContent).toBe('Points');
		press(root, 'Escape');
		expect(card(el, 'Write docs').querySelector('[data-key="points"]')).toBeNull();
	});

	it('opens records the way `rowOpen` says and selects through the card checkbox', () => {
		const onRecordOpen = vi.fn();
		const button = mount({ kind: ViewKind.List }, <ListView />, { lifecycle: { onRecordOpen } });
		click(card(button.el, 'Item 9').querySelector('.fg-open'));
		expect(onRecordOpen.mock.calls[0]![0].id).toBe('f');
		click(card(button.el, 'Item 9').querySelector('.fg-card-check'));
		expect(button.store.getState().selection).toEqual(['f']);
		expect(card(button.el, 'Item 9').getAttribute('aria-selected')).toBe('true');

		const primary = mount({ kind: ViewKind.List }, <ListView />, {
			lifecycle: { onRecordOpen },
			features: { rowOpen: { trigger: RowOpenTrigger.PrimaryClick } },
		});
		expect(primary.el.querySelector('.fg-open')).toBeNull();
		click(card(primary.el, 'Item 10').querySelector('[data-title]'));
		expect(onRecordOpen.mock.calls[1]![0].id).toBe('e');
		expect(primary.store.getState().editing).toBeNull();
	});

	it('is read-only when editing is off', () => {
		const { el, store, openMenu } = mount({ kind: ViewKind.List }, <ListView />, { features: { editing: false } });
		click(card(el, 'Fix login').querySelector('[data-title]'));
		click(card(el, 'Fix login').querySelector('[data-key="status"]'));
		expect(store.getState().editing).toBeNull();
		expect(openMenu).not.toHaveBeenCalled();
		expect(el.querySelector('.fg-add-button')).toBeNull();
	});
});

describe('GalleryView', () => {
	it('renders cards, with a cover area only when a cover property is set', () => {
		const plain = mount({ kind: ViewKind.Gallery }, <GalleryView />);
		expect(titles(plain.el)).toHaveLength(6);
		expect(plain.el.querySelector('.fg-card-cover')).toBeNull();
		expect(plain.el.querySelector('.fg-gallery')!.getAttribute('data-size')).toBe(CardSize.Medium);

		const made = makeStore();
		const withCover = mount(
			{ kind: ViewKind.Gallery, card: { coverKey: 'link', size: CardSize.Small } },
			<GalleryView />,
			{
				properties: [...made.config.properties, { key: 'link', kind: 'url' as any, name: 'Link' }],
				source: {
					...made.config.source,
					records: [
						{ id: 'x', name: 'With picture', link: 'https://x.test/a.png' },
						{ id: 'y', name: 'Unsafe', link: 'javascript:alert(1)' },
					],
				} as any,
			}
		);
		const covers = [...withCover.el.querySelectorAll('.fg-card-cover')];
		expect(covers).toHaveLength(2);
		expect(covers[0]!.querySelector('img')!.getAttribute('src')).toBe('https://x.test/a.png');
		expect(covers[1]!.querySelector('img')).toBeNull();
	});

	it('creates a record from the add row', async () => {
		const { el, store } = mount({ kind: ViewKind.Gallery }, <GalleryView />);
		click(byText(el, '.fg-add-button', 'New record'));
		await act(async () => {});
		expect(store.records).toHaveLength(7);
		expect(store.getState().editing?.cell.key).toBe('name');
	});

	it('says so when nothing matches', () => {
		const { el, store } = mount({ kind: ViewKind.Gallery }, <GalleryView />, { features: { inlineCreate: false } });
		act(() => store.setSearch('zzzz'));
		expect(el.querySelector('.fg-empty')!.textContent).toBe('Nothing found');
	});
});

describe('BoardView', () => {
	const board: Partial<ViewInit> = {
		kind: ViewKind.Board,
		groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
	};

	it('lays out a column per group with its cards', () => {
		const { el } = mount(board, <BoardView />);
		const columns = [...el.querySelectorAll<HTMLElement>('.fg-board-column')];
		expect(columns.map((c) => c.dataset.boardGroup)).toEqual(['todo', 'doing', 'done', '__empty__']);
		expect(columns.map((c) => titles(c))).toEqual([
			['Design grid', 'Item 10'],
			['Fix login'],
			['Write docs', 'Item 9'],
			['api cleanup'],
		]);
		expect(texts(columns[3]!, '.fg-group-toggle')).toEqual(['No value1']);
	});

	it('collapses a column from its header', () => {
		const { el, store } = mount(board, <BoardView />);
		click(el.querySelector('.fg-board-column .fg-group-toggle'));
		expect(store.view.groupBy!.collapsed).toEqual(['todo']);
		const first = el.querySelector<HTMLElement>('.fg-board-column')!;
		expect(first.dataset.collapsed).toBe('true');
		expect(titles(first)).toEqual([]);
		expect(first.querySelector('.fg-add-button')).toBeNull();
	});

	it('creates into the column whose button was used', async () => {
		const { el, store } = mount(board, <BoardView />);
		click(el.querySelectorAll('.fg-board-column')[1]!.querySelector('.fg-add-button'));
		await act(async () => {});
		const created = store.records.find((r) => !'abcdef'.includes(r.id))!;
		expect(created.status).toBe('doing');
	});

	it('moves a record to another group through the store', async () => {
		const { el, store } = mount(board, <BoardView />);
		store.reorderRecords(['a'], 'c', 'done');
		await act(async () => {});
		expect(store.getRecord('a')!.status).toBe('done');
		expect(titles(el.querySelectorAll('.fg-board-column')[2]!)).toEqual(['Fix login', 'Write docs', 'Item 9']);
	});

	it('keeps its cards while a store source fetches more', () => {
		const { el } = mount(board, <BoardView />, {
			source: {
				kind: SourceKind.Store,
				getId: (t) => t.id,
				getSnapshot: () => tasks,
				subscribe: () => () => {},
				getStatus: () => ({ loading: true, hasMore: true }),
				loadMore: () => {},
			},
		});
		expect(el.querySelectorAll('.fg-board-column').length).toBe(4);
		expect(titles(el.querySelectorAll('.fg-board-column')[0]!)).toEqual(['Design grid', 'Item 10']);
		expect(el.querySelector('.fg-loading')).toBeNull();
	});

	it('asks for a property when the view is not grouped, and explains when none can be', () => {
		const { el, openMenu } = mount({ kind: ViewKind.Board }, <BoardView />);
		expect(el.querySelector('.fg-board-column')).toBeNull();
		expect(el.querySelector('.fg-empty p')!.textContent).toContain('Pick a property');
		click(byText(el, '.fg-button', 'Choose property'));
		expect(openMenu.mock.calls[0]![0]).toBe(GridMenu.Group);

		const flat = mount({ kind: ViewKind.Board }, <BoardView />, { features: { grouping: false } });
		expect(flat.el.querySelector('.fg-empty p')!.textContent).toContain('nothing to build a board from');
		expect(flat.el.querySelector('.fg-empty .fg-button')).toBeNull();
	});
});

describe('BoardView lanes', () => {
	const lanes: Partial<ViewInit> = {
		kind: ViewKind.Board,
		groupBy: { key: 'status', collapsed: [], hidden: [], order: [], laneKey: 'done' },
	};
	const cell = (root: ParentNode, group: string, lane: string) =>
		root.querySelector<HTMLElement>(`.fg-board-column[data-board-group="${group}"][data-board-lane="${lane}"]`);

	it('repeats the columns in a lane per value, under one row of column heads', () => {
		const { el, store } = mount(lanes, <BoardView />);
		expect(texts(el, '.fg-board-heads .fg-group-toggle').map((t) => t.replace(/\d+$/, ''))).toEqual([
			'To do',
			'Doing',
			'Done',
			'No value',
		]);
		expect([...el.querySelectorAll<HTMLElement>('.fg-board-lane')].map((l) => l.dataset.lane)).toEqual([
			'false',
			'true',
		]);
		expect(texts(el, '.fg-board-lane-head')).toEqual(['Unchecked3', 'Checked3']);
		expect(titles(cell(el, 'todo', 'false')!)).toEqual(['Design grid', 'Item 10']);
		expect(titles(cell(el, 'done', 'true')!)).toEqual(['Write docs', 'Item 9']);
		expect(titles(cell(el, '__empty__', 'true')!)).toEqual(['api cleanup']);
		expect(titles(cell(el, 'todo', 'true')!)).toEqual([]);
		// The keyboard walks each column lane by lane, as drawn.
		expect(store.nav.rows.map((id) => store.lineOf({ recordId: '', lineId: id })!.recordId)).toEqual([
			'b',
			'e',
			'a',
			'c',
			'f',
			'd',
		]);
	});

	it('collapses a lane, which takes its cards off the board and the keyboard', () => {
		const { el, store } = mount(lanes, <BoardView />);
		click(el.querySelectorAll('.fg-board-lane-head .fg-group-toggle')[1]);
		expect(store.view.groupBy!.collapsedLanes).toEqual(['true']);
		expect(el.querySelector('.fg-board-lane[data-lane="true"] .fg-board-column')).toBeNull();
		expect(store.nav.rows).toHaveLength(3);
	});

	it('moves a card across lanes and columns, and creates into a cell', async () => {
		const { el, store } = mount(lanes, <BoardView />);
		store.reorderRecords(['a'], null, 'todo', undefined, 'doing', 'true');
		await act(async () => {});
		expect(store.getRecord('a')).toMatchObject({ status: 'todo', done: true });
		expect(titles(cell(el, 'todo', 'true')!)).toEqual(['Fix login']);
		// Within its own lane only the column changes.
		store.reorderRecords(['b'], null, 'doing', undefined, 'todo', 'false');
		await act(async () => {});
		expect(store.getRecord('b')).toMatchObject({ status: 'doing', done: false });

		click(cell(el, 'done', 'false')!.querySelector('.fg-add-button'));
		await act(async () => {});
		const created = store.records.find((r) => !'abcdef'.includes(r.id))!;
		expect(created).toMatchObject({ status: 'done', done: false });
	});

	it('hides empty lanes and groups when asked, and drops lanes outside a board', () => {
		const { el, store } = mount(
			{ ...lanes, groupBy: { ...lanes.groupBy!, laneKey: 'status', key: 'done' } },
			<BoardView />,
			{ features: { grouping: { allowedKinds: undefined } } }
		);
		// Status lanes include its declared options; "doing" and the empty value hold one card each.
		expect([...el.querySelectorAll<HTMLElement>('.fg-board-lane')].map((l) => l.dataset.lane)).toEqual([
			'todo',
			'doing',
			'done',
			'__empty__',
		]);
		act(() => store.setLane(undefined));
		expect(el.querySelector('.fg-board-lane')).toBeNull();
		act(() => store.setLane('status'));
		act(() => store.updateRecords([{ id: 'a', changes: { status: 'todo' } }]));
		act(() => store.setGroupOptions({ hideEmpty: true }));
		expect([...el.querySelectorAll<HTMLElement>('.fg-board-lane')].map((l) => l.dataset.lane)).toEqual([
			'todo',
			'done',
			'__empty__',
		]);
		// Lanes belong to the board.
		act(() => store.setViewKind(ViewKind.Grid));
		expect(store.lanes).toBeNull();
	});
});

describe('ChartView', () => {
	const chart = (state: Partial<ChartState>, overrides = {}) =>
		mount({ kind: ViewKind.Chart, chart: state }, <ChartView />, overrides);

	it('draws one bar per category, with a table of the same numbers', () => {
		const { el } = chart({ xKey: 'status' });
		expect(el.querySelector('.fg-chart-title')!.textContent).toBe('Record count · Status');
		expect(el.querySelectorAll('.fg-chart-bar')).toHaveLength(4);
		expect(texts(el, 'table tbody th')).toEqual(['To do', 'Doing', 'Done', 'No value']);
		expect(texts(el, 'table tbody td')).toEqual(['2', '1', '2', '1']);
		// One series: no legend.
		expect(el.querySelector('.fg-chart-legend')).toBeNull();
	});

	it('splits into series with a legend, and hides it on request', () => {
		const { el, store } = chart({ xKey: 'status', yKey: 'points', seriesKey: 'done' });
		expect(texts(el, '.fg-chart-legend li')).toEqual(['Unchecked', 'Checked']);
		expect(el.querySelector('.fg-chart-title')!.textContent).toBe('Sum · Points · Status');
		act(() => store.updateView({ chart: { ...store.view.chart!, showLegend: false } }));
		expect(el.querySelector('.fg-chart-legend')).toBeNull();
	});

	it('shows a tooltip for the hovered category', () => {
		const { el } = chart({ xKey: 'status', yKey: 'points' });
		const hit = el.querySelectorAll('.fg-chart-hit')[0]!;
		act(() => void hit.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
		expect(el.querySelector('.fg-chart-tip-title')!.textContent).toBe('To do');
		expect(el.querySelector('.fg-chart-tip-row b')!.textContent).toBe('9');
	});

	it('draws lines, and pies with a share per slice', () => {
		const line = chart({ kind: ChartKind.Line, xKey: 'due', dateBucket: DateBucket.Year, showEmpty: false });
		expect(line.el.querySelectorAll('.fg-chart-line')).toHaveLength(1);
		expect(texts(line.el, '.fg-chart-label')).toEqual(['2025', '2026']);

		const pie = chart({ kind: ChartKind.Donut, xKey: 'done' });
		expect(pie.el.querySelectorAll('.fg-chart-slice')).toHaveLength(2);
		expect(texts(pie.el, '.fg-chart-legend-value')).toEqual(['3 · 50%', '3 · 50%']);
		expect(pie.el.querySelector('.fg-chart-total')!.textContent).toBe('6');
	});

	it('follows the filter, and hands the data to a custom renderer', () => {
		const render = vi.fn(() => <div className="mine" />);
		const { el, store } = chart(
			{ kind: ChartKind.Custom, xKey: 'status' },
			{
				views: {
					initial: [{ id: 'v', kind: ViewKind.Chart, chart: { kind: ChartKind.Custom, xKey: 'status' } }],
					chart: { render },
				},
			}
		);
		expect(el.querySelector('.mine')).not.toBeNull();
		act(() => store.setSearch('item'));
		const data = render.mock.calls.at(-1)![0 as never] as unknown as ChartData;
		expect(data.categories.map((c) => c.id)).toEqual(['todo', 'done']);
	});

	it('ignores the grouping of the view it was switched from', () => {
		const { el } = mount(
			{ kind: ViewKind.Chart, groupBy: { key: 'status', collapsed: ['todo'], hidden: [], order: [] } },
			<ChartView />
		);
		expect(texts(el, 'table tbody td')).toEqual(['2', '1', '2', '1']);
	});
});

describe('GraphView', () => {
	it('explains itself where a worker canvas is not available', () => {
		const { el } = mount({ kind: ViewKind.Graph }, <GraphView />);
		expect(el.querySelector('.fg-empty')!.textContent).toContain('canvas in a worker');
	});
});
