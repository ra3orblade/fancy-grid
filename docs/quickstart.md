# Quickstart

## Install

```sh
bun add @react-fancy-grid/core @react-fancy-menus/core
```

`react`, `react-dom` (18 or 19) and `@react-fancy-menus/core` are peer dependencies.

## Styles

Import both stylesheets once, at the root of your app:

```ts
import '@react-fancy-menus/core/runtime.css';
import '@react-fancy-grid/core/runtime.css';
```

The grid itself needs no Tailwind. The menus it opens are fancy-menus menus, which do: add its build output to your Tailwind `content`, as its own README describes.

```ts
content: ['./src/**/*.{ts,tsx}', './node_modules/@react-fancy-menus/core/dist/**/*.js'];
```

## Render a grid

A grid is one config object. `defineGrid<T>` only pins the record type so the callbacks inside are typed.

```tsx
import { MenuProvider } from '@react-fancy-menus/core';
import { FancyGrid, PropertyKind, SourceKind, defineGrid } from '@react-fancy-grid/core';

interface Task {
	id: string;
	name: string;
	status: string | null;
	points: number | null;
	done: boolean;
}

const tasks = defineGrid<Task>({
	id: 'tasks',
	properties: [
		{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true },
		{
			key: 'status',
			kind: PropertyKind.Select,
			name: 'Status',
			options: [
				{ id: 'todo', name: 'To do', color: 'blue' },
				{ id: 'done', name: 'Done', color: 'green' },
			],
		},
		{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
		{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
	],
	source: {
		kind: SourceKind.Memory,
		records: initialTasks,
		getId: (t) => t.id,
		onChange: (records) => save(records),
	},
});

export function App() {
	return (
		<MenuProvider>
			<div style={{ height: '100vh' }}>
				<FancyGrid config={tasks} />
			</div>
		</MenuProvider>
	);
}
```

The grid fills its parent and scrolls inside it, so the parent needs a height (or set `chrome.height`). It must be rendered inside a fancy-menus `<MenuProvider>`; it registers its own menus there.

## Config and state

Two things are kept apart:

- **`GridConfig`** is code. It says which properties exist, how cells render, which features are on and where data comes from. It may hold functions.
- **`ViewState`** is plain JSON that the end user edits at runtime: column order, widths and visibility, filters, sorts, grouping, frozen columns, row height. One grid has one or more views.

## Views

```ts
views: {
	initial: [
		{ id: 'all', name: 'All tasks' },
		{
			id: 'open',
			name: 'Open by status',
			properties: [{ key: 'name' }, { key: 'points', aggregate: AggregateKind.Sum }],
			groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
		},
	],
	storage: { key: 'tasks.views' }, // remember the user's changes in localStorage
}
```

### Layouts

A view's `kind` picks its layout. The user can switch it from the view settings menu.

| `ViewKind` | Shows |
| --- | --- |
| `Grid` | The table: columns, frozen columns, footer aggregates. The default. |
| `List` | One line per record: its title, then the properties it has. |
| `Board` | A column of cards per group. Needs `groupBy`; dragging a card to another column changes that property. |
| `Gallery` | Cards in a responsive grid, with an optional cover image. |
| `Chart` | The records aggregated into columns, bars, a line, an area, a pie or a donut. |
| `Graph` | Records as nodes and their links as edges, laid out by a force simulation. |
| `Custom` | Whatever `views.custom.render(view, ctx)` returns. |

```ts
views: {
	initial: [
		{ id: 'board', name: 'Board', kind: ViewKind.Board, groupBy: { key: 'status', collapsed: [], hidden: [], order: [] } },
		{ id: 'shots', name: 'Gallery', kind: ViewKind.Gallery, card: { size: CardSize.Large, coverKey: 'files' } },
	],
}
```

Cards show the view's visible properties in column order: the primary property as the title, then every property that has a value. Clicking a value edits it, with the same editors and menus as a table cell; the arrow keys, copy and paste work as they do in the table. `card.coverKey` names a file or URL property; the first image in it becomes the cover.

`features.views.kinds` limits the layouts on offer (`kinds: [ViewKind.Grid, ViewKind.List]`); a single entry removes the picker. A layout is left out by itself when the grid has nothing to build it from: Board when grouping is off or the source has no `groups`, Chart without a property to use as categories, Graph without a reference or option property.

### Charts

A chart view counts records per category, or aggregates a number property, and can split every category into series by a second property. The user sets all of it in the view settings; `chart` on a view sets the starting point.

```ts
{
	id: 'load',
	name: 'Points by status',
	kind: ViewKind.Chart,
	chart: {
		kind: ChartKind.Bar,          // Bar, BarHorizontal, Line, Area, Pie, Donut, Custom
		xKey: 'status',               // categories: select, multi-select, checkbox, date, number or reference
		yKey: 'points',               // a number property; leave out to count records
		aggregate: AggregateKind.Sum, // Sum, Average, Median, Min, Max
		seriesKey: 'owner',           // optional split
		stacked: true,
		dateBucket: DateBucket.Month, // for date categories: Day, Week, Month, Quarter, Year
		sort: ChartSort.Natural,      // or ValueAsc, ValueDesc
		showValues: false,
		showLegend: true,
		showEmpty: true,              // keep the "No value" category
	},
}
```

The chart follows the view's filter and search. Series take their colour from eight fixed slots (`--fg-data-1` … `--fg-data-8`) in option order, so a filter never repaints the ones that remain; a ninth series folds into "Other". Every chart also renders a visually hidden table of the same numbers.

`views.chart` holds what a user cannot set:

```ts
views: {
	chart: {
		formatValue: (value) => `${value} pts`,           // axes, labels and tooltips
		kinds: [ChartKind.Bar, ChartKind.Line],           // limit the type picker
		label: 'Funnel',                                  // name of the custom kind
		render: (data, view, ctx) => <Funnel data={data} />, // enables ChartKind.Custom
	},
}
```

`data` is `{ categories, series, valueLabel, categoryLabel }`; `buildChart` in `@react-fancy-grid/core/engine` produces the same from any record array.

### Graph

A graph view draws one node per record. The view's link properties supply the edges: a reference to another record of the view joins the two directly; any other value (an option, an object outside the view) becomes a node of its own that the records sharing it connect to.

```ts
{
	id: 'deps',
	name: 'Dependencies',
	kind: ViewKind.Graph,
	graph: {
		linkKeys: ['blockedBy', 'owner'], // reference, select or multi-select properties
		colorKey: 'status',               // a select property; colours the record nodes
		showLabels: true,
	},
}
```

Drag the background to pan, scroll to zoom, drag a node to move it. Hovering a node highlights its neighbours, a click selects the record and a double click opens it.

The canvas is drawn off the main thread: the layout (`d3-force`) and the rendering (`pixi.js`) run in a worker on an `OffscreenCanvas`, and the view itself is loaded on demand, so neither library is in your main bundle. The worker is started with `new Worker(new URL('./graph.worker.js', import.meta.url), { type: 'module' })`, which Vite, webpack 5 and Parcel resolve. Two things to know:

- Vite must build workers as modules: `worker: { format: 'es' }` in `vite.config`.
- If your bundler pre-bundles dependencies and loses the worker (Vite's dev server does, unless the package is in `optimizeDeps.exclude`), create it yourself:

```ts
import GraphWorker from '@react-fancy-grid/core/graph.worker?worker';

views: { graph: { createWorker: () => new GraphWorker() } }
```

Charts and graphs draw every loaded record at once and ignore the view's grouping. Against a remote source they show what has been loaded so far, say so, and offer to load more.

Leave `storage` out to reset on every load. To own the state yourself, pass `value` and `onChange` (and optionally `activeId`); the grid then keeps no copy.

## Data sources

**Memory** runs filter, sort, group and aggregate in the browser over `records`. Passing a new `records` array replaces the data.

**Remote** hands the query to your server:

```ts
source: {
	kind: SourceKind.Remote,
	getId: (t) => t.id,
	pageSize: 100,
	query: (query, { signal }) => api.tasks(query, signal), // → { records, total }
	groups: (query, { signal }) => api.taskGroups(query, signal), // enables grouping
	aggregate: (query, requests, { signal }) => api.taskTotals(query, requests, signal), // enables the footer
	update: (patches) => api.patchTasks(patches),
	create: (init, at) => api.createTask(init, at),
	remove: (ids) => api.deleteTasks(ids),
	subscribe: (emit) => socket.onTaskEvent(emit), // live updates; returns an unsubscribe function
}
```

Only `query` and `getId` are required. A missing method removes the matching UI: no `create` means no add row and no New button; no `groups` means no Group control. Edits are applied optimistically and rolled back if the promise rejects, with the error passed to `lifecycle.onError`.

The pure functions the memory source uses are exported from `@react-fancy-grid/core/engine` (`runQuery`, `runGroups`, `aggregate`, `matchFilter`, …), which is handy for a mock server or a Node backend.

## Features

Everything is on by default. Each entry takes `false` to turn it off, or an options object:

```ts
features: {
	frozen: { count: 1, max: 3 },      // frozen leading columns; user can change up to max
	grouping: { footers: true },
	rowSelection: { checkboxColumn: true },
	clipboard: { paste: false },        // copy only
	rowReorder: false,
	views: false,                       // single view, no tabs
	filtering: { nested: false },       // flat rule list, no filter groups
	editing: false,                     // read-only grid
}
```

The full list: `columnResize`, `columnReorder`, `columnVisibility`, `frozen`, `stickyHeader`, `rowSelection`, `rowReorder`, `cellNavigation`, `rangeSelection`, `clipboard`, `editing`, `grouping`, `aggregates`, `inlineCreate`, `search`, `filtering`, `sorting`, `wrap`, `rowHeight`, `views`, `rowOpen`.

## Keyboard

| Key | Action |
| --- | --- |
| Arrows, Tab, Home, End, PageUp/Down | Move the active cell (`Cmd/Ctrl` + arrow jumps to the edge) |
| Shift + arrows | Extend the range |
| Enter, F2, or just type | Edit the cell |
| Enter / Tab while editing | Commit and move down / right |
| Escape | Cancel the edit, then clear the range, selection and active cell |
| Space | Toggle a checkbox, otherwise select the row |
| Backspace / Delete | Clear the selected cells |
| Cmd/Ctrl + C / X / V | Copy, cut, paste (TSV, works with spreadsheets) |
| Cmd/Ctrl + A | Select all rows |
| Shift + Enter | New record below |

Each default can be switched off in `keyboard.defaults`; `keyboard.onKeyDown` runs first and can return `true` to take the key.

## Reacting to changes

```ts
lifecycle: {
	onRecordOpen: (task, ctx) => router.push(`/tasks/${task.id}`),
	onCellChange: (patch) => console.log(patch.id, patch.changes),
	onBeforeRecordsRemove: (ids) => confirm(`Delete ${ids.length} tasks?`),
	onError: (error) => toast.error(String(error)),
}
```

Every callback receives a `GridCtx`: the live view, records, selection and the methods to change them (`updateView`, `setFilter`, `setValue`, `createRecord`, `openMenu`, …). Inside the grid's subtree, `useGrid()` returns the same object.
