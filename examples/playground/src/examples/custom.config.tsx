/**
 * Example 3 — customisation: a scoped theme, custom cells (display and
 * editor), a rebuilt toolbar, features switched off, a patched menu and
 * translated strings.
 */

import {
	AggregateKind,
	EditorKind,
	GridMenu,
	PropertyKind,
	RowHeight,
	RowOpenTrigger,
	SourceKind,
	ToolbarItemKind,
	defineGrid,
} from '@react-fancy-grid/core';
import { type Task, makeTasks, people, statusOptions } from './data';

export const customGrid = defineGrid<Task>({
	id: 'custom',
	description: 'Custom cells, toolbar, theme, menus and locale.',
	properties: [
		{ key: 'name', kind: PropertyKind.Text, name: 'Aufgabe', primary: true, width: { default: 240, min: 160 } },
		{
			key: 'owner',
			kind: PropertyKind.Custom,
			name: 'Verantwortlich',
			// Read-only custom display.
			cell: {
				render: (value: string[]) => {
					const person = people.find((p) => p.id === value?.[0]);
					if (!person) return null;
					return (
						<span className="avatar">
							<i>{person.name.slice(0, 1)}</i>
							{person.name}
						</span>
					);
				},
				format: (value: string[]) => people.find((p) => p.id === value?.[0])?.name ?? '',
			},
			isEmpty: (value: string[]) => !value?.length,
		},
		{
			key: 'progress',
			kind: PropertyKind.Custom,
			name: 'Fortschritt',
			width: { default: 200 },
			aggregates: [AggregateKind.Average, AggregateKind.Min, AggregateKind.Max],
			compare: (a: number, b: number) => a - b,
			// Custom display plus a custom editor.
			cell: {
				render: (value: number) => (
					<>
						<span className="bar">
							<b style={{ width: `${value}%` }} />
						</span>
						<span>{value}%</span>
					</>
				),
				format: (value: number) => String(value),
				editor: EditorKind.Custom,
				renderEditor: ({ value, commit, cancel }) => (
					<input
						type="range"
						min={0}
						max={100}
						step={5}
						defaultValue={value}
						// biome-ignore lint/a11y/noAutofocus: the editor replaces the focused cell
						autoFocus
						style={{ width: '100%', margin: '0 10px' }}
						onKeyDown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') commit(Number(e.currentTarget.value));
							if (e.key === 'Escape') cancel();
						}}
						onBlur={(e) => commit(Number(e.currentTarget.value))}
					/>
				),
			},
		},
		{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
		{
			key: 'points',
			kind: PropertyKind.Number,
			name: 'Punkte',
			format: { minimumFractionDigits: 1 },
			readonly: (t) => t.done,
		},
		{
			key: 'due',
			kind: PropertyKind.Date,
			name: 'Fällig',
			// The date picker gains a time field, and inherits the grid's theme.
			includeTime: true,
			format: { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' },
			width: { default: 170 },
			locale: 'de-DE',
		},
	],
	source: { kind: SourceKind.Memory, records: makeTasks(60, 3), getId: (t) => t.id },
	views: { initial: [{ id: 'main', name: 'Übersicht', rowHeight: RowHeight.Medium, frozenCount: 2 }] },
	features: {
		// Each of these removes the behaviour and its UI.
		views: false,
		grouping: false,
		rowReorder: false,
		columnReorder: false,
		inlineCreate: false,
		frozen: { count: 2, max: 2, userConfigurable: false },
		rowOpen: { trigger: RowOpenTrigger.DoubleClick },
		clipboard: { copyHeaders: true },
		sorting: { multi: false },
	},
	chrome: {
		className: 'theme-forest',
		toolbar: {
			left: [
				{
					kind: ToolbarItemKind.Custom,
					render: (ctx) => <strong style={{ padding: '0 8px' }}>{ctx.total ?? 0} Aufgaben</strong>,
				},
			],
			right: [
				{ kind: ToolbarItemKind.Search },
				{ kind: ToolbarItemKind.Filter, label: 'Filtern' },
				{ kind: ToolbarItemKind.Sort, label: 'Sortieren' },
				{
					kind: ToolbarItemKind.Custom,
					render: (ctx) => (
						<button
							type="button"
							className="fg-button"
							onClick={() => ctx.updateView({ wrap: !ctx.view.wrap })}
						>
							{ctx.view.wrap ? 'Kompakt' : 'Umbrechen'}
						</button>
					),
				},
			],
		},
		rowClassName: (task) => (task.done ? 'is-done' : undefined),
		emptyState: 'Keine Aufgaben gefunden.',
	},
	menus: {
		// Patch a default menu instead of replacing it.
		[GridMenu.PropertyEdit]: (dflt) => ({ ...dflt, position: { ...dflt.position, width: 280 } }),
		[GridMenu.RowContext]: false,
	},
	locale: {
		search: 'Suchen',
		placeholderSearch: 'Suchen…',
		sortAsc: 'Aufsteigend sortieren',
		sortDesc: 'Absteigend sortieren',
		filterBy: 'Nach dieser Spalte filtern',
		calculate: 'Berechnen',
		clearAll: 'Alle löschen',
		selected: '{count} ausgewählt',
		deselect: 'Auswahl aufheben',
		delete: 'Löschen',
	},
	lifecycle: {
		onRecordOpen: (task) => console.log('[custom] open', task.name),
	},
});
