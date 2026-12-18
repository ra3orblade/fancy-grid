# Recipes

Each of these runs in the playground (`examples/playground/src/examples`).

## Custom cell

`PropertyKind.Custom` takes a `cell.render`. Add `format` so search, copy and sorting have text to work with.

```tsx
{
	key: 'progress',
	kind: PropertyKind.Custom,
	name: 'Progress',
	compare: (a: number, b: number) => a - b,
	aggregates: [AggregateKind.Average, AggregateKind.Min, AggregateKind.Max],
	cell: {
		render: (value: number) => <ProgressBar value={value} />,
		format: (value: number) => String(value),
	},
}
```

Any built-in kind accepts the same `cell` override, so you can restyle a `Select` or `Date` cell and keep its editor, filter conditions and grouping.

## Draw your own rows and cards

```tsx
views: {
	list: {
		estimateHeight: () => 76,
		render: (message, ctx, { selected, active }) => <MessageRow message={message} />,
	},
	cards: { render: (bookmark) => <BookmarkCard bookmark={bookmark} /> },
}
```

`views.list.render` draws the content of list rows, `views.cards.render` the content of board and gallery cards. The grid keeps everything around it: selection and its checkbox, the active row and keyboard navigation, drag and drop, and the open button. Drawn rows are measured after paint; `estimateHeight` is what the virtualiser assumes before that. See `inbox.config.tsx`.

## Rows that open in place

```tsx
views: {
	expansion: {
		render: (run) => <StepLog run={run} />,
		estimateHeight: (run) => 40 + run.steps.length * 24,
		getChildren: (thread) => thread.replies,
		canExpand: (thread) => thread.replies.length > 0,
	},
}
```

In the grid and list layouts a disclosure at the start of the primary cell (or list row) opens a record in place: `render` draws a panel under it, measured after paint, and `getChildren` adds indented rows of the same columns. Child rows are read-only and do not move or get a checkbox; they have no grouping, sorting or filtering of their own. Alt+→ opens the row under the cursor, Alt+← closes it or goes up to the parent (`keyboard.defaults.altArrowToExpand`). The open ids are `ViewState.expanded`, so they persist with the view. `metrics.detailHeight` and `metrics.indentWidth` (`--fg-indent`) size it; `features.rowExpansion: false` turns it off.

## Master/detail

```tsx
const [current, setCurrent] = useState<string | null>(null);

<FancyGrid
	config={{
		...config,
		currentRecordId: current,
		features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
		lifecycle: { onCurrentRecordChange: setCurrent },
	}}
/>
<Detail id={current} />
```

The current record is the one open beside the grid. Opening a record makes it current, and with `RowOpenTrigger.RowClick` the arrow keys move it from row to row. Its row or card gets `aria-current="true"` and `data-current`, coloured by `--fg-row-current-bg`. Set `currentRecordId` to control it (`null` for none); a new id from outside is scrolled into view. Leave it out and the grid keeps it, still reporting through `onCurrentRecordChange`. `ctx.currentRecordId` and `ctx.setCurrentRecord` read and set it. (It is not the *active* cell, which is the keyboard cursor.)

## Record icons and covers

```tsx
chrome: { getRecordIcon: (note) => note.emoji ?? <img src={note.iconUrl} alt="" /> },
views: {
	cards: { getCover: (note) => firstImageIn(note.body), coverLabel: 'First image' },
	initial: [{ id: 'g', name: 'Gallery', kind: ViewKind.Gallery, card: { size: CardSize.Medium, aspect: CardAspect.Square } }],
}
```

`chrome.getRecordIcon` draws before the title in the grid's primary cell, list rows and cards; return `null` for none. `views.cards.getCover` gives the gallery a cover computed from the record. It is the default when no `coverKey` is chosen, and the settings offer it under `coverLabel`. `CardState.cover` (`CardCover.None`, `Property`, `Computed`) records the choice, `CardState.aspect` shapes the cover (`Square`, `Landscape`, `Portrait`; unset: `--fg-cover-height`), and `CardState.hideLabels` drops the property names cards print beside numbers and checkboxes.

## Custom editor

```tsx
cell: {
	render: (value: number) => <ProgressBar value={value} />,
	editor: EditorKind.Custom,
	renderEditor: ({ value, commit, cancel }) => (
		<input
			type="range"
			defaultValue={value}
			autoFocus
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter') commit(Number(e.currentTarget.value));
				if (e.key === 'Escape') cancel();
			}}
			onBlur={(e) => commit(Number(e.currentTarget.value))}
		/>
	),
}
```

`EditorKind.Inline` with `cell.parse` gives a plain text editor for a custom value; `EditorKind.None` makes the cell display-only.

## Dates

A date cell opens a calendar. Arrow keys move by day and week, PageUp / PageDown by month, Enter picks, Backspace clears.

```ts
{ key: 'due', kind: PropertyKind.Date, name: 'Due', includeTime: true, weekStart: 0, locale: 'en-US' }
```

`includeTime` adds a time field, `weekStart` sets the first weekday (0 = Sunday, default Monday), and `locale` drives month and weekday names. To use the browser's own date input instead, disable the picker: `menus: { [GridMenu.CellDate]: false }`.

## Groups

A date property groups by day by default. `groupBy.dateBucket` picks another span: `Week`, `Month`, `Quarter`, `Year`, or `Relative` (Upcoming, Today, Yesterday, Previous 7 days, Previous 30 days, then months, latest first). `groupBy.orderMode` orders the groups: `Manual` (the natural order, then `order`), `CountAsc` or `CountDesc`. Users switch both from the group menu; `features.grouping.dateBuckets` and `features.grouping.orders` limit the choices, and fewer than two hides them.

```ts
groupBy: { key: 'modified', collapsed: [], hidden: [], order: [], dateBucket: DateBucket.Relative }
```

Groups of your own come from `group.getGroupId`; `getLabel` names them and `compare` orders them, in group headers, board columns and charts alike:

```ts
{
	key: 'size',
	kind: PropertyKind.Number,
	name: 'Size',
	group: {
		getGroupId: (bytes) => (bytes > 1e6 ? 'large' : 'small'),
		getLabel: (id) => (id === 'large' ? 'Over 1 MB' : 'Up to 1 MB'),
		compare: (a, b) => (a === b ? 0 : a === 'large' ? -1 : 1),
	},
}
```

A remote source receives the span as `GridQuery.dateBucket`. Relative span names are locale keys (`relativeSpan.today`, …).

## Adding, retyping and deleting properties

```tsx
const [properties, setProperties] = useState(initialProperties);
<FancyGrid
	config={{
		...config,
		properties,
		lifecycle: {
			onPropertyCreate: ({ name, kind }) => {
				const key = newKey();
				setProperties((list) => [...list, { key, name, kind }]);
				return key;
			},
			onPropertyChangeKind: (key, kind) => setProperties((list) => list.map((p) => (p.key === key ? { ...p, kind } : p))),
			onPropertyDelete: (key) => setProperties((list) => list.filter((p) => p.key !== key)),
		},
	}}
/>
```

The grid never owns the schema. It asks the host, and the host passes new `properties` in. Each action appears only where its hook is set:
- **Create:** "New property" closes the list of properties (the "+" column), and "Insert right" sits in the column menu. Both open `GridMenu.PropertyCreate`, a name and a kind. You can replace that menu through `menus[GridMenu.PropertyCreate]`.
- **Change kind:** "Type" in the column menu opens `GridMenu.PropertyKind`.
- **Delete:** "Delete property" is in the column menu. The primary property cannot be deleted.

`onPropertyCreate` may be async. When it returns the new key, the grid shows that column right of its anchor in the current view, now or when the new properties arrive. Any change to `properties` updates every view: new properties join the end (hidden in a view that lists its own columns), and removed ones leave. `features.propertyEditing: { kinds }` limits the kinds offered; `false` turns all of this off.

## Calendar

```ts
views: {
	calendar: { agendaDays: 14, ranges: [CalendarRange.Week, CalendarRange.Month, CalendarRange.Agenda] },
	initial: [{ id: 'cal', name: 'Calendar', kind: ViewKind.Calendar, calendar: { dateKey: 'start', endKey: 'due' } }],
}
```

`ViewKind.Calendar` places each record on its `dateKey` day. With an `endKey`, a record draws as a bar from its start to its end. `CalendarState.range` is one of:
- `Day`, `Week` and `Month`: rows of days with bars. A month cell stacks `chrome.metrics.calendarMaxBars` bars and lists the rest under "+N more" (`GridMenu.CalendarDay`).
- `Year`: twelve small months, shaded by how busy each day is.
- `Agenda`: the next `agendaDays` as a virtualised list.

The grid asks the source only for the records the shown days can hold. It adds date rules to the query, so a remote source can filter by them. Moving to other days reloads, and a paged source shows "Load more" as the chart does.

Interactions:
- **Moving:** dragging a bar to another day moves the record's date, and its end with it, so the span keeps its length. The time of day and the stored format are kept; a `YYYY-MM-DD` string stays one. It needs both properties editable.
- **Creating:** the "+" of a day makes a record on it.
- **Clicking:** a click opens the record when something opens records (`onRecordOpen`, `currentRecordId`), and selects it otherwise.
- **Context menu:** right-click is the record menu.

The view settings pick the date, the end and the first weekday (`weekStart`). Unset, the week starts where the date property's `weekStart` says, else on Monday. `views.calendar.render` draws a record's bar and agenda entry. Colours and sizes come from `--fg-calendar-*` tokens and the two metrics.

## Timeline

```ts
views: {
	timeline: { scales: [TimelineScale.Day, TimelineScale.Week, TimelineScale.Month] },
	initial: [{
		id: 'plan',
		name: 'Timeline',
		kind: ViewKind.Timeline,
		timeline: { startKey: 'start', endKey: 'due', laneKey: 'status', colorKey: 'status', dependencyKey: 'blockedBy' },
	}],
}
```

`ViewKind.Timeline` draws a row per record, with a bar from `startKey` to `endKey` along a time axis.
- **Axis:** `scale` (`Day`, `Week`, `Month`, `Quarter`) sets the unit. The axis spans every bar and today. A record without a start date keeps its row, without a bar.
- **Virtualisation:** rows are virtualised down and the axis is virtualised across, unit by unit.
- **Dragging:** dragging a bar moves the record by whole days. Dragging either end resizes it, and an end never passes the other. Values keep their stored format and time of day. Without an `endKey` a bar is one day long and cannot be resized.
- **Sections:** `laneKey` splits the rows by a single-valued property, as board lanes do (`features.grouping.lanes` and `allowedKinds`).
- **Colour:** `colorKey` colours each bar with its select option.
- **Arrows:** `dependencyKey`, a reference property, draws an arrow from each record a record waits for.
- **Today and weekends:** `showToday` draws today's line. `showWeekends` shades weekends on the day and week scales.

The view settings edit every field, and the header switches scale. Sizes come from the metrics `timelineRowHeight`, `timelineLabelWidth` and `timelineDayWidth` (per scale). Colours come from the `--fg-timeline-*` tokens. `views.timeline.render` draws a bar's content.

## Board swimlanes

```ts
{ id: 'lanes', name: 'Lanes', kind: ViewKind.Board,
	groupBy: { key: 'status', collapsed: [], hidden: [], order: [], laneKey: 'owner', hideEmpty: true } }
```

`GroupByState.laneKey` splits a board into horizontal lanes. Each lane repeats the columns, under one sticky row of column heads.

- **Lane properties:** a property can be a lane when it groups and a card has one value of it: a select, a checkbox, or a reference with `maxCount: 1`. Dates and multi-valued kinds cannot; a date's span belongs to the columns.
- **Moving cards:** dragging into another lane changes the lane property, and into another column the grouped property, both in one update. The ➕ in a cell creates a record with both values (`InsertPosition.laneId`).
- **Collapsing:** collapsing a lane (`collapsedLanes`) takes its cards off the board and out of keyboard reach.
- **Keyboard:** the keyboard walks each column lane by lane, as drawn.
- **Loaded records only:** lanes are drawn from the loaded records.
- **Cell height:** a cell taller than `--fg-lane-max-height` scrolls its cards.

The group menu lists the lanes on boards, behind `features.grouping.lanes`. Its "Hide empty groups" (`GroupByState.hideEmpty`, any grouped view) drops groups and lanes with no records. With `features.grouping.showEmpty: false` they never show. `ctx.setLane(key)`, `ctx.toggleLane(id)` and `ctx.setGroupOptions({ hideEmpty })` do the same from code.

## A grid inside a page

```ts
chrome: { height: GridHeight.Auto }                    // as tall as its rows; scrolls with the page
chrome: { height: GridHeight.Auto, maxHeight: 480 }    // grows to 480px, then scrolls inside
chrome: { height: 600 }                                // fixed (default: GridHeight.Fill, the parent's height)
```

Without `maxHeight`, the rows scroll with the nearest scrolling ancestor (or the window) and stay virtualised; the header sticks to the top of that ancestor and the footer to its bottom. Sticky edges respect the ancestor's padding, so pad its content, not the ancestor itself. Board, chart and graph views cannot grow with their content: they take `maxHeight`, or `chrome.metrics.fallbackHeight`. See `embedded.config.tsx`.

## Columns that fill the width

```ts
{ key: 'name', kind: PropertyKind.Text, name: 'Task', primary: true, width: { flex: 1, min: 200 } },
{ key: 'notes', kind: PropertyKind.LongText, name: 'Notes', width: { flex: 2 } },
```

Flex columns share what the other columns leave of the viewport, by weight, within their `min` and `max`. `chrome.metrics.columnWidth.flex` gives every column without a `width.default` or `width.flex` of its own that weight (`width: { flex: 0 }` opts one out). Resizing one gives it a fixed width in the view; double-clicking the resize handle makes it flex again.

## Column options per view

```ts
properties: [
	{ key: 'points', label: 'Estimate' },
	{ key: 'starred', iconOnly: true, width: 44 },
	{ key: 'notes', wrap: true },
]
```

A view's `ViewProperty` can rename its column (`label`; the property keeps its name, and other views do not see it), show the header as the property's icon alone (`iconOnly`; the name stays as its tooltip), or wrap that column's text (`wrap`; rows grow to fit and are measured). Users get the same from the column menu: Rename edits the header in place (Enter keeps, Escape cancels, an empty name or the property's own clears the label), behind `features.columnRename`. `chrome.rowNumbers` numbers the rows in the gutter. Child rows get no number, and where the gutter has checkboxes the number gives way to the checkbox on hover and selection.

## Pinned edge columns

```ts
{ key: 'state', kind: PropertyKind.Custom, name: 'State', pin: Pin.Start, width: { default: 28 }, cell: { render: (v) => <Dot on={v} /> } },
{ key: 'actions', kind: PropertyKind.Custom, name: 'Actions', pin: Pin.End, width: { default: 40 }, cell: { render: (_, r) => <RowMenu record={r} /> } },
```

A pinned column sits at an edge, outside the column order: `Pin.Start` after the row checkbox, `Pin.End` in the trailing column, which then stays in view while the columns scroll. Pinned columns have no header label, are not listed in views, and are left out of filter, sort, group, search, charts and copy. They are display-only and never take the active cell; buttons and links inside them keep their own clicks (`features.interactiveContent`).

## Static tables

```ts
defineGrid({ ...presets.staticTable(), properties, source });
defineGrid({ ...presets.staticTable({ features: { sorting: { headerClick: HeaderClick.Sort } } }), properties, source });
```

A small read-only table that reads as plain HTML: no toolbar, filter bar, gutter, selection, cell navigation, editing, reordering or column menus; as tall as its rows (`GridHeight.Auto`); every column without a width of its own flexes (`metrics.columnWidth.flex: 1`). The preset is a partial config of `features`, `chrome` and `menus`; overrides merge over each. With `cellNavigation: false`, cell text can be selected and copied. See `static.config.tsx`.

## Filters that point elsewhere

```ts
filterContext: { page: pageId, me: userId },
views: { initial: [{ id: 'v', name: 'Here', filter: { id: 'root', operator: FilterOperator.And, rules: [
	{ id: 'p', key: 'project', condition: FilterCondition.AnyOf, ref: { kind: FilterRefKind.Context, key: 'page' } },
	{ id: 'd', key: 'due', condition: FilterCondition.Less, ref: { kind: FilterRefKind.Property, key: 'start' } },
	{ id: 'n', key: 'updated', condition: FilterCondition.Less, ref: { kind: FilterRefKind.Now } },
] } }] }
```

A rule with a `ref` compares with something other than its fixed `value`:
- `Property`: another property of the same record.
- `Now`: the current moment. Dates compare by day.
- `Context`: an entry in `GridConfig.filterContext`.

A record whose referenced value is empty only matches "is not". A ref that cannot be followed is ignored, like an incomplete rule. Examples are a removed property or a missing context key.

The grid resolves context refs before it queries, so a data source receives plain values. Changing a referenced context value reloads the view. New records take that value as their default, so a task made in "Project is this page" belongs to the page.

The filter menu's "Compare with" select offers these. Property lists only properties of the same kind, and Now appears only for date rules. `features.filtering.refs: false` removes the select.

`DateQuickOption.LastNDays` and `NextNDays` are ranges of `value` days, today included. `DaysAgo` and `DaysFromNow` remain single days.

## Filter row

```ts
features: { filterRow: { visible: true } }
```

A row of inputs under the header, one per column. Each writes one rule into the view's filter (`contains` for text kinds and custom properties, `equal` for numbers), so it shows in the filter menu and filter bar as well, and works with the toolbar off. Users show or hide it from the column list; the choice is kept per view (`ViewState.filterRow`). Change the condition per kind with `filterRow.conditions`, or per property with `filter: { row: FilterCondition.Equal }` (`row: false` for no input). Custom properties match on `cell.format`.

## Read-only cells

```ts
{ key: 'points', kind: PropertyKind.Number, name: 'Points', readonly: (task) => task.done }
```

`readonly: true` locks the column; `features.editing: false` locks the grid; `source.readonly` (memory) does the same and also removes add and delete.

## Rebuild the toolbar

```tsx
chrome: {
	toolbar: {
		left: [{ kind: ToolbarItemKind.Custom, render: (ctx) => <strong>{ctx.total} tasks</strong> }],
		right: [
			{ kind: ToolbarItemKind.Search },
			{ kind: ToolbarItemKind.Filter, label: 'Filter' },
			{
				kind: ToolbarItemKind.Custom,
				render: (ctx) => (
					<button type="button" className="fg-button" onClick={() => ctx.updateView({ wrap: !ctx.view.wrap })}>
						Wrap
					</button>
				),
			},
		],
	},
}
```

`toolbar: false` removes it. Built-in items: `ViewTabs`, `Search`, `Filter`, `Sort`, `Group`, `Properties`, `ViewSettings`, `New`, `Spacer`. An item whose feature is off renders nothing.

## Bulk actions

```tsx
chrome: {
	selectionBar: {
		actions: [
			{ id: 'done', label: 'Mark done', onClick: (ids, ctx) => ctx.updateRecords(ids.map((id) => ({ id, changes: { done: true } }))) },
		],
	},
}
```

## Change or replace a menu

Menus are fancy-menus configs keyed by `GridMenu`.

```ts
menus: {
	[GridMenu.PropertyEdit]: (dflt) => ({ ...dflt, position: { ...dflt.position, width: 280 } }), // patch
	[GridMenu.RowContext]: false,                                                                  // disable
	[GridMenu.CellSelect]: myStatusPicker,                                                         // replace
}
```

A replacement receives `{ grid, rev, ... }` as menu data, where `grid` is the `GridCtx`. `actionMenu(id, getItems)` and `customMenu(id, render)` build one in a few lines; inside a custom body, call `useMenuGrid(data)` so it re-renders when the grid changes.

## Drag records out, drop things in

```ts
features: { externalDrag: { modifier: DragModifier.Alt, accept: ['Files', 'application/x-object'] } },
lifecycle: {
	onRecordDragStart: (records, dataTransfer) => {
		dataTransfer.setData('application/x-object', JSON.stringify(records.map((r) => r.id)));
	},
	onRecordDrop: ({ recordId, groupId }, dataTransfer, ctx) => moveInto(recordId ?? groupId, dataTransfer),
	onExternalDrop: (dataTransfer, { groupId }, ctx) => upload(dataTransfer.files, groupId),
}
```

These are native (HTML5) drags, separate from reordering, so they reach other apps and the OS, and work without a drag module (the grid-only entry). A record drags out from where nothing else claims the press: a list or board that does not reorder, or a grid without cell navigation. Elsewhere, hold `modifier` at the press (default Alt). It carries the selection when the record is part of it, and returning `false` from `onRecordDragStart` cancels it.

A drag over a record (a row or card) or a group header is for `onRecordDrop`; anywhere else in the view it is for `onExternalDrop`, with the board column under the pointer as `groupId`. Without `onRecordDrop`, drops on records go to `onExternalDrop` as well. Where it would land carries `data-drop-target`. `accept` limits the `DataTransfer.types` taken; `externalDrag: false` turns it all off.

## Your own record menu

```ts
lifecycle: {
	onRecordContextMenu: (records, event) => {
		objectMenu.open(records, { x: event.clientX, y: event.clientY });
		return true;
	},
}
```

A right-click on a row or card calls it with the whole selection when the record is part of it, else with the record alone. Return `true` and the grid opens nothing and suppresses the browser's menu; return anything else and `GridMenu.RowContext` opens as usual. It is called even when that menu is turned off.

## Open your own menu from a cell

```tsx
cell: {
	render: (value, record, ctx) => (
		<button type="button" onClick={(e) => ctx.openMenu(GridMenu.RowContext, e.currentTarget, { recordId: ctx.getId(record) })}>
			⋯
		</button>
	),
}
```

## Controlled views

```tsx
const [views, setViews] = useState<ViewState[]>(loadViews);
const [activeId, setActiveId] = useState('all');

const config = useMemo(
	() => ({
		...tasks,
		views: {
			value: views,
			activeId,
			onChange: (next: ViewState[], id: string) => {
				setViews(next);
				setActiveId(id);
			},
		},
	}),
	[views, activeId]
);
```

`ViewState` is JSON, so it can go straight to your API or a URL.

## Translate

```ts
locale: { search: 'Suchen', clearAll: 'Alle löschen', selected: '{count} ausgewählt' }
```

`defaultLocale` lists every key.

## Server-side everything

See `remote.config.tsx`: 100,000 rows behind a fake server that pages, filters, sorts, groups and aggregates with the functions from `@react-fancy-grid/core/engine`.
