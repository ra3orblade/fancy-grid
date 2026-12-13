# Contributing to fancy-grid

Thanks for considering a contribution. This covers the dev loop, the rules the code relies on and what a pull request should include.

## Setup

Requirements: Bun 1.1 or newer.

```sh
bun install
bun run dev        # playground on http://localhost:5181
```

## Checks

```sh
bun run typecheck
bun run lint       # biome; `bun run format` fixes formatting
bun run test       # vitest: engine, store, menus and layouts
bun run build
```

With the dev server running, the browser smoke test drives the playground in headless Chrome:

```sh
bun run --filter playground smoke
```

CI runs all of the above on every pull request.

## Layout

```
packages/core/src/types/     schema: enums, interfaces, defineGrid (no runtime imports)
packages/core/src/engine/    pure TypeScript: filter, sort, group, aggregate, chart, graph, …
packages/core/src/runtime/   React layer and runtime.css, one file per layout
packages/core/src/menus/     menu configs built with fancy-menus
examples/playground/         the demo and its smoke script
docs/                        guides and screenshots
```

## Rules

The runtime depends on these; `CLAUDE.md` has the full list.

1. Every discriminator and text constant is an enum in `types/enums.ts`. No string-literal unions.
2. Config (may hold functions) and view state (plain JSON) stay separate.
3. Every union has a `Custom` member with a `render` function.
4. Every feature in `FeaturesConfig` can be turned off, and its UI disappears with it.
5. Rows and columns are always virtualised.
6. No utility classes in the runtime: `.fg-*` classes and `--fg-*` tokens only, no one-off colours.
7. Store updates assign new objects and arrays.
8. Tabs for indentation.

## Adding a kind (property, layout, chart, toolbar item)

1. Enum member in `types/enums.ts`.
2. Spec interface, added to its union.
3. Engine behaviour with tests, where there is any.
4. Renderer and a case in the dispatching `switch`.
5. Styles through tokens.
6. A playground example and a smoke check.

## Pull requests

- Keep one change per pull request, with tests for engine or behaviour changes.
- Update `docs/` and `packages/core/CHANGELOG.md` when the public config changes.
- After a visible change, refresh the screenshots: `bun run --filter playground screenshots`.

## Releases

Maintainers: bump `packages/core/package.json`, add a changelog entry, merge, then publish a GitHub release tagged `vX.Y.Z`. The release workflow builds and publishes to npm; the Pages workflow redeploys the demo on every push to `main`.
