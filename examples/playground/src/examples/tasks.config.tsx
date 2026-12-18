/**
 * Example 1 — an in-memory task database using every built-in property kind.
 * Views are persisted to localStorage.
 */

import {
	AggregateKind,
	CalendarRange,
	ChartKind,
	DateBucket,
	FancyGrid,
	FilterCondition,
	FilterOperator,
	FilterRefKind,
	type GridConfig,
	GroupOrder,
	type PropertyCreateRequest,
	PropertyKind,
	type PropertySpec,
	SortDirection,
	SourceKind,
	TimelineScale,
	ViewKind,
	defineGrid,
} from '@react-fancy-grid/core';
import { useMemo, useState } from 'react';
import { type Task, coverImage, makeTasks, people, statusOptions, tagOptions } from './data';

const tags = [...tagOptions];
const records = makeTasks(400);
const byId = new Map(records.map((t) => [t.id, t]));

export const tasksGrid = defineGrid<Task>({
	id: 'tasks',
	description: 'In-memory task database with every property kind.',
	properties: [
		{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
		{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
		{
			key: 'tags',
			kind: PropertyKind.MultiSelect,
			name: 'Tags',
			options: () => tags,
			onOptionCreate: (name) => {
				const option = { id: name.toLowerCase().replace(/\s+/g, '-'), name, color: 'blue' };
				tags.push(option);
				return option;
			},
		},
		{
			key: 'owner',
			kind: PropertyKind.Reference,
			name: 'Owner',
			maxCount: 1,
			search: (query) => people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())),
			resolve: (ids) => people.filter((p) => ids.includes(p.id)),
		},
		{
			key: 'blockedBy',
			kind: PropertyKind.Reference,
			name: 'Blocked by',
			defaultHidden: true,
			search: (query) =>
				records
					.filter((t) => t.name.toLowerCase().includes(query.toLowerCase()))
					.slice(0, 20)
					.map((t) => ({ id: t.id, name: t.name, description: t.id })),
			resolve: (ids) => ids.flatMap((id) => (byId.has(id) ? { id, name: byId.get(id)!.name } : [])),
		},
		{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
		{ key: 'start', kind: PropertyKind.Date, name: 'Start', defaultHidden: true },
		{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
		{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
		{ key: 'url', kind: PropertyKind.Url, name: 'Link' },
		{ key: 'notes', kind: PropertyKind.LongText, name: 'Notes' },
		{
			key: 'files',
			kind: PropertyKind.File,
			name: 'Files',
			upload: async (files) => files.map((f) => ({ id: `${f.name}-${f.size}`, name: f.name })),
		},
	],
	source: { kind: SourceKind.Memory, records, getId: (t) => t.id },
	views: {
		initial: [
			{
				id: 'all',
				name: 'All tasks',
				kind: ViewKind.Grid,
				properties: [
					{ key: 'name' },
					{ key: 'status' },
					{ key: 'tags' },
					{ key: 'owner' },
					// This view's own name for the column (ViewProperty.label).
					{ key: 'points', aggregate: AggregateKind.Sum, label: 'Estimate' },
					{ key: 'due' },
					{ key: 'done', aggregate: AggregateKind.PercentNotEmpty },
					{ key: 'url' },
					{ key: 'notes' },
					{ key: 'files' },
				],
			},
			{
				id: 'by-status',
				name: 'By status',
				properties: [
					{ key: 'name' },
					{ key: 'tags' },
					{ key: 'owner' },
					{ key: 'points', aggregate: AggregateKind.Sum },
					{ key: 'due' },
				],
				groupBy: { key: 'status', collapsed: ['done'], hidden: [], order: [] },
			},
			{
				id: 'board',
				name: 'Board',
				kind: ViewKind.Board,
				properties: [{ key: 'name' }, { key: 'tags' }, { key: 'owner' }, { key: 'points' }, { key: 'due' }],
				groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
			},
			{
				// Swimlanes: the status columns repeat in a lane per owner; empty columns are hidden.
				id: 'lanes',
				name: 'Lanes',
				kind: ViewKind.Board,
				properties: [{ key: 'name' }, { key: 'tags' }, { key: 'points' }, { key: 'due' }],
				groupBy: { key: 'status', collapsed: [], hidden: [], order: [], laneKey: 'owner', hideEmpty: true },
			},
			{
				// Relative date groups (Today, Yesterday, Previous 7 days…), largest first.
				id: 'timeline-list',
				name: 'By date',
				kind: ViewKind.List,
				properties: [{ key: 'name' }, { key: 'status' }, { key: 'due' }],
				sorts: [{ id: 'due', key: 'due', direction: SortDirection.Desc }],
				groupBy: {
					key: 'due',
					collapsed: [],
					hidden: [],
					order: [],
					dateBucket: DateBucket.Relative,
					orderMode: GroupOrder.Manual,
				},
			},
			{
				id: 'gallery',
				name: 'Gallery',
				kind: ViewKind.Gallery,
				properties: [{ key: 'name' }, { key: 'status' }, { key: 'tags' }, { key: 'owner' }, { key: 'done' }],
				card: { coverKey: 'files' },
			},
			{
				id: 'list',
				name: 'List',
				kind: ViewKind.List,
				properties: [{ key: 'name' }, { key: 'status' }, { key: 'owner' }, { key: 'due' }, { key: 'done' }],
			},
			{
				id: 'chart',
				name: 'Chart',
				kind: ViewKind.Chart,
				chart: { kind: ChartKind.Bar, xKey: 'status', yKey: 'points', seriesKey: 'owner' },
			},
			{
				id: 'burn',
				name: 'Due dates',
				kind: ViewKind.Chart,
				chart: { kind: ChartKind.Area, xKey: 'due', dateBucket: DateBucket.Week },
			},
			{
				id: 'graph',
				name: 'Graph',
				kind: ViewKind.Graph,
				graph: { linkKeys: ['blockedBy', 'owner'], colorKey: 'status' },
			},
			{
				// Records on their days, as bars from Start to Due.
				id: 'calendar',
				name: 'Calendar',
				kind: ViewKind.Calendar,
				calendar: { dateKey: 'start', endKey: 'due', range: CalendarRange.Month },
			},
			{
				// A bar per task from Start to Due, in sections by status, with arrows from blockers.
				id: 'timeline',
				name: 'Timeline',
				kind: ViewKind.Timeline,
				timeline: {
					startKey: 'start',
					endKey: 'due',
					laneKey: 'status',
					colorKey: 'status',
					dependencyKey: 'blockedBy',
					scale: TimelineScale.Day,
				},
			},
			{
				// Rules that compare with now and with a value the host supplies (filterContext).
				id: 'mine',
				name: 'Mine, overdue',
				kind: ViewKind.Grid,
				filter: {
					id: 'root',
					operator: FilterOperator.And,
					rules: [
						{
							id: 'me',
							key: 'owner',
							condition: FilterCondition.AnyOf,
							ref: { kind: FilterRefKind.Context, key: 'me' },
						},
						{ id: 'late', key: 'due', condition: FilterCondition.Less, ref: { kind: FilterRefKind.Now } },
						{ id: 'open', key: 'done', condition: FilterCondition.Equal, value: false },
					],
				},
			},
		],
		storage: { key: 'playground.tasks.views.v9' },
		// A computed cover, offered in the gallery settings beside the file property.
		cards: { getCover: (task) => coverImage((task.name.length * 37) % 360), coverLabel: 'Generated' },
		// Rows open in place (Alt+→ / Alt+← or the chevron): notes and blockers under the task.
		expansion: {
			estimateHeight: () => 96,
			render: (task, ctx) => (
				<div className="task-detail">
					<p>{task.notes || 'No notes.'}</p>
					{task.blockedBy.length ? (
						<p>
							Blocked by:{' '}
							{task.blockedBy.map((id) => (ctx.getRecord(id) as Task | undefined)?.name ?? id).join(', ')}
						</p>
					) : null}
				</div>
			),
		},
		// Host layouts: each appears in the layout picker under its own name.
		custom: {
			agenda: {
				label: 'Agenda',
				render: (_view, ctx) => {
					const dated = ctx.records.filter((t) => t.due).sort((a, b) => a.due!.localeCompare(b.due!));
					return (
						<ol className="agenda">
							{dated.slice(0, 50).map((t) => (
								<li key={t.id}>
									<time>{t.due}</time>
									{t.name}
								</li>
							))}
						</ol>
					);
				},
			},
			summary: {
				label: 'Summary',
				render: (_view, ctx) => (
					<dl className="summary">
						{statusOptions.map((s) => (
							<div key={s.id}>
								<dt>{s.name}</dt>
								<dd>{ctx.records.filter((t) => t.status === s.id).length}</dd>
							</div>
						))}
					</dl>
				),
			},
		},
	},
	// The signed-in user, for the "Mine" view's rule; new tasks there are theirs.
	filterContext: { me: people[0]!.id },
	// An icon before the title of finished tasks; row numbers in the gutter.
	chrome: { getRecordIcon: (task) => (task.done ? '✅' : null), rowNumbers: true },
	features: {
		frozen: { count: 1, max: 3 },
		// Owner (one person) can be a group or a board lane.
		grouping: {
			footers: false,
			allowedKinds: [
				PropertyKind.Select,
				PropertyKind.MultiSelect,
				PropertyKind.Checkbox,
				PropertyKind.Date,
				PropertyKind.Reference,
			],
		},
	},
	lifecycle: {
		onRecordOpen: (task) => console.log('[tasks] open', task.id, task.name),
	},
});

/** A property of a kind, with the empty option list the kinds with options need. */
function propertyOf(key: string, name: string, kind: PropertyKind): PropertySpec<Task> {
	const withOptions =
		kind === PropertyKind.Select || kind === PropertyKind.MultiSelect || kind === PropertyKind.Reference;
	return { key, name, kind, ...(withOptions ? { options: [] } : {}) } as PropertySpec<Task>;
}

/**
 * The grid with properties the user can add, retype and delete
 * (`lifecycle.onPropertyCreate`, `onPropertyChangeKind`, `onPropertyDelete`).
 * The properties live in state; a real app would save them with its schema.
 */
export function TasksGrid() {
	const [properties, setProperties] = useState(tasksGrid.properties);
	const config = useMemo<GridConfig<Task>>(
		() => ({
			...tasksGrid,
			properties,
			lifecycle: {
				...tasksGrid.lifecycle,
				onPropertyCreate: ({ name, kind }: PropertyCreateRequest) => {
					const key = `custom_${Date.now().toString(36)}`;
					setProperties((list) => [...list, propertyOf(key, name, kind)]);
					return key;
				},
				onPropertyChangeKind: (key, kind) =>
					setProperties((list) =>
						list.map((p) => (p.key === key ? propertyOf(p.key, String(p.name), kind) : p))
					),
				onPropertyDelete: (key) => {
					if (confirm('Delete this property from every view?'))
						setProperties((list) => list.filter((p) => p.key !== key));
				},
			},
		}),
		[properties]
	);
	return <FancyGrid config={config} />;
}
