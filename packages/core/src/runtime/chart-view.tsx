/**
 * ChartView — the view's records aggregated into a chart. The user picks the
 * kind, the category and value properties and the series split in the view
 * settings; `views.chart` lets the host format values or supply its own kind.
 *
 * Drawn as SVG with d3 scales and shapes. Colours are palette slots
 * (`--fg-data-1`…`8`) fixed per series, never per rank.
 */

import { scaleBand, scaleLinear, scalePoint } from 'd3-scale';
import { arc as d3arc, area as d3area, line as d3line, pie as d3pie } from 'd3-shape';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type ChartSlice, buildChart, chartExtent, chartSlices, compactNumber } from '../engine/chart';
import { normalizeChart } from '../engine/view';
import { type AggregateKind, ChartKind, PropertyKind, type RelativeSpan } from '../types/enums';
import type { ChartState } from '../types/view';
import type { ChartData, ChartSeries } from '../types/viz';
import { useGridStore, useStoreState } from './hooks';

const MARGIN = { top: 16, right: 20, bottom: 32, left: 52 };
/** Bars never fill their slot: the rest of the band is air. */
const BAR_MAX = 24;
const GAP = 2;
const RADIUS = 4;
const CHAR = 6.2;

export const slotColor = (slot: number): string => (slot < 0 ? 'var(--fg-data-other)' : `var(--fg-data-${slot + 1})`);

const clip = (text: string, max: number): string =>
	text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;

function useSize(ref: { current: HTMLElement | null }): { width: number; height: number } {
	const [size, setSize] = useState({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const read = () => {
			const width = el.clientWidth;
			const height = el.clientHeight;
			setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
		};
		read();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(read);
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return size;
}

/** A bar with its data end rounded and its baseline end square. */
function barPath(x: number, y: number, w: number, h: number, end: 'top' | 'bottom' | 'left' | 'right' | null): string {
	const r = Math.min(RADIUS, w / 2, h / 2);
	if (!end || r <= 0) return `M${x},${y}h${w}v${h}h${-w}Z`;
	switch (end) {
		case 'top':
			return `M${x},${y + h}V${y + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y + h}Z`;
		case 'bottom':
			return `M${x},${y}V${y + h - r}q0,${r} ${r},${r}H${x + w - r}q${r},0 ${r},${-r}V${y}Z`;
		case 'right':
			return `M${x},${y}H${x + w - r}q${r},0 ${r},${r}V${y + h - r}q0,${r} ${-r},${r}H${x}Z`;
		default:
			return `M${x + w},${y}H${x + r}q${-r},0 ${-r},${r}V${y + h - r}q0,${r} ${r},${r}H${x + w}Z`;
	}
}

interface Hover {
	index: number;
	x: number;
	y: number;
}

interface PlotProps {
	data: ChartData;
	chart: ChartState;
	width: number;
	height: number;
	format: (value: number) => string;
	hover: Hover | null;
	onHover: (hover: Hover | null) => void;
}

function ValueAxis({
	ticks,
	position,
	horizontal,
	from,
	to,
	format,
}: {
	ticks: number[];
	position: (tick: number) => number;
	horizontal: boolean;
	from: number;
	to: number;
	format: (value: number) => string;
}) {
	return (
		<g>
			{ticks.map((tick) => {
				const at = position(tick);
				return horizontal ? (
					<g key={tick}>
						<line
							className="fg-chart-grid"
							data-zero={tick === 0 || undefined}
							x1={at}
							x2={at}
							y1={from}
							y2={to}
						/>
						<text className="fg-chart-tick" x={at} y={to + 16} textAnchor="middle">
							{format(tick)}
						</text>
					</g>
				) : (
					<g key={tick}>
						<line
							className="fg-chart-grid"
							data-zero={tick === 0 || undefined}
							x1={from}
							x2={to}
							y1={at}
							y2={at}
						/>
						<text className="fg-chart-tick" x={from - 8} y={at} dy="0.32em" textAnchor="end">
							{format(tick)}
						</text>
					</g>
				);
			})}
		</g>
	);
}

function Bars({ data, chart, width, height, format, hover, onHover }: PlotProps) {
	const horizontal = chart.kind === ChartKind.BarHorizontal;
	const { categories, series } = data;
	const stacked = chart.stacked && series.length > 1;
	const longest = categories.reduce((n, c) => Math.max(n, c.label.length), 0);
	const left = horizontal ? Math.min(160, Math.max(48, longest * CHAR + 16)) : MARGIN.left;
	const plot = {
		x0: left,
		x1: width - MARGIN.right - (horizontal && chart.showValues ? 36 : 0),
		y0: MARGIN.top + (!horizontal && chart.showValues ? 14 : 0),
		y1: height - MARGIN.bottom,
	};
	const extent = chartExtent(data, stacked);
	const value = scaleLinear()
		.domain([extent.min, extent.max || 1])
		.nice(5)
		.range(horizontal ? [plot.x0, plot.x1] : [plot.y1, plot.y0]);
	const band = scaleBand<number>()
		.domain(categories.map((_, i) => i))
		.range(horizontal ? [plot.y0, plot.y1] : [plot.x0, plot.x1])
		.paddingInner(0.2)
		.paddingOuter(0.1);
	const size = band.bandwidth();
	const groups = stacked ? 1 : series.length;
	const thick = Math.max(1, Math.min(BAR_MAX, (size - GAP * (groups - 1)) / groups));
	const used = groups * thick + GAP * (groups - 1);
	const labelStep = horizontal
		? Math.ceil(14 / band.step())
		: Math.ceil((Math.min(longest, 14) * CHAR + 12) / band.step());
	const labelRoom = horizontal ? Math.floor((left - 16) / CHAR) : 14;

	const marks: ReactNode[] = [];
	const labels: ReactNode[] = [];
	categories.forEach((category, i) => {
		const start = (band(i) ?? 0) + (size - used) / 2;
		let up = 0;
		let down = 0;
		const last = stacked ? series.map((s) => s.values[i] ?? 0).reduce((at, v, k) => (v > 0 ? k : at), -1) : -1;
		series.forEach((s, k) => {
			const v = s.values[i];
			if (v === null || v === undefined || v === 0) return;
			const from = stacked ? (v >= 0 ? up : down) : 0;
			const to = from + v;
			if (stacked) {
				if (v >= 0) up = to;
				else down = to;
			}
			const a = value(from);
			const b = value(to);
			const offset = start + (stacked ? 0 : k * (thick + GAP));
			// Stacked segments keep a surface gap between them; only the outermost end is rounded.
			const inner = stacked && k !== last && v > 0;
			const length = Math.max(1, Math.abs(b - a) - (inner ? GAP : 0));
			const end = inner ? null : horizontal ? (v >= 0 ? 'right' : 'left') : v >= 0 ? 'top' : 'bottom';
			const x = horizontal ? Math.min(a, b) : offset;
			const y = horizontal ? offset : Math.min(a, b) + (inner ? GAP : 0);
			marks.push(
				<path
					key={`${s.id}:${category.id}`}
					className="fg-chart-bar"
					d={horizontal ? barPath(x, y, length, thick, end) : barPath(x, y, thick, length, end)}
					fill={slotColor(s.slot)}
					data-dim={hover && hover.index !== i ? '' : undefined}
				/>
			);
			if (chart.showValues && !stacked && (horizontal ? thick >= 10 : thick >= 14)) {
				labels.push(
					horizontal ? (
						<text
							key={`${s.id}:${category.id}`}
							className="fg-chart-value"
							x={Math.max(a, b) + 6}
							y={offset + thick / 2}
							dy="0.32em"
						>
							{format(v)}
						</text>
					) : (
						<text
							key={`${s.id}:${category.id}`}
							className="fg-chart-value"
							x={offset + thick / 2}
							y={Math.min(a, b) - 6}
							textAnchor="middle"
						>
							{format(v)}
						</text>
					)
				);
			}
		});
	});

	return (
		<svg
			className="fg-chart-svg"
			width={width}
			height={height}
			role="img"
			aria-label={`${data.valueLabel} · ${data.categoryLabel}`}
		>
			<ValueAxis
				ticks={value.ticks(5)}
				position={value}
				horizontal={horizontal}
				from={horizontal ? plot.y0 : plot.x0}
				to={horizontal ? plot.y1 : plot.x1}
				format={format}
			/>
			{categories.map((category, i) => {
				const at = (band(i) ?? 0) + size / 2;
				const hit = (
					<rect
						className="fg-chart-hit"
						data-active={hover?.index === i || undefined}
						x={horizontal ? plot.x0 : (band(i) ?? 0) - (band.step() - size) / 2}
						y={horizontal ? (band(i) ?? 0) - (band.step() - size) / 2 : plot.y0}
						width={horizontal ? plot.x1 - plot.x0 : band.step()}
						height={horizontal ? band.step() : plot.y1 - plot.y0}
						onMouseEnter={() =>
							onHover(
								horizontal
									? { index: i, x: (plot.x0 + plot.x1) / 2, y: at - size / 2 }
									: { index: i, x: at, y: plot.y0 }
							)
						}
					/>
				);
				const show = i % Math.max(1, labelStep) === 0;
				return (
					<g key={category.id}>
						{hit}
						{show ? (
							horizontal ? (
								<text className="fg-chart-label" x={left - 8} y={at} dy="0.32em" textAnchor="end">
									{clip(category.label, labelRoom)}
								</text>
							) : (
								<text className="fg-chart-label" x={at} y={plot.y1 + 18} textAnchor="middle">
									{clip(category.label, labelRoom)}
								</text>
							)
						) : null}
					</g>
				);
			})}
			<g pointerEvents="none">{marks}</g>
			<g pointerEvents="none">{labels}</g>
		</svg>
	);
}

function Lines({ data, chart, width, height, format, hover, onHover }: PlotProps) {
	const { categories, series } = data;
	const plot = { x0: MARGIN.left, x1: width - MARGIN.right, y0: MARGIN.top, y1: height - MARGIN.bottom };
	const extent = chartExtent(data);
	const y = scaleLinear()
		.domain([extent.min, extent.max || 1])
		.nice(5)
		.range([plot.y1, plot.y0]);
	const x = scalePoint<number>()
		.domain(categories.map((_, i) => i))
		.range([plot.x0, plot.x1])
		.padding(0.5);
	const step = x.step() || plot.x1 - plot.x0;
	const longest = categories.reduce((n, c) => Math.max(n, c.label.length), 0);
	const labelStep = Math.max(1, Math.ceil((Math.min(longest, 14) * CHAR + 12) / step));
	type Point = { i: number; v: number | null };
	const points = (s: ChartSeries): Point[] => s.values.map((v, i) => ({ i, v }));
	const line = d3line<Point>()
		.defined((p) => p.v !== null)
		.x((p) => x(p.i) ?? 0)
		.y((p) => y(p.v ?? 0));
	const area = d3area<Point>()
		.defined((p) => p.v !== null)
		.x((p) => x(p.i) ?? 0)
		.y0(y(0))
		.y1((p) => y(p.v ?? 0));
	const dots = categories.length <= 24;

	return (
		<svg
			className="fg-chart-svg"
			width={width}
			height={height}
			role="img"
			aria-label={`${data.valueLabel} · ${data.categoryLabel}`}
		>
			<ValueAxis ticks={y.ticks(5)} position={y} horizontal={false} from={plot.x0} to={plot.x1} format={format} />
			{categories.map((category, i) => {
				const at = x(i) ?? 0;
				return (
					<g key={category.id}>
						<rect
							className="fg-chart-hit"
							data-line=""
							x={at - step / 2}
							y={plot.y0}
							width={step}
							height={plot.y1 - plot.y0}
							onMouseEnter={() => onHover({ index: i, x: at, y: plot.y0 })}
						/>
						{i % labelStep === 0 ? (
							<text className="fg-chart-label" x={at} y={plot.y1 + 18} textAnchor="middle">
								{clip(category.label, 14)}
							</text>
						) : null}
					</g>
				);
			})}
			{hover ? (
				<line
					className="fg-chart-crosshair"
					x1={x(hover.index) ?? 0}
					x2={x(hover.index) ?? 0}
					y1={plot.y0}
					y2={plot.y1}
				/>
			) : null}
			<g pointerEvents="none">
				{series.map((s) => (
					<g key={s.id}>
						{chart.kind === ChartKind.Area ? (
							<path className="fg-chart-area" d={area(points(s)) ?? ''} fill={slotColor(s.slot)} />
						) : null}
						<path className="fg-chart-line" d={line(points(s)) ?? ''} stroke={slotColor(s.slot)} />
						{s.values.map((v, i) =>
							v !== null && (dots || hover?.index === i) ? (
								<circle
									key={i}
									className="fg-chart-dot"
									cx={x(i) ?? 0}
									cy={y(v)}
									r={hover?.index === i ? 5 : 4}
									fill={slotColor(s.slot)}
								/>
							) : null
						)}
						{chart.showValues && series.length === 1 && categories.length <= 12
							? s.values.map((v, i) =>
									v === null ? null : (
										<text
											key={i}
											className="fg-chart-value"
											x={x(i) ?? 0}
											y={y(v) - 10}
											textAnchor="middle"
										>
											{format(v)}
										</text>
									)
								)
							: null}
					</g>
				))}
			</g>
		</svg>
	);
}

function Pie({
	slices,
	chart,
	width,
	height,
	format,
	hover,
	onHover,
	label,
}: Omit<PlotProps, 'data'> & { slices: ChartSlice[]; label: string }) {
	const radius = Math.max(10, Math.min(width, height) / 2 - 16);
	const donut = chart.kind === ChartKind.Donut;
	const layout = d3pie<ChartSlice>()
		.value((s) => s.value)
		.sort(null)
		.padAngle(slices.length > 1 ? GAP / radius : 0);
	const shape = d3arc<{ startAngle: number; endAngle: number; padAngle: number }>()
		.innerRadius(donut ? radius * 0.62 : 0)
		.outerRadius(radius)
		.cornerRadius(donut ? 3 : 0);
	const total = slices.reduce((sum, s) => sum + s.value, 0);
	const cx = width / 2;
	const cy = height / 2;
	return (
		<svg className="fg-chart-svg" width={width} height={height} role="img" aria-label={label}>
			<g transform={`translate(${cx},${cy})`}>
				{layout(slices).map((a, i) => {
					const [mx, my] = shape.centroid(a);
					return (
						<path
							key={a.data.id}
							className="fg-chart-slice"
							d={shape(a) ?? ''}
							fill={slotColor(a.data.slot)}
							data-dim={hover && hover.index !== i ? '' : undefined}
							onMouseEnter={() => onHover({ index: i, x: cx + mx, y: cy + my })}
						/>
					);
				})}
				{donut ? (
					<text className="fg-chart-total" textAnchor="middle" dy="0.1em">
						{format(total)}
					</text>
				) : null}
				{donut ? (
					<text className="fg-chart-total-label" textAnchor="middle" dy="1.7em">
						{clip(label, Math.floor((radius * 1.1) / CHAR))}
					</text>
				) : null}
			</g>
		</svg>
	);
}

function Legend({ items }: { items: Array<{ id: string; slot: number; label: string; value?: string }> }) {
	return (
		<ul className="fg-chart-legend">
			{items.map((item) => (
				<li key={item.id}>
					<span className="fg-chart-swatch" style={{ background: slotColor(item.slot) }} />
					<span className="fg-text">{item.label}</span>
					{item.value ? <span className="fg-chart-legend-value">{item.value}</span> : null}
				</li>
			))}
		</ul>
	);
}

/** The same numbers as a table, for screen readers. */
function DataTable({ data, format }: { data: ChartData; format: (value: number) => string }) {
	return (
		<table className="fg-sr-only">
			<caption>{`${data.valueLabel} · ${data.categoryLabel}`}</caption>
			<thead>
				<tr>
					<th scope="col">{data.categoryLabel}</th>
					{data.series.map((s) => (
						<th key={s.id} scope="col">
							{s.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{data.categories.map((category, i) => (
					<tr key={category.id}>
						<th scope="row">{category.label}</th>
						{data.series.map((s) => (
							<td key={s.id}>{s.values[i] === null ? '' : format(s.values[i]!)}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

export function ChartView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const view = store.view;
	const lines = store.lines;
	const plotRef = useRef<HTMLDivElement>(null);
	const { width, height } = useSize(plotRef);
	const [hover, setHover] = useState<Hover | null>(null);

	const properties = store.config.properties;
	const chart = useMemo(() => view.chart ?? normalizeChart(undefined, properties), [view.chart, properties]);
	const x = chart.xKey ? store.getProperty(chart.xKey) : undefined;
	const y = chart.yKey ? store.getProperty(chart.yKey) : undefined;
	const series = chart.seriesKey ? store.getProperty(chart.seriesKey) : undefined;
	const options = store.config.views?.chart;
	const pie = chart.kind === ChartKind.Pie || chart.kind === ChartKind.Donut;

	const timeline = chart.kind === ChartKind.Line || chart.kind === ChartKind.Area;
	const data = useMemo<ChartData | null>(() => {
		if (!x) return null;
		return buildChart({
			records: store.records,
			x,
			y,
			aggregate: chart.aggregate,
			// A pie is one whole: it has no second split.
			series: pie ? undefined : series,
			dateBucket: chart.dateBucket,
			sort: chart.sort,
			// A line through time has no place for records without a date.
			showEmpty: chart.showEmpty && !(timeline && x.kind === PropertyKind.Date),
			ctx: store.ctx,
			labels: {
				empty: store.t('noValue'),
				other: store.t('chartOther'),
				count: store.t('chartCount'),
				checked: store.t('checked'),
				unchecked: store.t('unchecked'),
				aggregate: (kind: AggregateKind) => store.t(`aggregate.${kind}`),
				relative: (span: RelativeSpan) => store.t(`relativeSpan.${span}`),
			},
		});
	}, [lines, x, y, series, chart, pie, timeline]);

	// A hovered mark may not exist after the data changes.
	useEffect(() => setHover(null), [data]);

	const format = (value: number) => options?.formatValue?.(value, view, store.ctx) ?? compactNumber(value);
	const slices = useMemo(() => (data && pie ? chartSlices(data, store.t('chartOther')) : []), [data, pie, store]);
	const total = slices.reduce((sum, s) => sum + s.value, 0);
	const title = data ? `${data.valueLabel} · ${data.categoryLabel}` : '';
	const empty = !data || !data.categories.length || (pie && !slices.length);
	const ready = width > 0 && height > 0;

	let body: ReactNode = null;
	let legend: ReactNode = null;
	let tip: ReactNode = null;
	if (data && !empty) {
		const props = { data, chart, width, height, format, hover, onHover: setHover };
		switch (chart.kind) {
			case ChartKind.Custom:
				body = options?.render ? options.render(data, view, store.ctx) : <Bars {...props} />;
				break;
			case ChartKind.Line:
			case ChartKind.Area:
				body = <Lines {...props} />;
				break;
			case ChartKind.Pie:
			case ChartKind.Donut:
				body = <Pie {...props} slices={slices} label={title} />;
				break;
			default:
				body = <Bars {...props} />;
		}
		if (chart.showLegend && pie) {
			legend = (
				<Legend
					items={slices.map((s) => ({
						...s,
						value: `${format(s.value)} · ${total ? Math.round((s.value / total) * 100) : 0}%`,
					}))}
				/>
			);
		} else if (chart.showLegend && data.series.length > 1) {
			legend = <Legend items={data.series} />;
		}
		if (hover && pie && slices[hover.index]) {
			const slice = slices[hover.index]!;
			tip = (
				<>
					<div className="fg-chart-tip-title">{slice.label}</div>
					<div className="fg-chart-tip-row">
						<span className="fg-chart-swatch" style={{ background: slotColor(slice.slot) }} />
						<span>{data.valueLabel}</span>
						<b>{format(slice.value)}</b>
					</div>
				</>
			);
		} else if (hover && !pie && data.categories[hover.index]) {
			tip = (
				<>
					<div className="fg-chart-tip-title">{data.categories[hover.index]!.label}</div>
					{data.series.map((s) => {
						const v = s.values[hover.index];
						return v === null || v === undefined ? null : (
							<div key={s.id} className="fg-chart-tip-row">
								<span className="fg-chart-swatch" style={{ background: slotColor(s.slot) }} />
								<span>{s.label}</span>
								<b>{format(v)}</b>
							</div>
						);
					})}
				</>
			);
		}
	}

	const loaded = store.records.length;
	return (
		<div className="fg-grid fg-chart" data-kind={chart.kind} aria-busy={state.loading || undefined}>
			<div className="fg-chart-head">
				<div className="fg-chart-title">{title}</div>
				{legend}
			</div>
			<div ref={plotRef} className="fg-chart-plot" onMouseLeave={() => setHover(null)}>
				{empty ? (
					<div className="fg-empty">
						{state.loading ? store.t('loading') : store.t(x ? 'noRecords' : 'chartNeedsCategory')}
					</div>
				) : ready ? (
					body
				) : null}
				{tip && hover ? (
					<div
						className="fg-chart-tip"
						role="status"
						style={{ left: Math.max(90, Math.min(width - 90, hover.x)), top: Math.max(8, hover.y) }}
					>
						{tip}
					</div>
				) : null}
			</div>
			{data && !empty ? <DataTable data={data} format={format} /> : null}
			{store.hasMore || data?.truncated ? (
				<div className="fg-chart-note">
					{store.hasMore ? (
						<>
							<span>{store.t('partialRecords', { count: loaded, total: store.total ?? '…' })}</span>
							<button type="button" className="fg-button" onClick={() => store.loadMore()}>
								{store.t('loadMore')}
							</button>
						</>
					) : null}
					{data?.truncated ? <span>{store.t('chartTruncated', { count: data.truncated })}</span> : null}
				</div>
			) : null}
		</div>
	);
}
