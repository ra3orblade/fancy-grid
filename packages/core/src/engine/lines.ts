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
