/**
 * Ready-made partial configs. Spread one into `defineGrid` and override what
 * differs:
 *
 *   defineGrid({ ...presets.staticTable(), properties, source });
 */

import { GridHeight, GridMenu } from './types/enums';
import type { GridConfig } from './types/grid-config';

/** What a preset sets: switches, chrome and menus; never data, properties or views. */
export type Preset<TRecord = any> = Pick<GridConfig<TRecord>, 'features' | 'chrome' | 'menus'>;

/**
 * A small read-only table that reads as plain HTML: no toolbar, filter bar,
 * gutter, selection, cell navigation, editing, reordering or column menus;
 * as tall as its rows, columns filling the width; cell text selectable.
 * Each part of `overrides` merges over the preset's (chrome metrics key by key).
 */
function staticTable<TRecord = any>(overrides: Preset<TRecord> = {}): Preset<TRecord> {
	const metrics = overrides.chrome?.metrics;
	return {
		features: {
			views: false,
			search: false,
			filtering: false,
			sorting: false,
			grouping: false,
			aggregates: false,
			editing: false,
			inlineCreate: false,
			rowSelection: false,
			rowReorder: false,
			cellNavigation: false,
			rangeSelection: false,
			clipboard: false,
			columnResize: false,
			columnReorder: false,
			columnVisibility: false,
			frozen: false,
			rowHeight: false,
			...overrides.features,
		},
		chrome: {
			toolbar: false,
			filterBar: false,
			selectionBar: false,
			height: GridHeight.Auto,
			...overrides.chrome,
			metrics: { ...metrics, columnWidth: { flex: 1, ...metrics?.columnWidth } },
		},
		menus: {
			[GridMenu.PropertyEdit]: false,
			[GridMenu.PropertyList]: false,
			[GridMenu.RowContext]: false,
			...overrides.menus,
		},
	};
}

export const presets = { staticTable };
