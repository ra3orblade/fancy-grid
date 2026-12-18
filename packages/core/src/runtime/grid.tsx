/**
 * <FancyGrid> — the public component. Must render inside fancy-menus'
 * <MenuProvider>, which hosts every menu the grid opens.
 */

import { useMenu } from '@react-fancy-menus/core/runtime';
import clsx from 'clsx';
import {
	type CSSProperties,
	type ComponentType,
	Suspense,
	createElement,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
} from 'react';
import { MENU_GROUP, gridMenus } from '../menus';
import { GridHeight, GridMenu, ViewKind } from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import { DragContext, type DragModule, NO_DRAG } from './drag';
import type { GridCapabilities } from './features';
import { StoreContext, useGridSelector, useStoreState } from './hooks';
import { metricsTokens } from './metrics';
import { GridStore, type StoreDeps, registerStore } from './store';
import { FilterBar, Toolbar } from './toolbar';

export interface FancyGridProps<TRecord = any> {
	config: GridConfig<TRecord>;
	className?: string;
	style?: CSSProperties;
}

/** Draws the active view of one kind; reads the grid through `useGridStore`. */
export type LayoutComponent = ComponentType;

/** What a `FancyGrid` is built from. Leave a part out and it stays out of the bundle. */
export interface GridModules {
	/**
	 * A component per view kind. The grid layout is required; kinds left out
	 * are not offered, and a stored view of one falls back to the grid.
	 * `ViewKind.Custom` always renders `views.custom`.
	 */
	layouts: { [ViewKind.Grid]: LayoutComponent } & Partial<
		Record<Exclude<ViewKind, ViewKind.Custom>, LayoutComponent>
	>;
	/** The drag layer (`dndKitDrag`). Without one, row, column and view reordering are off. */
	drag?: DragModule;
}

const MENU_IDS = Object.values(GridMenu);

/** The active view's layout. Keyed by view, so each starts scrolled to the top. */
function ViewBody<TRecord>({ store, layouts }: { store: GridStore<TRecord>; layouts: GridModules['layouts'] }) {
	useStoreState(store);
	const view = store.view;
	const key = `${view.id}:${view.kind}`;
	const fallback = layouts[ViewKind.Grid];
	switch (view.kind) {
		case ViewKind.Custom: {
			const custom = store.customViewOf(view);
			// A stored custom view outlives its renderer; fall back to the table.
			if (!custom) return createElement(fallback, { key });
			return (
				<div key={`${key}:${custom.id}`} className="fg-grid fg-custom-view" data-custom={custom.id}>
					{custom.config.render(view, store.ctx)}
				</div>
			);
		}
		default: {
			// A layout may load lazily (the graph does).
			const Layout = layouts[view.kind] ?? fallback;
			return (
				<Suspense key={key} fallback={<div className="fg-grid" aria-busy="true" />}>
					<Layout />
				</Suspense>
			);
		}
	}
}

/**
 * Build a `FancyGrid` from the layouts and drag layer it should carry. The
 * package's own `FancyGrid` has them all; `@react-fancy-grid/core/grid` has
 * the grid and list layouts and no drag layer.
 */
export function createFancyGrid(modules: GridModules) {
	const capabilities: GridCapabilities = {
		kinds: Object.keys(modules.layouts) as ViewKind[],
		drag: !!modules.drag,
	};
	const drag = modules.drag ?? NO_DRAG;
	return function FancyGrid<TRecord = any>(props: FancyGridProps<TRecord>) {
		return (
			<DragContext.Provider value={drag}>
				<GridMount {...props} layouts={modules.layouts} capabilities={capabilities} />
			</DragContext.Provider>
		);
	};
}

function GridMount<TRecord>({
	config,
	className,
	style,
	layouts,
	capabilities,
}: FancyGridProps<TRecord> & { layouts: GridModules['layouts']; capabilities: GridCapabilities }) {
	const menu = useMenu();

	const deps = useMemo<StoreDeps>(
		() => ({
			openMenu: (id, anchor, data) => {
				// Reopening for another cell replaces the previous instance.
				if (menu.isOpen(id)) menu.close(id);
				if (anchor instanceof Element) menu.open(id, { element: anchor, data });
				else if (anchor) menu.open(id, { rect: anchor, data });
				else menu.open(id, { data });
			},
			closeMenus: () => menu.closeAll(MENU_GROUP),
			capabilities,
		}),
		[menu, capabilities]
	);

	const storeRef = useRef<GridStore<TRecord> | null>(null);
	if (!storeRef.current || storeRef.current.config.id !== config.id) {
		storeRef.current = new GridStore<TRecord>(config, deps);
		registerStore(storeRef.current);
	}
	const store = storeRef.current;

	useLayoutEffect(() => {
		store.setDeps(deps);
		store.setConfig(config);
	}, [store, deps, config]);

	useEffect(() => store.mount(), [store]);

	useEffect(() => {
		for (const item of gridMenus(config.menus)) menu.register(item);
	}, [menu, config.menus]);

	// List-bodied menus read from the grid when they render; poke the open ones on every change.
	useEffect(() => {
		let rev = 0;
		return store.subscribe(() => {
			rev += 1;
			for (const id of MENU_IDS) if (menu.isOpen(id)) menu.updateData(id, { rev });
		});
	}, [store, menu]);

	return (
		<StoreContext.Provider value={store}>
			<GridRoot store={store} className={className} style={style} layouts={layouts} />
		</StoreContext.Provider>
	);
}

/** The root element; re-renders only when the tokens it writes change. */
function GridRoot<TRecord>({
	store,
	className,
	style,
	layouts,
}: {
	store: GridStore<TRecord>;
	className?: string;
	style?: CSSProperties;
	layouts: GridModules['layouts'];
}) {
	const rowHeight = useGridSelector((_, s) => s.rowHeight);
	const { config, metrics } = store;
	const { height, maxHeight } = config.chrome ?? {};
	const auto = height === GridHeight.Auto;
	const tokens = useMemo(() => metricsTokens(metrics, rowHeight), [metrics, rowHeight]);
	const cssLength = (v: number | string) => (typeof v === 'number' ? `${v}px` : v);
	return (
		<div
			className={clsx('fg-root', config.chrome?.className, className)}
			style={{
				...tokens,
				...(maxHeight !== undefined ? ({ '--fg-max-height': cssLength(maxHeight) } as CSSProperties) : null),
				...(config.theme as CSSProperties | undefined),
				...(height !== undefined && height !== GridHeight.Fill && !auto ? { height } : null),
				...style,
			}}
			data-height={auto ? GridHeight.Auto : undefined}
			data-fg-grid-id={config.id}
		>
			<Toolbar />
			<FilterBar />
			<ViewBody store={store} layouts={layouts} />
		</div>
	);
}
