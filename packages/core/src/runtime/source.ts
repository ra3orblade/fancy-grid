/**
 * Source adapters: one internal contract over memory and remote sources.
 */

import { runGroups, runQuery, selectRecords } from '../engine/query';
import { moveIds } from '../engine/sort';
import { InsertPlacement, RecordChangeKind, SourceKind } from '../types/enums';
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

export function createAdapter<TRecord>(source: DataSource<TRecord>, env: AdapterEnv<TRecord>): SourceAdapter<TRecord> {
	if (source.kind === SourceKind.Memory) return createMemoryAdapter(source, env);
	// Remote and Custom share the contract; read through `current` so a new
	// config object with the same kind is picked up without a refetch.
	let current = source;
	const adapter: SourceAdapter<TRecord> = {
		sync: false,
		pageSize: source.pageSize ?? 100,
		getId: (r) => current.getId(r),
		query: (query, signal) => current.query(query, { signal }),
		adopt: (next) => {
			if (next.kind !== SourceKind.Memory) current = next;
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
