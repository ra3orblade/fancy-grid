/**
 * ListView — one line per record: its title, then the properties it has.
 * Same lines as the table (groups, add rows), without columns.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { type CSSProperties, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { InsertPlacement, LineKind } from '../types/enums';
import { AddButton, Card, GroupToggle, activeCellId, cardHandlers, useLoadMore, useViewWiring } from './cards';
import { DropZone, useDrag } from './drag';
import { DetailRow } from './expansion';
import { useGridStore, useStoreState } from './hooks';
import { handleCopy, handleGridKeyDown, handlePaste } from './keyboard';
import { useNativeDrag } from './native-drag';
import { useRowScroll } from './scroll-target';

export function ListView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const { RecordDnd } = useDrag();
	const state = useStoreState(store);
	const view = store.view;
	const lines = store.lines;
	const columns = store.layout.columns;
	const idPrefix = `fg${useId().replace(/[^\w-]/g, '')}`;
	const rootRef = useRef<HTMLDivElement>(null);
	// A card's press belongs to the reorder drag when there is one.
	const nativeDrag = useNativeDrag(store, rootRef, () => store.canReorder);
	const scrollerRef = useRef<HTMLDivElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);

	// Rows scroll in the view's own scroller, or with the page when the grid is as tall as its rows.
	const scroll = useRowScroll(store, scrollerRef, bodyRef);
	// Rows the host draws (`views.list.render`) are as tall as their content: measured after paint.
	const host = store.config.views?.list;
	const measured = !!host?.render;
	const virtualizer = useVirtualizer({
		...scroll.options,
		count: lines.length,
		estimateSize: (i) => {
			const line = lines[i]!;
			const { metrics } = store;
			if (line.kind === LineKind.Detail)
				return store.config.views?.expansion?.estimateHeight?.(line.record) ?? metrics.detailHeight;
			return line.kind === LineKind.Record
				? (host?.estimateHeight?.(line.record) ?? metrics.listRowHeight)
				: line.kind === LineKind.AddRow
					? metrics.addRowHeight
					: metrics.groupHeight;
		},
		getItemKey: (i) => lines[i]!.id,
		overscan: 10,
	});
	const items = virtualizer.getVirtualItems();

	useViewWiring(store, rootRef, (line) => {
		const index = store.lines.indexOf(line);
		if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
	});
	useLayoutEffect(() => {
		if (state.scrollRev) scroll.toTop();
	}, [state.scrollRev]);
	const visible = items.flatMap((item) => lines[item.index] ?? []);
	useLoadMore(store, lines, visible, !!state.groups);

	const handlers = cardHandlers(store, rootRef);
	const selected = useMemo(() => new Set(state.selection), [state.selection]);
	const rowClassName = store.config.chrome?.rowClassName;
	const empty = !state.loading && lines.every((l) => l.kind !== LineKind.Record && l.kind !== LineKind.GroupHeader);
	const emptyState = store.config.chrome?.emptyState;

	return (
		<RecordDnd store={store}>
			{(dnd) => (
				<div
					ref={rootRef}
					{...nativeDrag}
					className="fg-grid fg-list"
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
								const line = lines[item.index];
								if (!line) return null;
								const style: CSSProperties = {
									transform: `translateY(${item.start - scroll.margin}px)`,
									height: measured && line.kind === LineKind.Record ? undefined : item.size,
								};

								if (line.kind === LineKind.Record) {
									const isActive = state.activeCell?.lineId === line.id;
									return (
										<Card
											key={line.id}
											store={store}
											line={line}
											columns={columns}
											idPrefix={idPrefix}
											activeKey={isActive ? state.activeCell!.key : null}
											editing={state.editing?.cell.lineId === line.id ? state.editing : null}
											selected={selected.has(line.recordId)}
											current={line.recordId === store.currentRecordId}
											className={`fg-row fg-list-row ${rowClassName?.(line.record, store.ctx) ?? ''}`}
											style={style}
											dragging={dnd.ids.includes(line.recordId)}
											drop={dnd.valid && dnd.lineId === line.id ? dnd.edge : undefined}
											render={host?.render}
											measure={measured ? virtualizer.measureElement : undefined}
											index={item.index}
										/>
									);
								}
								if (line.kind === LineKind.Detail) {
									return (
										<DetailRow
											key={line.id}
											store={store}
											line={line}
											index={item.index}
											measure={virtualizer.measureElement}
											style={{ transform: style.transform }}
										/>
									);
								}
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
											key={line.id}
											className="fg-row fg-group"
											style={style}
											data-group-header={line.group.id}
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
											key={line.id}
											className="fg-row fg-add"
											style={style}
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
