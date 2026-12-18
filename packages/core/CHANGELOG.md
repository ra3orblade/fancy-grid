# Changelog

All notable changes to `@react-fancy-grid/core` are documented here. This
project adheres to [Semantic Versioning](https://semver.org/).

## Unreleased

- `SourceKind.Store`: records owned by the host's state library (MobX, TanStack Query, Zustand, Redux…) through `getSnapshot` + `subscribe`. Loading state, paging, updates, creation, removal and reordering are handed to the store; pending writes are drawn over the snapshot until their promise settles.
- A grid whose source kind changes while mounted now listens to the new source.
- A source config that adds or drops a method (`update`, `remove`, `reorder`…) while mounted is followed at once; before, the methods were fixed by the first config.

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
