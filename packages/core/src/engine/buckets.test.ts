import { describe, expect, it } from 'vitest';
import { DateBucket, GroupOrder, PropertyKind, RelativeSpan } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { bucketLabel, bucketStart, compareBuckets, relativeSpanOf } from './buckets';
import { type Task, properties, tasks } from './fixtures';
import { EMPTY_GROUP, arrangeGroups, groupIdsOf, groupRecords } from './group';
import { runGroups, runQuery } from './query';
import { normalizeView } from './view';

const at = (iso: string) => new Date(iso).getTime();
const NOW = at('2026-03-20T15:00:00');
const due = properties.find((p) => p.key === 'due')!;

describe('relative date buckets', () => {
	const span = (iso: string) => relativeSpanOf(bucketStart(at(iso), DateBucket.Relative, NOW), NOW);

	it('name the recent past and the future, and put older dates into months', () => {
		expect(span('2026-03-25T10:00:00')).toBe(RelativeSpan.Upcoming);
		expect(span('2026-03-21T00:00:00')).toBe(RelativeSpan.Upcoming);
		expect(span('2026-03-20T00:00:00')).toBe(RelativeSpan.Today);
		expect(span('2026-03-19T23:59:00')).toBe(RelativeSpan.Yesterday);
		expect(span('2026-03-13T00:00:00')).toBe(RelativeSpan.Previous7);
		expect(span('2026-03-12T23:00:00')).toBe(RelativeSpan.Previous30);
		expect(span('2026-02-18T00:00:00')).toBe(RelativeSpan.Previous30);
		expect(span('2026-02-17T12:00:00')).toBeUndefined();
		expect(bucketStart(at('2026-02-17T12:00:00'), DateBucket.Relative, NOW)).toBe(at('2026-02-01T00:00:00'));
	});

	it('label spans through the given names and months by the locale', () => {
		const start = (iso: string) => bucketStart(at(iso), DateBucket.Relative, NOW);
		expect(bucketLabel(start('2026-03-20T08:00:00'), DateBucket.Relative, { now: NOW })).toBe('Today');
		expect(
			bucketLabel(start('2026-03-15T08:00:00'), DateBucket.Relative, { now: NOW, relative: (s) => `«${s}»` })
		).toBe('«previous7»');
		expect(bucketLabel(start('2025-11-02T08:00:00'), DateBucket.Relative, { now: NOW, locale: 'en-US' })).toBe(
			'Nov 2025'
		);
	});

	it('read latest first; the other buckets read in time order', () => {
		const ids = ['1', '3', '2'];
		expect([...ids].sort(compareBuckets(DateBucket.Relative))).toEqual(['3', '2', '1']);
		expect([...ids].sort(compareBuckets(DateBucket.Month))).toEqual(['1', '2', '3']);
	});
});

describe('grouping by date span', () => {
	it('groups a date property by the chosen bucket; the day stays the default', () => {
		const ids = (bucket?: DateBucket) =>
			groupRecords(tasks, due, undefined, { dateBucket: bucket, now: NOW }).groups.map((g) => g.id);
		expect(ids().length).toBeGreaterThan(ids(DateBucket.Month).length);
		expect(ids(DateBucket.Month)).toEqual([
			String(at('2025-12-01T00:00:00')),
			String(at('2026-03-01T00:00:00')),
			String(at('2026-04-01T00:00:00')),
			EMPTY_GROUP,
		]);
		expect(groupIdsOf('2026-03-19T08:00:00', due, { dateBucket: DateBucket.Relative, now: NOW })).toEqual([
			String(at('2026-03-19T00:00:00')),
		]);
	});

	it('lists relative spans latest first, the empty group last', () => {
		const groups = groupRecords(tasks, due, undefined, { dateBucket: DateBucket.Relative, now: NOW }).groups;
		const starts = groups.filter((g) => g.id !== EMPTY_GROUP).map((g) => Number(g.id));
		expect(starts).toEqual([...starts].sort((a, b) => b - a));
		expect(groups.at(-1)!.id).toBe(EMPTY_GROUP);
	});

	it('memory queries bucket by GridQuery.dateBucket, for the groups and for one group', () => {
		const env = { properties, getId: (t: Task) => t.id, now: NOW };
		const base = { filter: { id: 'r', operator: 'and', rules: [] }, sorts: [], search: '', offset: 0, limit: 100 };
		const query = { ...base, groupBy: 'due', dateBucket: DateBucket.Month } as never;
		const march = runGroups(tasks, query, env).find((g) => g.id === String(at('2026-03-01T00:00:00')))!;
		const records = runQuery(tasks, { ...(query as object), groupId: march.id } as never, env).records;
		expect(records.map((t) => t.id).sort()).toEqual(['a', 'b', 'd']);
		expect(march.count).toBe(3);
	});
});

describe('host groups: getLabel and compare', () => {
	const size: PropertySpec<Task> = {
		key: 'points',
		kind: PropertyKind.Number,
		name: 'Size',
		group: {
			getGroupId: (v: number | null) => (v === null ? [] : v >= 5 ? 'large' : 'small'),
			// Not A–Z: large first.
			compare: (a, b) => (a === b ? 0 : a === 'large' ? -1 : 1),
		},
	};

	it('order host group ids by compare, with the empty group last', () => {
		expect(groupRecords(tasks, size).groups.map((g) => g.id)).toEqual(['large', 'small', EMPTY_GROUP]);
	});
});

describe('group order', () => {
	const groups = [
		{ id: 'a', value: 'a', count: 2 },
		{ id: 'b', value: 'b', count: 5 },
		{ id: 'c', value: 'c', count: 2 },
		{ id: 'd', value: 'd', count: 0 },
	];
	const state = (orderMode?: GroupOrder, order: string[] = ['c']) => ({
		key: 'k',
		collapsed: [],
		hidden: ['d'],
		order,
		orderMode,
	});

	it('orders by count either way, ties keeping their natural order, hidden groups still hidden', () => {
		const ids = (mode?: GroupOrder) => arrangeGroups(groups, state(mode)).map((g) => g.id);
		expect(ids(GroupOrder.CountDesc)).toEqual(['b', 'a', 'c']);
		expect(ids(GroupOrder.CountAsc)).toEqual(['a', 'c', 'b']);
		// Manual: the natural order with `order` applied first.
		expect(ids()).toEqual(['c', 'a', 'b']);
		expect(ids(GroupOrder.Manual)).toEqual(['c', 'a', 'b']);
	});

	it('survives normalisation; unknown values fall back to the defaults', () => {
		const view = (groupBy: object) =>
			normalizeView(
				{ id: 'v', groupBy: { key: 'due', collapsed: [], hidden: [], order: [], ...groupBy } as never },
				properties
			).groupBy;
		expect(view({ dateBucket: DateBucket.Relative, orderMode: GroupOrder.CountDesc })).toMatchObject({
			dateBucket: DateBucket.Relative,
			orderMode: GroupOrder.CountDesc,
		});
		expect(view({ dateBucket: 'fortnight', orderMode: 'random' })).toMatchObject({
			dateBucket: undefined,
			orderMode: undefined,
		});
	});
});
