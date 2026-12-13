/**
 * Value access and per-kind coercion shared by the rest of the engine.
 */

import { PropertyKind } from '../types/enums';
import type { PropertySpec, SelectOption } from '../types/property';

export function getValue<TRecord>(record: TRecord, property: PropertySpec<TRecord>): any {
	if (property.getValue) return (property.getValue as (r: TRecord) => any)(record);
	return (record as any)?.[property.key];
}

export function setValue<TRecord>(record: TRecord, property: PropertySpec<TRecord>, value: any): TRecord {
	if (property.setValue) return (property.setValue as (r: TRecord, v: any) => TRecord)(record, value);
	return { ...(record as any), [property.key]: value };
}

export function isEmptyValue(value: any, property?: PropertySpec): boolean {
	if (property?.kind === PropertyKind.Custom && property.isEmpty) return property.isEmpty(value);
	if (value === null || value === undefined) return true;
	if (typeof value === 'string') return value.trim() === '';
	if (Array.isArray(value)) return value.length === 0;
	if (typeof value === 'number') return Number.isNaN(value);
	if (property?.kind === PropertyKind.Checkbox) return value !== true;
	return false;
}

/** Epoch milliseconds, or null when the value is not a date. */
export function toTime(value: any): number | null {
	if (value === null || value === undefined || value === '') return null;
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	const t = new Date(value).getTime();
	return Number.isNaN(t) ? null : t;
}

export function toNumber(value: any): number | null {
	if (value === null || value === undefined || value === '') return null;
	const n = typeof value === 'number' ? value : Number(String(value).replace(/[\s,]/g, ''));
	return Number.isFinite(n) ? n : null;
}

/** Normalise list-like values (multi-select, reference, file) to string ids. */
export function toIdList(value: any): string[] {
	if (value === null || value === undefined || value === '') return [];
	const list = Array.isArray(value) ? value : [value];
	return list.map((v) => (v && typeof v === 'object' ? String(v.id) : String(v)));
}

export function resolveOptions(property: PropertySpec, ctx?: any): SelectOption[] {
	if (property.kind !== PropertyKind.Select && property.kind !== PropertyKind.MultiSelect) return [];
	return typeof property.options === 'function' ? property.options(ctx) : property.options;
}

export function isListKind(kind: PropertyKind): boolean {
	return (
		kind === PropertyKind.MultiSelect ||
		kind === PropertyKind.Select ||
		kind === PropertyKind.Reference ||
		kind === PropertyKind.File
	);
}

export function isTextKind(kind: PropertyKind): boolean {
	return (
		kind === PropertyKind.Text ||
		kind === PropertyKind.LongText ||
		kind === PropertyKind.Url ||
		kind === PropertyKind.Email ||
		kind === PropertyKind.Phone
	);
}

/** Plain-text form of a value: display fallback, search, sorting of custom kinds, clipboard. */
export function formatValue<TRecord>(value: any, property: PropertySpec<TRecord>, record?: TRecord, ctx?: any): string {
	if (property.cell?.format) return (property.cell.format as (v: any, r: any) => string)(value, record);
	if (value === null || value === undefined) return '';
	switch (property.kind) {
		case PropertyKind.Number: {
			const n = toNumber(value);
			if (n === null) return '';
			return property.format ? new Intl.NumberFormat(property.locale, property.format).format(n) : String(n);
		}
		case PropertyKind.Date: {
			const t = toTime(value);
			if (t === null) return '';
			const options: Intl.DateTimeFormatOptions =
				property.format ??
				(property.includeTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
			return new Intl.DateTimeFormat(property.locale, options).format(new Date(t));
		}
		case PropertyKind.Checkbox:
			return value ? 'true' : 'false';
		case PropertyKind.Select:
		case PropertyKind.MultiSelect: {
			const options = resolveOptions(property, ctx);
			return toIdList(value)
				.map((id) => options.find((o) => o.id === id)?.name ?? id)
				.join(', ');
		}
		case PropertyKind.Reference: {
			const ids = toIdList(value);
			const items = ctx ? property.resolve(ids, ctx) : [];
			return ids.map((id) => items.find((i) => i.id === id)?.name ?? id).join(', ');
		}
		case PropertyKind.File:
			return (Array.isArray(value) ? value : [])
				.map((f) => f?.name ?? '')
				.filter(Boolean)
				.join(', ');
		default:
			return typeof value === 'string' ? value : String(value);
	}
}

/** Text → value for inline edits and paste. */
export function parseValue<TRecord>(text: string, property: PropertySpec<TRecord>, record?: TRecord, ctx?: any): any {
	if (property.cell?.parse) return (property.cell.parse as (t: string, r: any) => any)(text, record);
	const trimmed = text.trim();
	switch (property.kind) {
		case PropertyKind.Number:
			return toNumber(trimmed);
		case PropertyKind.Checkbox:
			return /^(true|yes|1|x|✓|checked)$/i.test(trimmed);
		case PropertyKind.Date: {
			const t = toTime(trimmed);
			return t === null ? null : new Date(t).toISOString();
		}
		case PropertyKind.Select: {
			if (!trimmed) return null;
			const options = resolveOptions(property, ctx);
			const hit = options.find((o) => o.id === trimmed || o.name.toLowerCase() === trimmed.toLowerCase());
			return hit ? hit.id : null;
		}
		case PropertyKind.MultiSelect: {
			const options = resolveOptions(property, ctx);
			return trimmed
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
				.map((s) => options.find((o) => o.id === s || o.name.toLowerCase() === s.toLowerCase())?.id)
				.filter((id): id is string => !!id);
		}
		case PropertyKind.Reference:
			return trimmed
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
		case PropertyKind.File:
			return undefined; // files cannot be created from text
		default:
			return text;
	}
}
