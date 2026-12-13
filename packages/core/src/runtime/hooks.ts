import { createContext, useContext, useRef, useSyncExternalStore } from 'react';
import type { GridCtx } from '../types/context';
import type { GridState, GridStore } from './store';

export const StoreContext = createContext<GridStore<any> | null>(null);

export function useGridStore<TRecord = any>(): GridStore<TRecord> {
	const store = useContext(StoreContext);
	if (!store) throw new Error('[fancy-grid] hook used outside <FancyGrid>');
	return store as GridStore<TRecord>;
}

/** Subscribe to the whole state of a store. */
export function useStoreState<TRecord>(store: GridStore<TRecord>): GridState<TRecord> {
	return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Subscribe to a slice; re-renders only when `isEqual` says it changed. */
export function useGridSelector<TRecord, TSlice>(
	selector: (state: GridState<TRecord>, store: GridStore<TRecord>) => TSlice,
	isEqual: (a: TSlice, b: TSlice) => boolean = Object.is
): TSlice {
	const store = useGridStore<TRecord>();
	const cache = useRef<{ value: TSlice } | null>(null);
	const get = () => {
		const next = selector(store.getState(), store);
		if (cache.current && isEqual(cache.current.value, next)) return cache.current.value;
		cache.current = { value: next };
		return next;
	};
	return useSyncExternalStore(store.subscribe, get, get);
}

/** The live grid context, re-rendering the caller on every state change. */
export function useGrid<TRecord = any>(): GridCtx<TRecord> {
	const store = useGridStore<TRecord>();
	useStoreState(store);
	return store.ctx;
}
