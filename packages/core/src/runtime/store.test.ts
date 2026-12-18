import { describe, expect, it, vi } from 'vitest';
import { type Task, properties, tasks } from '../engine/fixtures';
import { EMPTY_GROUP } from '../engine/group';
import {
	AggregateKind,
	FilterCondition,
	FilterOperator,
	GridMenu,
	InsertPlacement,
	LineKind,
	NavDirection,
	SortDirection,
	SourceEventKind,
	SourceKind,
} from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import type { SourceEvent } from '../types/source';
import { GridStore } from './store';

const memoryStorage = () => {
	const data = new Map<string, unknown>();
	return { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v), data };
};

function make(overrides: Partial<GridConfig<Task>> = {}) {
	const openMenu = vi.fn();
	const onChange = vi.fn();
	const config: GridConfig<Task> = {
		id: 'test',
		properties,
		source: { kind: SourceKind.Memory, records: tasks, getId: (t) => t.id, onChange },
		storage: memoryStorage(),
		...overrides,
	};
	const store = new GridStore<Task>(config, { openMenu, closeMenus: vi.fn() });
	store.mount();
	return { store, openMenu, onChange, config };
}

const ids = (store: GridStore<Task>) => store.records.map((r) => r.id).join('');
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('GridStore with a memory source', () => {
	it('loads, filters, sorts and searches', () => {
		const { store } = make();
		expect(ids(store)).toBe('abcdef');
		expect(store.total).toBe(6);

		store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]);
		expect(ids(store)).toBe('fbdaec');

		store.setFilter({
			id: 'root',
			operator: FilterOperator.And,
			rules: [{ id: 'r', key: 'done', condition: FilterCondition.Equal, value: true }],
		});
		expect(ids(store)).toBe('fdc');

		store.setSearch('api');
		expect(ids(store)).toBe('d');
	});

	it('edits optimistically through the source and reports the change', () => {
		const onCellChange = vi.fn();
		const { store, onChange } = make({ lifecycle: { onCellChange } });
		store.setValue('a', 'points', 21);
		expect(store.getRecord('a')!.points).toBe(21);
		expect(tasks[0]!.points).toBe(3); // the input array is never mutated
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onCellChange.mock.calls[0]![0]).toMatchObject({ id: 'a', changes: { points: 21 } });

		// Unchanged values and read-only properties are ignored.
		store.setValue('a', 'points', 21);
		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it('respects readonly, editing off and a read-only source', () => {
		const ro = make({
			properties: properties.map((p) => (p.key === 'points' ? { ...p, readonly: (t: Task) => t.done } : p)),
		});
		expect(ro.store.canEdit(tasks[0]!, 'points')).toBe(true);
		expect(ro.store.canEdit(tasks[2]!, 'points')).toBe(false);

		const off = make({ features: { editing: false } });
		expect(off.store.canEdit(tasks[0]!, 'name')).toBe(false);
		expect(off.store.canCreate).toBe(false);

		const source = make({
			source: { kind: SourceKind.Memory, records: tasks, getId: (t) => t.id, readonly: true },
		});
		expect(source.store.canEdit(tasks[0]!, 'name')).toBe(false);
		expect(source.store.canRemove).toBe(false);
		expect(source.store.lines.some((l) => l.kind === LineKind.AddRow)).toBe(false);
	});

	it('creates records that satisfy the active filter, then removes them', async () => {
		const { store } = make();
		store.setFilter({
			id: 'root',
			operator: FilterOperator.And,
			rules: [{ id: 'r', key: 'status', condition: FilterCondition.AnyOf, value: ['doing'] }],
		});
		expect(ids(store)).toBe('a');
		const record = await store.createRecord({ name: 'New' });
		expect(record!.status).toBe('doing');
		expect(store.records).toHaveLength(2);
		expect(store.getState().editing?.cell).toMatchObject({ recordId: record!.id, key: 'name' });

		store.removeRecords([record!.id]);
		await flush();
		expect(ids(store)).toBe('a');
		expect(store.getState().editing).toBeNull();
	});

	it('lets a lifecycle hook veto removal', async () => {
		const { store } = make({ lifecycle: { onBeforeRecordsRemove: () => false } });
		store.removeRecords(['a']);
		await flush();
		expect(store.records).toHaveLength(6);
	});

	it('groups, collapses and seeds new records with the group value', async () => {
		const { store } = make();
		store.setGroupBy('status');
		const headers = store.lines.filter((l) => l.kind === LineKind.GroupHeader);
		expect(headers.map((h) => (h.kind === LineKind.GroupHeader ? `${h.group.id}:${h.group.count}` : ''))).toEqual([
			'todo:2',
			'doing:1',
			'done:2',
			`${EMPTY_GROUP}:1`,
		]);
		expect(store.total).toBe(6);

		store.toggleGroup('todo');
		expect(store.records).toHaveLength(4);
		expect(store.view.groupBy!.collapsed).toEqual(['todo']);

		const record = await store.createRecord({}, { groupId: 'done' });
		expect(record!.status).toBe('done');

		// Text is not groupable.
		store.setGroupBy('name');
		expect(store.view.groupBy!.key).toBe('status');
	});

	it('reorders manually and moves records between groups', async () => {
		const { store } = make();
		store.reorderRecords(['e'], 'a');
		await flush();
		expect(ids(store)).toBe('eabcdf');
		store.reorderRecords(['a'], null, undefined, 'f');
		await flush();
		expect(ids(store)).toBe('ebcdfa');

		// Sorting disables manual reordering.
		store.setSorts([{ id: 's', key: 'name', direction: SortDirection.Asc }]);
		expect(store.canReorder).toBe(false);
		store.setSorts([]);

		store.setGroupBy('status');
		store.reorderRecords(['a'], null, 'done');
		await flush();
		expect(store.getRecord('a')!.status).toBe('done');
	});

	it('moves the cursor, extends ranges and prunes focus when rows disappear', () => {
		const { store } = make();
		store.setActiveCell({ recordId: 'a', key: 'name' });
		store.move(NavDirection.Down);
		store.move(NavDirection.Right);
		expect(store.getState().activeCell).toMatchObject({ recordId: 'b', key: 'status' });

		store.extend(NavDirection.Down);
		expect(store.getState().range).toMatchObject({
			anchor: { recordId: 'b' },
			focus: { recordId: 'c', key: 'status' },
		});

		store.setSelection(['b', 'c']);
		store.setSearch('docs'); // only "Write docs" (c) remains
		expect(store.getState().activeCell).toBeNull();
		expect(store.getState().selection).toEqual(['c']);
	});

	it('activates cells by editor kind', () => {
		const { store, openMenu } = make();
		store.activate({ recordId: 'a', key: 'done' });
		expect(store.getRecord('a')!.done).toBe(true);

		store.activate({ recordId: 'a', key: 'name' }, 'x');
		expect(store.getState().editing).toMatchObject({ cell: { recordId: 'a', key: 'name' }, initialText: 'x' });
		store.commitEdit('Renamed');
		expect(store.getRecord('a')!.name).toBe('Renamed');

		store.activate({ recordId: 'a', key: 'status' });
		expect(openMenu).toHaveBeenCalledWith(
			GridMenu.CellSelect,
			null,
			expect.objectContaining({ recordId: 'a', key: 'status', grid: store.ctx })
		);

		store.activate({ recordId: 'a', key: 'due' });
		expect(openMenu).toHaveBeenLastCalledWith(
			GridMenu.CellDate,
			null,
			expect.objectContaining({ recordId: 'a', key: 'due' })
		);
		expect(store.getState().editing).toBeNull();
	});

	it('edits dates inline when the date picker is disabled', () => {
		const { store, openMenu } = make({ menus: { [GridMenu.CellDate]: false } });
		store.activate({ recordId: 'a', key: 'due' });
		expect(openMenu).not.toHaveBeenCalled();
		expect(store.getState().editing).toMatchObject({ cell: { recordId: 'a', key: 'due' } });
	});

	it('manages columns: visibility, order, width, frozen count, aggregates', () => {
		const { store } = make({ features: { frozen: { count: 1, max: 2 } } });
		const keys = () => store.layout.columns.map((c) => c.key).join(',');
		expect(keys()).toBe('name,status,tags,points,due,done');

		store.updateColumn('tags', { visible: false });
		store.updateColumn('name', { visible: false }); // the primary column cannot be hidden
		expect(keys()).toBe('name,status,points,due,done');

		store.moveColumn('done', 1);
		expect(keys()).toBe('name,done,status,points,due');

		store.updateColumn('status', { width: 5 });
		expect(store.layout.columns.find((c) => c.key === 'status')!.width).toBe(56);

		store.setFrozenCount(9);
		expect(store.view.frozenCount).toBe(2);
		expect(store.layout.frozenWidth).toBe(store.layout.columns[1]!.left + store.layout.columns[1]!.width);

		store.setAggregate('points', AggregateKind.Sum);
		expect(store.aggregateValue('points', AggregateKind.Sum)).toBe(30);
		store.setGroupBy('status');
		expect(store.aggregateValue('points', AggregateKind.Sum)).toBe(30); // whole view, each record once
		expect(store.aggregateValue('points', AggregateKind.Sum, 'todo')).toBe(9);
	});

	it('manages views and persists them', () => {
		const storage = memoryStorage();
		const onViewsChange = vi.fn();
		const { store } = make({ storage, views: { storage: { key: 'k' }, onChange: onViewsChange } });
		const created = store.createView({ name: 'Second' });
		expect(store.view.id).toBe(created.id);
		store.setSorts([{ id: 's', key: 'name', direction: SortDirection.Asc }]);
		store.duplicateView(created.id);
		expect(store.getState().views.map((v) => v.name)).toEqual(['All', 'Second', 'Second 2']);
		store.removeView(created.id);
		expect(store.getState().views).toHaveLength(2);
		expect(onViewsChange).toHaveBeenCalled();

		// A new store with the same storage restores the views.
		const again = make({ storage, views: { storage: { key: 'k' } } });
		expect(again.store.getState().views.map((v) => v.name)).toEqual(['All', 'Second 2']);
		expect(again.store.view.sorts).toHaveLength(1);
		expect(ids(again.store)).toBe('dbafec');
	});

	it('leaves controlled views to the host', () => {
		const onViewsChange = vi.fn();
		const first = make();
		const value = first.store.getState().views;
		const { store, config } = make({ views: { value, onChange: onViewsChange } });
		store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]);
		expect(store.view.sorts).toEqual([]); // nothing changes until the host feeds it back
		const next = onViewsChange.mock.calls[0]![0];
		store.setConfig({ ...config, views: { value: next, onChange: onViewsChange } });
		expect(ids(store)).toBe('fbdaec');
	});

	it('adopts a new records array from config', () => {
		const { store, config } = make();
		store.setConfig({
			...config,
			source: { ...config.source, records: tasks.slice(0, 2) } as GridConfig<Task>['source'],
		});
		expect(ids(store)).toBe('ab');
	});

	it('translates with overrides and placeholders', () => {
		const { store } = make({ locale: { selected: '{count} gewählt' } });
		expect(store.t('selected', { count: 3 })).toBe('3 gewählt');
		expect(store.t('filter')).toBe('Filter');
		expect(store.t('missing.key')).toBe('missing.key');
	});
});

describe('GridStore with a remote source', () => {
	function remote(overrides: Partial<GridConfig<Task>['source']> = {}) {
		let emit: (e: SourceEvent<Task>) => void = () => {};
		const query = vi.fn(async (q: { offset: number; limit: number }) => {
			const page = tasks.slice(q.offset, q.offset + q.limit);
			return { records: page, total: tasks.length };
		});
		const update = vi.fn(async () => {});
		const { store } = make({
			source: {
				kind: SourceKind.Remote,
				getId: (t: Task) => t.id,
				pageSize: 4,
				query,
				update,
				subscribe: (fn: (e: SourceEvent<Task>) => void) => {
					emit = fn;
					return () => {};
				},
				...overrides,
			} as GridConfig<Task>['source'],
		});
		return { store, query, update, emit: (e: SourceEvent<Task>) => emit(e) };
	}

	it('pages on demand and derives capabilities from the source', async () => {
		const { store, query } = remote();
		expect(store.getState().loading).toBe(true);
		await flush();
		expect(ids(store)).toBe('abcd');
		expect(store.total).toBe(6);

		store.loadMore();
		await flush();
		expect(ids(store)).toBe('abcdef');
		store.loadMore(); // nothing left
		await flush();
		expect(query).toHaveBeenCalledTimes(2);

		expect(store.canCreate).toBe(false); // no `create`
		expect(store.canRemove).toBe(false); // no `remove`
		expect(store.canGroup).toBe(false); // no `groups`
		expect(store.canAggregate).toBe(false); // no `aggregate`
	});

	it('rolls an optimistic edit back when the server rejects it', async () => {
		const onError = vi.fn();
		const update = vi.fn(async () => {
			throw new Error('nope');
		});
		const { store } = remote({ update } as any);
		store.config.lifecycle = { onError };
		await flush();
		store.setValue('a', 'points', 99);
		expect(store.getRecord('a')!.points).toBe(99);
		await flush();
		expect(store.getRecord('a')!.points).toBe(3);
		expect(onError).toHaveBeenCalled();
	});

	it('applies pushed events', async () => {
		const { store, emit, query } = remote();
		await flush();
		emit({ kind: SourceEventKind.Upsert, records: [{ ...tasks[0]!, name: 'Pushed' }] });
		expect(store.getRecord('a')!.name).toBe('Pushed');
		emit({ kind: SourceEventKind.Remove, ids: ['b'] });
		expect(ids(store)).toBe('acd');
		emit({ kind: SourceEventKind.Invalidate });
		await flush();
		expect(query).toHaveBeenCalledTimes(2);
	});

	it('ignores a stale response after the query changed', async () => {
		let resolveFirst: (v: any) => void = () => {};
		const query = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise((r) => {
						resolveFirst = r;
					})
			)
			.mockImplementation(async () => ({ records: tasks.slice(4), total: 2 }));
		const { store } = remote({ query } as any);
		store.setSearch('item');
		await flush();
		expect(ids(store)).toBe('ef');
		resolveFirst({ records: tasks, total: 6 });
		await flush();
		expect(ids(store)).toBe('ef');
	});
});

it('InsertPlacement.After puts a new record right after its anchor', async () => {
	const { store } = make();
	const record = await store.createRecord({ name: 'After b' }, { placement: InsertPlacement.After, anchorId: 'b' });
	expect(store.records.map((r) => r.id)).toEqual(['a', 'b', record!.id, 'c', 'd', 'e', 'f']);
});

describe('moving records between groups of a tags property', () => {
	it('swaps only the tag of the column the card left', async () => {
		const { store } = make();
		store.setGroupBy('tags');
		// a is tagged bug + api; drag its card from the bug column to the ui column.
		store.reorderRecords(['a'], null, 'ui', undefined, 'bug');
		await flush();
		expect(store.getRecord('a')!.tags).toEqual(['api', 'ui']);
	});

	it('drops only the source tag when the card goes to the empty column', async () => {
		const { store } = make();
		store.setGroupBy('tags');
		store.reorderRecords(['a'], null, EMPTY_GROUP, undefined, 'api');
		await flush();
		expect(store.getRecord('a')!.tags).toEqual(['bug']);
	});

	it('changes nothing when a card moves inside its own column', async () => {
		const { store } = make();
		store.setGroupBy('tags');
		store.reorderRecords(['a'], 'e', 'bug', undefined, 'bug');
		await flush();
		expect(store.getRecord('a')!.tags).toEqual(['bug', 'api']);
	});
});

describe('GridStore with a store source', () => {
	/** A tiny external store: what MobX, TanStack Query or Redux look like from the grid's side. */
	function external(overrides: Record<string, unknown> = {}, methods: Record<string, unknown> = {}) {
		let records = tasks;
		let status: { loading?: boolean; error?: unknown; hasMore?: boolean } = {};
		const listeners = new Set<() => void>();
		const write = (next: Task[], nextStatus = status) => {
			records = next;
			status = nextStatus;
			for (const l of listeners) l();
		};
		const api = {
			update: vi.fn((patches: { id: string; next: Task }[]) => {
				const byId = new Map(patches.map((p) => [p.id, p.next]));
				write(records.map((r) => byId.get(r.id) ?? r));
			}),
			remove: vi.fn((ids: string[]) => write(records.filter((r) => !ids.includes(r.id)))),
			create: vi.fn((init: Partial<Task>) => {
				const record = { ...tasks[0]!, ...init, id: 'z', name: 'New' } as Task;
				write([...records, record]);
				return record;
			}),
			reorder: vi.fn((ids: string[], beforeId: string | null) => {
				const moved = records.filter((r) => ids.includes(r.id));
				const rest = records.filter((r) => !ids.includes(r.id));
				const at = beforeId === null ? rest.length : rest.findIndex((r) => r.id === beforeId);
				write([...rest.slice(0, at), ...moved, ...rest.slice(at)]);
			}),
			...methods,
		};
		const onError = vi.fn();
		const { store } = make({
			source: {
				kind: SourceKind.Store,
				getId: (t: Task) => t.id,
				getSnapshot: () => records,
				subscribe: (fn: () => void) => {
					listeners.add(fn);
					return () => listeners.delete(fn);
				},
				getStatus: () => status,
				...api,
				...overrides,
			} as GridConfig<Task>['source'],
			lifecycle: { onError },
		});
		return { store, api, write, onError, get: () => records };
	}

	it('reads the snapshot and follows the store', () => {
		const { store, write } = external();
		expect(ids(store)).toBe('abcdef');
		store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Desc }]);
		expect(ids(store)).toBe('fbdaec');
		write(tasks.slice(0, 3));
		expect(ids(store)).toBe('bac');
	});

	it('shows the status the store reports and asks it for more', () => {
		const loadMore = vi.fn();
		const { store, write } = external({ loadMore });
		write([], { loading: true });
		expect(store.getState().loading).toBe(true);
		write(tasks.slice(0, 2), { hasMore: true });
		expect(store.getState().loading).toBe(false);
		expect(store.hasMore).toBe(true);
		expect(store.paged).toBe(true);
		store.loadMore();
		expect(loadMore).toHaveBeenCalledTimes(1);
		write(tasks, { hasMore: false });
		expect(store.hasMore).toBe(false);
		store.loadMore();
		expect(loadMore).toHaveBeenCalledTimes(1);
	});

	it('hands updates, removal and creation to the store', async () => {
		const { store, api, get } = external();
		store.setValue('a', 'points', 99);
		expect(api.update).toHaveBeenCalledTimes(1);
		expect(get().find((r) => r.id === 'a')!.points).toBe(99);
		expect(store.getRecord('a')!.points).toBe(99);

		store.removeRecords(['b']);
		await flush();
		expect(api.remove).toHaveBeenCalledWith(['b']);
		expect(ids(store)).toBe('acdef');

		await store.createRecord();
		expect(ids(store)).toBe('acdefz');
	});

	it('lets the store keep the row order', async () => {
		const { store, api, get } = external();
		store.reorderRecords(['e'], 'b');
		await flush();
		expect(api.reorder).toHaveBeenCalledWith(['e'], 'b', undefined);
		expect(
			get()
				.map((r) => r.id)
				.join('')
		).toBe('aebcdf');
		expect(ids(store)).toBe('aebcdf');
		expect(store.view.manualOrder).toBeUndefined();
	});

	it('keeps a manual order in the view when the store has no reorder', async () => {
		const { store, get } = external({ reorder: undefined });
		store.reorderRecords(['e'], 'b');
		await flush();
		expect(ids(store)).toBe('aebcdf');
		expect(
			get()
				.map((r) => r.id)
				.join('')
		).toBe('abcdef');
	});

	it('draws a pending write until the store answers, and drops it on failure', async () => {
		let settle: (fail?: boolean) => void = () => {};
		const pending = () =>
			new Promise<void>((resolve, reject) => {
				settle = (fail) => (fail ? reject(new Error('nope')) : resolve());
			});
		const { store, onError, write } = external({}, { update: vi.fn(pending), reorder: vi.fn(pending) });

		store.setValue('a', 'points', 99);
		expect(store.getRecord('a')!.points).toBe(99); // not in the store yet
		write(tasks.map((r) => (r.id === 'a' ? { ...r, points: 99 } : r)));
		settle();
		await flush();
		expect(store.getRecord('a')!.points).toBe(99);

		store.setValue('b', 'points', 1);
		expect(store.getRecord('b')!.points).toBe(1);
		settle(true);
		await flush();
		expect(store.getRecord('b')!.points).toBe(tasks[1]!.points);
		expect(onError).toHaveBeenCalledTimes(1);

		store.reorderRecords(['e'], 'b');
		await flush();
		expect(ids(store)).toBe('aebcdf');
		settle(true);
		await flush();
		expect(ids(store)).toBe('abcdef');
		expect(onError).toHaveBeenCalledTimes(2);
	});

	it('asks the store for the next page once until it answers, however many groups ask', () => {
		const loadMore = vi.fn();
		const { store, write } = external({ loadMore });
		write(tasks.slice(0, 4), { hasMore: true });
		store.setGroupBy('status');
		const groups = store.getState().groups!.map((g) => g.id);
		expect(groups.length).toBeGreaterThan(1);
		for (const id of groups) store.loadMore(id);
		expect(loadMore).toHaveBeenCalledTimes(1);
		write(tasks, { hasMore: true });
		for (const id of groups) store.loadMore(id);
		expect(loadMore).toHaveBeenCalledTimes(2);
	});

	it('keeps its records on screen while the store fetches more', () => {
		const { store, write } = external();
		write(tasks.slice(0, 2), { loading: true, hasMore: true });
		expect(store.getState().loading).toBe(false);
		expect(ids(store)).toBe('ab');
		write([], { loading: true });
		expect(store.getState().loading).toBe(true);
	});

	it('follows a store that changes its array in place', async () => {
		const records = [...tasks];
		const listeners = new Set<() => void>();
		const { store } = make({
			source: {
				kind: SourceKind.Store,
				getId: (t: Task) => t.id,
				getSnapshot: () => records,
				subscribe: (fn: () => void) => {
					listeners.add(fn);
					return () => listeners.delete(fn);
				},
				// Never answers: the removal of f stays drawn over the snapshot, so the grid holds a copy.
				remove: () => new Promise<void>(() => {}),
			},
		});
		store.removeRecords(['f']);
		await flush();
		expect(ids(store)).toBe('abcde');
		records.splice(1, 1);
		for (const l of listeners) l();
		expect(ids(store)).toBe('acde');
	});

	it('works on the snapshot once per reload, not once per group', async () => {
		const snapshot = [...tasks];
		const filter = vi.spyOn(snapshot, 'filter');
		const { store } = make({
			source: {
				kind: SourceKind.Store,
				getId: (t: Task) => t.id,
				getSnapshot: () => snapshot,
				subscribe: () => () => {},
				// Never answers, so the removal stays drawn over the snapshot.
				remove: () => new Promise<void>(() => {}),
			},
		});
		store.setGroupBy('status');
		store.removeRecords(['a']);
		await flush();
		expect(store.getState().groups!.length).toBeGreaterThan(1);
		// A new pending removal: one pass over the snapshot for every group.
		filter.mockClear();
		store.removeRecords(['b']);
		await flush();
		expect(filter).toHaveBeenCalledTimes(1);
		expect(store.getRecord('a')).toBeUndefined();
		expect(store.getRecord('b')).toBeUndefined();
		// Nothing changed: no pass at all.
		store.refresh();
		expect(filter).toHaveBeenCalledTimes(1);
	});

	it('follows a config that adds or takes away a method', () => {
		const base = {
			kind: SourceKind.Store,
			getId: (t: Task) => t.id,
			getSnapshot: () => tasks,
			subscribe: () => () => {},
		} as const;
		const update = vi.fn();
		const { store, config } = make({ source: base });
		expect(store.canEdit(tasks[0]!, 'points')).toBe(false);

		const editable = { ...config, source: { ...base, update } };
		store.setConfig(editable);
		expect(store.canEdit(tasks[0]!, 'points')).toBe(true);
		store.setValue('a', 'points', 42);
		expect(update).toHaveBeenCalledTimes(1);

		store.setConfig({ ...editable, source: { ...base } });
		expect(store.canEdit(tasks[0]!, 'points')).toBe(false);
		expect(() => store.setValue('a', 'points', 43)).not.toThrow();
		expect(update).toHaveBeenCalledTimes(1);
	});

	it('reloads when the config brings a new getStatus', () => {
		const { store, config } = make({
			source: {
				kind: SourceKind.Store,
				getId: (t: Task) => t.id,
				getSnapshot: () => [],
				subscribe: () => () => {},
				getStatus: () => ({}),
			},
		});
		expect(store.getState().loading).toBe(false);
		store.setConfig({
			...config,
			source: { ...config.source, getStatus: () => ({ loading: true }) } as typeof config.source,
		});
		expect(store.getState().loading).toBe(true);
	});

	it('hides what the source cannot do', () => {
		const { store } = external({ create: undefined, remove: undefined, update: undefined });
		expect(store.canCreate).toBe(false);
		expect(store.canRemove).toBe(false);
		expect(store.canEdit(tasks[0]!, 'points')).toBe(false);
	});
});
