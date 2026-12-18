import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, makeStore, render, withStore } from '../test/dom';
import { DragModifier, ViewKind } from '../types/enums';
import type { DropTarget } from '../types/lifecycle';
import { GridView } from './grid-view';
import { ListView } from './list-view';

afterEach(cleanup);

/** jsdom has no DataTransfer: a stand-in with the parts the grid and hosts use. */
function transfer(types: string[] = []) {
	const data: Record<string, string> = {};
	return {
		types,
		setData: (type: string, value: string) => {
			data[type] = value;
		},
		getData: (type: string) => data[type] ?? '',
		data,
	};
}

function fire(target: Element, type: string, init: MouseEventInit & { dataTransfer?: unknown } = {}) {
	const { dataTransfer, ...rest } = init;
	const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...rest });
	if (dataTransfer) Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
	act(() => {
		target.dispatchEvent(event);
	});
	return event;
}

const list = { views: { initial: [{ id: 'v', name: 'V', kind: ViewKind.List }] } };

describe('native drag out', () => {
	const mountList = (extra: object = {}) => {
		const dragged: string[][] = [];
		const made = makeStore({
			...list,
			features: { rowReorder: false },
			lifecycle: {
				onRecordDragStart: (records, dt) => {
					dragged.push(records.map((r) => r.id));
					dt.setData('text/plain', records.map((r) => r.name).join('\n'));
				},
			},
			...extra,
		});
		const el = render(withStore(made.store, <ListView />));
		const row = (i: number) => el.querySelectorAll<HTMLElement>('.fg-list-row')[i]!;
		return { ...made, el, row, dragged };
	};

	it('drags a record, or the selection it is part of, carrying what the host puts on it', () => {
		const { row, dragged, store } = mountList();
		fire(row(1), 'pointerdown');
		expect(row(1).draggable).toBe(true);
		const dt = transfer();
		fire(row(1), 'dragstart', { dataTransfer: dt });
		expect(dragged).toEqual([['b']]);
		expect(dt.data['text/plain']).toBe(store.getRecord('b')!.name);
		fire(row(1), 'dragend');
		expect(!!row(1).draggable).toBe(false);

		act(() => store.setSelection(['b', 'c']));
		fire(row(2), 'pointerdown');
		fire(row(2), 'dragstart', { dataTransfer: transfer() });
		expect(dragged[1]).toEqual(['b', 'c']);
	});

	it('cancels when the host returns false, and leaves a reordering list to its own drag', () => {
		const cancelled = mountList({ lifecycle: { onRecordDragStart: () => false } });
		fire(cancelled.row(0), 'pointerdown');
		expect(fire(cancelled.row(0), 'dragstart', { dataTransfer: transfer() }).defaultPrevented).toBe(true);
		cleanup();

		const reordering = mountList({ features: {} });
		fire(reordering.row(0), 'pointerdown');
		expect(!!reordering.row(0).draggable).toBe(false);
		// The modifier still starts one.
		fire(reordering.row(0), 'pointerdown', { altKey: true });
		expect(reordering.row(0).draggable).toBe(true);
	});

	it('needs the modifier on grid cells, which keep cell navigation otherwise', () => {
		const { store } = makeStore({
			features: { externalDrag: { modifier: DragModifier.Meta } },
			lifecycle: { onRecordDragStart: () => {} },
		});
		const el = render(withStore(store, <GridView />));
		const row = el.querySelectorAll<HTMLElement>('.fg-body > .fg-row[data-line]')[2]!;
		const cell = row.querySelector('[data-key="points"]')!;
		fire(cell, 'pointerdown');
		expect(!!row.draggable).toBe(false);
		fire(cell, 'pointerdown', { metaKey: true });
		fire(cell, 'mousedown', { metaKey: true });
		expect(row.draggable).toBe(true);
		// The press went to the drag, not to the cursor.
		expect(store.getState().activeCell).toBeNull();
	});
});

describe('native drops', () => {
	const mountDrops = (features: object = {}) => {
		const onRecord: DropTarget[] = [];
		const outside: DropTarget[] = [];
		const made = makeStore({
			...list,
			features,
			lifecycle: {
				onRecordDrop: (target) => void onRecord.push(target),
				onExternalDrop: (_dt, target) => void outside.push(target),
			},
		});
		const el = render(withStore(made.store, <ListView />));
		return { ...made, el, onRecord, outside };
	};

	it('drop on a record or into the view, marking where it would land', () => {
		const { el, onRecord, outside } = mountDrops();
		const row = el.querySelectorAll<HTMLElement>('.fg-list-row')[3]!;
		const files = transfer(['Files']);
		expect(fire(row, 'dragover', { dataTransfer: files }).defaultPrevented).toBe(true);
		expect(row.hasAttribute('data-drop-target')).toBe(true);
		fire(row, 'drop', { dataTransfer: files });
		expect(onRecord).toEqual([{ recordId: 'd', groupId: undefined }]);
		expect(row.hasAttribute('data-drop-target')).toBe(false);

		const root = el.querySelector<HTMLElement>('.fg-list')!;
		fire(root, 'dragover', { dataTransfer: files });
		expect(root.hasAttribute('data-drop-target')).toBe(true);
		fire(root, 'drop', { dataTransfer: files });
		expect(outside).toEqual([{ groupId: undefined }]);
	});

	it('only accept the listed types, and stop with the feature', () => {
		const { el, onRecord } = mountDrops({ externalDrag: { accept: ['Files'] } });
		const row = el.querySelectorAll<HTMLElement>('.fg-list-row')[0]!;
		expect(fire(row, 'dragover', { dataTransfer: transfer(['text/plain']) }).defaultPrevented).toBe(false);
		fire(row, 'drop', { dataTransfer: transfer(['text/plain']) });
		expect(onRecord).toEqual([]);
		cleanup();

		const off = mountDrops({ externalDrag: false });
		const offRow = off.el.querySelectorAll<HTMLElement>('.fg-list-row')[0]!;
		expect(fire(offRow, 'dragover', { dataTransfer: transfer(['Files']) }).defaultPrevented).toBe(false);
	});

	it('name the group of a header it is dropped on', () => {
		const onRecord: DropTarget[] = [];
		const { store } = makeStore({
			views: {
				initial: [
					{
						id: 'v',
						name: 'V',
						kind: ViewKind.List,
						groupBy: { key: 'status', collapsed: [], hidden: [], order: [] },
					},
				],
			},
			lifecycle: { onRecordDrop: (target) => void onRecord.push(target) },
		});
		const el = render(withStore(store, <ListView />));
		const header = el.querySelector<HTMLElement>('[data-group-header]')!;
		fire(header, 'drop', { dataTransfer: transfer(['Files']) });
		expect(onRecord).toEqual([{ groupId: header.dataset.groupHeader }]);
	});
});
