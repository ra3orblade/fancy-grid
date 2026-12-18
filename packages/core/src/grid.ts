/**
 * @react-fancy-grid/core/grid — a lighter `FancyGrid`: the grid and list
 * layouts and no drag layer (row, column and view reordering are off), so
 * the board, gallery, chart, graph, d3 and dnd-kit stay out of the bundle.
 *
 * Add parts back with `createFancyGrid`:
 *
 *   import { createFancyGrid, GridView } from '@react-fancy-grid/core/grid';
 *   import { dndKitDrag } from '@react-fancy-grid/core/drag';
 *   import { BoardView } from '@react-fancy-grid/core/layouts';
 *   const FancyGrid = createFancyGrid({
 *     layouts: { [ViewKind.Grid]: GridView, [ViewKind.Board]: BoardView },
 *     drag: dndKitDrag,
 *   });
 */

import { createFancyGrid } from './runtime/grid';
import { GridView } from './runtime/grid-view';
import { ListView } from './runtime/list-view';
import { ViewKind } from './types/enums';

export * from './types';
export { createFancyGrid } from './runtime/grid';
export type { FancyGridProps, GridModules, LayoutComponent } from './runtime/grid';
export { NO_DRAG } from './runtime/drag';
export type { DragModule } from './runtime/drag';
export { GridView } from './runtime/grid-view';
export { ListView } from './runtime/list-view';
export { GridStore, storeOf } from './runtime/store';
export type { Bucket, EditingState, GridState } from './runtime/store';
export { useGrid, useGridSelector, useGridStore } from './runtime/hooks';
export { DEFAULT_INTERACTIVE_SELECTOR, INTERACTIVE_ATTRIBUTE, resolveFeatures } from './runtime/features';
export type { GridCapabilities, ResolvedFeatures } from './runtime/features';
export { DEFAULT_METRICS, resolveMetrics } from './runtime/metrics';
export { createAdapter, createMemoryAdapter } from './runtime/source';
export type { SourceAdapter } from './runtime/source';
export { renderCellDisplay, Tag } from './runtime/cells/display';
export { editorKindOf } from './runtime/cells/util';
export { PropertyIcon, propertyIcon } from './runtime/icons';
export { presets, type Preset } from './presets';
export { gridMenus, defaultMenus, actionMenu, customMenu, useMenuGrid, MENU_GROUP } from './menus';
export type { ActionItem, GridMenuData } from './menus';

export const GRID_LAYOUTS = { [ViewKind.Grid]: GridView, [ViewKind.List]: ListView };

export const FancyGrid = createFancyGrid({ layouts: GRID_LAYOUTS });
