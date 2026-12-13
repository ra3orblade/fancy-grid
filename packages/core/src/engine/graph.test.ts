import { describe, expect, it } from 'vitest';
import { GraphNodeKind, PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';
import { properties as taskProperties } from './fixtures';
import { buildGraph, defaultLinkKeys, graphColorProperties, graphLinkProperties, neighbours } from './graph';
import { normalizeGraph } from './view';

interface Item {
	id: string;
	name: string;
	status: string | null;
	owner: string[];
	blockedBy: string[];
}

const status: PropertySpec<Item> = {
	key: 'status',
	kind: PropertyKind.Select,
	name: 'Status',
	options: [
		{ id: 'todo', name: 'To do' },
		{ id: 'done', name: 'Done' },
	],
};
const owner: PropertySpec<Item> = {
	key: 'owner',
	kind: PropertyKind.Reference,
	name: 'Owner',
	search: () => [],
	resolve: (ids) => ids.map((id) => ({ id, name: id.toUpperCase() })),
};
const blockedBy: PropertySpec<Item> = { ...owner, key: 'blockedBy', name: 'Blocked by' };
const properties = [
	{ key: 'name', kind: PropertyKind.Text, name: 'Name', primary: true } as PropertySpec<Item>,
	status,
	owner,
	blockedBy,
];

const items: Item[] = [
	{ id: 'a', name: 'A', status: 'todo', owner: ['ann'], blockedBy: [] },
	{ id: 'b', name: 'B', status: 'done', owner: ['ann'], blockedBy: ['a'] },
	{ id: 'c', name: 'C', status: null, owner: [], blockedBy: ['a', 'b', 'c', 'gone'] },
];
const graph = (links: PropertySpec<Item>[], color?: PropertySpec<Item>) =>
	buildGraph({ records: items, getId: (r) => r.id, title: (r) => r.name, links, color });

describe('graph properties', () => {
	it('links through references and options; colours by single-select', () => {
		expect(graphLinkProperties(properties).map((p) => p.key)).toEqual(['status', 'owner', 'blockedBy']);
		expect(graphColorProperties(properties).map((p) => p.key)).toEqual(['status']);
		expect(defaultLinkKeys(properties)).toEqual(['owner', 'blockedBy']);
		// Without references, options are what there is to link by.
		expect(defaultLinkKeys(taskProperties)).toEqual(['status', 'tags']);
	});
});

describe('buildGraph', () => {
	it('makes a node per record even without links', () => {
		const data = graph([]);
		expect(data.nodes.map((n) => [n.id, n.kind, n.label, n.degree])).toEqual([
			['r:a', GraphNodeKind.Record, 'A', 0],
			['r:b', GraphNodeKind.Record, 'B', 0],
			['r:c', GraphNodeKind.Record, 'C', 0],
		]);
		expect(data.edges).toEqual([]);
	});

	it('links records that reference each other, skipping self links', () => {
		const data = graph([blockedBy]);
		expect(data.edges.map((e) => `${e.source}>${e.target}`)).toEqual([
			'r:b>r:a',
			'r:c>r:a',
			'r:c>r:b',
			'r:c>v:blockedBy:gone',
		]);
		// A reference outside the view becomes its own node.
		expect(data.nodes.at(-1)).toMatchObject({
			id: 'v:blockedBy:gone',
			kind: GraphNodeKind.Value,
			label: 'GONE',
			degree: 1,
		});
		expect(data.nodes.find((n) => n.id === 'r:a')!.degree).toBe(2);
	});

	it('connects records through a shared value', () => {
		const data = graph([owner, status]);
		expect(data.nodes.filter((n) => n.kind === GraphNodeKind.Value).map((n) => [n.id, n.label, n.degree])).toEqual([
			['v:owner:ann', 'ANN', 2],
			['v:status:todo', 'To do', 1],
			['v:status:done', 'Done', 1],
		]);
		expect(data.edges).toHaveLength(4);
	});

	it('does not repeat an edge two properties agree on', () => {
		const both = graph([blockedBy, { ...blockedBy, name: 'Again' }]);
		expect(both.edges).toHaveLength(4);
	});

	it('colours records and matching value nodes by option, and lists the colours in use', () => {
		const data = graph([status], status);
		expect(data.nodes.map((n) => [n.id, n.slot])).toEqual([
			['r:a', 0],
			['r:b', 1],
			['r:c', -1],
			['v:status:todo', 0],
			['v:status:done', 1],
		]);
		expect(data.legend).toEqual([
			{ slot: 0, label: 'To do' },
			{ slot: 1, label: 'Done' },
		]);
		expect(graph([owner], status).nodes.find((n) => n.id === 'v:owner:ann')!.slot).toBe(-1);
	});

	it("finds a node's neighbours", () => {
		expect([...neighbours(graph([blockedBy]), 'r:b')].sort()).toEqual(['r:a', 'r:b', 'r:c']);
	});
});

describe('normalizeGraph', () => {
	it('defaults the links, keeps an explicit empty list and drops unknown keys', () => {
		expect(normalizeGraph(undefined, properties)).toEqual({
			linkKeys: ['owner', 'blockedBy'],
			colorKey: undefined,
			showLabels: true,
		});
		expect(normalizeGraph({ linkKeys: [] }, properties).linkKeys).toEqual([]);
		expect(
			normalizeGraph({ linkKeys: ['name', 'status'], colorKey: 'owner', showLabels: false }, properties)
		).toEqual({
			linkKeys: ['status'],
			colorKey: undefined,
			showLabels: false,
		});
	});
});
