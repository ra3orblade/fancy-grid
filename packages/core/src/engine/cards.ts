/**
 * Layout maths for the card views (gallery, board) and their cover images.
 */

import { CardCover, LineKind, PropertyKind } from '../types/enums';
import type { FileItem, PropertySpec } from '../types/property';
import type { CardState } from '../types/view';
import type { Line, RecordLine } from './lines';
import { getValue } from './values';

/** One virtualised row of the gallery: a full-width line, or a run of cards. */
export interface CardRow<TRecord = any> {
	id: string;
	/** Group header or add row spanning the full width. */
	line?: Line<TRecord>;
	cards?: RecordLine<TRecord>[];
}

/** How many cards of at least `minWidth` fit in `width`, never fewer than one. */
export function cardsPerRow(width: number, minWidth: number, gap: number): number {
	if (!(width > 0) || !(minWidth > 0)) return 1;
	return Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
}

/** Chunk consecutive record lines into rows of `perRow`; other lines keep a row to themselves. */
export function cardRows<TRecord>(lines: Line<TRecord>[], perRow: number): CardRow<TRecord>[] {
	const size = Math.max(1, Math.floor(perRow));
	const rows: CardRow<TRecord>[] = [];
	let run: RecordLine<TRecord>[] = [];
	const flush = () => {
		for (let i = 0; i < run.length; i += size) {
			const cards = run.slice(i, i + size);
			rows.push({ id: `__cards__${cards[0]!.id}`, cards });
		}
		run = [];
	};
	for (const line of lines) {
		if (line.kind === LineKind.Record) run.push(line);
		else {
			flush();
			rows.push({ id: line.id, line });
		}
	}
	flush();
	return rows;
}

/** Record lines of a grouped view, per group id, in display order. */
export function linesByGroup<TRecord>(lines: Line<TRecord>[]): Map<string, RecordLine<TRecord>[]> {
	const out = new Map<string, RecordLine<TRecord>[]>();
	for (const line of lines) {
		if (line.kind !== LineKind.Record || line.groupId === undefined) continue;
		const list = out.get(line.groupId);
		if (list) list.push(line);
		else out.set(line.groupId, [line]);
	}
	return out;
}

const IMAGE_NAME = /\.(avif|gif|jpe?g|png|svg|webp)(\?.*)?$/i;
// Only locations an <img> can safely load; never `javascript:` or other schemes.
const SAFE_SRC = /^(https?:\/\/|blob:|data:image\/|\/(?!\/))/i;

/** Image URL for a card cover taken from a file or URL property, or null. */
/** The cover a view's cards show: `CardState.cover`, with the defaults it documents. */
export function cardCover(card: CardState | undefined, computed: boolean): { kind: CardCover; key?: string } {
	const cover = card?.cover ?? (card?.coverKey ? CardCover.Property : computed ? CardCover.Computed : CardCover.None);
	if (cover === CardCover.Property && card?.coverKey) return { kind: cover, key: card.coverKey };
	if (cover === CardCover.Computed && computed) return { kind: cover };
	return { kind: CardCover.None };
}

export function coverUrl<TRecord>(record: TRecord, property: PropertySpec<TRecord> | undefined): string | null {
	if (!property) return null;
	const value = getValue(record, property);
	let url: string | undefined;
	if (property.kind === PropertyKind.File) {
		const files: FileItem[] = Array.isArray(value) ? value : [];
		const withUrl = files.filter((f) => typeof f.url === 'string' && f.url);
		const image = withUrl.find(
			(f) => f.mime?.startsWith('image/') || IMAGE_NAME.test(f.url!) || IMAGE_NAME.test(f.name)
		);
		// A file that names another type is not an image, whatever its URL looks like.
		url = (image ?? withUrl.find((f) => !f.mime))?.url;
	} else if (property.kind === PropertyKind.Url && typeof value === 'string') url = value.trim();
	return url && SAFE_SRC.test(url) ? url : null;
}
