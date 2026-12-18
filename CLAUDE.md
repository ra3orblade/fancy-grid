# fancy-grid

Declarative React data view (Airtable/Notion-style grid). Sibling of `../fancy-menus`; follows its conventions and uses it (`@react-fancy-menus/core`, peer dependency) for every menu.

## Layout

- `packages/core/src/types/` — pure schema: enums, interfaces, `defineGrid`. No runtime imports.
- `packages/core/src/engine/` — pure TypeScript, no React: filter, sort, group, aggregate, lines, selection, navigation, clipboard, columns, cards, view normalisation. Every module has a sibling `*.test.ts`.
- `packages/core/src/runtime/` — React layer and `runtime.css`. One file per layout (`grid-view`, `list-view`, `board-view`, `gallery-view`, `chart-view`, `graph-view`); `graph.worker.ts` draws the graph (pixi + d3-force on an OffscreenCanvas) and talks to `graph-view` through `graph-protocol.ts`; `drag.ts` is the drag interface the layouts use and `dnd.tsx` its dnd-kit implementation (`dndKitDrag`); `cards.tsx` holds what the card layouts share. `grid.tsx` holds `createFancyGrid({ layouts, drag })` and dispatches on `ViewKind`; `full.tsx` is the package's `FancyGrid` with every layout. Entries: `src/index.ts` (everything), `src/grid.ts` (grid + list, no drag), `src/drag.ts`, `src/layouts.ts`; no layout or dnd-kit import outside `full.tsx`, `dnd.tsx` and the entries, or the grid-only entry grows (`bun run size`).
- `packages/core/src/test/dom.tsx` — helpers for component tests (`*.test.tsx`): render, a mounted store over the fixtures, click/change/press.
- `packages/core/src/menus/` — `defineMenu` configs for the data-view menus.
- `examples/playground/` — Vite demo, port 5181, aliases core to `src`.

## Commands

`bun run dev` · `bun run typecheck` · `bun run test` · `bun run lint` · `bun run build`

## Hard rules

1. Every discriminator and text constant is an enum in `types/enums.ts`. No string-literal unions.
2. Config (`GridConfig`, may hold functions) and state (`ViewState`, plain JSON) stay separate. Nothing user-editable at runtime lives in config; nothing non-serialisable lives in `ViewState`.
3. Every union has a `Custom` member with a `render` function. Dispatch is a `switch` on `kind`.
4. Every feature in `FeaturesConfig` can be turned off, and the UI for it disappears when it is.
5. Rows and columns are always virtualised.
6. No Tailwind or utility classes in the runtime. Style through `.fg-*` classes and `--fg-*` tokens in `runtime.css`; no one-off colours.
7. Store mutations assign new objects/arrays; never mutate in place.
8. Generic type parameters default to `any`.
9. The runtime never reads or writes data except through the `DataSource` and `GridCtx`.
10. Tabs for indentation.

## Adding a new kind (property, toolbar item, line, …)

1. Enum member in `types/enums.ts`.
2. Spec interface discriminated by it, added to the union.
3. Engine behaviour (conditions, compare, aggregate, clipboard) where relevant, with tests.
4. Renderer file plus a case in the dispatcher switch.
5. Styles through tokens and `.fg-*` classes.
6. Playground example.

Anytype (`../anytype-ts`, `src/ts/component/block/dataview*`) is a behavioural reference only. Do not copy code from it.
