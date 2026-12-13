/**
 * Everything around the grid body: toolbar, filter bar, selection bar,
 * empty and loading states.
 */

import type { IconParam } from '@react-fancy-menus/core/types';
import type { ReactNode } from 'react';
import type { GridCtx } from './context';
import type { ToolbarItemKind } from './enums';

interface ToolbarItemBase {
	/** Stable key; defaults to the kind. */
	id?: string;
	className?: string;
}

export interface BuiltinToolbarItem extends ToolbarItemBase {
	kind:
		| ToolbarItemKind.ViewTabs
		| ToolbarItemKind.Search
		| ToolbarItemKind.Filter
		| ToolbarItemKind.Sort
		| ToolbarItemKind.Group
		| ToolbarItemKind.Properties
		| ToolbarItemKind.ViewSettings
		| ToolbarItemKind.New
		| ToolbarItemKind.Spacer;
	/** Override the label (New, Filter, Sort…). */
	label?: string;
	icon?: IconParam;
}

export interface CustomToolbarItem<TRecord = any> extends ToolbarItemBase {
	kind: ToolbarItemKind.Custom;
	render: (ctx: GridCtx<TRecord>) => ReactNode;
}

export type ToolbarItem<TRecord = any> = BuiltinToolbarItem | CustomToolbarItem<TRecord>;

export interface ToolbarConfig<TRecord = any> {
	left?: ToolbarItem<TRecord>[];
	right?: ToolbarItem<TRecord>[];
	className?: string;
}

export interface SelectionAction<TRecord = any> {
	id: string;
	label: string;
	icon?: IconParam;
	danger?: boolean;
	hidden?: (ids: string[], ctx: GridCtx<TRecord>) => boolean;
	onClick: (ids: string[], ctx: GridCtx<TRecord>) => void | Promise<void>;
}

export interface ChromeConfig<TRecord = any> {
	/** `false` hides the toolbar. Omit for the default layout. */
	toolbar?: false | ToolbarConfig<TRecord>;
	/** Chips row listing active filters and sorts. Default true. */
	filterBar?: boolean;
	/** Replaces the toolbar while rows are selected. `actions` defaults to Delete. */
	selectionBar?: false | { actions?: SelectionAction<TRecord>[] };
	emptyState?: ReactNode | ((ctx: GridCtx<TRecord>) => ReactNode);
	loading?: ReactNode | ((ctx: GridCtx<TRecord>) => ReactNode);
	className?: string;
	rowClassName?: (record: TRecord, ctx: GridCtx<TRecord>) => string | undefined;
	/** Fixed height of the grid body. Default: fill the parent. */
	height?: number | string;
}
