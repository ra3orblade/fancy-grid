/**
 * Graph worker: d3-force lays the nodes out, pixi draws them on the offscreen
 * canvas handed over by the graph view. Nothing here touches the DOM.
 */

import {
	type Simulation,
	type SimulationLinkDatum,
	type SimulationNodeDatum,
	forceCollide,
	forceLink,
	forceManyBody,
	forceSimulation,
	forceX,
	forceY,
} from 'd3-force';
import { Application, Container, DOMAdapter, Graphics, Sprite, Text, type Texture, WebWorkerAdapter } from 'pixi.js';
import { GraphNodeKind } from '../types/enums';
import type { GraphEdge, GraphNode } from '../types/viz';
import {
	DragPhase,
	type GraphBounds,
	GraphCommand,
	type GraphCommandMessage,
	GraphEvent,
	type GraphEventMessage,
	type GraphTheme,
	type GraphTransform,
} from './graph-protocol';

DOMAdapter.set(WebWorkerAdapter);

interface SimNode extends SimulationNodeDatum {
	id: string;
	kind: GraphNodeKind;
	text: string;
	radius: number;
	sprite: Sprite;
	label: Text | null;
}

type SimLink = SimulationLinkDatum<SimNode> & { key: string };

const scope = self as unknown as {
	postMessage: (message: GraphEventMessage) => void;
	onmessage: ((event: MessageEvent<GraphCommandMessage>) => void) | null;
	requestAnimationFrame?: (fn: () => void) => number;
};
const post = (message: GraphEventMessage) => scope.postMessage(message);
const nextFrame = (fn: () => void) =>
	scope.requestAnimationFrame ? scope.requestAnimationFrame(fn) : setTimeout(fn, 16);

/** Radius of the circle texture every node sprite scales from. */
const DISC = 32;
const MAX_LABELS = 300;
/** Zoom level from which every record's label shows. */
const LABEL_ZOOM = 1.15;
const DIM = 0.18;

let app: Application | null = null;
let disc: Texture | null = null;
const world = new Container();
const edgeLayer = new Graphics();
const highlightLayer = new Graphics();
const nodeLayer = new Container();
const ringLayer = new Graphics();
const labelLayer = new Container();

let theme: GraphTheme | null = null;
let showLabels = true;
let transform: GraphTransform = { x: 0, y: 0, k: 1 };
let size = { width: 1, height: 1, dpr: 1 };
let nodes: SimNode[] = [];
let links: SimLink[] = [];
let byId = new Map<string, SimNode>();
let adjacency = new Map<string, Set<string>>();
let slots = new Map<string, number>();
let simulation: Simulation<SimNode, SimLink> | null = null;
let hovered: string | null = null;
let dragging: string | null = null;
let selected = new Set<string>();
let pending: GraphCommandMessage[] | null = [];
let dirty = false;
let announced = false;

function radiusOf(node: GraphNode): number {
	const base = node.kind === GraphNodeKind.Value ? 7 : 4.5;
	return base + Math.sqrt(node.degree) * (node.kind === GraphNodeKind.Value ? 1.4 : 1.1);
}

function colorOf(node: Pick<GraphNode, 'slot' | 'kind'>): number {
	if (!theme) return 0x888888;
	if (node.slot >= 0) return theme.slots[node.slot] ?? theme.neutral;
	return node.kind === GraphNodeKind.Value ? theme.muted : theme.neutral;
}

function invalidate(): void {
	if (dirty) return;
	dirty = true;
	nextFrame(frame);
}

function frame(): void {
	dirty = false;
	if (!app) return;
	draw();
	app.render();
}

function bounds(): GraphBounds {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const n of nodes) {
		const x = n.x ?? 0;
		const y = n.y ?? 0;
		minX = Math.min(minX, x - n.radius);
		minY = Math.min(minY, y - n.radius);
		maxX = Math.max(maxX, x + n.radius);
		maxY = Math.max(maxY, y + n.radius);
	}
	if (!nodes.length) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
	return { minX, minY, maxX, maxY };
}

function labelFor(node: SimNode): Text {
	if (!node.label) {
		node.label = new Text({
			text: clip(node.text),
			style: {
				fontFamily: theme?.fontFamily ?? 'sans-serif',
				fontSize: 11,
				fill: theme?.text ?? 0,
			},
		});
		node.label.resolution = Math.max(2, size.dpr);
		node.label.anchor.set(0.5, 0);
		labelLayer.addChild(node.label);
	}
	return node.label;
}

function clip(text: string): string {
	return text.length > 28 ? `${text.slice(0, 27)}…` : text;
}

function draw(): void {
	const { x, y, k } = transform;
	world.position.set(x, y);
	world.scale.set(k);

	const focus = dragging ?? hovered;
	const near = focus ? adjacency.get(focus) : undefined;
	const lit = (id: string) => !focus || id === focus || !!near?.has(id);

	edgeLayer.clear();
	highlightLayer.clear();
	let plain = false;
	let strong = false;
	for (const link of links) {
		const s = link.source as SimNode;
		const t = link.target as SimNode;
		const on = focus !== null && (s.id === focus || t.id === focus);
		const layer = on ? highlightLayer : edgeLayer;
		layer.moveTo(s.x ?? 0, s.y ?? 0).lineTo(t.x ?? 0, t.y ?? 0);
		if (on) strong = true;
		else plain = true;
	}
	const edge = theme?.edge ?? 0x999999;
	if (plain) edgeLayer.stroke({ width: 1 / k, color: edge, alpha: focus ? 0.25 : 0.7 });
	if (strong) highlightLayer.stroke({ width: 1.5 / k, color: theme?.accent ?? edge, alpha: 0.9 });

	ringLayer.clear();
	// Labels are screen-sized and only made for nodes that are in view.
	const left = -x / k;
	const top = -y / k;
	const right = left + size.width / k;
	const bottom = top + size.height / k;
	let shown = 0;
	for (const node of nodes) {
		const nx = node.x ?? 0;
		const ny = node.y ?? 0;
		node.sprite.position.set(nx, ny);
		node.sprite.alpha = lit(node.id) ? 1 : DIM;
		if (selected.has(node.id) || node.id === focus) {
			ringLayer.circle(nx, ny, node.radius + 3 / k).stroke({ width: 2 / k, color: theme?.accent ?? 0 });
		}
		const inView = nx > left && nx < right && ny > top && ny < bottom;
		const wanted =
			inView &&
			(node.id === focus ||
				(showLabels &&
					shown < MAX_LABELS &&
					lit(node.id) &&
					(k >= LABEL_ZOOM || node.kind === GraphNodeKind.Value || (!!focus && !!near?.has(node.id)))));
		if (wanted) {
			const label = labelFor(node);
			label.visible = true;
			label.position.set(nx, ny + node.radius + 3 / k);
			label.scale.set(1 / k);
			label.alpha = node.id === focus || node.kind === GraphNodeKind.Value ? 1 : 0.85;
			shown += 1;
		} else if (node.label) {
			node.label.visible = false;
		}
	}
}

function hit(px: number, py: number): SimNode | null {
	if (!simulation) return null;
	const wx = (px - transform.x) / transform.k;
	const wy = (py - transform.y) / transform.k;
	const slack = 4 / transform.k;
	let best: SimNode | null = null;
	let bestDistance = Number.POSITIVE_INFINITY;
	// Nodes differ in size, so the nearest centre is not always the one under the pointer.
	for (const node of nodes) {
		const d = Math.hypot((node.x ?? 0) - wx, (node.y ?? 0) - wy);
		if (d <= node.radius + slack && d < bestDistance) {
			best = node;
			bestDistance = d;
		}
	}
	return best;
}

function setData(nextNodes: GraphNode[], nextEdges: GraphEdge[]): void {
	if (!app || !disc) return;
	const previous = byId;
	simulation?.stop();
	nodeLayer.removeChildren();
	for (const old of nodes) {
		old.sprite.destroy();
		old.label?.destroy();
	}
	labelLayer.removeChildren();

	const fresh = previous.size === 0;
	nodes = nextNodes.map((node, i) => {
		const before = previous.get(node.id);
		const sprite = new Sprite(disc!);
		sprite.anchor.set(0.5);
		const radius = radiusOf(node);
		sprite.scale.set(radius / DISC);
		sprite.tint = colorOf(node);
		nodeLayer.addChild(sprite);
		// New nodes start on a spiral so the first ticks do not explode from one point.
		const angle = i * 2.399963;
		const spread = 12 * Math.sqrt(i + 1);
		return {
			id: node.id,
			kind: node.kind,
			text: node.label,
			radius,
			sprite,
			label: null,
			x: before?.x ?? Math.cos(angle) * spread,
			y: before?.y ?? Math.sin(angle) * spread,
		};
	});
	slots = new Map(nextNodes.map((n) => [n.id, n.slot]));
	byId = new Map(nodes.map((n) => [n.id, n]));
	links = nextEdges
		.filter((e) => byId.has(e.source) && byId.has(e.target))
		.map((e) => ({ source: e.source, target: e.target, key: e.key }));
	adjacency = new Map();
	for (const link of links) {
		const s = link.source as string;
		const t = link.target as string;
		if (!adjacency.has(s)) adjacency.set(s, new Set());
		if (!adjacency.has(t)) adjacency.set(t, new Set());
		adjacency.get(s)!.add(t);
		adjacency.get(t)!.add(s);
	}
	if (hovered && !byId.has(hovered)) hovered = null;

	simulation = forceSimulation<SimNode, SimLink>(nodes)
		.force(
			'link',
			forceLink<SimNode, SimLink>(links)
				.id((n) => n.id)
				.distance(46)
				.strength(0.35)
		)
		.force('charge', forceManyBody<SimNode>().strength(-70).distanceMax(600))
		.force('x', forceX<SimNode>(0).strength(0.045))
		.force('y', forceY<SimNode>(0).strength(0.045))
		.force(
			'collide',
			forceCollide<SimNode>((n) => n.radius + 3)
		)
		.stop();

	if (fresh) {
		// Settle most of the way before the first frame, then let it breathe on screen.
		const warmup = Math.min(140, Math.max(40, Math.round(40_000 / Math.max(1, nodes.length))));
		simulation.tick(warmup);
		simulation.alpha(0.25);
	} else {
		simulation.alpha(0.5);
	}
	simulation.on('tick', invalidate).restart();
	invalidate();
	if (!announced && nodes.length) {
		announced = true;
		post({ type: GraphEvent.Layout, bounds: bounds() });
	}
}

function applyTheme(next: GraphTheme): void {
	theme = next;
	for (const node of nodes) {
		node.sprite.tint = colorOf({ kind: node.kind, slot: slots.get(node.id) ?? -1 });
		if (node.label) {
			node.label.style.fill = next.text;
			node.label.style.fontFamily = next.fontFamily;
		}
	}
	invalidate();
}

async function init(message: Extract<GraphCommandMessage, { type: GraphCommand.Init }>): Promise<void> {
	theme = message.theme;
	showLabels = message.showLabels;
	size = { width: message.width, height: message.height, dpr: message.dpr };
	const next = new Application();
	await next.init({
		canvas: message.canvas,
		width: message.width,
		height: message.height,
		resolution: message.dpr,
		antialias: true,
		backgroundAlpha: 0,
		autoStart: false,
		// Nothing is interactive inside the canvas: the main thread owns the pointer.
		eventMode: 'none',
	});
	app = next;
	const shape = new Graphics().circle(DISC, DISC, DISC).fill(0xffffff);
	disc = next.renderer.generateTexture({ target: shape, resolution: 2, antialias: true });
	shape.destroy();
	world.addChild(edgeLayer, highlightLayer, nodeLayer, ringLayer, labelLayer);
	next.stage.addChild(world);
	post({ type: GraphEvent.Ready });
	const queued = pending ?? [];
	pending = null;
	for (const item of queued) handle(item);
}

function handle(message: GraphCommandMessage): void {
	switch (message.type) {
		case GraphCommand.Data:
			setData(message.nodes, message.edges);
			break;
		case GraphCommand.Resize:
			size = { width: message.width, height: message.height, dpr: message.dpr };
			app?.renderer.resize(message.width, message.height, message.dpr);
			invalidate();
			break;
		case GraphCommand.Transform:
			transform = message.transform;
			invalidate();
			break;
		case GraphCommand.Pointer: {
			if (dragging) break;
			const id = message.point ? (hit(message.point.x, message.point.y)?.id ?? null) : null;
			if (id === hovered) break;
			hovered = id;
			post({ type: GraphEvent.Hover, id });
			invalidate();
			break;
		}
		case GraphCommand.Drag: {
			const node = byId.get(message.id);
			if (!node || !simulation) break;
			if (message.phase === DragPhase.End) {
				dragging = null;
				node.fx = null;
				node.fy = null;
				simulation.alphaTarget(0);
			} else {
				dragging = node.id;
				node.fx = (message.x - transform.x) / transform.k;
				node.fy = (message.y - transform.y) / transform.k;
				simulation.alphaTarget(0.25).restart();
			}
			invalidate();
			break;
		}
		case GraphCommand.Select:
			selected = new Set(message.ids);
			invalidate();
			break;
		case GraphCommand.Theme:
			applyTheme(message.theme);
			break;
		case GraphCommand.Options:
			showLabels = message.showLabels;
			invalidate();
			break;
	}
}

scope.onmessage = (event) => {
	const message = event.data;
	if (message.type === GraphCommand.Init) {
		init(message).catch((error: unknown) => {
			post({ type: GraphEvent.Error, message: error instanceof Error ? error.message : String(error) });
		});
		return;
	}
	// Commands that arrive while pixi starts up wait for it.
	if (pending) pending.push(message);
	else handle(message);
};
