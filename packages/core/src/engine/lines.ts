/**
 * Flatten groups + records + add rows + footers into the list of lines the
 * grid virtualises.
 */

import { LineKind } from '../types/enums';
import type { GroupInfo } from '../types/source';

export interface RecordLine<TRecord = any> {
	kind: LineKind.Record;
	/** Unique within the view; a record shown in two groups has two lines. */
	id: string;
	recordId: string;
	record: TRecord;
	groupId?: string;
	/** Index among record lines only; drives keyboard navigation and aria-rowindex. */
	recordIndex: number;
}

export interface GroupHeaderLine {
	kind: LineKind.GroupHeader;
	id: string;
	group: GroupInfo;
	collapsed: boolean;
}

export interface GroupFooterLine {
	kind: LineKind.GroupFooter;
	id: string;
	groupId: string;
}

export interface AddRowLine {
	kind: LineKind.AddRow;
	id: string;
	groupId?: string;
}

export type Line<TRecord = any> = RecordLine<TRecord> | GroupHeaderLine | GroupFooterLine | AddRowLine;

export interface BuildLinesInput<TRecord> {
	getId: (record: TRecord) => string;
	/** Ungrouped: the records. */
	records?: TRecord[];
	/** Grouped: groups in display order plus their records. */
	groups?: GroupInfo[];
	byGroup?: Map<string, TRecord[]>;
	collapsed?: string[];
	addRow?: boolean;
	groupFooters?: boolean;
}

export function buildLines<TRecord>(input: BuildLinesInput<TRecord>): Line<TRecord>[] {
	const lines: Line<TRecord>[] = [];
	let recordIndex = 0;

	if (!input.groups) {
		for (const record of input.records ?? []) {
			const recordId = input.getId(record);
			lines.push({ kind: LineKind.Record, id: recordId, recordId, record, recordIndex: recordIndex++ });
		}
		if (input.addRow) lines.push({ kind: LineKind.AddRow, id: '__add__' });
		return lines;
	}

	const collapsed = new Set(input.collapsed ?? []);
	for (const group of input.groups) {
		const isCollapsed = collapsed.has(group.id);
		lines.push({ kind: LineKind.GroupHeader, id: `__group__${group.id}`, group, collapsed: isCollapsed });
		if (isCollapsed) continue;
		for (const record of input.byGroup?.get(group.id) ?? []) {
			const recordId = input.getId(record);
			lines.push({
				kind: LineKind.Record,
				id: `${group.id}::${recordId}`,
				recordId,
				record,
				groupId: group.id,
				recordIndex: recordIndex++,
			});
		}
		if (input.addRow) lines.push({ kind: LineKind.AddRow, id: `__add__${group.id}`, groupId: group.id });
		if (input.groupFooters)
			lines.push({ kind: LineKind.GroupFooter, id: `__foot__${group.id}`, groupId: group.id });
	}
	return lines;
}

export function recordLines<TRecord>(lines: Line<TRecord>[]): RecordLine<TRecord>[] {
	return lines.filter((l): l is RecordLine<TRecord> => l.kind === LineKind.Record);
}

/**
 * `next` with every line that equals its namesake in `previous` (same id,
 * same fields by identity) replaced by that earlier object, so rows drawn
 * from unchanged lines are not drawn again. Returns `previous` itself when
 * nothing changed.
 */
export function keepLines<TRecord>(previous: Line<TRecord>[], next: Line<TRecord>[]): Line<TRecord>[] {
	if (!previous.length) return next;
	const byId = new Map(previous.map((line) => [line.id, line]));
	let all = previous.length === next.length;
	const out = next.map((line, i) => {
		const before = byId.get(line.id);
		const kept = before && sameFields(before, line) ? before : line;
		if (kept !== previous[i]) all = false;
		return kept;
	});
	return all ? previous : out;
}

function sameFields(a: object, b: object): boolean {
	const ka = Object.keys(a);
	if (ka.length !== Object.keys(b).length) return false;
	return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}
