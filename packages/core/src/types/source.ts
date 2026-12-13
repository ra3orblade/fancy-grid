/**
 * Data sources. The runtime only ever touches records through these
 * (hard rule 9). A missing mutation method switches the matching feature off.
 */

import type { AggregateKind, InsertPlacement, RecordChangeKind, SourceEventKind, SourceKind } from './enums';
import type { FilterGroup, SortRule } from './view';

export interface GridQuery {
	filter: FilterGroup;
	sorts: SortRule[];
	search: string;
	/** Property key the view is grouped by, if any. */
	groupBy?: string;
	/** Restrict to one group (grouped views load each group separately). */
	groupId?: string;
	/** Manual order to apply when `sorts` is empty. */
	manualOrder?: string[];
	offset: number;
	limit: number;
}

export interface QueryResult<TRecord = any> {
	records: TRecord[];
	total?: number;
	hasMore?: boolean;
}

export interface GroupInfo {
	id: string;
	/** Raw value the group stands for (option id, boolean, day start…). */
	value: any;
	count: number;
}

export interface AggregateRequest {
	key: string;
	kind: AggregateKind;
	groupId?: string;
}

export interface AggregateResult extends AggregateRequest {
	value: number | string | null;
}

export interface RecordPatch<TRecord = any> {
	id: string;
	/** Changed values keyed by property key. */
	changes: Record<string, any>;
	/** The record after the change, as computed by the grid. */
	next: TRecord;
}

export interface InsertPosition {
	placement: InsertPlacement;
	/** Reference record for Before / After. */
	anchorId?: string;
	groupId?: string;
}

export interface RecordChange<TRecord = any> {
	kind: RecordChangeKind;
	ids: string[];
	records?: TRecord[];
}

export type SourceEvent<TRecord = any> =
	| { kind: SourceEventKind.Upsert; records: TRecord[] }
	| { kind: SourceEventKind.Remove; ids: string[] }
	| { kind: SourceEventKind.Invalidate };

export interface SourceCallOptions {
	signal: AbortSignal;
}

/** Client-side source: the grid filters, sorts, groups and aggregates in the browser. */
export interface MemorySource<TRecord = any> {
	kind: SourceKind.Memory;
	records: TRecord[];
	getId: (record: TRecord) => string;
	/** Called after every mutation with the full next array. Omit for a self-contained grid. */
	onChange?: (records: TRecord[], change: RecordChange<TRecord>) => void;
	/** Build a new record for "add row". Defaults to `{ id: crypto.randomUUID(), ...init }`. */
	createRecord?: (init: Partial<TRecord>) => TRecord;
	readonly?: boolean;
}

/** Server-side source: the host runs the query. */
export interface RemoteSource<TRecord = any> {
	kind: SourceKind.Remote;
	getId: (record: TRecord) => string;
	pageSize?: number;
	query: (query: GridQuery, options: SourceCallOptions) => Promise<QueryResult<TRecord>>;
	/** Required for grouping. */
	groups?: (query: GridQuery, options: SourceCallOptions) => Promise<GroupInfo[]>;
	/** Required for the aggregates footer. */
	aggregate?: (
		query: GridQuery,
		requests: AggregateRequest[],
		options: SourceCallOptions
	) => Promise<AggregateResult[]>;
	update?: (patches: RecordPatch<TRecord>[]) => Promise<void>;
	create?: (init: Partial<TRecord>, at: InsertPosition) => Promise<TRecord>;
	remove?: (ids: string[]) => Promise<void>;
	reorder?: (ids: string[], beforeId: string | null, groupId?: string) => Promise<void>;
	/** Live updates pushed by the host. Returns an unsubscribe function. */
	subscribe?: (onEvent: (event: SourceEvent<TRecord>) => void) => () => void;
}

/** Bring your own implementation of the full contract. */
export interface CustomSource<TRecord = any> extends Omit<RemoteSource<TRecord>, 'kind'> {
	kind: SourceKind.Custom;
}

export type DataSource<TRecord = any> = MemorySource<TRecord> | RemoteSource<TRecord> | CustomSource<TRecord>;
