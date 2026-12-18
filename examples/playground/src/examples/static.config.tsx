/**
 * Example 7 — static tables: `presets.staticTable()` turns a grid into a
 * small read-only table inside a document. No toolbar, gutter, selection
 * or editing; as tall as its rows; columns fill the width; text can be
 * selected and copied.
 */

import { FancyGrid, HeaderClick, PropertyKind, SourceKind, defineGrid, presets } from '@react-fancy-grid/core';
import type { ReactNode } from 'react';

interface Dependency {
	id: string;
	name: string;
	version: string;
	path: string;
	size: number;
}

const dependencies: Dependency[] = [
	{
		id: 'd1',
		name: '@tanstack/react-virtual',
		version: '3.13.12',
		path: 'node_modules/@tanstack/react-virtual',
		size: 42,
	},
	{ id: 'd2', name: '@dnd-kit/core', version: '6.3.1', path: 'node_modules/@dnd-kit/core', size: 48 },
	{ id: 'd3', name: 'd3-force', version: '3.0.0', path: 'node_modules/d3-force', size: 16 },
	{ id: 'd4', name: 'pixi.js', version: '8.9.2', path: 'node_modules/pixi.js', size: 410 },
	{
		id: 'd5',
		name: '@phosphor-icons/react',
		version: '2.1.10',
		path: 'node_modules/@phosphor-icons/react',
		size: 115,
	},
];

export const staticGrid = defineGrid<Dependency>({
	id: 'static',
	description: 'presets.staticTable(): small read-only tables in a document.',
	...presets.staticTable(),
	properties: [
		{ key: 'name', kind: PropertyKind.Text, name: 'Package', primary: true, width: { flex: 2 } },
		{ key: 'version', kind: PropertyKind.Text, name: 'Version', width: { default: 120 } },
		{ key: 'path', kind: PropertyKind.Text, name: 'Path', width: { flex: 3 } },
		{ key: 'size', kind: PropertyKind.Number, name: 'Size (KB)', width: { default: 110 } },
	],
	source: { kind: SourceKind.Memory, records: dependencies, getId: (d) => d.id, readonly: true },
});

interface Check {
	id: string;
	rule: string;
	status: string;
	hits: number;
}

/** A second table with an override: sorting back on, a fixed-width column among flexing ones. */
export const checksGrid = defineGrid<Check>({
	id: 'static-checks',
	...presets.staticTable({ features: { sorting: { headerClick: HeaderClick.Sort, multi: false } } }),
	properties: [
		{ key: 'rule', kind: PropertyKind.Text, name: 'Rule', primary: true },
		{ key: 'status', kind: PropertyKind.Text, name: 'Status', width: { default: 140 } },
		{ key: 'hits', kind: PropertyKind.Number, name: 'Hits' },
	],
	source: {
		kind: SourceKind.Memory,
		readonly: true,
		getId: (c) => c.id,
		records: [
			{ id: 'c1', rule: 'no-restricted-imports: @phosphor-icons/react', status: 'passing', hits: 0 },
			{ id: 'c2', rule: 'hard rule 5: rows and columns virtualised', status: 'passing', hits: 0 },
			{ id: 'c3', rule: 'hard rule 6: no one-off colours', status: 'warning', hits: 2 },
		],
	},
});

export function StaticPage({ children }: { children: ReactNode }) {
	return (
		<div className="page">
			<article>
				<h2>Bundle report</h2>
				<p>Static tables read like plain HTML. Select a path or version and copy it.</p>
			</article>
			{children}
			<h3>Checks</h3>
			<FancyGrid config={checksGrid} />
		</div>
	);
}
