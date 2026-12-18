# Tasks

Open work for `@react-fancy-grid/core`. Pick the first task whose dependencies are done, flip its status in the same pull request that lands it, and follow `CLAUDE.md` (enum per discriminator, `Custom` member per union, every feature switchable, tests beside the engine, a playground example).

Status: `todo` · `active` · `✅ done` · `❌ dropped`.

## Swarm adoption

[Swarm](https://github.com/ra3orblade/swarm)'s dashboard (`packages/web/src`) has 25 data grids, all on one in-house `DataGrid` component (`packages/web/src/components/DataGrid.tsx`), plus ten small static `table.mini` tables. The goal is to replace all of them with fancy-grid. A survey on 2026-12-18 found the features below missing. Each one blocks some of those tables.

What Swarm's grids need, and fancy-grid already has: read-only memory/store sources, custom cells (`PropertyKind.Custom` with `getValue` + `compare` for sort and `format` for filter), right-aligned numbers (`align`), column resize/reorder/visibility, persisted per-grid view state, `rowClassName`, `emptyState`, `toolbar: false`.

| ID | Task | Depends | Status |
| --- | --- | --- | --- |
| SW-1 | Auto height: the grid sizes to its rows and virtualises against the nearest scrolling ancestor | | todo |
| SW-2 | Fill width: flex columns share the container's leftover width | | todo |
| SW-3 | Header click sorts (asc → desc → none), as an option | | todo |
| SW-4 | `RowOpenTrigger.RowClick`: a single click anywhere on a row opens it | SW-5 | todo |
| SW-5 | Interactive content in cells: buttons, links and inputs keep their clicks | | todo |
| SW-6 | Pinned edge columns: a fixed leading status column and a trailing row-actions column | SW-5 | todo |
| SW-7 | Icon set override for every built-in icon | | todo |
| SW-8 | Row and header heights in px (compact density) | | todo |
| SW-9 | Filter row: one text input per column under the header | | todo |
| SW-10 | Static table preset for small read-only tables, with selectable text | SW-1, SW-2 | todo |
| SW-11 | Store source under polling: replaced snapshots keep scroll, focus, menus and unchanged rows | | todo |
| SW-12 | Bundle weight: a grid-only import for bundlers without code splitting | | todo |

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
