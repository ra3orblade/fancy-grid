/**
 * Pixel sizes of the layouts: one place for the defaults, merged with
 * `chrome.metrics` and written to `--fg-*` tokens for the stylesheet.
 */

import type { CSSProperties } from 'react';
import { DEFAULT_COLUMN_WIDTHS } from '../engine/columns';
import type { GridMetrics, MetricsInit } from '../types/chrome';
import { CardSize, RowHeight, TimelineScale } from '../types/enums';

export const DEFAULT_METRICS: GridMetrics = {
	rowHeights: { [RowHeight.Short]: 36, [RowHeight.Medium]: 56, [RowHeight.Tall]: 88 },
	listRowHeight: 40,
	headerHeight: 36,
	filterRowHeight: 36,
	groupHeight: 40,
	footerHeight: 36,
	addRowHeight: 36,
	gutterWidth: 44,
	tailWidth: 48,
	columnWidth: DEFAULT_COLUMN_WIDTHS,
	boardColumnWidth: { [CardSize.Small]: 232, [CardSize.Medium]: 272, [CardSize.Large]: 328 },
	galleryCardWidth: { [CardSize.Small]: 180, [CardSize.Medium]: 240, [CardSize.Large]: 320 },
	fallbackHeight: 480,
	detailHeight: 120,
	indentWidth: 20,
	calendarBarHeight: 24,
	calendarMaxBars: 3,
	timelineRowHeight: 36,
	timelineLabelWidth: 240,
	timelineDayWidth: {
		[TimelineScale.Day]: 44,
		[TimelineScale.Week]: 18,
		[TimelineScale.Month]: 5,
		[TimelineScale.Quarter]: 2,
	},
};

export function resolveMetrics(init: MetricsInit = {}): GridMetrics {
	const d = DEFAULT_METRICS;
	return {
		...d,
		...init,
		rowHeights: { ...d.rowHeights, ...init.rowHeights },
		columnWidth: {
			...d.columnWidth,
			...init.columnWidth,
			kinds: { ...d.columnWidth.kinds, ...init.columnWidth?.kinds },
		},
		boardColumnWidth: { ...d.boardColumnWidth, ...init.boardColumnWidth },
		galleryCardWidth: { ...d.galleryCardWidth, ...init.galleryCardWidth },
		timelineDayWidth: { ...d.timelineDayWidth, ...init.timelineDayWidth },
	};
}

/** The heights the stylesheet sizes rows by. */
export function metricsTokens(m: GridMetrics, rowHeight: RowHeight): CSSProperties {
	return {
		'--fg-row-height': `${m.rowHeights[rowHeight]}px`,
		'--fg-list-row-height': `${m.listRowHeight}px`,
		'--fg-head-height': `${m.headerHeight}px`,
		'--fg-filter-row-height': `${m.filterRowHeight}px`,
		'--fg-group-height': `${m.groupHeight}px`,
		'--fg-foot-height': `${m.footerHeight}px`,
		'--fg-add-height': `${m.addRowHeight}px`,
		'--fg-fallback-height': `${m.fallbackHeight}px`,
		'--fg-indent': `${m.indentWidth}px`,
	} as CSSProperties;
}
