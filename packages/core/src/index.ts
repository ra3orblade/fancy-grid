/**
 * @react-fancy-grid/core
 *
 * A declarative data view: one typed config object per grid, views as plain
 * serialisable state, a `Custom` escape hatch at every layer, CSS-variable
 * theming. Menus are fancy-menus configs.
 *
 *   import '@react-fancy-grid/core/runtime.css';
 */
export * from './types';
export * from './runtime';
export { presets, type Preset } from './presets';
export { gridMenus, defaultMenus, actionMenu, customMenu, useMenuGrid, MENU_GROUP } from './menus';
export type { ActionItem, GridMenuData } from './menus';
