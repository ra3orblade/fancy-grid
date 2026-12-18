/**
 * The data-view menus, as fancy-menus configs. <FancyGrid> registers them by
 * itself; call `gridMenus()` only to pre-register them in a `<MenuProvider>`.
 */

import type { MenuConfig } from '@react-fancy-menus/core';
import { GridMenu } from '../types/enums';
import type { MenuOverride } from '../types/grid-config';
import {
	aggregateMenu,
	calendarDayMenu,
	groupMenu,
	propertyEditMenu,
	propertyKindMenu,
	propertyListMenu,
	rowContextMenu,
} from './actions';
import { cellDateMenu } from './date';
import {
	cellFileMenu,
	cellReferenceMenu,
	cellSelectMenu,
	filterMenu,
	filterValueMenu,
	propertyCreateMenu,
	sortMenu,
	viewSettingsMenu,
} from './editors';

export const defaultMenus: Record<GridMenu, MenuConfig<any, any, any>> = {
	[GridMenu.CellSelect]: cellSelectMenu,
	[GridMenu.CellReference]: cellReferenceMenu,
	[GridMenu.CellFile]: cellFileMenu,
	[GridMenu.CellDate]: cellDateMenu,
	[GridMenu.PropertyEdit]: propertyEditMenu,
	[GridMenu.PropertyList]: propertyListMenu,
	[GridMenu.PropertyCreate]: propertyCreateMenu,
	[GridMenu.PropertyKind]: propertyKindMenu,
	[GridMenu.Filter]: filterMenu,
	[GridMenu.FilterValue]: filterValueMenu,
	[GridMenu.Sort]: sortMenu,
	[GridMenu.Group]: groupMenu,
	[GridMenu.Aggregate]: aggregateMenu,
	[GridMenu.ViewSettings]: viewSettingsMenu,
	[GridMenu.RowContext]: rowContextMenu,
	[GridMenu.CalendarDay]: calendarDayMenu,
};

/** Default menus with overrides applied. Disabled (`false`) menus are left out. */
export function gridMenus(overrides: Partial<Record<GridMenu, MenuOverride>> = {}): MenuConfig<any, any, any>[] {
	const out: MenuConfig<any, any, any>[] = [];
	for (const id of Object.values(GridMenu)) {
		const dflt = defaultMenus[id];
		const override = overrides[id];
		if (override === false) continue;
		const config = typeof override === 'function' ? override(dflt) : (override ?? dflt);
		// The grid opens menus by GridMenu id, whatever id a replacement declares.
		out.push(config.id === id ? config : { ...config, id });
	}
	return out;
}

export { MENU_GROUP, actionMenu, customMenu, useMenuGrid, divider, section } from './shared';
export type { ActionItem, GridMenuData } from './shared';
