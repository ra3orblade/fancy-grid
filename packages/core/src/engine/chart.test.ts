import { describe, expect, it } from 'vitest';
import { AggregateKind, ChartSort, DateBucket, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { bucketLabel, bucketStart } from './buckets';
import {
	type ChartLabels,
	OTHER_SERIES,
	buildChart,
	chartCategoryProperties,
	chartExtent,
	chartSlices,
	chartValueProperties,
	compactNumber,
} from './chart';
import { type Task, properties, tasks } from './fixtures';
import { normalizeChart } from './view';

const labels: ChartLabels = {
	empty: 'No value',
	other: 'Other',
	count: 'Count',
	checked: 'Yes',
	unchecked: 'No',
	aggregate: (kind) => kind,
};
const prop = (key: string) => properties.find((p) => p.key === key)!;
const chart = (input: Partial<Parameters<typeof buildChart<Task>>[0]> & { x: PropertySpec<Task> }) =>
	buildChart<Task>({ records: tasks, labels, ...input });

describe('chart properties', () => {
	it('offers option, checkbox, date and number properties as categories, numbers as values', () => {
		expect(chartCategoryProperties(properties).map((p) => p.key)).toEqual([
			'status',
			'tags',
			'points',
			'due',
			'done',
		]);
		expect(chartValueProperties(properties).map((p) => p.key)).toEqual(['points']);
	});
});

describe('buildChart', () => {
	it('counts records per option, in option order, with the empty bucket last', () => {
		const data = chart({ x: prop('status') });
		expect(data.categories.map((c) => c.label)).toEqual(['To do', 'Doing', 'Done', 'No value']);
		expect(data.series).toHaveLength(1);
		expect(data.series[0]).toMatchObject({ slot: 0, label: 'Count', values: [2, 1, 2, 1] });
		expect(data.valueLabel).toBe('Count');
		expect(data.categoryLabel).toBe('Status');
	});

	it('drops the empty bucket on request', () => {
		expect(chart({ x: prop('status'), showEmpty: false }).categories.map((c) => c.id)).toEqual([
			'todo',
			'doing',
			'done',
		]);
	});

	it('aggregates a number property; a bucket with no numbers has no value', () => {
		const sum = chart({ x: prop('status'), y: prop('points') });
		expect(sum.series[0]!.values).toEqual([9, 3, 13, 5]);
		expect(sum.valueLabel).toBe('sum · Points');
		const avg = chart({ x: prop('status'), y: prop('points'), aggregate: AggregateKind.Average });
		expect(avg.series[0]!.values).toEqual([4.5, 3, 13, 5]);
		const max = chart({ x: prop('done'), y: prop('points'), aggregate: AggregateKind.Max });
		expect(max.categories.map((c) => c.label)).toEqual(['No', 'Yes']);
		expect(max.series[0]!.values).toEqual([8, 13]);
	});

	it('counts a multi-select record once in each of its categories', () => {
		const data = chart({ x: prop('tags') });
		expect(data.categories.map((c) => c.id)).toEqual(['bug', 'ui', 'api', '__empty__']);
		expect(data.series[0]!.values).toEqual([3, 2, 2, 1]);
	});

	it('splits categories into series with a fixed slot each', () => {
		const data = chart({ x: prop('status'), series: prop('done') });
		expect(data.series.map((s) => [s.label, s.slot])).toEqual([
			['No', 0],
			['Yes', 1],
		]);
		expect(data.series[0]!.values).toEqual([2, 1, null, null]);
		expect(data.series[1]!.values).toEqual([null, null, 2, 1]);
		// The series of records with no value is neutral and takes no slot.
		expect(chart({ x: prop('done'), series: prop('status') }).series.map((s) => s.slot)).toEqual([0, 1, 2, -1]);
		// Splitting by the category property itself is no split.
		expect(chart({ x: prop('status'), series: prop('status') }).series).toHaveLength(1);
	});

	it('folds series past the limit into "Other", keeping the biggest in natural order', () => {
		const data = chart({ x: prop('done'), series: prop('tags'), maxSeries: 2, showEmpty: false });
		expect(data.series.map((s) => s.id)).toEqual(['bug', OTHER_SERIES]);
		expect(data.series[1]).toMatchObject({ slot: -1, label: 'Other' });
		// f is both ui and bug: counted once in "Other" for ui, once under bug.
		expect(data.series[0]!.values).toEqual([2, 1]);
		expect(data.series[1]!.values).toEqual([2, 2]);
	});

	it('buckets dates and orders them in time', () => {
		const months = chart({ x: prop('due'), dateBucket: DateBucket.Month, showEmpty: false });
		expect(months.series[0]!.values).toEqual([1, 3, 1]);
		expect(months.categories[0]!.id).toBe(String(new Date(2025, 11, 1).getTime()));
		const years = chart({ x: prop('due'), dateBucket: DateBucket.Year });
		expect(years.categories.map((c) => c.label)).toEqual(['2025', '2026', 'No value']);
		expect(years.series[0]!.values).toEqual([1, 4, 1]);
	});

	it('orders number categories numerically', () => {
		expect(chart({ x: prop('points'), showEmpty: false }).categories.map((c) => c.id)).toEqual([
			'1',
			'3',
			'5',
			'8',
			'13',
		]);
	});

	it('sorts by value and reports categories cut by the limit', () => {
		const desc = chart({ x: prop('status'), y: prop('points'), sort: ChartSort.ValueDesc });
		expect(desc.categories.map((c) => c.id)).toEqual(['done', 'todo', '__empty__', 'doing']);
		expect(desc.series[0]!.values).toEqual([13, 9, 5, 3]);
		const asc = chart({ x: prop('status'), y: prop('points'), sort: ChartSort.ValueAsc, maxCategories: 2 });
		expect(asc.categories.map((c) => c.id)).toEqual(['doing', '__empty__']);
		expect(asc.truncated).toBe(2);
	});

	it('names reference categories through the property', () => {
		const owner: PropertySpec<any> = {
			key: 'owner',
			kind: PropertyKind.Reference,
			name: 'Owner',
			search: () => [],
			resolve: (ids) => ids.map((id) => ({ id, name: id === 'u1' ? 'Zed' : 'Amy' })),
		};
		const data = buildChart({
			records: [{ owner: ['u1'] }, { owner: ['u2'] }, { owner: ['u1'] }, { owner: [] }],
			x: owner,
			labels,
		});
		expect(data.categories.map((c) => c.label)).toEqual(['Amy', 'Zed', 'No value']);
		expect(data.series[0]!.values).toEqual([1, 2, 1]);
	});
});

describe('chart helpers', () => {
	it('measures plain and stacked extents', () => {
		const data = chart({ x: prop('done'), series: prop('status'), showEmpty: false });
		expect(chartExtent(data)).toEqual({ min: 0, max: 2 });
		expect(chartExtent(data, true)).toEqual({ min: 0, max: 3 });
	});

	it('makes pie slices from positive values and folds the smallest', () => {
		const data = chart({ x: prop('status') });
		expect(chartSlices(data, 'Other').map((s) => [s.id, s.value, s.slot])).toEqual([
			['todo', 2, 0],
			['doing', 1, 1],
			['done', 2, 2],
			['__empty__', 1, 3],
		]);
		expect(chartSlices(data, 'Other', 3).map((s) => [s.id, s.value, s.slot])).toEqual([
			['todo', 2, 0],
			['done', 2, 1],
			[OTHER_SERIES, 2, -1],
		]);
	});

	it('finds the start of each span and labels it', () => {
		const t = new Date(2026, 4, 14, 15).getTime(); // Thursday
		expect(new Date(bucketStart(t, DateBucket.Day))).toEqual(new Date(2026, 4, 14));
		expect(new Date(bucketStart(t, DateBucket.Week))).toEqual(new Date(2026, 4, 11));
		expect(new Date(bucketStart(t, DateBucket.Month))).toEqual(new Date(2026, 4, 1));
		expect(new Date(bucketStart(t, DateBucket.Quarter))).toEqual(new Date(2026, 3, 1));
		expect(new Date(bucketStart(t, DateBucket.Year))).toEqual(new Date(2026, 0, 1));
		expect(bucketLabel(bucketStart(t, DateBucket.Quarter), DateBucket.Quarter)).toBe('Q2 2026');
		expect(bucketLabel(bucketStart(t, DateBucket.Month), DateBucket.Month, { locale: 'en-US' })).toBe('May 2026');
	});

	it('shortens big numbers', () => {
		expect([0, 1284, 12_940, 4_200_000, 2.456, -15_000].map(compactNumber)).toEqual([
			'0',
			'1,284',
			'12.9K',
			'4.2M',
			'2.46',
			'-15K',
		]);
	});
});

describe('normalizeChart', () => {
	it('fills defaults and drops properties that cannot be charted', () => {
		expect(normalizeChart(undefined, properties)).toMatchObject({ xKey: 'status', yKey: undefined, stacked: true });
		expect(normalizeChart({ xKey: 'name', yKey: 'status', seriesKey: 'status' }, properties)).toMatchObject({
			xKey: 'status',
			yKey: undefined,
			seriesKey: undefined,
		});
		expect(normalizeChart({ xKey: 'due', yKey: 'points', seriesKey: 'tags' }, properties)).toMatchObject({
			xKey: 'due',
			yKey: 'points',
			seriesKey: 'tags',
		});
	});
});
