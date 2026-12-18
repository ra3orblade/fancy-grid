/**
 * Example 4 — records owned by a MobX store.
 *
 * `SourceKind.Store` is the contract `useSyncExternalStore` uses: "here is the
 * data" and "it changed". The grid reads the snapshot, filters / sorts / groups
 * it in the browser and hands every write back to the store's own actions.
 */

import {
	type InsertPosition,
	PropertyKind,
	type PropertySpec,
	SourceKind,
	type StoreSource,
	defineGrid,
} from '@react-fancy-grid/core';
import { makeAutoObservable, observable, reaction } from 'mobx';
import { type Task, makeTasks, placeTask, statusOptions, tagOptions } from './data';

// ── The app's store: knows nothing about the grid ───────────────────────
class TaskStore {
	// Shallow: an edit replaces the task object, so the grid can tell which rows changed.
	tasks = observable.array<Task>(makeTasks(300, 11), { deep: false });

	constructor() {
		makeAutoObservable(this, { tasks: false });
	}

	patch(id: string, changes: Partial<Task>) {
		const at = this.tasks.findIndex((t) => t.id === id);
		if (at !== -1) this.tasks[at] = { ...this.tasks[at]!, ...changes };
	}

	add(init: Partial<Task>, at: InsertPosition): Task {
		const task = { ...makeTasks(1)[0]!, name: '', ...init, id: `m${Date.now().toString(36)}` };
		this.tasks.replace(placeTask(this.tasks.slice(), task, at));
		return task;
	}

	remove(ids: string[]) {
		this.tasks.replace(this.tasks.filter((t) => !ids.includes(t.id)));
	}

	move(ids: string[], beforeId: string | null) {
		const moved = this.tasks.filter((t) => ids.includes(t.id));
		const rest = this.tasks.filter((t) => !ids.includes(t.id));
		const at = beforeId === null ? rest.length : rest.findIndex((t) => t.id === beforeId);
		this.tasks.replace([...rest.slice(0, at), ...moved, ...rest.slice(at)]);
	}
}

export const taskStore = new TaskStore();

// ── The glue: any observable expression becomes a snapshot + subscribe ──
function observe<T>(read: () => T[]): Pick<StoreSource<T>, 'getSnapshot' | 'subscribe'> {
	let snapshot = read();
	return {
		getSnapshot: () => snapshot,
		subscribe: (onChange) =>
			reaction(
				read,
				(next) => {
					snapshot = next;
					onChange();
				},
				{ fireImmediately: true }
			),
	};
}

const properties: PropertySpec<Task>[] = [
	{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
	{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
	{ key: 'tags', kind: PropertyKind.MultiSelect, name: 'Tags', options: tagOptions },
	{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
	{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
	{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
];

export const mobxGrid = defineGrid<Task>({
	id: 'mobx',
	description: 'Records live in a MobX store; the grid reads snapshots and calls its actions.',
	properties,
	source: {
		kind: SourceKind.Store,
		getId: (t) => t.id,
		...observe(() => taskStore.tasks.slice()),
		update: (patches) => {
			for (const p of patches) taskStore.patch(p.id, p.changes);
		},
		create: (init, at) => taskStore.add(init, at),
		remove: (ids) => taskStore.remove(ids),
		// With `reorder` the order of the store is the row order, the same in every view.
		reorder: (ids, beforeId) => taskStore.move(ids, beforeId),
	},
});
