/** Shared test fixtures. Not exported from the package. */

import { PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';

export interface Task {
	id: string;
	name: string;
	status: string | null;
	tags: string[];
	points: number | null;
	due: string | null;
	done: boolean;
}

export const statusOptions = [
	{ id: 'todo', name: 'To do' },
	{ id: 'doing', name: 'Doing' },
	{ id: 'done', name: 'Done' },
];

export const tagOptions = [
	{ id: 'bug', name: 'Bug' },
	{ id: 'ui', name: 'UI' },
	{ id: 'api', name: 'API' },
];

export const properties: PropertySpec<Task>[] = [
	{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
	{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
	{ key: 'tags', kind: PropertyKind.MultiSelect, name: 'Tags', options: tagOptions },
	{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
	{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
	{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
];

export const tasks: Task[] = [
	{
		id: 'a',
		name: 'Fix login',
		status: 'doing',
		tags: ['bug', 'api'],
		points: 3,
		due: '2026-03-10T09:00:00',
		done: false,
	},
	{ id: 'b', name: 'Design grid', status: 'todo', tags: ['ui'], points: 8, due: '2026-03-12T09:00:00', done: false },
	{ id: 'c', name: 'Write docs', status: 'done', tags: [], points: null, due: null, done: true },
	{ id: 'd', name: 'api cleanup', status: null, tags: ['api'], points: 5, due: '2026-03-10T18:00:00', done: true },
	{ id: 'e', name: 'Item 10', status: 'todo', tags: ['bug'], points: 1, due: '2026-04-01T09:00:00', done: false },
	{
		id: 'f',
		name: 'Item 9',
		status: 'done',
		tags: ['ui', 'bug'],
		points: 13,
		due: '2025-12-31T09:00:00',
		done: true,
	},
];

export const getId = (t: Task) => t.id;
export const ids = (list: Task[]) => list.map(getId).join('');
