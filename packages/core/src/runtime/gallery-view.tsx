/**
 * GalleryView — cards in a responsive grid. Rows of cards are virtualised;
 * how many cards fit a row follows the container width and the card size.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { type CSSProperties, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cardCover, cardRows, cardsPerRow, coverUrl } from '../engine/cards';
import { CardCover, CardSize, InsertPlacement, LineKind } from '../types/enums';
import { AddButton, Card, GroupToggle, activeCellId, cardHandlers, useLoadMore, useViewWiring } from './cards';
import { DropZone, useDrag } from './drag';
import { useGridStore, useStoreState } from './hooks';
import { handleCopy, handleGridKeyDown, handlePaste } from './keyboard';
import { useNativeDrag } from './native-drag';
import { useRowScroll } from './scroll-target';
import type { GridStore } from './store';

const GAP = 12;
const PADDING = 16;
const LINE_HEIGHT = 40;

export function GalleryView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const { RecordDnd } = useDrag();
	const state = useStoreState(store);
	const view = store.view;
	const lines = store.lines;
	const columns = store.layout.columns;
	const size = view.card?.size ?? CardSize.Medium;
	const cover = useCover(store);
	const idPrefix = `fg${useId().replace(/[^\w-]/g, '')}`;
	const rootRef = useRef<HTMLDivElement>(null);
	// A card's press belongs to the reorder drag when there is one.
	const nativeDrag = useNativeDrag(store, rootRef, () => store.canReorder);
	const scrollerRef = useRef<HTMLDivElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);

	const [width, setWidth] = useState(0);
	useLayoutEffect(() => {
		const el = scrollerRef.current;
		if (!el) return;
		const read = () => setWidth(el.clientWidth);
		read();
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null;
		observer?.observe(el);
		return () => observer?.disconnect();
	}, []);

	const perRow = cardsPerRow(width - PADDING * 2, store.metrics.galleryCardWidth[size], GAP);
	const rows = useMemo(() => cardRows(lines, perRow), [lines, perRow]);
	// Cards grow with what they show, so rows are measured rather than assumed.
	const estimate = 72 + Math.min(columns.length, 6) * 24 + (cover ? 120 : 0);
	const host = store.config.views?.cards;
	const aspect = view.card?.aspect;

	// Rows scroll in the view's own scroller, or with the page when the grid is as tall as its rows.
	const scroll = useRowScroll(store, scrollerRef, bodyRef);
	const virtualizer = useVirtualizer({
		...scroll.options,
		count: rows.length,
		estimateSize: (i) => {
			const row = rows[i]!;
			if (!row.cards) return LINE_HEIGHT;
			const own = host?.estimateHeight
				? Math.max(...row.cards.map((c) => host.estimateHeight!(c.record)))
				: estimate;
			return own + GAP;
		},
		getItemKey: (i) => rows[i]!.id,
		overscan: 4,
		paddingStart: PADDING - GAP / 2,
		paddingEnd: PADDING,
	});
	const items = virtualizer.getVirtualItems();
	// A different card size or cover changes every height at once.
	useLayoutEffect(() => {
		virtualizer.measure();
	}, [virtualizer, size, cover, perRow, columns]);

	useViewWiring(store, rootRef, (line) => {
		const index = rows.findIndex((row) => row.cards?.includes(line));
		if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
	});
	useLayoutEffect(() => {
		if (state.scrollRev) scroll.toTop();
	}, [state.scrollRev]);
	const visible = items.flatMap((item) => {
		const row = rows[item.index];
		return row?.cards ?? (row?.line ? [row.line] : []);
	});
	useLoadMore(store, lines, visible, !!state.groups);

	const handlers = cardHandlers(store, rootRef);
	const selected = useMemo(() => new Set(state.selection), [state.selection]);
	const rowClassName = store.config.chrome?.rowClassName;
	const empty = !state.loading && lines.every((l) => l.kind !== LineKind.Record && l.kind !== LineKind.GroupHeader);
	const emptyState = store.config.chrome?.emptyState;

	return (
		<RecordDnd store={store} horizontal>
			{(dnd) => (
				<div
					ref={rootRef}
					{...nativeDrag}
					className="fg-grid fg-gallery"
					role="grid"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a grid is a composite widget; it holds focus and points at the active cell
					tabIndex={0}
					aria-label={view.name}
					aria-rowcount={store.total ?? store.nav.rows.length}
					aria-busy={state.loading || undefined}
					aria-activedescendant={activeCellId(store, idPrefix)}
					data-loading={state.loading || undefined}
					data-fits={store.autoHeight || undefined}
					data-page-scroll={scroll.page || undefined}
					data-size={size}
					data-aspect={cover ? aspect : undefined}
					data-dragging={dnd.ids.length ? '' : undefined}
					onKeyDown={(e) => handleGridKeyDown(store, e)}
					onCopy={(e) => handleCopy(store, e)}
					onCut={(e) => handleCopy(store, e, true)}
					onPaste={(e) => handlePaste(store, e)}
				>
					<div ref={scrollerRef} className="fg-scroller">
						<div
							ref={bodyRef}
							className="fg-body"
							style={{ height: virtualizer.getTotalSize() }}
							{...handlers}
						>
							{items.map((item) => {
								const row = rows[item.index];
								if (!row) return null;
								const style: CSSProperties = {
									transform: `translateY(${item.start - scroll.margin}px)`,
								};

								if (row.cards) {
									return (
										<div
											key={row.id}
											ref={virtualizer.measureElement}
											data-index={item.index}
											className="fg-gallery-row"
											role="presentation"
											style={{
												...style,
												gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))`,
											}}
										>
											{row.cards.map((line) => {
												const isActive = state.activeCell?.lineId === line.id;
												return (
													<Card
														key={line.id}
														store={store}
														line={line}
														columns={columns}
														idPrefix={idPrefix}
														activeKey={isActive ? state.activeCell!.key : null}
														editing={
															state.editing?.cell.lineId === line.id
																? state.editing
																: null
														}
														selected={selected.has(line.recordId)}
														current={line.recordId === store.currentRecordId}
														className={rowClassName?.(line.record, store.ctx)}
														cover={cover}
														render={host?.render}
														dragging={dnd.ids.includes(line.recordId)}
														drop={
															dnd.valid && dnd.lineId === line.id ? dnd.edge : undefined
														}
													/>
												);
											})}
										</div>
									);
								}
								const line = row.line!;
								if (line.kind === LineKind.GroupHeader) {
									return (
										<DropZone
											store={store}
											id={line.id}
											data={{
												lineId: line.id,
												groupId: line.group.id,
												placement: InsertPlacement.Start,
											}}
											state={dnd}
											key={row.id}
											className="fg-gallery-line fg-group"
											style={{ ...style, height: item.size }}
											data-collapsed={line.collapsed || undefined}
										>
											<GroupToggle store={store} group={line.group} collapsed={line.collapsed} />
										</DropZone>
									);
								}
								if (line.kind === LineKind.AddRow) {
									return (
										<DropZone
											store={store}
											id={line.id}
											data={{
												lineId: line.id,
												groupId: line.groupId,
												placement: InsertPlacement.End,
											}}
											state={dnd}
											key={row.id}
											className="fg-gallery-line fg-add"
											style={{ ...style, height: item.size }}
										>
											<AddButton store={store} groupId={line.groupId} />
										</DropZone>
									);
								}
								return null;
							})}
						</div>
						{empty ? (
							<div className="fg-empty">
								{typeof emptyState === 'function'
									? emptyState(store.ctx)
									: (emptyState ??
										store.t(state.search || view.filter.rules.length ? 'noResults' : 'noRecords'))}
							</div>
						) : null}
					</div>
					{state.loading ? (
						<div className="fg-loading" role="status">
							{store.t('loading')}
						</div>
					) : null}
				</div>
			)}
		</RecordDnd>
	);
}

/** The cover image of each card, or null for no cover area (`CardState.cover`). */
function useCover<TRecord>(store: GridStore<TRecord>): ((record: TRecord) => string | null) | null {
	const card = store.view.card;
	const getCover = store.config.views?.cards?.getCover;
	const { kind, key } = cardCover(card, !!getCover);
	const property = key ? store.getProperty(key) : undefined;
	return useMemo(() => {
		if (kind === CardCover.Computed && getCover) return (record: TRecord) => getCover(record, store.ctx) ?? null;
		if (kind === CardCover.Property && property) return (record: TRecord) => coverUrl(record, property);
		return null;
	}, [kind, property, getCover, store]);
}
