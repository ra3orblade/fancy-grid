/**
 * Messages between the graph view (main thread) and its worker, which owns
 * the offscreen canvas, the force layout and the drawing.
 */

import type { GraphEdge, GraphNode } from '../types/viz';

/** Main thread → worker. */
export enum GraphCommand {
	Init = 'init',
	Data = 'data',
	Resize = 'resize',
	Transform = 'transform',
	Pointer = 'pointer',
	Drag = 'drag',
	Select = 'select',
	Theme = 'theme',
	Options = 'options',
}

/** Worker → main thread. */
export enum GraphEvent {
	Ready = 'ready',
	Hover = 'hover',
	/** The layout settled for the first time: the box the nodes occupy. */
	Layout = 'layout',
	Error = 'error',
}

export enum DragPhase {
	Start = 'start',
	Move = 'move',
	End = 'end',
}

/** Colours as 0xRRGGBB numbers, resolved from the `--fg-*` tokens on the main thread. */
export interface GraphTheme {
	text: number;
	muted: number;
	edge: number;
	accent: number;
	surface: number;
	/** Node colour without a slot. */
	neutral: number;
	/** Palette slots 1–8. */
	slots: number[];
	fontFamily: string;
}

export interface GraphTransform {
	x: number;
	y: number;
	k: number;
}

export type GraphCommandMessage =
	| {
			type: GraphCommand.Init;
			canvas: OffscreenCanvas;
			width: number;
			height: number;
			dpr: number;
			theme: GraphTheme;
			showLabels: boolean;
	  }
	| { type: GraphCommand.Data; nodes: GraphNode[]; edges: GraphEdge[] }
	| { type: GraphCommand.Resize; width: number; height: number; dpr: number }
	| { type: GraphCommand.Transform; transform: GraphTransform }
	/** Pointer position in canvas pixels; null when it left. */
	| { type: GraphCommand.Pointer; point: { x: number; y: number } | null }
	| { type: GraphCommand.Drag; phase: DragPhase; id: string; x: number; y: number }
	| { type: GraphCommand.Select; ids: string[] }
	| { type: GraphCommand.Theme; theme: GraphTheme }
	| { type: GraphCommand.Options; showLabels: boolean };

export interface GraphBounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export type GraphEventMessage =
	| { type: GraphEvent.Ready }
	| { type: GraphEvent.Hover; id: string | null }
	| { type: GraphEvent.Layout; bounds: GraphBounds }
	| { type: GraphEvent.Error; message: string };
