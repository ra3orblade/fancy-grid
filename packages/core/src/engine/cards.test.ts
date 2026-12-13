import { describe, expect, it } from 'vitest';
import { LineKind, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { cardRows, cardsPerRow, coverUrl, linesByGroup } from './cards';
import { getId, tasks } from './fixtures';
import { buildLines } from './lines';

describe('cardsPerRow', () => {
	it('fits as many minimum-width cards as the width allows', () => {
		expect(cardsPerRow(1000, 240, 12)).toBe(4); // 4 × 240 + 3 × 12 = 996
		expect(cardsPerRow(995, 240, 12)).toBe(3);
		expect(cardsPerRow(240, 240, 12)).toBe(1);
	});

	it('never returns less than one', () => {
		expect(cardsPerRow(0, 240, 12)).toBe(1);
		expect(cardsPerRow(100, 240, 12)).toBe(1);
		expect(cardsPerRow(Number.NaN, 240, 12)).toBe(1);
	});
});

describe('cardRows', () => {
	it('chunks an ungrouped list and keeps the add row on its own', () => {
		const rows = cardRows(buildLines({ getId, records: tasks, addRow: true }), 4);
		expect(rows.map((r) => r.cards?.map((c) => c.recordId).join('') ?? r.line!.kind)).toEqual([
			'abcd',
			'ef',
			LineKind.AddRow,
		]);
		expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
	});

	it('starts a new run of cards under every group header', () => {
		const byGroup = new Map([
			['x', tasks.slice(0, 3)],
			['y', tasks.slice(3)],
		]);
		const groups = [...byGroup].map(([id, list]) => ({ id, value: id, count: list.length }));
		const lines = buildLines({ getId, groups, byGroup, collapsed: [] });
		const rows = cardRows(lines, 2);
		expect(rows.map((r) => r.cards?.map((c) => c.recordId).join('') ?? r.line!.kind)).toEqual([
			LineKind.GroupHeader,
			'ab',
			'c',
			LineKind.GroupHeader,
			'de',
			'f',
		]);
		expect([...linesByGroup(lines)].map(([id, list]) => `${id}:${list.map((l) => l.recordId).join('')}`)).toEqual([
			'x:abc',
			'y:def',
		]);
	});
});

describe('coverUrl', () => {
	const files: PropertySpec<any> = { key: 'files', kind: PropertyKind.File, name: 'Files' };
	const link: PropertySpec<any> = { key: 'link', kind: PropertyKind.Url, name: 'Link' };

	it('takes the first image of a file property', () => {
		const record = {
			files: [
				{ id: '1', name: 'spec.pdf', url: 'https://x.test/spec.pdf', mime: 'application/pdf' },
				{ id: '2', name: 'shot.png', url: 'https://x.test/shot.png' },
			],
		};
		expect(coverUrl(record, files)).toBe('https://x.test/shot.png');
		expect(coverUrl({ files: [record.files[0]] }, files)).toBeNull();
		expect(coverUrl({ files: [] }, files)).toBeNull();
	});

	it('accepts only locations an image can load from', () => {
		expect(coverUrl({ link: ' https://x.test/a.jpg ' }, link)).toBe('https://x.test/a.jpg');
		expect(coverUrl({ link: '/covers/a.jpg' }, link)).toBe('/covers/a.jpg');
		expect(coverUrl({ link: 'javascript:alert(1)' }, link)).toBeNull();
		expect(coverUrl({ link: '//evil.test/a.jpg' }, link)).toBeNull();
		expect(coverUrl({ link: '' }, link)).toBeNull();
		expect(coverUrl({ link: 'https://x.test/a.jpg' }, undefined)).toBeNull();
	});
});
