import { describe, expect, it } from 'vitest';
import {
	Align,
	CalendarRange,
	CardAspect,
	CardCover,
	CardSize,
	LineKind,
	NavDirection,
	Pin,
	PropertyKind,
	RowHeight,
	SortDirection,
	TimelineScale,
	ViewKind,
} from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { ViewState } from '../types/view';
import { decodeTsv, encodeTsv, planPaste, serializeRange } from './clipboard';
import {
	DEFAULT_COLUMN_WIDTHS,
	arrayMove,
	clampWidth,
	columnAlign,
	flexWeight,
	isOffered,
	layoutColumns,
} from './columns';
import { getId, properties, tasks } from './fixtures';
import { canGroupBy, groupRecords } from './group';
import { buildLines, keepLines, recordLines } from './lines';
import { extendRange, isCellInRange, moveCell, rangeCells, rowSpan } from './navigation';
import { propertyMap } from './query';
import { formatValue, parseValue } from './values';
import { normalizeView, normalizeViews, updateFilterNode } from './view';

const map = propertyMap(properties);
const prop = (key: string) => map.get(key)!;
const grid = { rows: ['a', 'b', 'c'], cols: ['name', 'status', 'points'], pageSize: 2 };
const cell = (recordId: string, key: string) => ({ recordId, key });

describe('navigation', () => {
	it('moves and clamps at the edges', () => {
		expect(moveCell(grid, null, NavDirection.Down)).toEqual(cell('a', 'name'));
		expect(moveCell(grid, cell('a', 'name'), NavDirection.Right)).toEqual(cell('a', 'status'));
		expect(moveCell(grid, cell('a', 'name'), NavDirection.Up)).toEqual(cell('a', 'name'));
		expect(moveCell(grid, cell('c', 'points'), NavDirection.Down)).toEqual(cell('c', 'points'));
		expect(moveCell(grid, cell('a', 'status'), NavDirection.PageDown)).toEqual(cell('c', 'status'));
		expect(moveCell(grid, cell('b', 'status'), NavDirection.GridEnd)).toEqual(cell('c', 'points'));
		expect(moveCell(grid, cell('b', 'status'), NavDirection.RowStart)).toEqual(cell('b', 'name'));
		expect(moveCell({ rows: [], cols: [] }, null, NavDirection.Down)).toBeNull();
	});

	it('tab order wraps between rows', () => {
		expect(moveCell(grid, cell('a', 'points'), NavDirection.Next)).toEqual(cell('b', 'name'));
		expect(moveCell(grid, cell('b', 'name'), NavDirection.Prev)).toEqual(cell('a', 'points'));
		expect(moveCell(grid, cell('c', 'points'), NavDirection.Next)).toEqual(cell('c', 'points'));
	});

	it('falls back to the first cell when the cursor is on a hidden column', () => {
		expect(moveCell(grid, cell('a', 'gone'), NavDirection.Right)).toEqual(cell('a', 'name'));
	});

	it('extends and enumerates ranges', () => {
		const r1 = extendRange(grid, null, cell('a', 'name'), NavDirection.Down)!;
		const r2 = extendRange(grid, r1, cell('a', 'name'), NavDirection.Right)!;
		expect(r2).toEqual({ anchor: cell('a', 'name'), focus: cell('b', 'status') });
		expect(rangeCells(grid, r2)).toHaveLength(2);
		expect(rangeCells(grid, r2)[1]).toEqual([cell('b', 'name'), cell('b', 'status')]);
		expect(isCellInRange(grid, r2, cell('b', 'name'))).toBe(true);
		expect(isCellInRange(grid, r2, cell('c', 'name'))).toBe(false);
		expect(rowSpan(grid.rows, 'c', 'a')).toEqual(['a', 'b', 'c']);
	});
});

describe('clipboard', () => {
	it('round-trips TSV with tabs, quotes and newlines', () => {
		const rows = [
			['plain', 'has\ttab', 'has "quote"'],
			['multi\nline', '', 'end'],
		];
		expect(decodeTsv(encodeTsv(rows))).toEqual(rows);
		expect(decodeTsv('a\tb\r\nc\td\r\n')).toEqual([
			['a', 'b'],
			['c', 'd'],
		]);
	});

	it('serialises a range with display names', () => {
		const text = serializeRange(tasks.slice(0, 2), [prop('name'), prop('status'), prop('tags'), prop('done')], {
			headers: true,
		});
		expect(decodeTsv(text)).toEqual([
			['Name', 'Status', 'Tags', 'Done'],
			['Fix login', 'Doing', 'Bug, API', 'false'],
			['Design grid', 'To do', 'UI', 'false'],
		]);
	});

	it('plans a paste, parsing per kind and skipping read-only cells', () => {
		const plan = planPaste('Renamed\tdone\tui, bug\t21\nSecond\tnope\t\tabc\nThird', {
			records: tasks.slice(0, 2),
			properties: [prop('name'), prop('status'), prop('tags'), prop('points')],
			getId,
			canEdit: (r, p) => !(r.id === 'b' && p.key === 'name'),
		});
		expect(plan.changes).toEqual([
			{ id: 'a', changes: { name: 'Renamed', status: 'done', tags: ['ui', 'bug'], points: 21 } },
			{ id: 'b', changes: { status: null, tags: [], points: null } },
		]);
		expect(plan.overflowRows).toBe(1);
	});

	it('fills a selected range from one copied cell', () => {
		const plan = planPaste('5', {
			records: tasks.slice(0, 2),
			properties: [prop('points')],
			getId,
			canEdit: () => true,
			fill: { rows: 2, cols: 1 },
		});
		expect(plan.changes.map((c) => c.changes.points)).toEqual([5, 5]);
	});

	it('formats and parses values', () => {
		expect(
			formatValue(1234.5, {
				...prop('points'),
				format: { style: 'currency', currency: 'USD' },
				locale: 'en-US',
			} as any)
		).toBe('$1,234.50');
		expect(parseValue('1,234.5', prop('points'))).toBe(1234.5);
		expect(parseValue('yes', prop('done'))).toBe(true);
		expect(parseValue('not a date', prop('due'))).toBeNull();
		expect(parseValue('Doing', prop('status'))).toBe('doing');
	});
});

describe('columns', () => {
	it('lays out visible columns with frozen split', () => {
		const view = normalizeView(
			{
				id: 'v',
				properties: [
					{ key: 'name', width: 200 },
					{ key: 'points', width: 100 },
					{ key: 'status', visible: false },
				],
			},
			properties
		);
		const layout = layoutColumns(view.properties, map, 1);
		expect(layout.columns.map((c) => `${c.key}@${c.left}`)).toEqual(['name@0', 'points@200']);
		expect(layout.frozenWidth).toBe(200);
		expect(layout.totalWidth).toBe(300);
		expect(layout.columns[0]!.frozen).toBe(true);
		expect(layout.columns[1]!.frozen).toBe(false);
	});

	it('clamps widths and moves items immutably', () => {
		expect(clampWidth(5)).toBe(56);
		expect(clampWidth(5000)).toBe(1000);
		expect(clampWidth(30, { ...prop('name'), width: { min: 20 } })).toBe(30);
		const list = ['a', 'b', 'c'];
		expect(arrayMove(list, 0, 2)).toEqual(['b', 'c', 'a']);
		expect(list).toEqual(['a', 'b', 'c']);
	});
});

describe('keepLines', () => {
	const getId = (t: { id: string }) => t.id;
	const records = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

	it('keeps unchanged lines and the whole list when nothing changed', () => {
		const first = buildLines({ getId, records, addRow: true });
		expect(keepLines([], first)).toBe(first);
		const again = buildLines({ getId, records, addRow: true });
		expect(again).not.toBe(first);
		expect(keepLines(first, again)).toBe(first);
	});

	it('replaces only the lines whose fields changed', () => {
		const first = buildLines({ getId, records });
		const changed = { id: 'b' };
		const next = keepLines(first, buildLines({ getId, records: [records[0]!, changed, records[2]!] }));
		expect(next).not.toBe(first);
		expect(next.map((l, i) => l === first[i])).toEqual([true, false, true]);
		// A moved record keeps its line only if its index did not change.
		const moved = keepLines(first, buildLines({ getId, records: [records[1]!, records[0]!, records[2]!] }));
		expect(moved[2]).toBe(first[2]);
		expect(moved[0]).not.toBe(first[1]);
	});
});

describe('flex and pinned columns', () => {
	const custom = (key: string, extra: Partial<PropertySpec> = {}) =>
		({ key, name: key, kind: PropertyKind.Text, ...extra }) as PropertySpec;
	const layoutOf = (list: PropertySpec[], space?: number, tail = 0, stored?: Record<string, number>) => {
		const m = propertyMap(list);
		const view = normalizeView(
			{ id: 'v', properties: stored ? list.map((p) => ({ key: p.key, width: stored[p.key] })) : undefined },
			list
		);
		return layoutColumns(view.properties, m, 0, { space, tail });
	};
	const widthsOf = (layout: { columns: { key: string; width: number }[] }) =>
		Object.fromEntries(layout.columns.map((c) => [c.key, c.width]));

	it('shares the leftover width by weight', () => {
		const list = [
			custom('a', { width: { default: 100 } }),
			custom('b', { width: { flex: 1 } }),
			custom('c', { width: { flex: 2 } }),
		];
		expect(widthsOf(layoutOf(list, 1000))).toEqual({ a: 100, b: 300, c: 600 });
		// The trailing column is taken off first; rounding goes to the last flex column.
		expect(widthsOf(layoutOf(list, 1000, 48))).toEqual({ a: 100, b: 284, c: 568 });
		expect(layoutOf(list, 1000).flexible).toBe(true);
	});

	it('holds flex columns within min and max and shares the rest again', () => {
		const list = [
			custom('a', { width: { flex: 1, min: 400 } }),
			custom('b', { width: { flex: 1, max: 150 } }),
			custom('c', { width: { flex: 1 } }),
		];
		expect(widthsOf(layoutOf(list, 600))).toEqual({ a: 400, b: 100, c: 100 });
		expect(widthsOf(layoutOf(list, 2000))).toEqual({ a: 925, b: 150, c: 925 });
	});

	it('gives flex columns their default width while the space is unknown, and keeps a stored width', () => {
		const list = [custom('a', { width: { flex: 1, default: 222 } }), custom('b', { width: { flex: 1 } })];
		expect(widthsOf(layoutOf(list))).toEqual({ a: 222, b: 180 });
		// A width in the view (a resize) fixes the column; the other one takes the rest.
		const pinnedByHand = layoutOf(list, 1000, 0, { a: 250 });
		expect(widthsOf(pinnedByHand)).toEqual({ a: 250, b: 750 });
		expect(pinnedByHand.columns.map((c) => c.flex)).toEqual([false, true]);
	});

	it('lets every column without a width of its own flex by the grid-wide weight', () => {
		const list = [
			custom('a', { width: { default: 100 } }),
			custom('b'),
			custom('c', { width: { flex: 2 } }),
			custom('d', { width: { flex: 0 } }),
		];
		const m = propertyMap(list);
		const widths = { ...DEFAULT_COLUMN_WIDTHS, flex: 1 };
		const view = normalizeView({ id: 'v' }, list, { columnWidths: widths });
		// New views leave flex columns without a stored width.
		expect(view.properties.map((p) => p.width)).toEqual([100, undefined, undefined, 180]);
		const layout = layoutColumns(view.properties, m, 0, { widths, space: 1000 });
		expect(widthsOf(layout)).toEqual({ a: 100, b: 240, c: 480, d: 180 });
		expect([flexWeight(list[1]!), flexWeight(list[1]!, widths)]).toEqual([0, 1]);
	});

	it('keeps pinned properties out of the column order, the view and the pickers', () => {
		const list = [
			custom('dot', { pin: Pin.Start, width: { default: 24 } }),
			custom('name', { primary: true }),
			custom('menu', { pin: Pin.End, width: { default: 34 } }),
			custom('more', { pin: Pin.End, width: { default: 30 } }),
		];
		const view = normalizeView({ id: 'v' }, list);
		expect(view.properties.map((p) => p.key)).toEqual(['name']);
		const layout = layoutOf(list, 1000, 48);
		expect(layout.columns.map((c) => c.key)).toEqual(['name']);
		expect(layout.pinStart.map((c) => `${c.key}@${c.left}:${c.width}`)).toEqual(['dot@0:24']);
		expect(layout.pinEnd.map((c) => `${c.key}@${c.left}:${c.width}`)).toEqual(['menu@0:34', 'more@34:30']);
		expect(layout.pinStartWidth).toBe(24);
		// The tail is the wider of the end pins (64) and the property-list button (48).
		expect(layout.tailWidth).toBe(64);
		expect(isOffered(list[0]!)).toBe(false);
		expect(canGroupBy({ ...list[0]!, kind: PropertyKind.Select, options: [] } as PropertySpec)).toBe(false);
	});
});

describe('view', () => {
	it('keeps every field of a stored view', () => {
		const base = normalizeView({ id: 'v' }, properties);
		// Required<>: a new ViewState field fails to compile here until it is listed, and the
		// expectation below then fails if normalizeView drops it.
		const full: Required<ViewState> = {
			id: 'v',
			name: 'Every field',
			kind: ViewKind.Board,
			properties: base.properties,
			filter: base.filter,
			sorts: [{ id: 's', key: 'points', direction: SortDirection.Desc }],
			groupBy: {
				key: 'status',
				collapsed: ['x'],
				hidden: [],
				order: ['y'],
				hideEmpty: true,
				laneKey: 'done',
				collapsedLanes: ['true'],
			},
			frozenCount: 2,
			rowHeight: RowHeight.Tall,
			wrap: true,
			filterRow: true,
			manualOrder: ['b', 'a'],
			expanded: ['a'],
			card: {
				size: CardSize.Large,
				coverKey: undefined as never,
				cover: CardCover.Computed,
				aspect: CardAspect.Portrait,
				hideLabels: true,
			},
			customId: 'timeline',
			chart: base.chart!,
			graph: base.graph!,
			calendar: { dateKey: 'due', endKey: undefined, range: CalendarRange.Week, weekStart: 0 },
			timeline: {
				startKey: 'due',
				endKey: undefined,
				laneKey: 'status',
				scale: TimelineScale.Month,
				showToday: false,
				showWeekends: false,
				colorKey: 'status',
				dependencyKey: undefined,
			},
		};
		const again = normalizeView(full, properties) as unknown as Record<string, unknown>;
		for (const [key, value] of Object.entries(full)) expect([key, again[key]]).toEqual([key, value]);
	});

	it('keeps the filter-row flag and the custom layout id of a stored view', () => {
		const view = normalizeView({ id: 'v', filterRow: true, customId: 'timeline' }, properties);
		expect(view).toMatchObject({ filterRow: true, customId: 'timeline' });
		expect(normalizeView({ id: 'w' }, properties)).toMatchObject({ filterRow: undefined, customId: undefined });
	});

	it('fills defaults and shows every property when none are listed', () => {
		const [view] = normalizeViews(undefined, properties, { frozenCount: 2, rowHeight: RowHeight.Medium });
		expect(view!.properties.map((p) => p.key)).toEqual(['name', 'status', 'tags', 'points', 'due', 'done']);
		expect(view!.properties.every((p) => p.visible)).toBe(true);
		expect(view!.frozenCount).toBe(2);
		expect(view!.rowHeight).toBe(RowHeight.Medium);
		expect(view!.filter.rules).toEqual([]);
	});

	it('drops removed properties, keeps the primary visible, hides unlisted ones', () => {
		const view = normalizeView(
			{
				id: 'v',
				properties: [{ key: 'gone' }, { key: 'points' }, { key: 'name', visible: false }],
				sorts: [{ id: 's', key: 'gone', direction: 'asc' as any }],
				groupBy: { key: 'gone', collapsed: [], hidden: [], order: [] },
				frozenCount: 9,
			},
			properties,
			{ frozenMax: 3 }
		);
		expect(view.properties.slice(0, 2).map((p) => `${p.key}:${p.visible}`)).toEqual(['points:true', 'name:true']);
		expect(view.properties.find((p) => p.key === 'status')!.visible).toBe(false);
		expect(view.sorts).toEqual([]);
		expect(view.groupBy).toBeUndefined();
		expect(view.frozenCount).toBe(3);
	});

	it('updates and removes filter nodes immutably', () => {
		const filter = {
			id: 'root',
			operator: 'and' as any,
			rules: [{ id: 'r1', key: 'name', condition: 'contains' as any, value: 'a' }],
		};
		const changed = updateFilterNode(filter, 'r1', (n) => ({ ...n, value: 'b' }));
		expect((changed.rules[0] as any).value).toBe('b');
		expect((filter.rules[0] as any).value).toBe('a');
		expect(updateFilterNode(filter, 'r1', () => null).rules).toEqual([]);
	});
});

describe('lines', () => {
	it('flattens an ungrouped list with an add row', () => {
		const lines = buildLines({ getId, records: tasks.slice(0, 2), addRow: true });
		expect(lines.map((l) => l.kind)).toEqual([LineKind.Record, LineKind.Record, LineKind.AddRow]);
	});

	it('flattens groups, skipping collapsed ones, with unique line ids', () => {
		const { groups, byGroup } = groupRecords(tasks, prop('tags'));
		const lines = buildLines({ getId, groups, byGroup, collapsed: ['ui'], addRow: true, groupFooters: true });
		const headers = lines.filter((l) => l.kind === LineKind.GroupHeader);
		expect(headers).toHaveLength(4);
		expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
		const records = recordLines(lines);
		expect(records).toHaveLength(6); // bug 3 + api 2 + empty 1; ui collapsed
		expect(records.map((r) => r.recordIndex)).toEqual([0, 1, 2, 3, 4, 5]);
		expect(lines.filter((l) => l.kind === LineKind.AddRow)).toHaveLength(3);
	});
});

describe('columnAlign', () => {
	const number = properties.find((p) => p.key === 'points')!;
	const text = properties.find((p) => p.key === 'name')!;

	it('takes the view, then the property, then right for numbers', () => {
		expect(columnAlign({}, number)).toBe(Align.Right);
		expect(columnAlign({}, text)).toBe(Align.Left);
		expect(columnAlign({}, { ...text, align: Align.Center })).toBe(Align.Center);
		expect(columnAlign({ align: Align.Left }, number)).toBe(Align.Left);
	});
});
