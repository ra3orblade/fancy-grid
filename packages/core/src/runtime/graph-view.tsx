/**
 * GraphView — records as nodes, their links as edges.
 *
 * The canvas is handed to a worker as an OffscreenCanvas: d3-force lays the
 * graph out and pixi draws it there, so a large graph never blocks typing or
 * scrolling. This thread keeps what needs the DOM: d3-zoom and d3-drag on the
 * surface, the legend and the controls.
 */

import { drag as d3drag } from 'd3-drag';
import { select } from 'd3-selection';
import { type ZoomBehavior, zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildGraph, recordNodeId } from '../engine/graph';
import { formatValue, getValue } from '../engine/values';
import { normalizeGraph } from '../engine/view';
import { GridIcon } from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { GraphData } from '../types/viz';
import { slotColor } from './chart-view';
import {
	DragPhase,
	type GraphBounds,
	GraphCommand,
	type GraphCommandMessage,
	GraphEvent,
	type GraphEventMessage,
	type GraphTheme,
} from './graph-protocol';
import { useGridStore, useStoreState } from './hooks';
import { Glyph } from './icons';

const ZOOM_MIN = 0.08;
const ZOOM_MAX = 6;

/** True where the canvas can be drawn off the main thread. */
export function graphSupported(): boolean {
	return (
		typeof Worker !== 'undefined' &&
		typeof HTMLCanvasElement !== 'undefined' &&
		typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function'
	);
}

function toNumber(color: string): number {
	const parts = color.match(/[\d.]+/g)?.map(Number) ?? [];
	// `color(srgb r g b)` uses 0–1 channels; `rgb()` uses 0–255.
	const scale = color.startsWith('color(') ? 255 : 1;
	const [r = 0, g = 0, b = 0] = parts.map((n) => Math.round(n * scale));
	return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
}

/** Resolve the tokens the worker paints with; it cannot read CSS itself. */
function readTheme(root: HTMLElement): GraphTheme {
	const probe = document.createElement('span');
	probe.style.display = 'none';
	root.append(probe);
	const read = (token: string): number => {
		probe.style.color = `var(${token})`;
		return toNumber(getComputedStyle(probe).color);
	};
	const theme: GraphTheme = {
		text: read('--fg-fg'),
		muted: read('--fg-muted-fg'),
		edge: read('--fg-graph-edge'),
		accent: read('--fg-accent'),
		surface: read('--fg-bg'),
		neutral: read('--fg-data-other'),
		slots: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => read(`--fg-data-${n}`)),
		fontFamily: getComputedStyle(root).fontFamily || 'sans-serif',
	};
	probe.remove();
	return theme;
}

function createWorker(custom: (() => Worker) | undefined): Worker {
	if (custom) return custom();
	return new Worker(new URL('./graph.worker.ts', import.meta.url), { type: 'module' });
}

export function GraphView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const view = store.view;
	const lines = store.lines;
	const surfaceRef = useRef<HTMLDivElement>(null);
	const workerRef = useRef<Worker | null>(null);
	const zoomRef = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
	const boundsRef = useRef<GraphBounds | null>(null);
	const hoverRef = useRef<string | null>(null);
	const dataRef = useRef<GraphData | null>(null);
	const [hovered, setHovered] = useState<string | null>(null);
	const [picked, setPicked] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const supported = useMemo(graphSupported, []);

	const properties = store.config.properties;
	const graph = useMemo(() => view.graph ?? normalizeGraph(undefined, properties), [view.graph, properties]);
	const primary = store.primaryKey ? store.getProperty(store.primaryKey) : undefined;

	const data = useMemo<GraphData>(() => {
		const links = graph.linkKeys.flatMap((key) => store.getProperty(key) ?? []) as PropertySpec<TRecord>[];
		return buildGraph({
			records: store.records,
			getId: (record) => store.adapter.getId(record),
			title: (record) =>
				(primary && formatValue(getValue(record, primary), primary, record, store.ctx)) || store.t('untitled'),
			links,
			color: graph.colorKey ? store.getProperty(graph.colorKey) : undefined,
			ctx: store.ctx,
		});
	}, [lines, graph.linkKeys, graph.colorKey, primary]);
	dataRef.current = data;

	const send = (message: GraphCommandMessage, transfer?: Transferable[]) =>
		workerRef.current?.postMessage(message, transfer ?? []);

	const fit = () => {
		const surface = surfaceRef.current;
		const zoom = zoomRef.current;
		const bounds = boundsRef.current;
		if (!surface || !zoom || !bounds) return;
		const width = surface.clientWidth;
		const height = surface.clientHeight;
		const k = Math.max(
			ZOOM_MIN,
			Math.min(1.6, 0.92 * Math.min(width / (bounds.maxX - bounds.minX), height / (bounds.maxY - bounds.minY)))
		);
		const next = zoomIdentity
			.translate(width / 2, height / 2)
			.scale(k)
			.translate(-(bounds.minX + bounds.maxX) / 2, -(bounds.minY + bounds.maxY) / 2);
		select(surface).call(zoom.transform, next);
	};

	const zoomBy = (factor: number) => {
		const surface = surfaceRef.current;
		if (surface && zoomRef.current) select(surface).call(zoomRef.current.scaleBy, factor);
	};

	// The worker, its canvas and the pointer behaviours live as long as the view.
	useEffect(() => {
		const surface = surfaceRef.current;
		if (!surface || !supported) return;
		let worker: Worker;
		try {
			worker = createWorker(store.config.views?.graph?.createWorker);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
			return;
		}
		workerRef.current = worker;
		// A canvas can be transferred once, so it is made here and not by React.
		const canvas = document.createElement('canvas');
		canvas.className = 'fg-graph-canvas';
		canvas.setAttribute('aria-hidden', 'true');
		surface.prepend(canvas);
		const dpr = () => Math.min(2, window.devicePixelRatio || 1);
		const width = Math.max(1, surface.clientWidth);
		const height = Math.max(1, surface.clientHeight);
		const offscreen = canvas.transferControlToOffscreen();

		worker.onmessage = (event: MessageEvent<GraphEventMessage>) => {
			const message = event.data;
			switch (message.type) {
				case GraphEvent.Hover:
					hoverRef.current = message.id;
					setHovered(message.id);
					break;
				case GraphEvent.Layout:
					boundsRef.current = message.bounds;
					fit();
					break;
				case GraphEvent.Error:
					setError(message.message);
					break;
			}
		};
		worker.onerror = (event) => setError(event.message || 'worker failed');

		send(
			{
				type: GraphCommand.Init,
				canvas: offscreen,
				width,
				height,
				dpr: dpr(),
				theme: readTheme(surface),
				showLabels: graph.showLabels,
			},
			[offscreen]
		);
		send({ type: GraphCommand.Transform, transform: { x: width / 2, y: height / 2, k: 1 } });
		if (dataRef.current)
			send({ type: GraphCommand.Data, nodes: dataRef.current.nodes, edges: dataRef.current.edges });

		const point = (event: { clientX: number; clientY: number }) => {
			const rect = surface.getBoundingClientRect();
			return { x: event.clientX - rect.left, y: event.clientY - rect.top };
		};

		// Empty space pans and zooms; a node under the pointer is dragged instead.
		const zoom = d3zoom<HTMLDivElement, unknown>()
			.scaleExtent([ZOOM_MIN, ZOOM_MAX])
			.filter((event: Event) => {
				if ((event.target as HTMLElement).closest('button')) return false;
				if (event.type === 'wheel') return true;
				return !hoverRef.current && !(event as MouseEvent).button;
			})
			.on('zoom', (event) => {
				const { x, y, k } = event.transform;
				send({ type: GraphCommand.Transform, transform: { x, y, k } });
			});
		zoomRef.current = zoom;
		const selection = select(surface);
		selection.call(zoom).on('dblclick.zoom', null);
		selection.call(zoom.transform, zoomIdentity.translate(width / 2, height / 2));

		const dragBehaviour = d3drag<HTMLDivElement, unknown>()
			.filter((event: MouseEvent) => !!hoverRef.current && !event.button)
			.subject(() => ({ id: hoverRef.current }))
			.on('start drag end', (event) => {
				const id = (event.subject as { id: string | null }).id;
				if (!id) return;
				const phase =
					event.type === 'start' ? DragPhase.Start : event.type === 'end' ? DragPhase.End : DragPhase.Move;
				const at = point(event.sourceEvent as MouseEvent);
				send({ type: GraphCommand.Drag, phase, id, x: at.x, y: at.y });
			});
		selection.call(dragBehaviour);

		const onMove = (event: PointerEvent) => send({ type: GraphCommand.Pointer, point: point(event) });
		const onLeave = () => send({ type: GraphCommand.Pointer, point: null });
		surface.addEventListener('pointermove', onMove);
		surface.addEventListener('pointerdown', onMove);
		surface.addEventListener('pointerleave', onLeave);

		const resize = new ResizeObserver(() => {
			send({
				type: GraphCommand.Resize,
				width: Math.max(1, surface.clientWidth),
				height: Math.max(1, surface.clientHeight),
				dpr: dpr(),
			});
		});
		resize.observe(surface);

		// A theme switch changes the tokens, usually through a class or attribute up the tree.
		const retheme = () => send({ type: GraphCommand.Theme, theme: readTheme(surface) });
		const themes = new MutationObserver(retheme);
		const watch = { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] };
		for (let el: HTMLElement | null = surface; el; el = el.parentElement) themes.observe(el, watch);
		const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
		scheme?.addEventListener('change', retheme);

		return () => {
			resize.disconnect();
			themes.disconnect();
			scheme?.removeEventListener('change', retheme);
			surface.removeEventListener('pointermove', onMove);
			surface.removeEventListener('pointerdown', onMove);
			surface.removeEventListener('pointerleave', onLeave);
			selection.on('.zoom', null).on('.drag', null);
			worker.terminate();
			workerRef.current = null;
			zoomRef.current = null;
			canvas.remove();
		};
	}, [supported, store]);

	useEffect(() => {
		send({ type: GraphCommand.Data, nodes: data.nodes, edges: data.edges });
	}, [data]);

	useEffect(() => {
		send({ type: GraphCommand.Options, showLabels: graph.showLabels });
	}, [graph.showLabels]);

	useEffect(() => {
		const ids = state.selection.map(recordNodeId);
		if (picked) ids.push(picked);
		send({ type: GraphCommand.Select, ids });
	}, [state.selection, picked]);

	const nodeOf = (id: string | null) => (id ? data.nodes.find((n) => n.id === id) : undefined);
	const onClick = (event: React.MouseEvent) => {
		if ((event.target as HTMLElement).closest('button')) return;
		const node = nodeOf(hoverRef.current);
		if (!node) {
			setPicked(null);
			if (store.getState().selection.length) store.setSelection([]);
			return;
		}
		if (!node.recordId) {
			setPicked((prev) => (prev === node.id ? null : node.id));
			return;
		}
		setPicked(null);
		if (!store.features.rowSelection.enabled) return;
		const current = store.getState().selection;
		const additive = event.shiftKey || event.metaKey || event.ctrlKey;
		if (additive) {
			store.setSelection(
				current.includes(node.recordId)
					? current.filter((id) => id !== node.recordId)
					: [...current, node.recordId]
			);
		} else {
			store.setSelection(current.length === 1 && current[0] === node.recordId ? [] : [node.recordId]);
		}
	};
	const onDoubleClick = () => {
		const node = nodeOf(hoverRef.current);
		if (node?.recordId && store.features.rowOpen.enabled) store.openRecord(node.recordId);
	};

	const records = data.nodes.filter((n) => n.recordId).length;
	const summary = store.t('graphSummary', { count: records, links: data.edges.length });
	const empty = !state.loading && records === 0;

	return (
		<div className="fg-grid fg-graph" aria-busy={state.loading || undefined}>
			{!supported || error ? (
				<div className="fg-empty">
					<p>{store.t('graphUnsupported')}</p>
					{error ? <code className="fg-muted">{error}</code> : null}
				</div>
			) : (
				<div
					ref={surfaceRef}
					className="fg-graph-surface"
					role="img"
					aria-label={`${view.name}: ${summary}`}
					data-hover={hovered ? '' : undefined}
					onClick={onClick}
					onDoubleClick={onDoubleClick}
				>
					{data.legend.length ? (
						<ul className="fg-chart-legend fg-graph-legend">
							{data.legend.map((item) => (
								<li key={item.slot}>
									<span className="fg-chart-swatch" style={{ background: slotColor(item.slot) }} />
									<span className="fg-text">{item.label}</span>
								</li>
							))}
						</ul>
					) : null}
					{empty ? (
						<div className="fg-empty">
							{store.t(state.search || view.filter.rules.length ? 'noResults' : 'noRecords')}
						</div>
					) : null}
					<div className="fg-graph-controls">
						<span className="fg-graph-summary">{summary}</span>
						{store.hasMore ? (
							<button type="button" className="fg-button" onClick={() => store.loadMore()}>
								{store.t('loadMore')}
							</button>
						) : null}
						<button
							type="button"
							className="fg-button fg-icon-button"
							aria-label={store.t('zoomOut')}
							onClick={() => zoomBy(1 / 1.4)}
						>
							<Glyph icons={store.config.icons} name={GridIcon.ZoomOut} size={14} />
						</button>
						<button
							type="button"
							className="fg-button fg-icon-button"
							aria-label={store.t('zoomIn')}
							onClick={() => zoomBy(1.4)}
						>
							<Glyph icons={store.config.icons} name={GridIcon.ZoomIn} size={14} />
						</button>
						<button
							type="button"
							className="fg-button fg-icon-button"
							aria-label={store.t('zoomFit')}
							onClick={() => fit()}
						>
							<Glyph icons={store.config.icons} name={GridIcon.ZoomFit} size={14} />
						</button>
					</div>
				</div>
			)}
		</div>
	);
}
