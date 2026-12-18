/**
 * Graph data: records are nodes; link properties supply the edges. A reference
 * to another record of the view links the two directly; any other value (an
 * option, an object outside the view) becomes a node the records sharing it
 * connect to.
 */

import { GraphNodeKind, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { GraphData, GraphEdge, GraphLegendItem, GraphNode } from '../types/viz';
import { isOffered } from './columns';
import { getValue, resolveOptions, toIdList } from './values';

const LINK_KINDS = [PropertyKind.Reference, PropertyKind.Select, PropertyKind.MultiSelect];

/** Properties whose values can link records. */
export function graphLinkProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && LINK_KINDS.includes(p.kind));
}

/** Properties that can colour the nodes. */
export function graphColorProperties<TRecord = any>(properties: PropertySpec<TRecord>[]): PropertySpec<TRecord>[] {
	return properties.filter((p) => isOffered(p) && p.kind === PropertyKind.Select);
}

/** Link properties a new graph starts with: references, or every option property when there are none. */
export function defaultLinkKeys(properties: PropertySpec[]): string[] {
	const all = graphLinkProperties(properties);
	const references = all.filter((p) => p.kind === PropertyKind.Reference);
	return (references.length ? references : all).map((p) => p.key);
}

export const recordNodeId = (recordId: string): string => `r:${recordId}`;
export const valueNodeId = (key: string, valueId: string): string => `v:${key}:${valueId}`;

/** Slots of the palette; options past the eighth stay neutral. */
const SLOTS = 8;

export interface GraphInput<TRecord = any> {
	records: TRecord[];
	getId: (record: TRecord) => string;
	title: (record: TRecord) => string;
	links: PropertySpec<TRecord>[];
	color?: PropertySpec<TRecord>;
	ctx?: any;
}

export function buildGraph<TRecord>(input: GraphInput<TRecord>): GraphData {
	const { records, getId, title, links, color, ctx } = input;
	const nodes = new Map<string, GraphNode>();
	const edges: GraphEdge[] = [];
	const seen = new Set<string>();

	const colorOptions = color ? resolveOptions(color, ctx) : [];
	const slotOf = (optionId: string | undefined): number => {
		const index = optionId === undefined ? -1 : colorOptions.findIndex((o) => o.id === optionId);
		return index >= 0 && index < SLOTS ? index : -1;
	};

	const recordIds = new Set<string>();
	for (const record of records) {
		const id = getId(record);
		recordIds.add(id);
		nodes.set(recordNodeId(id), {
			id: recordNodeId(id),
			kind: GraphNodeKind.Record,
			label: title(record),
			recordId: id,
			slot: color ? slotOf(toIdList(getValue(record, color))[0]) : -1,
			degree: 0,
		});
	}

	const connect = (source: string, target: string, key: string) => {
		if (source === target) return;
		const pair = source < target ? `${source}|${target}` : `${target}|${source}`;
		if (seen.has(pair)) return;
		seen.add(pair);
		edges.push({ source, target, key });
		nodes.get(source)!.degree += 1;
		nodes.get(target)!.degree += 1;
	};

	for (const property of links) {
		// Names of the values this property points at, looked up once.
		const wanted = new Set<string>();
		const perRecord: Array<[string, string[]]> = [];
		for (const record of records) {
			const ids = toIdList(getValue(record, property));
			if (!ids.length) continue;
			perRecord.push([getId(record), ids]);
			for (const id of ids) if (property.kind !== PropertyKind.Reference || !recordIds.has(id)) wanted.add(id);
		}
		const names = new Map<string, string>();
		if (property.kind === PropertyKind.Reference) {
			for (const item of property.resolve([...wanted], ctx)) names.set(item.id, item.name);
		} else {
			for (const option of resolveOptions(property, ctx)) names.set(option.id, option.name);
		}

		for (const [recordId, ids] of perRecord) {
			const source = recordNodeId(recordId);
			for (const id of ids) {
				if (property.kind === PropertyKind.Reference && recordIds.has(id)) {
					connect(source, recordNodeId(id), property.key);
					continue;
				}
				const target = valueNodeId(property.key, id);
				if (!nodes.has(target)) {
					nodes.set(target, {
						id: target,
						kind: GraphNodeKind.Value,
						label: names.get(id) ?? id,
						slot: color && property.key === color.key ? slotOf(id) : -1,
						degree: 0,
					});
				}
				connect(source, target, property.key);
			}
		}
	}

	const used = new Set<number>();
	for (const node of nodes.values()) if (node.slot >= 0) used.add(node.slot);
	const legend: GraphLegendItem[] = colorOptions
		.map((option, slot) => ({ slot, label: option.name }))
		.filter((item) => used.has(item.slot));

	return { nodes: [...nodes.values()], edges, legend };
}

/** Ids of the nodes one step away from `id`, itself included. */
export function neighbours(data: Pick<GraphData, 'edges'>, id: string): Set<string> {
	const out = new Set<string>([id]);
	for (const edge of data.edges) {
		if (edge.source === id) out.add(edge.target);
		else if (edge.target === id) out.add(edge.source);
	}
	return out;
}
