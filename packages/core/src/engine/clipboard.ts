/**
 * Range ⇄ TSV. Spreadsheet-compatible: tabs between cells, newlines between
 * rows, fields with tabs/newlines/quotes wrapped in double quotes.
 */

import type { PropertySpec } from '../types/property';
import { formatValue, getValue, parseValue } from './values';

export function encodeTsv(rows: string[][]): string {
	return rows
		.map((row) => row.map((cell) => (/["\t\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join('\t'))
		.join('\n');
}

export function decodeTsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	const src = text.replace(/\r\n?/g, '\n');

	for (let i = 0; i < src.length; i++) {
		const ch = src[i]!;
		if (quoted) {
			if (ch === '"') {
				if (src[i + 1] === '"') {
					cell += '"';
					i++;
				} else quoted = false;
			} else cell += ch;
		} else if (ch === '"' && cell === '') quoted = true;
		else if (ch === '\t') {
			row.push(cell);
			cell = '';
		} else if (ch === '\n') {
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
		} else cell += ch;
	}
	row.push(cell);
	// A trailing newline (Excel, Sheets) does not make an extra row.
	if (!(row.length === 1 && row[0] === '' && rows.length)) rows.push(row);
	return rows;
}

export function serializeCell<TRecord>(record: TRecord, property: PropertySpec<TRecord>, ctx?: any): string {
	const value = getValue(record, property);
	if (property.clipboard?.serialize)
		return (property.clipboard.serialize as (v: any, r: any) => string)(value, record);
	return formatValue(value, property, record, ctx);
}

/** `undefined` means "this text cannot become a value for this property; skip the cell". */
export function parseCell<TRecord>(text: string, record: TRecord, property: PropertySpec<TRecord>, ctx?: any): any {
	if (property.clipboard?.parse) return (property.clipboard.parse as (t: string, r: any) => any)(text, record);
	return parseValue(text, property, record, ctx);
}

export function serializeRange<TRecord>(
	records: TRecord[],
	properties: PropertySpec<TRecord>[],
	options: { headers?: boolean; ctx?: any } = {}
): string {
	const rows = records.map((r) => properties.map((p) => serializeCell(r, p, options.ctx)));
	if (options.headers) rows.unshift(properties.map((p) => p.name));
	return encodeTsv(rows);
}

export interface PasteTarget<TRecord> {
	/** Records from the paste origin downwards. */
	records: TRecord[];
	/** Properties from the paste origin rightwards. */
	properties: PropertySpec<TRecord>[];
	getId: (record: TRecord) => string;
	canEdit: (record: TRecord, property: PropertySpec<TRecord>) => boolean;
	/** Selected range size; a single copied cell fills the whole range. */
	fill?: { rows: number; cols: number };
	ctx?: any;
}

export interface PastePlan {
	changes: Array<{ id: string; changes: Record<string, any> }>;
	/** Data rows that did not fit below the last record. */
	overflowRows: number;
}

export function planPaste<TRecord>(text: string, target: PasteTarget<TRecord>): PastePlan {
	let data = decodeTsv(text);
	if (!data.length) return { changes: [], overflowRows: 0 };

	// One copied cell + a selected range → fill the range.
	const single = data.length === 1 && data[0]!.length === 1;
	if (single && target.fill && (target.fill.rows > 1 || target.fill.cols > 1)) {
		const v = data[0]![0]!;
		data = Array.from({ length: target.fill.rows }, () => Array.from({ length: target.fill!.cols }, () => v));
	}

	const changes: PastePlan['changes'] = [];
	data.forEach((cells, r) => {
		const record = target.records[r];
		if (!record) return;
		const patch: Record<string, any> = {};
		cells.forEach((text, c) => {
			const property = target.properties[c];
			if (!property || !target.canEdit(record, property)) return;
			const value = parseCell(text, record, property, target.ctx);
			if (value !== undefined) patch[property.key] = value;
		});
		if (Object.keys(patch).length) changes.push({ id: target.getId(record), changes: patch });
	});
	return { changes, overflowRows: Math.max(0, data.length - target.records.length) };
}
