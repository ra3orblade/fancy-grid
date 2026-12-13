/**
 * Data handed to the chart and graph layouts. Plain JSON: the graph's copy
 * crosses to a worker.
 */

import type { GraphNodeKind } from './enums';

export interface ChartCategory {
	id: string;
	label: string;
}

export interface ChartSeries {
	id: string;
	label: string;
	/** Palette slot (`--fg-data-1`…`8`), fixed per series; -1 for the folded "Other". */
	slot: number;
	/** One value per category; null where there is nothing to compute. */
	values: (number | null)[];
}

export interface ChartData {
	categories: ChartCategory[];
	series: ChartSeries[];
	/** Name of what the values measure, e.g. "Sum of Points". */
	valueLabel: string;
	/** Name of the category property. */
	categoryLabel: string;
	/** Categories left out because there were too many. */
	truncated: number;
}

export interface GraphNode {
	id: string;
	kind: GraphNodeKind;
	label: string;
	/** Set on record nodes. */
	recordId?: string;
	/** Palette slot (`--fg-data-1`…`8`), or -1 for the neutral colour. */
	slot: number;
	/** Number of edges touching the node. */
	degree: number;
}

export interface GraphEdge {
	source: string;
	target: string;
	/** Property the link comes from. */
	key: string;
}

export interface GraphLegendItem {
	slot: number;
	label: string;
}

export interface GraphData {
	nodes: GraphNode[];
	edges: GraphEdge[];
	legend: GraphLegendItem[];
}
