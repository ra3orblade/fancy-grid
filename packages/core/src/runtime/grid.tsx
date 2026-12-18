/**
 * <FancyGrid> — the public component. Must render inside fancy-menus'
 * <MenuProvider>, which hosts every menu the grid opens.
 */

import { useMenu } from '@react-fancy-menus/core/runtime';
import clsx from 'clsx';
import { type CSSProperties, Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { MENU_GROUP, gridMenus } from '../menus';
import { GridHeight, GridMenu, ViewKind } from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import { BoardView } from './board-view';
import { ChartView } from './chart-view';
import { GalleryView } from './gallery-view';
import { GridView } from './grid-view';
import { StoreContext, useGridSelector, useStoreState } from './hooks';
import { ListView } from './list-view';
import { metricsTokens } from './metrics';
import { GridStore, type StoreDeps, registerStore } from './store';
import { FilterBar, Toolbar } from './toolbar';

export interface FancyGridProps<TRecord = any> {
	config: GridConfig<TRecord>;
	className?: string;
	style?: CSSProperties;
}

const MENU_IDS = Object.values(GridMenu);

// The graph pulls in d3's zoom and drag and starts a pixi worker: loaded only when a graph view opens.
const GraphView = lazy(() => import('./graph-view').then((m) => ({ default: m.GraphView })));

/** The active view's layout. Keyed by view, so each starts scrolled to the top. */
function ViewBody<TRecord>({ store }: { store: GridStore<TRecord> }) {
	useStoreState(store);
	const view = store.view;
	const key = `${view.id}:${view.kind}`;
	switch (view.kind) {
		case ViewKind.List:
			return <ListView key={key} />;
		case ViewKind.Board:
			return <BoardView key={key} />;
		case ViewKind.Gallery:
			return <GalleryView key={key} />;
		case ViewKind.Chart:
			return <ChartView key={key} />;
		case ViewKind.Graph:
			return (
				<Suspense key={key} fallback={<div className="fg-grid fg-graph" aria-busy="true" />}>
					<GraphView />
				</Suspense>
			);
		case ViewKind.Custom: {
			const custom = store.config.views?.custom;
			// A stored custom view outlives its renderer; fall back to the table.
			if (!custom) return <GridView key={key} />;
			return (
				<div key={key} className="fg-grid fg-custom-view">
					{custom.render(view, store.ctx)}
				</div>
			);
		}
		default:
			return <GridView key={key} />;
	}
}

export function FancyGrid<TRecord = any>({ config, className, style }: FancyGridProps<TRecord>) {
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
		}),
		[menu]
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
			<GridRoot store={store} className={className} style={style} />
		</StoreContext.Provider>
	);
}

/** The root element; re-renders only when the tokens it writes change. */
function GridRoot<TRecord>({
	store,
	className,
	style,
}: { store: GridStore<TRecord>; className?: string; style?: CSSProperties }) {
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
			<ViewBody store={store} />
		</div>
	);
}
