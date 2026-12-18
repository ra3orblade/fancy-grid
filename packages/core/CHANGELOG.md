# Changelog

All notable changes to `@react-fancy-grid/core` are documented here. This
project adheres to [Semantic Versioning](https://semver.org/).

## 0.2.1

- Header cells follow their column's alignment. They carry `data-align` like the body cells and the filter-row input, all read through one rule (`columnAlign`: the view's choice, then the property's, then right for numbers). A right-aligned header ends at the right edge with the sort arrow before the name and the column-menu caret moved to the left. (SW-13)
- `@react-fancy-grid/core/grid.css`: the grid entry's stylesheet, `runtime.css` without the other layouts' rules (31 KB minified against 45 KB). Generated at build time from the classes the grid entry's source uses. CI checks both stylesheets' sizes next to the JS entries. (SW-14)

## 0.2.0

- `SourceKind.Store`: records owned by the host's state library (MobX, TanStack Query, Zustand, Redux…) through `getSnapshot` + `subscribe`. Loading state, paging, updates, creation, removal and reordering are handed to the store; pending writes are drawn over the snapshot until their promise settles.
- A grid whose source kind changes while mounted now listens to the new source.
- A source config that adds or drops a method (`update`, `remove`, `reorder`…) while mounted is followed at once; before, the methods were fixed by the first config.
- `chrome.metrics`: row, header, footer, group and add-row heights, gutter and tail widths, default column widths (overall, primary and per kind), board column and gallery card widths. Merged over `DEFAULT_METRICS` and written back as `--fg-*` tokens.
- `icons`: every built-in icon goes through one resolver keyed by `GridIcon`, so any of them can be replaced.
- `features.interactiveContent`: buttons, links, inputs and `[data-fg-interactive]` inside custom cells and cards keep their own clicks and keys instead of selecting, editing, dragging or opening the row. The selector is configurable.
- `RowOpenTrigger.RowClick`: a plain click on a row or card opens the record.
- `features.sorting.headerClick: HeaderClick.Sort`: a header click sorts (Shift adds a sort), stepping through `sorting.cycle`; the column menu moves to a caret button and right-click.
- `PropertyWidth.flex`: columns that share the leftover width by weight, within `min` and `max`.
- `PropertyBase.pin` (`Pin.Start`, `Pin.End`): display-only columns at the edges of the grid, outside the column order and the pickers.
- `chrome.height: GridHeight.Auto` with optional `chrome.maxHeight`: the grid, list and gallery grow with their rows; without a max height they scroll with the page and stay virtualised.
- `features.filterRow`: a row of inputs under the grid header, each writing a rule into the view's filter; shown per view (`ViewState.filterRow`) and toggled from the column list. Conditions per kind (`filterRow.conditions`) or per property (`filter.row`).
- `presets.staticTable(overrides?)`: a partial config for small read-only tables (no toolbar, gutter, selection, navigation, editing or column menus; auto height; flexing columns).
- `chrome.metrics.columnWidth.flex`: a flex weight for every column without a width of its own.
- With `cellNavigation: false`, cell text can be selected.
- `StoreSource.isEqual`: for stores that poll or refetch, unchanged records keep their earlier objects, so their rows are not drawn again.
- A reload that returns the same records keeps the buckets, groups and line objects, and lines that did not change keep theirs: only rows whose record changed draw again.
- Fixed: every visible row re-rendered on any state change (the record drag sensor got new options on each render, which gave dnd-kit new activators).
- `@react-fancy-grid/core/grid`: a `FancyGrid` with the grid and list layouts and no drag layer, 306 KB minified against 488 KB for the full one. `createFancyGrid({ layouts, drag })` builds one from any set of layouts (`@react-fancy-grid/core/layouts`) and the dnd-kit drag layer (`@react-fancy-grid/core/drag`); features that need a missing part are off. CI checks both entries' sizes.
- `views.custom` takes a record of host layouts keyed by id; `ViewState.customId` picks one, and the layout picker offers each under its own label and icon. A single config works as before.
- `views.list.render` and `views.cards.render` (with `estimateHeight`): host-drawn list rows and board/gallery cards; selection, focus, drag and keys stay with the grid, and drawn list rows are measured.
- Groups: `group.getLabel` and `group.compare` name and order host groups (group headers, board columns, chart categories). `GroupByState.dateBucket` groups dates by week, month, quarter, year or `DateBucket.Relative` (Upcoming, Today, Yesterday, Previous 7/30 days, then months); `GroupByState.orderMode` (`GroupOrder.Manual`, `CountAsc`, `CountDesc`). Both are offered in the group menu, limited by `features.grouping.dateBuckets` and `features.grouping.orders`, and sent to remote sources as `GridQuery.dateBucket`. Charts gain the relative bucket too.
- Master/detail: `GridConfig.currentRecordId` (controlled, or kept by the grid when left out) and `lifecycle.onCurrentRecordChange`. Opening a record makes it current; with `RowOpenTrigger.RowClick` the arrow keys move it. Rows and cards get `aria-current` and `data-current` (`--fg-row-current-bg`); `ctx.currentRecordId` / `ctx.setCurrentRecord`. A row opens when either hook is set, not only `onRecordOpen`.
- `lifecycle.onRecordContextMenu(records, event, ctx)`: a host menu for right-clicked records (the selection when the record is in it). Returning `true` replaces `GridMenu.RowContext`. Grid rows and card layouts share one path, `store.openRecordMenu`.
- Native drag and drop across the grid's edge: `lifecycle.onRecordDragStart(records, dataTransfer, ctx)` drags records out to other apps, `onRecordDrop(target, dataTransfer, ctx)` takes drops on a record or group header, `onExternalDrop(dataTransfer, target, ctx)` drops elsewhere in the view (OS files). `features.externalDrag` (`modifier`, default `DragModifier.Alt`, and `accept` types); the target is marked `data-drop-target`. Separate from dnd-kit, so the grid-only entry has it.
- Rows that open in place: `views.expansion` (`render`, `estimateHeight`, `getChildren`, `canExpand`), `ViewState.expanded`, `features.rowExpansion`, `LineKind.Detail`. A disclosure in the primary cell or list row, Alt+→/Alt+← (`keyboard.defaults.altArrowToExpand`), indented read-only child rows, `metrics.detailHeight` and `metrics.indentWidth`.
- `chrome.getRecordIcon` before record titles (primary cell, list rows, cards); `views.cards.getCover` and `coverLabel` for computed gallery covers; `CardState.cover` (`CardCover`), `CardState.aspect` (`CardAspect`) and `CardState.hideLabels`, all in the view settings.
- Column options per view: `ViewProperty.label`, `iconOnly` and `wrap`, in the column menu (Rename edits the header in place, `features.columnRename`); `chrome.rowNumbers`. New icon roles `GridIcon.Rename`, `Wrap`, `IconOnly`.
- Filter rules that point elsewhere: `FilterRule.ref` (`FilterRefKind.Property`, `Now`, `Context`) with `GridConfig.filterContext`, a "Compare with" choice in the filter menu (`features.filtering.refs`), and `DateQuickOption.LastNDays` / `NextNDays` ranges.
- Property editing from the grid: `lifecycle.onPropertyCreate(request: PropertyCreateRequest)` (returning the new key), `onPropertyChangeKind` and `onPropertyDelete`, menus `GridMenu.PropertyCreate` and `GridMenu.PropertyKind`, and `features.propertyEditing: { kinds }`.
- Changing `properties` now updates the stored views: new properties are added and removed ones dropped. Before, a property added at runtime never reached an existing view.
- Timeline layout: `ViewKind.Timeline` with `TimelineState { startKey, endKey, laneKey, scale: TimelineScale, showToday, showWeekends, colorKey, dependencyKey }`, `views.timeline { scales, render }`, metrics `timelineRowHeight`, `timelineLabelWidth` and `timelineDayWidth`, and axis maths in `engine/timeline` (`timelineAxis`, `unitStart`, `draggedSpan`, …).
- Calendar layout: `ViewKind.Calendar` with `CalendarState { dateKey, endKey, range: CalendarRange, weekStart }`, `views.calendar { agendaDays, ranges, render }`, `GridMenu.CalendarDay`, metrics `calendarBarHeight` and `calendarMaxBars`, and calendar maths in `engine/calendar` (`calendarWindow`, `packBars`, `spanOf`, `shiftDateValue`, …).
- Board swimlanes: `GroupByState.laneKey` and `collapsedLanes`, `features.grouping.lanes`, `ctx.setLane` / `toggleLane`, `InsertPosition.laneId`, `DropTarget.laneId`, `canLane`, `laneGroups`. `GroupByState.hideEmpty` hides empty groups (and lanes) per view, from the group menu.
- Fixed: a record drop could land on a card scrolled out of its column's view, or off by the distance a container had auto-scrolled; drop targets are now hit-tested at the real pointer.
- Fixed: `normalizeView` dropped `ViewState.filterRow`, so a stored view lost its filter row on reload.
- Fixed: moving a board card between columns of a multi-select or reference property replaced all its values with the target's; it now swaps only the source column's value.

## 0.1.0

First public release.

- `defineGrid` config and `<FancyGrid>`: properties, views, data source, features, chrome, menus, keyboard, lifecycle, locale.
- Layouts: grid, list, board, gallery, chart (columns, bars, line, area, pie, donut) and graph, plus a custom renderer.
- Thirteen property kinds with inline editors and picker menus.
- Search, nested filters, multi-sort, grouping, footer aggregates.
- Cell navigation, range selection, clipboard, row selection.
- Drag and drop for rows, cards, columns and view tabs.
- Memory and remote data sources; optimistic edits with rollback.
- Light and dark themes through `--fg-*` tokens.
