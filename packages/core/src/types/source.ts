/**
 * Data sources. The runtime only ever touches records through these
 * (hard rule 9). A missing mutation method switches the matching feature off.
 */

import type {
	AggregateKind,
	DateBucket,
	InsertPlacement,
	RecordChangeKind,
	SourceEventKind,
	SourceKind,
} from './enums';
import type { FilterGroup, SortRule } from './view';

export interface GridQuery {
	filter: FilterGroup;
	sorts: SortRule[];
	search: string;
	/** Property key the view is grouped by, if any. */
	groupBy?: string;
	/** Span a grouped date property is bucketed by (`GroupByState.dateBucket`). Default day. */
	dateBucket?: DateBucket;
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
	/** Board lane the record was made in (`GroupByState.laneKey`). */
	laneId?: string;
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

export interface SourceStatus {
	/** The store is fetching; the grid shows its loading state only while it has no records to draw. */
	loading?: boolean;
	error?: unknown;
	/** More records can be fetched with `loadMore`. */
	hasMore?: boolean;
}

/**
 * Records owned by the host's state library. The contract is the one
 * `useSyncExternalStore` uses, so anything that can say "here is the data"
 * and "it changed" fits: MobX, TanStack Query, Zustand, Redux, a signal.
 *
 * The grid filters, sorts, groups and aggregates the snapshot in the browser
 * and never changes it: every write goes to the methods below. While a write
 * that returned a promise is pending, the grid shows its result on top of the
 * snapshot, so the store may update optimistically or only when it resolves.
 */
export interface StoreSource<TRecord = any> {
	kind: SourceKind.Store;
	getId: (record: TRecord) => string;
	/** The records right now. Changed records must be new objects. */
	getSnapshot: () => TRecord[];
	/**
	 * For a store that hands over new objects for unchanged records (polling,
	 * a refetch): true when a new record is the same as the one it replaces
	 * (same id). The grid then keeps the old object, so its row is not drawn
	 * again. Without it, records compare by identity.
	 */
	isEqual?: (previous: TRecord, next: TRecord) => boolean;
	/** Call `onChange` whenever the snapshot or the status changed. Returns an unsubscribe function. */
	subscribe: (onChange: () => void) => () => void;
	getStatus?: () => SourceStatus;
	/**
	 * Fetch the next page into the store (used when `getStatus().hasMore`).
	 * Called once per page, for the whole list even when grouped, and not
	 * again until `subscribe` reports a change.
	 */
	loadMore?: () => void;
	update?: (patches: RecordPatch<TRecord>[]) => void | Promise<void>;
	create?: (init: Partial<TRecord>, at: InsertPosition) => TRecord | Promise<TRecord>;
	remove?: (ids: string[]) => void | Promise<void>;
	/**
	 * Move `ids` in front of `beforeId` (`null`: to the end). With this method
	 * the order of the snapshot is the row order; without it each view keeps
	 * its own manual order.
	 */
	reorder?: (ids: string[], beforeId: string | null, groupId?: string) => void | Promise<void>;
}

/** Bring your own implementation of the full contract. */
export interface CustomSource<TRecord = any> extends Omit<RemoteSource<TRecord>, 'kind'> {
	kind: SourceKind.Custom;
}

export type DataSource<TRecord = any> =
	| MemorySource<TRecord>
	| RemoteSource<TRecord>
	| StoreSource<TRecord>
	| CustomSource<TRecord>;
