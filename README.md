# fancy-grid

A declarative data view for React. One typed config object describes an Airtable / Notion-style database: a virtualised grid, list, board, gallery, chart and graph over the same records, with views, filters, sorts, grouping and inline editing. Sibling of [fancy-menus](https://github.com/ra3orblade/fancy-menus), which draws every menu.

**[▶ Live demo](https://ra3orblade.github.io/fancy-grid/)**

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/grid.png" alt="Grid with frozen column, tags and footer aggregates" width="100%"><br><sub>Grid</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/board.png" alt="Board grouped by status" width="100%"><br><sub>Board</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/gallery.png" alt="Gallery of cards with covers" width="100%"><br><sub>Gallery</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/chart.png" alt="Stacked column chart" width="100%"><br><sub>Chart</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/graph.png" alt="Force-directed graph of records and their links" width="100%"><br><sub>Graph</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/filters-dark.png" alt="Filter menu with a nested group, dark theme" width="100%"><br><sub>Nested filters, dark theme</sub></td>
  </tr>
</table>

> Status: pre-release (0.x). The config schema may still change between minor versions.

## Install

```sh
bun add @react-fancy-grid/core @react-fancy-menus/core
# or: npm install @react-fancy-grid/core @react-fancy-menus/core
```

React 18 or 19. `@react-fancy-menus/core` is a peer dependency.

## Quickstart

```tsx
import { MenuProvider } from '@react-fancy-menus/core';
import { FancyGrid, PropertyKind, SourceKind, ViewKind, defineGrid } from '@react-fancy-grid/core';
import '@react-fancy-menus/core/runtime.css';
import '@react-fancy-grid/core/runtime.css';

interface Task {
	id: string;
	name: string;
	status: string | null;
	due: string | null;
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
		{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
		{ key: 'done', kind: PropertyKind.Checkbox, name: 'Done' },
	],
	source: { kind: SourceKind.Memory, records: initialTasks, getId: (t) => t.id },
	views: {
		initial: [
			{ id: 'all', name: 'All tasks' },
			{ id: 'board', name: 'Board', kind: ViewKind.Board, groupBy: { key: 'status', collapsed: [], hidden: [], order: [] } },
		],
		storage: { key: 'tasks.views' },
	},
});

export function App() {
	return (
		<MenuProvider>
			<FancyGrid config={tasks} style={{ height: 600 }} />
		</MenuProvider>
	);
}
```

The grid fills its container, so give it a height, or set `chrome.height: GridHeight.Auto` to make it as tall as its rows ([recipe](docs/recipes.md#a-grid-inside-a-page)). No Tailwind or other CSS setup is needed: the runtime styles itself through `.fg-*` classes and `--fg-*` custom properties.

## What it does

- **Six layouts** per view, all over the same records, filters and sorts:
  - **Grid**: virtualised rows and columns, sticky header and footer, frozen columns, resize, reorder.
  - **List**: one line per record.
  - **Board**: a column of cards per group; dragging a card to another column changes the grouped property.
  - **Gallery**: responsive cards with an optional cover image.
  - **Chart**: columns, bars, line, area, pie or donut. Pick the category property, the value and its aggregate, a series split and the date span.
  - **Graph**: records as nodes, references and shared options as edges. Force layout by `d3-force`, drawn by `pixi.js` in a worker on an `OffscreenCanvas`.
  - **Custom**: your own renderer through `views.custom`.
- **Properties**: text, long text, number, select, multi-select, date, checkbox, URL, email, phone, file, reference, and custom.
- **Views**: several saved views per grid, each with its own layout, columns, filters, sorts and grouping. Views are plain JSON; persist them to storage or control them yourself.
- **Controls**: search, filters (rules joined by and / or, with nested groups), multi-sort, grouping, column visibility, view settings.
- **Editing**: inline editors, picker menus (select, reference, file, date with calendar), optimistic updates with rollback, add and delete.
- **Spreadsheet behaviour**: cell keyboard navigation, range selection, copy / cut / paste as TSV, row selection.
- **Drag and drop** (dnd-kit): reorder rows and cards, move them between groups, reorder columns and view tabs.
- **Aggregates** in the grid footer: count, sum, average, median, min, max, range, percentages.
- **Data sources**: an in-memory array, your own store (MobX, TanStack Query, Zustand, Redux: anything with a snapshot and a subscribe), or a remote source with paging, server-side filter / sort / group / aggregate and live updates.
- **Accessible**: ARIA grid semantics with the active cell announced; charts carry a table of their numbers.
- **Themable**: light and dark, every colour and size a CSS custom property.

Every feature can be turned off in `features`, and its UI disappears with it. Every layer (property, layout, chart kind, toolbar item, menu, data source) has a `Custom` member that takes a render function.

```ts
features: {
	rowReorder: false,
	clipboard: { paste: false },
	filtering: { nested: false },
	views: { kinds: [ViewKind.Grid, ViewKind.Board, ViewKind.Chart] },
}
```

## Charts and graph

```ts
views: {
	initial: [
		{
			id: 'load',
			name: 'Points by status',
			kind: ViewKind.Chart,
			chart: { kind: ChartKind.Bar, xKey: 'status', yKey: 'points', seriesKey: 'owner' },
		},
		{
			id: 'deps',
			name: 'Dependencies',
			kind: ViewKind.Graph,
			graph: { linkKeys: ['blockedBy', 'owner'], colorKey: 'status' },
		},
	],
}
```

The graph view and its worker are loaded on demand, so `pixi.js` and `d3` stay out of your main bundle until a graph is opened. With Vite, build workers as modules (`worker: { format: 'es' }`); see the [quickstart](docs/quickstart.md#graph) for bundlers that need the worker handed to them.

## Smaller bundles

`FancyGrid` from `@react-fancy-grid/core` carries every layout and the dnd-kit drag layer. When you only need tables, import it from `@react-fancy-grid/core/grid`: the grid and list layouts, no drag layer (row, column and view reordering are off), and no board, gallery, chart, d3 or dnd-kit.

| Entry | Minified | Gzip |
| --- | --- | --- |
| `@react-fancy-grid/core` | 488 KB | 145 KB |
| `@react-fancy-grid/core/grid` | 306 KB | 84 KB |

Measured as one IIFE file with React and fancy-menus left out; CI fails when either entry grows more than 5% (`bun run size` in `packages/core`). To pick your own parts, build a `FancyGrid` with `createFancyGrid`:

```ts
import { createFancyGrid, GridView, ViewKind } from '@react-fancy-grid/core/grid';
import { dndKitDrag } from '@react-fancy-grid/core/drag';
import { BoardView } from '@react-fancy-grid/core/layouts';

export const FancyGrid = createFancyGrid({
	layouts: { [ViewKind.Grid]: GridView, [ViewKind.Board]: BoardView },
	drag: dndKitDrag,
});
```

A layout left out is not offered in the view settings, and a stored view of one opens as a grid.

The grid entry has its own stylesheet, `@react-fancy-grid/core/grid.css`: `runtime.css` without the board, gallery, chart, graph, calendar and timeline rules, 31 KB minified against 45 KB. Import it in place of `runtime.css`. It is generated at build time from the classes the grid entry's source uses, so it cannot fall behind `runtime.css`. If you add layouts back with `createFancyGrid`, import `runtime.css` instead.

## Documentation

- [Quickstart](docs/quickstart.md): properties, views and layouts, data sources, features, lifecycle.
- [Recipes](docs/recipes.md): custom cells and editors, remote data, overriding menus, toolbar items.
- [Theming](docs/theming.md): tokens, dark mode, density.

## Repository

| Path | Contents |
| --- | --- |
| `packages/core` | `@react-fancy-grid/core` |
| `examples/playground` | The demo: an in-memory task database, a 100k-row remote source, a MobX store, a TanStack Query cache and a customised grid |
| `docs` | Guides |

## Development

```sh
bun install
bun run dev        # playground on http://localhost:5181
bun run typecheck
bun run test       # unit and component tests
bun run lint
bun run build
```

With the dev server running, `bun run --filter playground smoke` drives the playground in headless Chrome. See [CONTRIBUTING.md](https://github.com/ra3orblade/fancy-grid/blob/main/CONTRIBUTING.md).

## Licence

[MIT](https://github.com/ra3orblade/fancy-grid/blob/main/LICENSE)
