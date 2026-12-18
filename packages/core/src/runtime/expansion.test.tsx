import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Task, tasks } from '../engine/fixtures';
import { buildLines } from '../engine/lines';
import { cleanup, click, makeStore, press, render, withStore } from '../test/dom';
import { LineKind, ViewKind } from '../types/enums';
import { GridView } from './grid-view';
import { ListView } from './list-view';

afterEach(cleanup);

const reply = (id: string, name: string): Task => ({
	id,
	name,
	status: null,
	tags: [],
	points: null,
	due: null,
	done: false,
});
/** "a" is a thread with two replies. */
const replies: Record<string, Task[]> = { a: [reply('a1', 'Re: first'), reply('a2', 'Re: second')] };

describe('buildLines with expansion', () => {
	const getId = (t: Task) => t.id;
	const expansion = (expanded: string[], detail = true) => ({
		expanded: new Set(expanded),
		detail,
		children: (t: Task) => replies[t.id] ?? [],
		canExpand: (t: Task) => t.id === 'a' || t.id === 'b',
	});

	it('puts the detail, then the children, under an open record', () => {
		const lines = buildLines({ getId, records: tasks.slice(0, 3), expansion: expansion(['a']) });
		expect(lines.map((l) => [l.kind, l.id])).toEqual([
			[LineKind.Record, 'a'],
			[LineKind.Detail, 'a::detail'],
			[LineKind.Record, 'a>a1'],
			[LineKind.Record, 'a>a2'],
			[LineKind.Record, 'b'],
			[LineKind.Record, 'c'],
		]);
		const [a, , a1, , b, c] = lines as never as Record<string, unknown>[];
		expect([a!.expanded, b!.expanded, c!.expanded]).toEqual([true, false, undefined]);
		expect(a1).toMatchObject({ recordId: 'a1', depth: 1, parentId: 'a', recordIndex: 1 });
		expect(b!.recordIndex).toBe(3);
	});

	it('keeps group ids in grouped views and leaves lines alone without expansion', () => {
		const byGroup = new Map([['g', tasks.slice(0, 2)]]);
		const groups = [{ id: 'g', value: 'g', count: 2 }];
		const lines = buildLines({ getId, groups, byGroup, expansion: expansion(['a'], false) });
		expect(lines.map((l) => l.id)).toEqual(['__group__g', 'g::a', 'g::a>a1', 'g::a>a2', 'g::b']);
		expect(lines[2]).toMatchObject({ groupId: 'g', depth: 1 });
		expect(Object.keys(buildLines({ getId, records: tasks.slice(0, 1) })[0]!)).not.toContain('expanded');
	});
});

describe('rows open in place', () => {
	const config = (extra: object = {}) => ({
		views: {
			expansion: {
				render: (t: Task) => <p className="log">log of {t.name}</p>,
				getChildren: (t: Task) => replies[t.id] ?? [],
			},
		},
		...extra,
	});
	const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.fg-body > .fg-row')];

	it('opens from the disclosure in the primary cell, with the detail and indented, read-only children', () => {
		const { store } = makeStore(config());
		const el = render(withStore(store, <GridView />));
		const disclosures = el.querySelectorAll('.fg-row[data-line] [data-primary] .fg-disclosure');
		expect(disclosures).toHaveLength(tasks.length);
		click(disclosures[0]!);
		expect(store.view.expanded).toEqual(['a']);
		expect(el.querySelector('.fg-detail .log')!.textContent).toBe(`log of ${tasks[0]!.name}`);
		const children = rows(el).filter((r) =>
			r.querySelector('.fg-tree')?.getAttribute('style')?.includes('--fg-depth: 1')
		);
		expect(children.map((r) => r.querySelector('[data-primary]')!.textContent)).toEqual([
			'Re: first',
			'Re: second',
		]);
		expect(el.querySelector('.fg-row[aria-expanded="true"]')).not.toBeNull();
		// Children: no checkbox, no editing, no disclosure.
		expect(children[0]!.querySelector('.fg-row-check')).toBeNull();
		expect(children[0]!.querySelector('.fg-disclosure')).toBeNull();
		expect(store.canEdit(replies.a![0]!, 'name')).toBe(false);
		expect(store.getRecord('a1')!.name).toBe('Re: first');
		click(el.querySelector('.fg-disclosure[aria-expanded="true"]')!);
		expect(store.view.expanded).toEqual([]);
		expect(el.querySelector('.fg-detail')).toBeNull();
	});

	it('Alt+arrows open and close a row, and climb from a child to its parent', () => {
		const { store } = makeStore(config());
		const el = render(withStore(store, <GridView />));
		const grid = el.querySelector('.fg-grid')!;
		act(() => store.setActiveCell({ recordId: 'a', key: 'points' }));
		press(grid, 'ArrowRight', { altKey: true });
		expect(store.isExpanded('a')).toBe(true);
		press(grid, 'ArrowDown');
		expect(store.getState().activeCell?.recordId).toBe('a1');
		press(grid, 'ArrowLeft', { altKey: true });
		expect(store.getState().activeCell).toMatchObject({ recordId: 'a', key: 'points' });
		press(grid, 'ArrowLeft', { altKey: true });
		expect(store.isExpanded('a')).toBe(false);
	});

	it('only expands what canExpand allows; children alone need some to open', () => {
		const { store } = makeStore({ views: { expansion: { getChildren: (t: Task) => replies[t.id] ?? [] } } });
		const el = render(withStore(store, <GridView />));
		expect(el.querySelectorAll('.fg-disclosure')).toHaveLength(1);
		// The others keep their indent, so titles line up.
		expect(el.querySelectorAll('[data-primary] .fg-tree')).toHaveLength(tasks.length);
	});

	it('works in the list layout and disappears with the feature', () => {
		const { store } = makeStore(
			config({ views: { ...config().views, initial: [{ id: 'v', name: 'V', kind: ViewKind.List }] } })
		);
		const el = render(withStore(store, <ListView />));
		click(el.querySelectorAll('.fg-list-row .fg-disclosure')[1]!);
		expect(el.querySelector('.fg-detail .log')!.textContent).toBe(`log of ${tasks[1]!.name}`);
		cleanup();

		const off = makeStore(config({ features: { rowExpansion: false } }));
		const offEl = render(withStore(off.store, <GridView />));
		expect(offEl.querySelector('.fg-tree')).toBeNull();
		off.store.toggleExpanded('a');
		expect(off.store.view.expanded).toBeUndefined();
	});
});
