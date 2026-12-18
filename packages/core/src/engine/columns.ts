/**
 * Column geometry: widths, offsets, frozen split.
 */

import type { ColumnWidthMetrics } from '../types/chrome';
import { Align, Pin, PropertyKind } from '../types/enums';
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
	flex: 0,
};

/**
 * How much of the leftover width a column takes: its own `width.flex`, else
 * `widths.flex` for a column with no `width.default` of its own. 0: fixed.
 */
export function flexWeight(property: PropertySpec, widths: ColumnWidthMetrics = DEFAULT_COLUMN_WIDTHS): number {
	return property.width?.flex ?? (property.width?.default === undefined ? (widths.flex ?? 0) : 0);
}

/**
 * A column's alignment: the view's choice, then the property's, then right for numbers. Body
 * cells, the header and the filter-row input all read it, so a column lines up as one.
 */
export function columnAlign(view: Pick<ViewProperty, 'align'>, property: PropertySpec): Align {
	return view.align ?? property.align ?? (property.kind === PropertyKind.Number ? Align.Right : Align.Left);
}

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
	/** Left edge relative to the first data column (or, for a pinned column, to its own edge group). */
	left: number;
	frozen: boolean;
	/** Sharing the leftover width (`width.flex`, no fixed width in the view). */
	flex: boolean;
}

export interface ColumnsLayout<TRecord = any> {
	/** The user's columns, in view order. */
	columns: ColumnLayout<TRecord>[];
	frozenCount: number;
	frozenWidth: number;
	totalWidth: number;
	/** `Pin.Start` columns, after the gutter. */
	pinStart: ColumnLayout<TRecord>[];
	pinStartWidth: number;
	/** `Pin.End` columns, inside the trailing column. */
	pinEnd: ColumnLayout<TRecord>[];
	/** Width of the trailing column: the end pins, or the property-list button, whichever is wider. */
	tailWidth: number;
	/** Some column shares the leftover width, so the layout depends on `space`. */
	flexible: boolean;
}

export interface LayoutOptions {
	widths?: ColumnWidthMetrics;
	/** Width of the trailing column without end pins (0 when it is off). */
	tail?: number;
	/** Width for the pinned and data columns: the viewport minus the gutter. Unknown: flex columns take their default width. */
	space?: number;
}

/** Neither hidden nor pinned: listed in views and offered to filter, sort, group, search and pickers. */
export function isOffered(property: PropertySpec): boolean {
	return !property.hidden && !property.pin;
}

/**
 * Share `leftover` between flex columns by weight, holding each within its
 * min and max, the way CSS flexbox resolves flexible lengths: when the bounds
 * would add width overall, the columns under their min are fixed first (and
 * the over-max ones when they would take width away); the rest is shared
 * again. Whole pixels; the last column takes the rounding.
 */
function shareFlex(items: { weight: number; min: number; max: number }[], leftover: number): number[] {
	const out = items.map(() => 0);
	let open = items.map((_, i) => i);
	let left = leftover;
	while (open.length) {
		const total = open.reduce((sum, i) => sum + items[i]!.weight, 0);
		const share = (i: number) => (left * items[i]!.weight) / total;
		const clampOf = (i: number) => Math.max(items[i]!.min, Math.min(items[i]!.max, share(i)));
		const net = open.reduce((sum, i) => sum + clampOf(i) - share(i), 0);
		const bound = open.filter((i) =>
			net > 0 ? share(i) < items[i]!.min : net < 0 ? share(i) > items[i]!.max : clampOf(i) !== share(i)
		);
		if (!bound.length) {
			let used = 0;
			open.forEach((i, n) => {
				out[i] =
					n === open.length - 1
						? Math.max(items[i]!.min, left - used)
						: Math.floor((left * items[i]!.weight) / total);
				used += out[i]!;
			});
			break;
		}
		const fixed = bound.map((i) => [i, Math.round(clampOf(i))] as const);
		for (const [i, width] of fixed) {
			out[i] = width;
			left -= width;
		}
		open = open.filter((i) => !bound.includes(i));
	}
	return out;
}

function pinned<TRecord>(
	property: PropertySpec<TRecord>,
	widths: ColumnWidthMetrics,
	left: number
): ColumnLayout<TRecord> {
	const width = clampWidth(defaultWidth(property, widths), property, { ...widths, min: 0 });
	return {
		key: property.key,
		property,
		view: { key: property.key, visible: true, width },
		index: -1,
		width,
		left,
		frozen: false,
		flex: false,
	};
}

export function layoutColumns<TRecord>(
	viewProperties: ViewProperty[],
	properties: Map<string, PropertySpec<TRecord>>,
	frozenCount: number,
	options: LayoutOptions = {}
): ColumnsLayout<TRecord> {
	const widths = options.widths ?? DEFAULT_COLUMN_WIDTHS;

	// Pinned edges, in config order.
	const pinStart: ColumnLayout<TRecord>[] = [];
	const pinEnd: ColumnLayout<TRecord>[] = [];
	let pinStartWidth = 0;
	let pinEndWidth = 0;
	for (const property of properties.values()) {
		if (property.hidden || !property.pin) continue;
		if (property.pin === Pin.Start) {
			const column = pinned(property, widths, pinStartWidth);
			pinStart.push(column);
			pinStartWidth += column.width;
		} else {
			const column = pinned(property, widths, pinEndWidth);
			pinEnd.push(column);
			pinEndWidth += column.width;
		}
	}
	const tailWidth = pinEnd.length ? Math.max(options.tail ?? 0, pinEndWidth) : (options.tail ?? 0);

	// The user's columns: fixed widths first, then flex columns share what is left.
	const shown = viewProperties.flatMap((view) => {
		const property = properties.get(view.key);
		return property && isOffered(property) && view.visible ? [{ view, property }] : [];
	});
	const isFlex = (p: PropertySpec, v: ViewProperty) => flexWeight(p, widths) > 0 && v.width === undefined;
	const sized = shown.map(({ view, property }) =>
		isFlex(property, view) ? 0 : clampWidth(view.width ?? defaultWidth(property, widths), property, widths)
	);
	const flexIndexes = shown.flatMap(({ view, property }, i) => (isFlex(property, view) ? [i] : []));
	if (flexIndexes.length) {
		const fixed = sized.reduce((sum, w) => sum + w, 0);
		const items = flexIndexes.map((i) => {
			const property = shown[i]!.property;
			return {
				weight: flexWeight(property, widths),
				min: property.width?.min ?? widths.min,
				max: property.width?.max ?? widths.max,
			};
		});
		const leftover = options.space === undefined ? undefined : options.space - pinStartWidth - tailWidth - fixed;
		const shares =
			leftover === undefined
				? flexIndexes.map((i) =>
						clampWidth(defaultWidth(shown[i]!.property, widths), shown[i]!.property, widths)
					)
				: shareFlex(items, Math.max(0, leftover));
		flexIndexes.forEach((i, n) => {
			sized[i] = shares[n]!;
		});
	}

	const columns: ColumnLayout<TRecord>[] = [];
	let left = 0;
	shown.forEach(({ view, property }, index) => {
		const width = sized[index]!;
		columns.push({
			key: view.key,
			property,
			view,
			index,
			width,
			left,
			frozen: index < frozenCount,
			flex: isFlex(property, view),
		});
		left += width;
	});
	const frozen = Math.min(frozenCount, columns.length);
	const last = columns[frozen - 1];
	return {
		columns,
		frozenCount: frozen,
		frozenWidth: last ? last.left + last.width : 0,
		totalWidth: left,
		pinStart,
		pinStartWidth,
		pinEnd,
		tailWidth,
		flexible: flexIndexes.length > 0,
	};
}

/** Move an item inside an array; returns a new array. */
export function arrayMove<T>(list: T[], from: number, to: number): T[] {
	if (from === to || from < 0 || from >= list.length) return list;
	const next = [...list];
	const [item] = next.splice(from, 1);
	next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
	return next;
}
