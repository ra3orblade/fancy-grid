/**
 * Shared pieces for the grid's menus.
 *
 * Every menu receives `{ grid, rev, … }` as its fancy-menus `data`. `grid` is
 * the live GridCtx; `rev` is bumped by <FancyGrid> on every grid change so
 * list bodies re-read their items.
 */

import {
	BodyKind,
	Horizontal,
	type IconParam,
	type MenuConfig,
	type MenuCtx,
	type PositionConfig,
	RowKind,
	SourceKind,
	Vertical,
	defineMenu,
} from '@react-fancy-menus/core';
import type { CSSProperties, ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { type GridStore, storeOf } from '../runtime/store';
import type { GridCtx } from '../types/context';
import type { GridMenu } from '../types/enums';

/** fancy-menus group shared by every grid menu, so they can be closed together. */
export const MENU_GROUP = 'fancy-grid';

export interface GridMenuData<TRecord = any> {
	grid: GridCtx<TRecord>;
	rev?: number;
}

export interface ActionItem {
	id: string;
	name?: string;
	icon?: IconParam;
	caption?: string;
	checked?: boolean;
	danger?: boolean;
	disabled?: boolean;
	divider?: boolean;
	section?: boolean;
	/** Keep the menu open after running. */
	keepOpen?: boolean;
	run?: (grid: GridCtx, menu: MenuCtx, element: Element | null) => void;
}

export const divider = (id: string): ActionItem => ({ id, divider: true });
export const section = (id: string, name: string): ActionItem => ({ id, name, section: true });

/** A plain list of actions computed from the grid on every render. */
export function actionMenu<TData extends GridMenuData>(
	id: GridMenu,
	getItems: (data: TData) => ActionItem[],
	options: { width?: number; position?: PositionConfig; title?: (data: TData) => string } = {}
): MenuConfig<TData, any, ActionItem> {
	return defineMenu<TData, any, ActionItem>({
		id,
		group: MENU_GROUP,
		position: {
			vertical: Vertical.Bottom,
			horizontal: Horizontal.Left,
			width: options.width ?? 240,
			offsetY: 4,
			...options.position,
		},
		chrome: options.title ? { title: (ctx) => options.title!(ctx.data as TData) } : undefined,
		body: {
			kind: BodyKind.List,
			source: { kind: SourceKind.Prop, getItems },
			rows: [
				{ kind: RowKind.Divider, match: (it) => !!it.divider },
				{ kind: RowKind.Section, match: (it) => !!it.section, name: (it) => it.name },
				{
					kind: RowKind.Item,
					name: (it) => it.name,
					icon: (it) => it.icon,
					caption: (it) => (it.checked ? '✓' : it.caption),
					disabled: (it) => !!it.disabled,
					className: (it) => (it.danger ? 'fg-menu-danger' : undefined),
					onClick: (it, e, ctx) => {
						const grid = (ctx.data as TData).grid;
						const element = (e.currentTarget as Element | null) ?? null;
						if (!it.keepOpen) ctx.close();
						it.run?.(grid, ctx, element);
					},
				},
			],
		},
		lifecycle: { onClose: (ctx) => focusGridOf(ctx.data as TData) },
	});
}

export function focusGridOf(data: GridMenuData | undefined): void {
	if (!data?.grid) return;
	try {
		storeOf(data.grid).focusGrid();
	} catch {
		// The grid unmounted while the menu was open.
	}
}

/** Subscribe a custom menu body to the grid it was opened from. */
export function useMenuGrid<TRecord = any>(grid: GridCtx<TRecord>): GridStore<TRecord> {
	const store = storeOf(grid);
	useSyncExternalStore(store.subscribe, store.getState, store.getState);
	return store;
}

/**
 * Menus render in a portal, outside the grid's element. This carries the
 * grid's theme class and scoped tokens across so a themed grid has themed menus.
 */
function MenuScope({ grid, children }: { grid: GridCtx; children: ReactNode }) {
	const { chrome, theme } = grid.config;
	if (!chrome?.className && !theme) return <>{children}</>;
	return (
		<div
			className={chrome?.className ? `fg-menu-scope ${chrome.className}` : 'fg-menu-scope'}
			style={theme as CSSProperties}
		>
			{children}
		</div>
	);
}

/** Custom-body menu config with the shared defaults. */
export function customMenu<TData extends GridMenuData>(
	id: GridMenu,
	render: (data: TData, ctx: MenuCtx<TData>) => ReactNode,
	options: { width?: number; position?: PositionConfig; refocus?: boolean } = {}
): MenuConfig<TData, any, any> {
	return defineMenu<TData, any, any>({
		id,
		group: MENU_GROUP,
		position: {
			vertical: Vertical.Bottom,
			horizontal: Horizontal.Left,
			width: options.width ?? 280,
			offsetY: 4,
			...options.position,
		},
		body: {
			kind: BodyKind.Custom,
			render: (ctx) => (
				<MenuScope grid={(ctx.data as TData).grid}>
					{render(ctx.data as TData, ctx as MenuCtx<TData>)}
				</MenuScope>
			),
		},
		lifecycle: options.refocus === false ? undefined : { onClose: (ctx) => focusGridOf(ctx.data as TData) },
	});
}
