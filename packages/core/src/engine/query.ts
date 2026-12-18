/**
 * Run a GridQuery over an in-memory array. Backs the memory source.
 */

import type { PropertySpec } from '../types/property';
import type { GridQuery, GroupInfo, QueryResult } from '../types/source';
import { isOffered } from './columns';
import { matchFilter, matchSearch } from './filter';
import { groupIdsOf, groupRecords } from './group';
import { applyManualOrder, sortRecords } from './sort';
import { getValue, isTextKind } from './values';

export interface QueryEnv<TRecord> {
	properties: PropertySpec<TRecord>[];
	getId: (record: TRecord) => string;
	/** Keys searched; default: text-like properties plus the primary one. */
	searchKeys?: string[];
	now?: number;
	ctx?: any;
}

export function propertyMap<TRecord>(properties: PropertySpec<TRecord>[]): Map<string, PropertySpec<TRecord>> {
	return new Map(properties.map((p) => [p.key, p]));
}

/** Filter, search and order — everything except paging and group restriction. */
export function selectRecords<TRecord>(
	records: TRecord[],
	query: Pick<GridQuery, 'filter' | 'sorts' | 'search' | 'manualOrder'>,
	env: QueryEnv<TRecord>
): TRecord[] {
	const map = propertyMap(env.properties);
	const searchProps = env.searchKeys
		? env.properties.filter((p) => env.searchKeys!.includes(p.key))
		: env.properties.filter((p) => isOffered(p) && (p.primary || isTextKind(p.kind)));
	const filterEnv = { now: env.now, ctx: env.ctx };

	let out = records.filter(
		(r) => matchFilter(r, query.filter, map, filterEnv) && matchSearch(r, query.search, searchProps, env.ctx)
	);
	out = query.sorts.length
		? sortRecords(out, query.sorts, map, env.ctx)
		: applyManualOrder(out, query.manualOrder, env.getId);
	return out;
}

export function runQuery<TRecord>(records: TRecord[], query: GridQuery, env: QueryEnv<TRecord>): QueryResult<TRecord> {
	let out = selectRecords(records, query, env);
	if (query.groupBy && query.groupId !== undefined) {
		const property = propertyMap(env.properties).get(query.groupBy);
		const options = { dateBucket: query.dateBucket, now: env.now };
		if (property)
			out = out.filter((r) => groupIdsOf(getValue(r, property), property, options).includes(query.groupId!));
	}
	const page = out.slice(query.offset, query.offset + query.limit);
	return { records: page, total: out.length, hasMore: query.offset + page.length < out.length };
}

export function runGroups<TRecord>(records: TRecord[], query: GridQuery, env: QueryEnv<TRecord>): GroupInfo[] {
	const property = query.groupBy ? propertyMap(env.properties).get(query.groupBy) : undefined;
	if (!property) return [];
	return groupRecords(selectRecords(records, query, env), property, env.ctx, {
		dateBucket: query.dateBucket,
		now: env.now,
	}).groups;
}
