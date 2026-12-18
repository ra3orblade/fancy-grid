import { MenuProvider } from '@react-fancy-menus/core';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { dndKitDrag } from './drag';
import { FancyGrid as GridOnly, createFancyGrid } from './grid';
import { ALL_LAYOUTS } from './layouts';
import { resolveFeatures } from './runtime/features';
import { useGridStore } from './runtime/hooks';
import type { GridStore } from './runtime/store';
import { cleanup, makeStore, render } from './test/dom';
import { ViewKind } from './types/enums';
import type { GridConfig } from './types/grid-config';

afterEach(cleanup);

const mount = (Grid: typeof GridOnly, config: GridConfig) =>
	render(
		<MenuProvider>
			<Grid config={config} />
		</MenuProvider>
	);

describe('capabilities', () => {
	it('turn off the features that need a missing part', () => {
		const none = resolveFeatures({}, { drag: false, kinds: [ViewKind.Grid, ViewKind.List] });
		expect([none.rowReorder, none.columnReorder, none.views.reorder]).toEqual([false, false, false]);
		expect(none.views.kinds).toEqual([ViewKind.Grid, ViewKind.List, ViewKind.Custom]);
		const all = resolveFeatures({});
		expect([all.rowReorder, all.columnReorder, all.views.reorder]).toEqual([true, true, true]);
		// What the host asks for still narrows what the grid can do.
		expect(resolveFeatures({ views: { kinds: [ViewKind.Board] } }, { kinds: [ViewKind.Grid] }).views.kinds).toEqual(
			[]
		);
	});
});

describe('the grid-only FancyGrid', () => {
	it('draws a grid with no drag handles, sortable headers or other layouts', () => {
		const { config } = makeStore({ id: 'grid-only' });
		const el = mount(GridOnly, config);
		expect(el.querySelector('.fg-grid')).not.toBeNull();
		expect(el.querySelector('.fg-tab[aria-roledescription]')).toBeNull();
		expect(el.querySelector('.fg-handle')).toBeNull();
		expect(el.querySelector('.fg-head-cell[aria-roledescription]')).toBeNull();
	});

	it('falls back to the grid for a stored view of a layout it does not carry', () => {
		const { config } = makeStore({
			id: 'fallback',
			views: { initial: [{ id: 'b', name: 'Board', kind: ViewKind.Board }] },
		});
		const el = mount(GridOnly, config);
		expect(el.querySelector('.fg-board')).toBeNull();
		expect(el.querySelector('.fg-grid .fg-head')).not.toBeNull();
	});

	it('takes parts back through createFancyGrid', () => {
		let store: GridStore | null = null;
		const GridLayout = ALL_LAYOUTS[ViewKind.Grid];
		const Capture = () => {
			store = useGridStore();
			return <GridLayout />;
		};
		const Composed = createFancyGrid({
			layouts: { [ViewKind.Grid]: Capture, [ViewKind.Board]: ALL_LAYOUTS[ViewKind.Board]! },
			drag: dndKitDrag,
		});
		const { config } = makeStore({ id: 'composed' });
		const el = mount(Composed, config);
		if (!store) throw new Error('not mounted');
		const grid = store as GridStore;
		expect(grid.features.views.kinds).toEqual([ViewKind.Grid, ViewKind.Board, ViewKind.Custom]);
		expect(el.querySelector('.fg-handle')).not.toBeNull();
		expect(el.querySelector('.fg-head-cell[aria-roledescription]')).not.toBeNull();
		act(() => grid.setViewKind(ViewKind.Board));
		expect(el.querySelector('.fg-board')).not.toBeNull();
	});
});
