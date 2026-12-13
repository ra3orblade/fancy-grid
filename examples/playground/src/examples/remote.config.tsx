/**
 * Example 2 — a remote source. The "server" below holds 100,000 rows and
 * answers queries with latency; the grid only ever holds the pages it loaded.
 *
 * The server reuses fancy-grid's engine to run the query, which is exactly
 * what a Node backend could do; a SQL backend would translate GridQuery instead.
 */

import { type GridQuery, PropertyKind, type PropertySpec, SourceKind, defineGrid } from '@react-fancy-grid/core';
import { aggregate, runGroups, runQuery, selectRecords } from '@react-fancy-grid/core/engine';
import { type Task, makeTasks, statusOptions, tagOptions } from './data';

const properties: PropertySpec<Task>[] = [
	{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
	{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
	{ key: 'tags', kind: PropertyKind.MultiSelect, name: 'Tags', options: tagOptions },
	{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
	{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
	{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
];

// ── Fake server ─────────────────────────────────────────────────────────
let rows: Task[] | null = null;
const db = () => {
	rows ??= makeTasks(100_000, 42);
	return rows;
};
const env = { properties, getId: (t: Task) => t.id };

function respond<T>(compute: () => T, signal: AbortSignal, ms = 250): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => resolve(compute()), ms);
		signal.addEventListener('abort', () => {
			clearTimeout(timer);
			reject(new DOMException('Aborted', 'AbortError'));
		});
	});
}

export const remoteGrid = defineGrid<Task>({
	id: 'remote',
	description: '100,000 rows behind a paged, server-side source.',
	properties,
	source: {
		kind: SourceKind.Remote,
		getId: (t) => t.id,
		pageSize: 100,
		query: (query: GridQuery, { signal }) => respond(() => runQuery(db(), query, env), signal),
		groups: (query, { signal }) => respond(() => runGroups(db(), query, env), signal),
		aggregate: (query, requests, { signal }) =>
			respond(() => {
				const all = selectRecords(db(), query, env);
				return requests.map((r) => ({
					...r,
					value: aggregate(all, properties.find((p) => p.key === r.key)!, r.kind),
				}));
			}, signal),
		update: async (patches) => {
			const byId = new Map(patches.map((p) => [p.id, p.next]));
			rows = db().map((r) => byId.get(r.id) ?? r);
		},
		remove: async (ids) => {
			const drop = new Set(ids);
			rows = db().filter((r) => !drop.has(r.id));
		},
		// No `create`: the add row and New button disappear on their own.
	},
	features: { rowReorder: false },
});
