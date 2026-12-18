import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, makeStore, render, withStore } from '../test/dom';
import { GridIcon, PropertyKind, RowHeight, SortDirection } from '../types/enums';
import { GridView } from './grid-view';
import { DEFAULT_METRICS, metricsTokens, resolveMetrics } from './metrics';

afterEach(cleanup);

type Overrides = Parameters<typeof makeStore>[0];

function mount(overrides: Overrides = {}) {
	const made = makeStore(overrides);
	const el = render(withStore(made.store, <GridView />));
	return { ...made, el };
}

const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')];

describe('metrics', () => {
	it('merge with the defaults key by key', () => {
		const m = resolveMetrics({
			rowHeights: { [RowHeight.Short]: 28 },
			columnWidth: { kinds: { [PropertyKind.Text]: 90 } },
		});
		expect(m.rowHeights).toEqual({ ...DEFAULT_METRICS.rowHeights, [RowHeight.Short]: 28 });
		expect(m.columnWidth.kinds[PropertyKind.Text]).toBe(90);
		expect(m.columnWidth.kinds[PropertyKind.Number]).toBe(DEFAULT_METRICS.columnWidth.kinds[PropertyKind.Number]);
		expect(m.headerHeight).toBe(DEFAULT_METRICS.headerHeight);
	});

	it('become the tokens the stylesheet reads', () => {
		const tokens = metricsTokens(resolveMetrics({ headerHeight: 30 }), RowHeight.Short) as Record<string, string>;
		expect(tokens['--fg-head-height']).toBe('30px');
		expect(tokens['--fg-row-height']).toBe(`${DEFAULT_METRICS.rowHeights[RowHeight.Short]}px`);
	});

	it('size the rows, gutter and columns of the grid', () => {
		const { el, store } = mount({
			chrome: {
				metrics: {
					rowHeights: { [RowHeight.Short]: 24 },
					gutterWidth: 30,
					columnWidth: { default: 111, kinds: { [PropertyKind.Number]: 77 } },
				},
			},
		});
		const [first, second] = rows(el);
		expect(first!.style.height).toBe('24px');
		expect(second!.style.transform).toBe('translateY(24px)');
		expect(el.querySelector<HTMLElement>('.fg-body .fg-gutter')!.style.width).toBe('30px');
		const width = (key: string) => store.layout.columns.find((c) => c.key === key)!.width;
		expect(width('points')).toBe(77);
		expect(width('tags')).toBe(111);
	});
});

describe('icons', () => {
	const Mark = (name: string) => (props: { size?: number | string }) => <svg data-icon={name} width={props.size} />;

	it('replace built-in glyphs by role, and a property icon by its kind', () => {
		const { el, store } = mount({
			icons: {
				[GridIcon.SortAsc]: { icon: Mark('up') },
				[GridIcon.KindNumber]: { icon: Mark('hash'), size: 20 },
				[GridIcon.HeaderTail]: { icon: Mark('tail') },
			},
		});
		act(() => store.setSorts([{ id: 's', key: 'points', direction: SortDirection.Asc }]));
		const head = (key: string) => el.querySelector<HTMLElement>(`.fg-head-cell[data-key="${key}"]`)!;
		expect(head('points').querySelector('.fg-head-sort [data-icon="up"]')).not.toBeNull();
		expect(head('points').querySelector('.fg-icon [data-icon="hash"]')?.getAttribute('width')).toBe('20');
		expect(el.querySelector('.fg-head-add [data-icon="tail"]')).not.toBeNull();
		// Roles the host leaves out keep the default set.
		expect(head('name').querySelector('.fg-icon svg:not([data-icon])')).not.toBeNull();
	});
});
