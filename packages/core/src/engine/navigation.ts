/**
 * Cell cursor and range maths over a rows × columns matrix of ids.
 */

import type { CellAddress, CellRange } from '../types/context';
import { NavDirection } from '../types/enums';

export interface NavGrid {
	/** Record ids in display order (record lines only). */
	rows: string[];
	/** Visible property keys in column order. */
	cols: string[];
	/** Rows per PageUp / PageDown. */
	pageSize?: number;
}

export interface CellIndex {
	row: number;
	col: number;
}

export function indexOfCell(grid: NavGrid, cell: CellAddress): CellIndex | null {
	const row = grid.rows.indexOf(cell.recordId);
	const col = grid.cols.indexOf(cell.key);
	return row === -1 || col === -1 ? null : { row, col };
}

export function cellAt(grid: NavGrid, row: number, col: number): CellAddress | null {
	const recordId = grid.rows[row];
	const key = grid.cols[col];
	return recordId === undefined || key === undefined ? null : { recordId, key };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Next cell in a direction. Returns the same cell at an edge; null when the grid is empty. */
export function moveCell(grid: NavGrid, from: CellAddress | null, direction: NavDirection): CellAddress | null {
	const lastRow = grid.rows.length - 1;
	const lastCol = grid.cols.length - 1;
	if (lastRow < 0 || lastCol < 0) return null;
	const at = (from && indexOfCell(grid, from)) || null;
	if (!at) return cellAt(grid, 0, 0);
	let { row, col } = at;
	const page = grid.pageSize ?? 10;

	switch (direction) {
		case NavDirection.Up:
			row -= 1;
			break;
		case NavDirection.Down:
			row += 1;
			break;
		case NavDirection.Left:
			col -= 1;
			break;
		case NavDirection.Right:
			col += 1;
			break;
		case NavDirection.RowStart:
			col = 0;
			break;
		case NavDirection.RowEnd:
			col = lastCol;
			break;
		case NavDirection.GridStart:
			row = 0;
			col = 0;
			break;
		case NavDirection.GridEnd:
			row = lastRow;
			col = lastCol;
			break;
		case NavDirection.PageUp:
			row -= page;
			break;
		case NavDirection.PageDown:
			row += page;
			break;
		// Tab order wraps to the neighbouring row.
		case NavDirection.Next:
			if (col < lastCol) col += 1;
			else if (row < lastRow) {
				row += 1;
				col = 0;
			}
			break;
		case NavDirection.Prev:
			if (col > 0) col -= 1;
			else if (row > 0) {
				row -= 1;
				col = lastCol;
			}
			break;
	}
	return cellAt(grid, clamp(row, 0, lastRow), clamp(col, 0, lastCol));
}

export interface RangeBounds {
	top: number;
	bottom: number;
	left: number;
	right: number;
}

/** Index bounds of a range, or null when either corner is no longer in the grid. */
export function rangeBounds(grid: NavGrid, range: CellRange): RangeBounds | null {
	const a = indexOfCell(grid, range.anchor);
	const f = indexOfCell(grid, range.focus);
	if (!a || !f) return null;
	return {
		top: Math.min(a.row, f.row),
		bottom: Math.max(a.row, f.row),
		left: Math.min(a.col, f.col),
		right: Math.max(a.col, f.col),
	};
}

export function isCellInRange(grid: NavGrid, range: CellRange | null, cell: CellAddress): boolean {
	if (!range) return false;
	const b = rangeBounds(grid, range);
	const at = indexOfCell(grid, cell);
	return !!b && !!at && at.row >= b.top && at.row <= b.bottom && at.col >= b.left && at.col <= b.right;
}

/** Cells of a range as rows of addresses, top-left first. */
export function rangeCells(grid: NavGrid, range: CellRange): CellAddress[][] {
	const b = rangeBounds(grid, range);
	if (!b) return [];
	const out: CellAddress[][] = [];
	for (let r = b.top; r <= b.bottom; r++) {
		const row: CellAddress[] = [];
		for (let c = b.left; c <= b.right; c++) row.push({ recordId: grid.rows[r]!, key: grid.cols[c]! });
		out.push(row);
	}
	return out;
}

export function isSingleCell(range: CellRange | null): boolean {
	return !range || (range.anchor.recordId === range.focus.recordId && range.anchor.key === range.focus.key);
}

/** Extend a range by moving its focus corner. */
export function extendRange(
	grid: NavGrid,
	range: CellRange | null,
	active: CellAddress | null,
	direction: NavDirection
): CellRange | null {
	const anchor = range?.anchor ?? active;
	if (!anchor) return null;
	const focus = moveCell(grid, range?.focus ?? anchor, direction);
	return focus ? { anchor, focus } : null;
}

/** Shift-click row selection: ids between two rows, inclusive. */
export function rowSpan(rows: string[], fromId: string, toId: string): string[] {
	const a = rows.indexOf(fromId);
	const b = rows.indexOf(toId);
	if (a === -1 || b === -1) return b === -1 ? [] : [toId];
	return rows.slice(Math.min(a, b), Math.max(a, b) + 1);
}
