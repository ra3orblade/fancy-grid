/**
 * Footer aggregates.
 */

import { AggregateKind, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { formatValue, getValue, isEmptyValue, toIdList, toNumber, toTime } from './values';

const A = AggregateKind;
const COUNTS = [
	A.Count,
	A.CountValues,
	A.CountDistinct,
	A.CountEmpty,
	A.CountNotEmpty,
	A.PercentEmpty,
	A.PercentNotEmpty,
];

/** Aggregates offered for a property, honouring `property.aggregates`. */
export function aggregatesFor(property: PropertySpec): AggregateKind[] {
	if (property.aggregates === false) return [];
	if (property.aggregates) return property.aggregates;
	switch (property.kind) {
		case PropertyKind.Number:
			return [...COUNTS, A.Sum, A.Average, A.Median, A.Min, A.Max, A.Range];
		case PropertyKind.Date:
			return [...COUNTS, A.Min, A.Max, A.Range];
		case PropertyKind.Checkbox:
			return [A.Count, A.CountNotEmpty, A.CountEmpty, A.PercentNotEmpty, A.PercentEmpty];
		default:
			return COUNTS;
	}
}

export function isPercent(kind: AggregateKind): boolean {
	return kind === A.PercentEmpty || kind === A.PercentNotEmpty;
}

/**
 * Raw aggregate value. Percentages are 0–100; Range on dates is milliseconds;
 * Min/Max on dates are epoch milliseconds. Null when there is nothing to compute.
 */
export function aggregate<TRecord>(
	records: TRecord[],
	property: PropertySpec<TRecord>,
	kind: AggregateKind
): number | null {
	const total = records.length;
	if (kind === A.None) return null;
	if (kind === A.Count) return total;

	const values = records.map((r) => getValue(r, property));
	const filled = values.filter((v) => !isEmptyValue(v, property));

	switch (kind) {
		case A.CountEmpty:
			return total - filled.length;
		case A.CountNotEmpty:
			return filled.length;
		case A.PercentEmpty:
			return total ? ((total - filled.length) / total) * 100 : null;
		case A.PercentNotEmpty:
			return total ? (filled.length / total) * 100 : null;
		case A.CountValues:
			return filled.reduce((n, v) => n + (Array.isArray(v) ? v.length : 1), 0);
		case A.CountDistinct: {
			const seen = new Set<string>();
			for (const v of filled) {
				if (Array.isArray(v)) for (const id of toIdList(v)) seen.add(id);
				else seen.add(property.kind === PropertyKind.Date ? String(toTime(v)) : formatValue(v, property));
			}
			return seen.size;
		}
	}

	const toN = property.kind === PropertyKind.Date ? toTime : toNumber;
	const nums = filled.map(toN).filter((n): n is number => n !== null);
	if (!nums.length) return null;

	switch (kind) {
		case A.Sum:
			return nums.reduce((a, b) => a + b, 0);
		case A.Average:
			return nums.reduce((a, b) => a + b, 0) / nums.length;
		case A.Median: {
			const sorted = [...nums].sort((a, b) => a - b);
			const mid = sorted.length >> 1;
			return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
		}
		case A.Min:
			return Math.min(...nums);
		case A.Max:
			return Math.max(...nums);
		case A.Range:
			return Math.max(...nums) - Math.min(...nums);
		default:
			return null;
	}
}

/** Display string for an aggregate value. */
export function formatAggregate(value: number | string | null, property: PropertySpec, kind: AggregateKind): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (isPercent(kind)) return `${Math.round(value * 10) / 10}%`;
	if (COUNTS.includes(kind)) return String(value);
	if (property.kind === PropertyKind.Date) {
		if (kind === A.Range) return `${Math.round(value / 86_400_000)}d`;
		return formatValue(value, property);
	}
	if (property.kind === PropertyKind.Number) return formatValue(Math.round(value * 1e6) / 1e6, property);
	return String(Math.round(value * 100) / 100);
}
