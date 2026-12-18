/**
 * Example 5 — records owned by a TanStack Query cache.
 *
 * The query fetches the list; the grid reads it from the cache through a
 * `QueryObserver` and sends each write to the API. While a write is on its
 * way the grid keeps showing its result, so no optimistic cache update is
 * needed here: the write resolves once the list has been refetched.
 *
 * (`@tanstack/query-core` is what `@tanstack/react-query` is built on; in an
 * app you would share the `QueryClient` from your `QueryClientProvider`.)
 */

import { type InsertPosition, PropertyKind, type PropertySpec, SourceKind, defineGrid } from '@react-fancy-grid/core';
import { QueryClient, QueryObserver } from '@tanstack/query-core';
import { type Task, makeTasks, placeTask, statusOptions, tagOptions } from './data';

// ── Fake API ────────────────────────────────────────────────────────────
let rows = makeTasks(300, 23);
const wait = <T,>(value: () => T, ms = 300) => new Promise<T>((resolve) => setTimeout(() => resolve(value()), ms));
const api = {
	list: () => wait(() => rows),
	patch: (id: string, changes: Partial<Task>) =>
		wait(() => {
			rows = rows.map((t) => (t.id === id ? { ...t, ...changes } : t));
		}),
	create: (init: Partial<Task>, at: InsertPosition) =>
		wait(() => {
			const task = { ...makeTasks(1)[0]!, name: '', ...init, id: `q${Date.now().toString(36)}` };
			rows = placeTask(rows, task, at);
			return task;
		}),
	remove: (ids: string[]) =>
		wait(() => {
			rows = rows.filter((t) => !ids.includes(t.id));
		}),
	move: (ids: string[], beforeId: string | null) =>
		wait(() => {
			const moved = rows.filter((t) => ids.includes(t.id));
			const rest = rows.filter((t) => !ids.includes(t.id));
			const at = beforeId === null ? rest.length : rest.findIndex((t) => t.id === beforeId);
			rows = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
		}),
};

// ── The cache ───────────────────────────────────────────────────────────
export const queryClient = new QueryClient();
const queryKey = ['tasks'];
const tasks = new QueryObserver<Task[]>(queryClient, { queryKey, queryFn: api.list });
const refetch = () => queryClient.invalidateQueries({ queryKey });
const NONE: Task[] = [];

const properties: PropertySpec<Task>[] = [
	{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
	{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
	{ key: 'tags', kind: PropertyKind.MultiSelect, name: 'Tags', options: tagOptions },
	{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
	{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
	{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
];

export const queryGrid = defineGrid<Task>({
	id: 'query',
	description: 'Records live in a TanStack Query cache; writes go to the API and refetch.',
	properties,
	source: {
		kind: SourceKind.Store,
		getId: (t) => t.id,
		getSnapshot: () => tasks.getCurrentResult().data ?? NONE,
		subscribe: (onChange) => tasks.subscribe(onChange),
		getStatus: () => {
			const result = tasks.getCurrentResult();
			return { loading: result.isPending, error: result.error };
		},
		update: async (patches) => {
			await Promise.all(patches.map((p) => api.patch(p.id, p.changes)));
			await refetch();
		},
		create: async (init, at) => {
			const task = await api.create(init, at);
			await refetch();
			return task;
		},
		remove: async (ids) => {
			await api.remove(ids);
			await refetch();
		},
		reorder: async (ids, beforeId) => {
			await api.move(ids, beforeId);
			await refetch();
		},
	},
});
