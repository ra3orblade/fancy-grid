/** DOM helpers for component tests. Not exported from the package. */

import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { type Mock, vi } from 'vitest';
import { type Task, properties, tasks } from '../engine/fixtures';
import { dndKitDrag } from '../runtime/dnd';
import { DragContext } from '../runtime/drag';
import { StoreContext } from '../runtime/hooks';
import { GridStore, registerStore } from '../runtime/store';
import { SourceKind } from '../types/enums';
import type { GridConfig } from '../types/grid-config';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom lays nothing out, so every box is 0×0 and a virtualiser would
// render no rows. Give scroll containers a viewport and everything else a size.
const SCROLLERS = '.fg-scroller, .fg-board-scroller, .fg-board-body';
for (const [name, viewport, other] of [
	['offsetWidth', 1200, 280],
	['clientWidth', 1200, 280],
	['offsetHeight', 800, 100],
	['clientHeight', 800, 100],
] as const) {
	Object.defineProperty(HTMLElement.prototype, name, {
		configurable: true,
		get(this: HTMLElement) {
			return this.matches(SCROLLERS) ? viewport : other;
		},
	});
}

const mounted: Array<{ root: Root; el: HTMLElement }> = [];

export function render(node: ReactNode): HTMLElement {
	const el = document.createElement('div');
	document.body.append(el);
	const root = createRoot(el);
	mounted.push({ root, el });
	act(() => root.render(node));
	return el;
}

/** Unmount everything `render` mounted; call from `afterEach`. */
export function cleanup(): void {
	for (const { root, el } of mounted.splice(0)) {
		act(() => root.unmount());
		el.remove();
	}
}

const memoryStorage = () => {
	const data = new Map<string, unknown>();
	return { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v) };
};

export interface Made {
	store: GridStore<Task>;
	openMenu: Mock;
	closeMenus: Mock;
	config: GridConfig<Task>;
}

/** A mounted store over the task fixtures, registered so menus can find it. */
export function makeStore(overrides: Partial<GridConfig<Task>> = {}): Made {
	const openMenu = vi.fn();
	const closeMenus = vi.fn();
	const config: GridConfig<Task> = {
		id: 'test',
		properties,
		source: { kind: SourceKind.Memory, records: tasks, getId: (t) => t.id },
		storage: memoryStorage(),
		...overrides,
	};
	const store = new GridStore<Task>(config, { openMenu, closeMenus });
	registerStore(store);
	store.mount();
	return { store, openMenu, closeMenus, config };
}

/** Provide the store, and the dnd-kit drag layer the package's `FancyGrid` carries. */
export function withStore(store: GridStore<any>, node: ReactNode): ReactNode {
	return (
		<DragContext.Provider value={dndKitDrag}>
			<StoreContext.Provider value={store}>{node}</StoreContext.Provider>
		</DragContext.Provider>
	);
}

export function click(el: Element | null | undefined): void {
	if (!el) throw new Error('click: element not found');
	act(() => {
		el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
	});
}

/** Set a controlled input or select the way a user would, so React sees the change. */
export function change(el: Element | null | undefined, value: string): void {
	if (!el) throw new Error('change: element not found');
	const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
	act(() => {
		if (setter) setter.call(el, value);
		else (el as HTMLInputElement).value = value;
		el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
	});
}

export function press(el: Element | null | undefined, key: string, init: KeyboardEventInit = {}): void {
	if (!el) throw new Error('press: element not found');
	act(() => {
		el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
	});
}

/** First element under `root` matching `selector` whose trimmed text equals `text`. */
export function byText(root: ParentNode, selector: string, text: string): HTMLElement | undefined {
	return [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.trim() === text);
}

export const texts = (root: ParentNode, selector: string): string[] =>
	[...root.querySelectorAll(selector)].map((el) => el.textContent?.trim() ?? '');
