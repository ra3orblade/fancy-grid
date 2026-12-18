/**
 * Where a row layout (grid, list, gallery) scrolls: its own scroller, or,
 * for an auto-height grid without a max height, the page. Rows virtualise
 * either way (hard rule 5); against the page they are offset by where the
 * body sits inside the scrolling ancestor (`scrollMargin`).
 */

import {
	type Virtualizer,
	elementScroll,
	observeElementOffset,
	observeElementRect,
	observeWindowOffset,
	observeWindowRect,
	windowScroll,
} from '@tanstack/react-virtual';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import type { GridStore } from './store';

type Target = HTMLElement | Window;
type AnyVirtualizer = Virtualizer<any, any>;

const SCROLLS = /(auto|scroll|overlay)/;

/** The nearest ancestor that scrolls vertically, or the window. */
export function scrollParentOf(el: Element | null): Target {
	for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
		if (node === document.body || node === document.documentElement) break;
		if (SCROLLS.test(getComputedStyle(node).overflowY)) return node;
	}
	return window;
}

const isWindow = (target: unknown): target is Window => typeof window !== 'undefined' && target === window;

/** Rect, offset and scroll functions that work for an element or the window. */
const observeRect = (instance: AnyVirtualizer, cb: Parameters<typeof observeElementRect>[1]) =>
	isWindow(instance.scrollElement) ? observeWindowRect(instance, cb) : observeElementRect(instance, cb);
const observeOffset = (instance: AnyVirtualizer, cb: Parameters<typeof observeElementOffset>[1]) =>
	isWindow(instance.scrollElement) ? observeWindowOffset(instance, cb) : observeElementOffset(instance, cb);
const scrollTo = (offset: number, options: Parameters<typeof elementScroll>[1], instance: AnyVirtualizer) =>
	isWindow(instance.scrollElement)
		? windowScroll(offset, options, instance)
		: elementScroll(offset, options, instance);

/** Offset of `body`'s top inside `target`'s scrolled content. */
function offsetIn(body: HTMLElement, target: Target): number {
	const top = body.getBoundingClientRect().top;
	return isWindow(target) ? top + target.scrollY : top - target.getBoundingClientRect().top + target.scrollTop;
}

/**
 * Virtualizer options for a row layout plus what its rows need to know:
 * spread `options` into `useVirtualizer` (call this first, so the target is
 * known when the virtualizer mounts) and subtract `margin` from each item's
 * `start` when positioning it.
 */
export function useRowScroll<TRecord>(
	store: GridStore<TRecord>,
	scrollerRef: RefObject<HTMLElement | null>,
	bodyRef: RefObject<HTMLElement | null>
) {
	const page = store.pageScroll;
	const target = useRef<Target | null>(null);
	const [margin, setMargin] = useState(0);

	useLayoutEffect(() => {
		target.current = page ? scrollParentOf(scrollerRef.current) : null;
		if (!page) {
			setMargin(0);
			return;
		}
		const scrollEl = target.current!;
		const read = () => {
			const body = bodyRef.current;
			if (!body) return;
			const next = offsetIn(body, scrollEl);
			setMargin((prev) => (Math.abs(prev - next) < 0.5 ? prev : next));
		};
		read();
		// Content above the grid can grow or shrink; so can the page.
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null;
		observer?.observe(isWindow(scrollEl) ? document.documentElement : scrollEl);
		if (!isWindow(scrollEl) && scrollEl.firstElementChild) observer?.observe(scrollEl.firstElementChild);
		window.addEventListener('resize', read);
		return () => {
			observer?.disconnect();
			window.removeEventListener('resize', read);
		};
	}, [page, scrollerRef, bodyRef]);

	/**
	 * Back to the first row after the rows change (search, filter, sort). In
	 * page mode the page moves only if the first row has scrolled out of view.
	 */
	const toTop = () => {
		const scroller = scrollerRef.current;
		if (!page) {
			scroller?.scrollTo({ top: 0 });
			return;
		}
		const scrollEl = target.current;
		if (!scroller || !scrollEl) return;
		const top = scroller.getBoundingClientRect().top;
		const viewTop = isWindow(scrollEl) ? 0 : scrollEl.getBoundingClientRect().top;
		if (top >= viewTop) return;
		const by = top - viewTop;
		if (isWindow(scrollEl)) scrollEl.scrollBy({ top: by });
		else scrollEl.scrollTop += by;
	};

	return {
		page,
		margin,
		toTop,
		options: {
			getScrollElement: () => (page ? target.current : scrollerRef.current) as Element | null,
			observeElementRect: observeRect,
			observeElementOffset: observeOffset,
			scrollToFn: scrollTo,
			scrollMargin: margin,
		},
	};
}
