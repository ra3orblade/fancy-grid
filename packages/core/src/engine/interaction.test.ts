import { describe, expect, it } from 'vitest';
import { LineKind, NavDirection, RowHeight } from '../types/enums';
import { decodeTsv, encodeTsv, planPaste, serializeRange } from './clipboard';
import { arrayMove, clampWidth, layoutColumns } from './columns';
import { getId, properties, tasks } from './fixtures';
import { groupRecords } from './group';
import { buildLines, recordLines } from './lines';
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

describe('view', () => {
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
