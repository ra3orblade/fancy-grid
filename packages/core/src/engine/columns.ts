/**
 * Column geometry: widths, offsets, frozen split.
 */

import type { ColumnWidthMetrics } from '../types/chrome';
import { PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { ViewProperty } from '../types/view';

export const DEFAULT_COLUMN_WIDTHS: ColumnWidthMetrics = {
	min: 56,
	max: 1000,
	default: 180,
	primary: 280,
	kinds: {
		[PropertyKind.Checkbox]: 96,
		[PropertyKind.Number]: 120,
		[PropertyKind.Date]: 150,
		[PropertyKind.LongText]: 260,
	},
};

export function defaultWidth(property: PropertySpec, widths: ColumnWidthMetrics = DEFAULT_COLUMN_WIDTHS): number {
	if (property.width?.default) return property.width.default;
	if (property.primary) return widths.primary;
	return widths.kinds[property.kind] ?? widths.default;
}

export function clampWidth(
	width: number,
	property?: PropertySpec,
	widths: ColumnWidthMetrics = DEFAULT_COLUMN_WIDTHS
): number {
	const min = property?.width?.min ?? widths.min;
	const max = property?.width?.max ?? widths.max;
	return Math.round(Math.max(min, Math.min(max, width)));
}

export interface ColumnLayout<TRecord = any> {
	key: string;
	property: PropertySpec<TRecord>;
	view: ViewProperty;
	index: number;
	width: number;
	/** Left edge relative to the first data column. */
	left: number;
	frozen: boolean;
}

export interface ColumnsLayout<TRecord = any> {
	columns: ColumnLayout<TRecord>[];
	frozenCount: number;
	frozenWidth: number;
	totalWidth: number;
}

export function layoutColumns<TRecord>(
	viewProperties: ViewProperty[],
	properties: Map<string, PropertySpec<TRecord>>,
	frozenCount: number,
	widths: ColumnWidthMetrics = DEFAULT_COLUMN_WIDTHS
): ColumnsLayout<TRecord> {
	const columns: ColumnLayout<TRecord>[] = [];
	let left = 0;
	for (const view of viewProperties) {
		const property = properties.get(view.key);
		if (!property || property.hidden || !view.visible) continue;
		const width = clampWidth(view.width, property, widths);
		const index = columns.length;
		columns.push({ key: view.key, property, view, index, width, left, frozen: index < frozenCount });
		left += width;
	}
	const frozen = Math.min(frozenCount, columns.length);
	const last = columns[frozen - 1];
	return { columns, frozenCount: frozen, frozenWidth: last ? last.left + last.width : 0, totalWidth: left };
}

/** Move an item inside an array; returns a new array. */
export function arrayMove<T>(list: T[], from: number, to: number): T[] {
	if (from === to || from < 0 || from >= list.length) return list;
	const next = [...list];
	const [item] = next.splice(from, 1);
	next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
	return next;
}
