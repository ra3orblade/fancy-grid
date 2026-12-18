# Tasks

Open work for `@react-fancy-grid/core`. Pick the first task whose dependencies are done, flip its status in the same pull request that lands it, and follow `CLAUDE.md` (enum per discriminator, `Custom` member per union, every feature switchable, tests beside the engine, a playground example).

Status: `todo` · `active` · `✅ done` · `❌ dropped`.

## Swarm adoption

[Swarm](https://github.com/ra3orblade/swarm)'s dashboard (`packages/web/src`) has 25 data grids, all on one in-house `DataGrid` component (`packages/web/src/components/DataGrid.tsx`), plus ten small static `table.mini` tables. The goal is to replace all of them with fancy-grid. A survey on 2026-12-18 found the features below missing. Each one blocks some of those tables.

What Swarm's grids need, and fancy-grid already has: read-only memory/store sources, custom cells (`PropertyKind.Custom` with `getValue` + `compare` for sort and `format` for filter), right-aligned numbers (`align`), column resize/reorder/visibility, persisted per-grid view state, `rowClassName`, `emptyState`, `toolbar: false`.

| ID | Task | Depends | Status |
| --- | --- | --- | --- |
| SW-1 | Auto height: the grid sizes to its rows and virtualises against the nearest scrolling ancestor | | done |
| SW-2 | Fill width: flex columns share the container's leftover width | | done |
| SW-3 | Header click sorts (asc → desc → none), as an option | | done |
| SW-4 | `RowOpenTrigger.RowClick`: a single click anywhere on a row opens it | SW-5 | done |
| SW-5 | Interactive content in cells: buttons, links and inputs keep their clicks | | done |
| SW-6 | Pinned edge columns: a fixed leading status column and a trailing row-actions column | SW-5 | done |
| SW-7 | Icon set override for every built-in icon | | done |
| SW-8 | Row and header heights in px (compact density) | | done |
| SW-9 | Filter row: one text input per column under the header | | done |
| SW-10 | Static table preset for small read-only tables, with selectable text | SW-1, SW-2 | done |
| SW-11 | Store source under polling: replaced snapshots keep scroll, focus, menus and unchanged rows | | done |
| SW-12 | Bundle weight: a grid-only import for bundlers without code splitting | | done |
| SW-13 | Header cells follow the column's alignment | | done |
| SW-14 | A stylesheet for the grid-only entry | SW-12 | done |

### SW-1 Auto height

Today the grid fills its container (`.fg-root { height: 100% }`, `chrome.height`), so every grid needs a fixed height. Swarm puts up to three grids on one scrolling page (Outcomes, Signals, Gates, Hygiene) between panels and charts. A fixed height either wastes space under a 3-row table or nests a second scrollbar inside the page.

- `chrome.height: ChromeHeight.Auto` (enum; keep number/string as today). The grid is as tall as its rows. Rows still virtualise (hard rule 5): `useVirtualizer` against the nearest scrolling ancestor (or `window`), with `scrollMargin` set to the grid's offset inside it.
- The header stays sticky against that ancestor, and so does the footer when aggregates are on.
- Optional `chrome.maxHeight`: auto up to that height, then the grid scrolls internally.
- This replaces Swarm's pager (25 / 50 / 100 / All rows), which exists only because its `<table>` was not virtualised. No paging feature is needed.
- Tests: 5 rows render at their natural height; 10 000 rows render a bounded number of row elements while the page scrolls.

### SW-2 Fill width

Widths are px only (`PropertyWidth.default/min/max`), and `totalWidth` is their sum, so a narrow table leaves a gap on the right. 23 Swarm columns are `flex: true` (a title or path column that takes what is left), and the `.mini` tables use percentage widths.

- `PropertyWidth.flex?: number`: the column grows with this weight into the container width left after the fixed columns, never below `min`. The column windowing in `engine/columns.ts` uses the resolved widths.
- Resizing a flex column by hand pins it to a px width in `ViewProperty.width` (view state stays JSON).
- With no flex column, behaviour is unchanged.

### SW-3 Header click sorts

A header click opens `GridMenu.PropertyEdit` (`runtime/header.tsx`). In Swarm, and in most read-only tables, a click sorts the column and repeats cycle asc → desc → none.

- `features.sorting.headerClick?: HeaderClick` with `HeaderClick.Menu` (default, today's behaviour) and `HeaderClick.Sort`.
- With `Sort`, the click replaces `view.sorts` with that one column (Shift+click appends, when `multi`). The property menu moves to a caret on hover and to right-click.
- Enter/Space on a focused header does the same; `aria-sort` already exists.
- `sort: false` on a property disables it.

### SW-4 Row click opens the record

`RowOpenTrigger` has `Button`, `PrimaryClick` and `DoubleClick`. Swarm's Fleet grid opens a session on a single click anywhere on its row. Today `onRecordOpen` covers that only through the primary cell.

- `RowOpenTrigger.RowClick`: a primary-button click without modifiers on any cell calls `onRecordOpen`. Clicks inside interactive content do not (SW-5), and neither do drag-selections.
- Rows get `cursor: pointer` through a `.fg-row[data-openable]` rule.

### SW-5 Interactive content in cells

`onMouseDown` / `onClick` / `onDoubleClick` in `grid-view.tsx` act on any event inside a cell. Swarm's custom cells contain buttons (row menus, a Release button, a switch), links (PR numbers, URLs) and copy buttons. A click on one of them also activates the cell, starts a range, or (after SW-4) opens the row.

- Events whose target is inside `button, a[href], input, select, textarea, [role="button"], [data-fg-interactive]` within a cell skip cell activation, range selection, row open and row drag. Keyboard events from those elements skip grid navigation.
- Do the same in `cards.tsx` for list/board/gallery.
- Component test: a button in a custom cell gets its click, and the active cell does not change.

### SW-6 Pinned edge columns

Swarm's grids have two fixed, unlabelled columns: a leading 24 px status dot (`<span class="s running">`) and a trailing 34 px column whose header holds the column-visibility button and whose rows hold a `⋯` row-actions button. fancy-grid's tail column (`TAIL_WIDTH`) holds the property-list button in the header but has nothing per row.

- `PropertyBase.pin?: Pin` with `Pin.Start` and `Pin.End`. A pinned property sits outside the user's column order. It cannot be hidden, reordered or resized, and it has no header label or header menu. It is not offered to filter, sort, group, search or the clipboard. Fixed `width.default`.
- `Pin.End` columns render inside the tail: the header keeps the property-list button, and each row shows the pinned cell.
- Works with frozen columns and horizontal scroll: both pinned edges stay in view.

### SW-7 Icon set override

`runtime/icons.tsx` and the header import Phosphor glyphs directly (kind icons, sort arrows, tail sliders, carets, checks). Swarm draws every icon from pixelarticons, so Phosphor glyphs would be the only icons on the page from a different set.

- `GridConfig.icons?: Partial<Record<GridIcon, IconParam>>` with a `GridIcon` enum naming every built-in glyph (one member per kind icon, plus `SortAsc`, `SortDesc`, `Properties`, `Caret`, `Check`, `Add`, `More`, `DragHandle`, …). The defaults stay Phosphor.
- Every built-in icon goes through one resolver; a lint or test fails on a direct `@phosphor-icons/react` import outside `icons.tsx`.

### SW-8 Row and header heights in px

`ROW_HEIGHTS` (36 / 56 / 88) and `HEAD_HEIGHT = 36` are constants in `grid-view.tsx`. Swarm's tables are denser, and a host cannot change these heights because the virtualiser needs them as numbers.

- `features.rowHeight.heights?: Partial<Record<RowHeight, number>>` and `chrome.headerHeight?: number`, read by the virtualiser and written to `--fg-row-height` / `--fg-head-height` so the CSS follows.
- A density example in `docs/theming.md`.

### SW-9 Filter row

Swarm's grids filter from a row of text inputs under the header, toggled from the columns menu ("Show filters"). Once the toolbar is off (`chrome.toolbar: false`), fancy-grid has no filter entry point.

- `features.filterRow?: Feature<{ visible?: boolean }>`: one input per filterable column, under the header and sticky with it. Typing writes a `FilterRule { condition: FilterCondition.Contains }` for that key into `view.filter`, so the state stays JSON and shows in the filter menu and filter bar when those are on.
- A "Show / hide filter row" entry in `GridMenu.PropertyList` (the tail button).
- `Custom` properties filter on `cell.format`, falling back to the `getValue` result as a string.

### SW-10 Static table preset

Ten small Swarm tables (`table.mini`: rules coverage, feed sources, file heat, stack, context) are read-only, 3–50 rows, with no toolbar, selection or editing. They need a grid that reads as a plain table and whose text can be selected and copied: paths, ids, versions. Today `.fg-cell` is `user-select: none` until a cell is active.

- `presets.staticTable(overrides?)` returning a `FeaturesConfig` + `ChromeConfig` pair: no toolbar, no filter bar, no gutter, no selection, no cell navigation, no editing, no reorder; auto height (SW-1) and flex widths (SW-2).
- With `cellNavigation: false`, cell text is selectable (`user-select: text`).
- A playground example.

### SW-11 Store source under polling

Depends on `SourceKind.Store` (branch `store-source`) landing on `main`. Swarm's zustand snapshot is re-fetched every 5 s and arrives as new objects even when nothing changed.

- When a replaced snapshot holds the same ids, keep the scroll position, active cell, range, open menus, an in-progress column resize or drag, and hover.
- `StoreSource.isEqual?: (a, b) => boolean` (or `getVersion`) lets unchanged records keep their row elements. Without it, rows compare by identity as today.
- Test: replace the snapshot with deep copies 10 times while a menu is open and a cell is active; the menu stays open, the active cell stays put, and with `isEqual` no row re-renders.

### SW-12 Bundle weight

Swarm builds its dashboard with `Bun.build({ format: "iife" })`: one file, no code splitting. Importing `FancyGrid` from `dist/index.js` that way adds about 478 KB minified, before React and fancy-menus. Swarm's whole `dashboard.js` is 660 KB today. pixi.js and d3-force stay out, because the graph only loads with its worker.

- Measure where the 478 KB goes (dnd-kit, chart d3, layouts, menus).
- Offer a grid-only entry (for example `@react-fancy-grid/core/grid`, or layouts registered through config) that leaves out the board, gallery, chart and graph layouts, plus dnd-kit when row and column reordering are off.
- Add a size check to CI for both entries.

### SW-13 Header cells follow the column's alignment

Found while moving Swarm's 25 grids onto 0.2.0 (M11.16). A property with `align: Align.Right` right-aligns its body cells (`.fg-cell[data-align="right"]`) and its filter-row input (`.fg-filter-input[data-align]`), but not its header: `HeadCell` in `runtime/header.tsx` never reads `align`, so the header cell carries no `data-align`. A numeric column reads with its label at the left and its numbers at the right. Swarm's old `<table>` grid right-aligned both, and a host cannot fix this from outside, because nothing on the header says which columns are numeric.

- The header cell gets `data-align` from the view's `ViewProperty.align`, falling back to the property's `align`. That is the same value the body cells use.
- `.fg-head-cell[data-align="right"]` puts the name at the right (`justify-content: flex-end`), with the sort arrow before the name so the label's right edge lines up with the numbers. `Center` is handled the same way.
- The caret (`HeaderClick.Sort`) and the resize handle stay where they are.
- Test: a right-aligned number column's header has `data-align="right"`, and changing the alignment from the column menu moves header and body together.

### SW-14 A stylesheet for the grid-only entry

`runtime.css` ships whole: 61 KB of the grid plus board, gallery, chart, graph, calendar, timeline and card styles. A host that imports `@react-fancy-grid/core/grid` (SW-12) gets every byte of it: Swarm's minified `dashboard.css` grew from 60 KB to 106 KB when it imported it.

- Split `runtime.css` by layout, the way the JS entries are: `@react-fancy-grid/core/grid.css` (tokens, root, toolbar, menus, grid and list layouts) and one file per other layout, with `runtime.css` still importing all of them.
- Add the grid stylesheet to the CI size check next to the JS entries.

Done in 0.2.1 as a generated file rather than a hand split: `grid.css` is `runtime.css` minus every rule that names a class only the left-out layouts use (`packages/core/src/css/grid-css.ts`), so the two cannot drift. `runtime.css` stays one source file.

## Brainstorm adoption

[Brainstorm](https://github.com/brainstorm-os) draws its data views with its own code. The Database app has grid, list, board, gallery, chart, calendar and timeline views over vault records (Yjs). About twenty other surfaces in other apps and the shell show lists or tables: the network-egress requests table, Bin, Files, Tasks list/board/timeline, Bookmarks cards and tag boards, Mailbox, Automations runs, and more. The goal is to move them onto fancy-grid. A survey on 2026-12-18 found the gaps below. None of them repeats an SW task.

What Brainstorm needs, and fancy-grid already has: grid/list/board/gallery/chart layouts, nested and/or filters, multi-sort with empty placement, grouping with collapse and manual order, footer aggregates, inline editing, row selection with `selectionBar.actions`, keyboard navigation and ARIA, `GridConfig.locale` for every string, `GridConfig.menus` overrides, `readonly` per property and record, controlled `views.value/onChange`, formula/rollup/system columns through `PropertyKind.Custom`, and live vault updates through `SourceKind.Store`. Brainstorm already maps `--fm-*`, so `--fg-*` can be mapped in one shared theme file.

Brainstorm also needs these planned SW tasks: SW-1, SW-2, SW-3, SW-4, SW-5 (its shared cells hold buttons and links), SW-6, SW-7 (its own icon set), SW-8, SW-10 and SW-11 (vault records arrive as new snapshots on every change). SW-12 is not needed, because Brainstorm builds with Vite, which splits code.

| ID | Task | Depends | Status |
| --- | --- | --- | --- |
| BS-1 | Board drop on a MultiSelect / Reference group keeps the record's other values | | done |
| BS-2 | Several custom view kinds per grid | | done |
| BS-3 | Custom record renderer for list and card layouts | | done |
| BS-4 | Computed groups: labels, order, date buckets, order by count | | done |
| BS-5 | Controlled active record (master/detail) | | done |
| BS-6 | Host context menu for records | | done |
| BS-7 | Drag and drop across the grid's edge | | done |
| BS-8 | Expandable rows and child rows | BS-3 | done |
| BS-9 | Record icon and computed cover; gallery aspect and hidden labels | | done |
| BS-10 | Per-view column label, icon-only header, wrap; row numbers | | done |
| BS-11 | Filter values that point at a property, now, or host context; last/next N days | | done |
| BS-12 | Board swimlanes and hidden empty columns | BS-4 | done |
| BS-13 | Calendar layout | BS-2 | done |
| BS-14 | Timeline layout | BS-2 | done |
| BS-15 | Add a property from the grid | | done |

### BS-1 MultiSelect board drop keeps other values

`groupValue` (`engine/group.ts`) returns `[groupId]` for `MultiSelect` and `Reference`, and the board drop (`runtime/store.ts`, the `groupValue(groupId, groupProperty)` move) writes it as the whole value. Dragging a card tagged `a, b` from column `a` to column `c` leaves it tagged `c` alone. Brainstorm's Bookmarks tag board relies on "remove the source id, add the target id".

- A move between groups of an array-valued property writes `value − source + target`, keeping order and other ids. Creating a record inside a group still seeds `[groupId]`. Dropping into the empty group removes only the source id.
- Engine test: `a,b` dropped from `a` to `c` gives `b,c`. Dropping from the empty group onto `c` gives `c`.

### BS-2 Several custom view kinds

`views.custom` takes one `CustomViewConfig`, so only one host layout can exist. Brainstorm needs calendar and timeline (until BS-13/14 land), and later others.

- `views.custom?: Record<string, CustomViewConfig>`, keyed by a host id, each with its own name and icon in the type picker. `ViewState.customId` (JSON) picks one. A single config keeps working as today.

### BS-3 Custom record renderer for list and cards

List rows and cards are fixed compositions of the visible properties. Mailbox (3-line rows: sender + date, subject + flag, snippet), Bookmarks (cover + favicon card), Notes, Contacts and the shell marketplace each need their own row or card.

- `views.list.renderRow?(record, ctx)` and `views.cards.render?(record, ctx)`, with `estimateHeight?(record)` for the virtualiser and measured heights after paint. Selection, active state, drag and keyboard navigation stay with the grid. The renderer only draws the content.

### BS-4 Computed groups

`property.group.getGroupId` exists, but the groups sort by `localeCompare` of the id and the label falls back to the raw id (`groupLabel` in `runtime/grid-view.tsx`). Date grouping is by day only (`engine/group.ts`). Notes, Books, the Calendar agenda and Files group by "Today / Previous 7 days / March 2026". The Database app orders groups by count.

- `group.getLabel?(groupId, ctx)` and `group.compare?(a, b)`.
- `GroupByState.dateBucket?: DateBucket`, reusing the chart enum, plus `DateBucket.Relative` (Today, Yesterday, Previous 7 days, Previous 30 days, then months).
- `GroupByState.orderMode?: GroupOrder` with `Manual` (today's `order`), `CountAsc` and `CountDesc`.

### BS-5 Controlled active record

Sidebar lists in Brainstorm (Notes, Contacts, Mailbox, Books) are master/detail: one record is open in the pane beside them. fancy-grid has `onSelectionChange` but no controlled "open" record.

- `activeRecordId?: string | null` and `lifecycle.onActiveRecordChange(id)`. The row gets `aria-current="true"` and a `.fg-row[data-current]` style, and arrow keys move it when `rowOpen` is `RowClick` (SW-4).

### BS-6 Host context menu for records

Right-click opens `GridMenu.RowContext`. Brainstorm opens its shared object menu for every record in every app, with items fancy-grid can't know about.

- `lifecycle.onRecordContextMenu?(records, event, ctx) => boolean`. Returning `true` stops the built-in menu. It receives the whole selection when the clicked row is part of it.

### BS-7 Drag and drop across the grid's edge

dnd-kit handles drags inside the grid only. Brainstorm drags records into other apps (as object references), drops files from the OS into Files and Database, and drops rows onto folder rows in Files.

- `features.rowDrag.external?: { setData(records, dataTransfer) }`: a native drag that starts outside the dnd-kit reorder handle (or with a modifier) carries host data out.
- `lifecycle.onRecordDrop?(target: { recordId?, groupId? }, dataTransfer) => boolean` for native drops onto a row or group, with a `.fg-row[data-drop-target]` style.
- `lifecycle.onExternalDrop?(dataTransfer, position)` for drops onto empty space (OS files).

### BS-8 Expandable rows and child rows

Automations runs and the shell's agent-activity list expand a row into its step log. Mailbox expands a thread into its messages.

- `features.rowExpansion?: Feature<{ render(record, ctx), estimateHeight?(record) }>`, a disclosure in the primary cell, expanded ids in view state.
- `getChildren?(record)` for child records that are drawn as indented rows of the same columns (threads), with no grouping of their own.

### BS-9 Record icon and computed cover

Brainstorm records carry an icon (emoji or image) shown before the title, and a gallery cover can come from the first image inside the record, not from a property.

- `getRecordIcon?(record) => ReactNode`, drawn in the primary cell, list rows and cards.
- `card.getCover?(record) => string | null` beside `card.coverKey`.
- `CardState.aspect?: CardAspect` (`Square`, `Landscape`, `Portrait`) and `CardState.hideLabels?: boolean`.

### BS-10 Column options per view

Brainstorm's columns can be renamed per view, show only their icon, or wrap their text. Its grid has an optional row-number column.

- `ViewProperty.label?`, `ViewProperty.iconOnly?`, `ViewProperty.wrap?` (row heights grow through the virtualiser's measurement when on).
- `chrome.rowNumbers?: boolean`, a number column inside the gutter.

### BS-11 Filter values that point elsewhere

`FilterRule.value` holds a fixed value only. Brainstorm filters "Due before Start", "Updated before now", and, in a list embedded in a page, "Project is this page".

- `FilterRule.ref?: { kind: FilterRefKind, key? }` with `Property`, `Now` and `Context`. `GridConfig.filterContext?: Record<string, unknown>` supplies context values. The filter menu offers a value / property / context switch.
- `DateQuickOption.LastNDays` and `NextNDays` as ranges, beside the existing `DaysAgo` / `DaysFromNow` points.

### BS-12 Board swimlanes and empty columns

The Database board splits columns into horizontal lanes by a second property and can hide empty columns.

- `GroupByState.laneKey?` with `collapsedLanes`. Cards move between lanes the way they move between columns (BS-1 rules apply).
- `GroupByState.hideEmpty?: boolean`.

### BS-13 Calendar layout

The Database calendar and the Calendar app's agenda place records on dates.

- `ViewKind.Calendar` with `CalendarState { dateKey, endKey?, range: CalendarRange (Day, Week, Month, Year, Agenda), weekStart }`. Records spanning days draw as bars. "+N more" opens a menu. Dragging a record moves its date (and end, keeping the span). A click on an empty day creates a record seeded with that date. The month grid reuses `engine/calendar.ts`.

### BS-14 Timeline layout

The Database timeline and the Tasks Gantt place records on a time axis.

- `ViewKind.Timeline` with `TimelineState { startKey, endKey?, laneKey?, scale: TimelineScale (Day, Week, Month, Quarter), showToday, showWeekends, colorKey? }`. Bars can be dragged to move them and resized at either end. `dependencyKey?` (a Reference property) draws arrows. Rows virtualise like the grid, and the time axis virtualises by column.

### BS-15 Add a property from the grid

The `+` column and the property list in fancy-grid only show and hide existing properties. Brainstorm users add columns, change their type, and write formulas from the grid.

- `lifecycle.onPropertyCreate?(position)` and a `GridMenu.PropertyCreate` menu the host can override. The host then passes the new `properties` in. `lifecycle.onPropertyChangeKind?` and `onPropertyDelete?` are optional, for the property menu.
