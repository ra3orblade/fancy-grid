import { afterEach, describe, expect, it } from 'vitest';
import { presets } from './presets';
import { GridView } from './runtime/grid-view';
import { cleanup, click, makeStore, render, withStore } from './test/dom';
import { GridHeight, GridMenu, PropertyKind } from './types/enums';

afterEach(cleanup);

describe('presets.staticTable', () => {
	it('turns the interactive parts off and merges overrides over the preset', () => {
		const preset = presets.staticTable({
			features: { sorting: true },
			chrome: { metrics: { rowHeights: { short: 28 } as never, columnWidth: { min: 40 } } },
			menus: { [GridMenu.RowContext]: undefined },
		});
		expect(preset.features).toMatchObject({
			editing: false,
			cellNavigation: false,
			rowSelection: false,
			sorting: true,
		});
		expect(preset.chrome).toMatchObject({ toolbar: false, filterBar: false, height: GridHeight.Auto });
		// Metrics merge key by key: the column flex stays, the override's keys join it.
		expect(preset.chrome!.metrics).toEqual({ rowHeights: { short: 28 }, columnWidth: { flex: 1, min: 40 } });
		expect(preset.menus).toMatchObject({ [GridMenu.PropertyEdit]: false, [GridMenu.RowContext]: undefined });
	});

	it('renders a plain table: no gutter or tail, filling the width, with selectable text', () => {
		const { store, openMenu } = makeStore(presets.staticTable());
		const el = render(withStore(store, <GridView />));
		const grid = el.querySelector<HTMLElement>('.fg-grid')!;
		expect(grid.hasAttribute('data-text-select')).toBe(true);
		expect(el.querySelector('.fg-gutter')).toBeNull();
		expect(el.querySelector('.fg-head-add')).toBeNull();
		expect(el.querySelector('.fg-foot')).toBeNull();
		// Every column flexes: together they fill the 1200px viewport.
		expect(store.layout.totalWidth).toBe(1200);
		expect(store.layout.columns.find((c) => c.property.kind === PropertyKind.Checkbox)!.flex).toBe(true);
		// A click picks no cell and opens no menu.
		click(el.querySelector('.fg-body .fg-row [data-key="name"]'));
		expect(store.getState().activeCell).toBeNull();
		click(el.querySelector('.fg-head-cell[data-key="name"]'));
		expect(openMenu).not.toHaveBeenCalled();
	});

	it('leaves text unselectable while cells navigate', () => {
		const { store } = makeStore();
		const el = render(withStore(store, <GridView />));
		expect(el.querySelector('.fg-grid')!.hasAttribute('data-text-select')).toBe(false);
	});
});
