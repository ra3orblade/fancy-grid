/**
 * Source adapters: one internal contract over memory and remote sources.
 */

import { runGroups, runQuery, selectRecords } from '../engine/query';
import { moveIds } from '../engine/sort';
import { InsertPlacement, RecordChangeKind, SourceEventKind, SourceKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type {
	AggregateRequest,
	AggregateResult,
	DataSource,
	GridQuery,
	GroupInfo,
	InsertPosition,
	MemorySource,
	QueryResult,
	RecordPatch,
	SourceEvent,
	SourceStatus,
	StoreSource,
} from '../types/source';

type MaybePromise<T> = T | Promise<T>;

export interface SourceAdapter<TRecord = any> {
	/** True when results are available synchronously (memory). */
	sync: boolean;
	pageSize: number;
	getId: (record: TRecord) => string;
	query: (query: GridQuery, signal: AbortSignal) => MaybePromise<QueryResult<TRecord>>;
	groups?: (query: GridQuery, signal: AbortSignal) => MaybePromise<GroupInfo[]>;
	aggregate?: (query: GridQuery, requests: AggregateRequest[], signal: AbortSignal) => Promise<AggregateResult[]>;
	/** Every record matching the query, ignoring paging. Memory only; used for client-side aggregates. */
	all?: (query: GridQuery) => TRecord[];
	update?: (patches: RecordPatch<TRecord>[]) => MaybePromise<void>;
	create?: (init: Partial<TRecord>, at: InsertPosition) => MaybePromise<TRecord>;
	remove?: (ids: string[]) => MaybePromise<void>;
	reorder?: (ids: string[], beforeId: string | null, groupId?: string) => MaybePromise<void>;
	subscribe?: (onEvent: (event: SourceEvent<TRecord>) => void) => () => void;
	/** Store sources: loading / error / paging state owned by the host. */
	status?: () => SourceStatus;
	/** Store sources: ask the host for the next page. */
	more?: () => void;
	/** The source keeps the manual row order (store sources with `reorder`); views then hold none. */
	ownsOrder?: boolean;
	/** Memory: adopt a new records array from config. Returns true when it changed. */
	adopt?: (source: DataSource<TRecord>) => boolean;
}

export interface AdapterEnv<TRecord> {
	getProperties: () => PropertySpec<TRecord>[];
	getSearchKeys: () => string[] | undefined;
	getCtx: () => any;
}

function randomId(): string {
	return typeof crypto !== 'undefined' && crypto.randomUUID
		? crypto.randomUUID()
		: `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function createMemoryAdapter<TRecord>(
	source: MemorySource<TRecord>,
	env: AdapterEnv<TRecord>
): SourceAdapter<TRecord> {
	let config = source;
	let records = source.records;
	const getId = (r: TRecord) => config.getId(r);
	const qenv = () => ({
		properties: env.getProperties(),
		getId,
		searchKeys: env.getSearchKeys(),
		ctx: env.getCtx(),
	});
	const commit = (next: TRecord[], kind: RecordChangeKind, ids: string[], changed?: TRecord[]) => {
		records = next;
		config.onChange?.(next, { kind, ids, records: changed });
	};
	const writable = !source.readonly;

	const adapter: SourceAdapter<TRecord> = {
		sync: true,
		pageSize: Number.MAX_SAFE_INTEGER,
		getId,
		query: (query) => runQuery(records, query, qenv()),
		groups: (query) => runGroups(records, query, qenv()),
		all: (query) => selectRecords(records, query, qenv()),
		adopt: (next) => {
			if (next.kind !== SourceKind.Memory) return false;
			config = next;
			if (next.records === records) return false;
			records = next.records;
			return true;
		},
	};

	if (writable) {
		adapter.update = (patches) => {
			const byId = new Map(patches.map((p) => [p.id, p.next]));
			commit(
				records.map((r) => byId.get(getId(r)) ?? r),
				RecordChangeKind.Update,
				patches.map((p) => p.id),
				patches.map((p) => p.next)
			);
		};
		adapter.create = (init, at) => {
			const record = config.createRecord ? config.createRecord(init) : ({ id: randomId(), ...init } as TRecord);
			const next = [...records];
			const anchor = at.anchorId ? next.findIndex((r) => getId(r) === at.anchorId) : -1;
			if (at.placement === InsertPlacement.Start) next.unshift(record);
			else if (at.placement === InsertPlacement.Before && anchor !== -1) next.splice(anchor, 0, record);
			else if (at.placement === InsertPlacement.After && anchor !== -1) next.splice(anchor + 1, 0, record);
			else next.push(record);
			commit(next, RecordChangeKind.Create, [getId(record)], [record]);
			return record;
		};
		adapter.remove = (ids) => {
			const drop = new Set(ids);
			commit(
				records.filter((r) => !drop.has(getId(r))),
				RecordChangeKind.Remove,
				ids
			);
		};
		adapter.reorder = (ids, beforeId) => {
			const order = moveIds(records.map(getId), ids, beforeId);
			const byId = new Map(records.map((r) => [getId(r), r]));
			commit(
				order.map((id) => byId.get(id)!),
				RecordChangeKind.Reorder,
				ids
			);
		};
	}
	return adapter;
}

const isPromise = (value: unknown): value is Promise<unknown> =>
	!!value && typeof (value as Promise<unknown>).then === 'function';

export function createStoreAdapter<TRecord>(
	source: StoreSource<TRecord>,
	env: AdapterEnv<TRecord>
): SourceAdapter<TRecord> {
	let current = source;
	// Results of writes the host has not confirmed yet, drawn over the snapshot.
	const patched = new Map<string, TRecord>();
	const removed = new Map<string, number>();
	let order: string[] | null = null;
	let listener: ((event: SourceEvent<TRecord>) => void) | null = null;
	let off: (() => void) | null = null;
	// One request for the next page until the store answers: layouts ask once per group.
	let asked = false;
	const emit = () => {
		asked = false;
		cached = null;
		listener?.({ kind: SourceEventKind.Invalidate });
	};
	const getId = (r: TRecord) => current.getId(r);

	// `read` runs once per group on every reload: keep its result until the
	// snapshot or a pending write changes.
	// `emit` drops it too, for a store that changes its array in place.
	let cached: { snapshot: TRecord[]; records: TRecord[] } | null = null;
	const touch = () => {
		cached = null;
	};
	// With `isEqual`: the snapshot as last read, each unchanged record kept as its earlier object.
	let kept: { snapshot: TRecord[]; records: TRecord[]; byId: Map<string, TRecord> } | null = null;
	const stable = (snapshot: TRecord[]): TRecord[] => {
		const isEqual = current.isEqual;
		if (!isEqual) {
			kept = null;
			return snapshot;
		}
		if (kept?.snapshot === snapshot) return kept.records;
		const byId = new Map<string, TRecord>();
		let same = kept?.records.length === snapshot.length;
		const records = snapshot.map((next, i) => {
			const id = getId(next);
			const previous = kept?.byId.get(id);
			const record = previous !== undefined && previous !== next && isEqual(previous, next) ? previous : next;
			byId.set(id, record);
			if (record !== kept?.records[i]) same = false;
			return record;
		});
		// Nothing changed: hand back the same array, so everything built from it can be kept too.
		const out = same ? kept!.records : records;
		kept = { snapshot, records: out, byId };
		return out;
	};
	const read = (): TRecord[] => {
		const snapshot = current.getSnapshot();
		if (cached?.snapshot === snapshot) return cached.records;
		let records = stable(snapshot);
		if (removed.size) records = records.filter((r) => !removed.has(getId(r)));
		if (patched.size) records = records.map((r) => patched.get(getId(r)) ?? r);
		if (order) {
			const rank = new Map(order.map((id, i) => [id, i]));
			const at = (r: TRecord) => rank.get(getId(r)) ?? order!.length;
			records = [...records].sort((a, b) => at(a) - at(b));
		}
		cached = { snapshot, records };
		return records;
	};
	const qenv = () => ({
		properties: env.getProperties(),
		getId,
		searchKeys: env.getSearchKeys(),
		ctx: env.getCtx(),
	});
	/** Keep an overlay until the host's promise settles; a synchronous store has already changed. */
	const until = <T>(result: T | Promise<T>, drop: () => void): T | Promise<T> => {
		const clear = () => {
			drop();
			touch();
		};
		if (!isPromise(result)) {
			clear();
			return result;
		}
		const done = () => {
			clear();
			emit();
		};
		return result.then(
			(value) => {
				done();
				return value;
			},
			(error) => {
				done();
				throw error;
			}
		) as Promise<T>;
	};

	const adapter: SourceAdapter<TRecord> = {
		sync: true,
		pageSize: Number.MAX_SAFE_INTEGER,
		getId,
		query: (query) => runQuery(read(), query, qenv()),
		groups: (query) => runGroups(read(), query, qenv()),
		all: (query) => selectRecords(read(), query, qenv()),
		status: () => current.getStatus?.() ?? {},
		ownsOrder: !!source.reorder,
		subscribe: (onEvent) => {
			listener = onEvent;
			off = current.subscribe(emit);
			return () => {
				off?.();
				off = null;
				listener = null;
			};
		},
		adopt: (next) => {
			if (next.kind !== SourceKind.Store) return false;
			const changed =
				next.getSnapshot !== current.getSnapshot ||
				next.subscribe !== current.subscribe ||
				next.getStatus !== current.getStatus ||
				next.getId !== current.getId;
			if (off && next.subscribe !== current.subscribe) {
				off();
				off = next.subscribe(emit);
			}
			current = next;
			if (changed) touch();
			return changed;
		},
	};
	if (source.loadMore) {
		adapter.more = () => {
			if (asked) return;
			asked = true;
			current.loadMore?.();
		};
	}
	if (source.update) {
		adapter.update = (patches) => {
			for (const p of patches) patched.set(p.id, p.next);
			touch();
			const clear = () => {
				for (const p of patches) if (patched.get(p.id) === p.next) patched.delete(p.id);
			};
			try {
				return until(current.update!(patches), clear);
			} catch (error) {
				clear();
				touch();
				throw error;
			}
		};
	}
	if (source.create) adapter.create = (init, at) => current.create!(init, at);
	if (source.remove) {
		adapter.remove = (ids) => {
			for (const id of ids) removed.set(id, (removed.get(id) ?? 0) + 1);
			touch();
			const clear = () => {
				for (const id of ids) {
					const left = (removed.get(id) ?? 1) - 1;
					if (left > 0) removed.set(id, left);
					else removed.delete(id);
				}
			};
			try {
				const result = current.remove!(ids);
				if (isPromise(result)) emit();
				return until(result, clear);
			} catch (error) {
				clear();
				touch();
				throw error;
			}
		};
	}
	if (source.reorder) {
		adapter.reorder = (ids, beforeId, groupId) => {
			const mine = moveIds(read().map(getId), ids, beforeId);
			order = mine;
			touch();
			const clear = () => {
				if (order === mine) order = null;
			};
			try {
				return until(current.reorder!(ids, beforeId, groupId), clear);
			} catch (error) {
				clear();
				touch();
				throw error;
			}
		};
	}
	return adapter;
}

/**
 * What a source can do: its kind and which optional methods it has. An
 * adapter is built for one shape; a config that changes it needs a new one.
 */
export function sourceShape(source: DataSource): string {
	const methods = Object.keys(source)
		.filter((key) => typeof (source as unknown as Record<string, unknown>)[key] === 'function')
		.sort();
	return [source.kind, ...methods].join(' ');
}

export function createAdapter<TRecord>(source: DataSource<TRecord>, env: AdapterEnv<TRecord>): SourceAdapter<TRecord> {
	if (source.kind === SourceKind.Memory) return createMemoryAdapter(source, env);
	if (source.kind === SourceKind.Store) return createStoreAdapter(source, env);
	// Remote and Custom share the contract; read through `current` so a new
	// config object with the same kind is picked up without a refetch.
	let current = source;
	const adapter: SourceAdapter<TRecord> = {
		sync: false,
		pageSize: source.pageSize ?? 100,
		getId: (r) => current.getId(r),
		query: (query, signal) => current.query(query, { signal }),
		adopt: (next) => {
			if (next.kind !== SourceKind.Memory && next.kind !== SourceKind.Store) current = next;
			return false;
		},
	};
	if (source.groups) adapter.groups = (query, signal) => current.groups!(query, { signal });
	if (source.aggregate)
		adapter.aggregate = (query, requests, signal) => current.aggregate!(query, requests, { signal });
	if (source.update) adapter.update = (patches) => current.update!(patches);
	if (source.create) adapter.create = (init, at) => current.create!(init, at);
	if (source.remove) adapter.remove = (ids) => current.remove!(ids);
	if (source.reorder) adapter.reorder = (ids, beforeId, groupId) => current.reorder!(ids, beforeId, groupId);
	if (source.subscribe) adapter.subscribe = (onEvent) => current.subscribe!(onEvent);
	return adapter;
}
