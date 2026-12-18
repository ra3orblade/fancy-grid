/**
 * BoardView — one column of cards per group. Columns are virtualised across,
 * the cards of each column down. Dragging a card to another column changes
 * the grouped property; dragging inside a column reorders.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import { linesByGroup } from '../engine/cards';
import type { ColumnLayout } from '../engine/columns';
import type { RecordLine } from '../engine/lines';
import { CardSize, GridMenu, InsertPlacement } from '../types/enums';
import type { GroupInfo } from '../types/source';
import { AddButton, Card, GroupToggle, activeCellId, cardHandlers, useViewWiring } from './cards';
import { type DndState, useDrag } from './drag';
import { useGridStore, useStoreState } from './hooks';
import { handleCopy, handleGridKeyDown, handlePaste } from './keyboard';
import { useNativeDrag } from './native-drag';
import type { GridState, GridStore } from './store';

const GAP = 12;
const PADDING = 16;
const CARD_GAP = 8;

type ScrollToLine<TRecord> = (line: RecordLine<TRecord>) => void;

// ── Column ──────────────────────────────────────────────────────────────

interface ColumnProps<TRecord> {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	group: GroupInfo;
	cards: RecordLine<TRecord>[];
	columns: ColumnLayout<TRecord>[];
	idPrefix: string;
	collapsed: boolean;
	selected: Set<string>;
	dnd: DndState;
	style: CSSProperties;
	scrollers: Map<string, ScrollToLine<TRecord>>;
}

function BoardColumn<TRecord>(p: ColumnProps<TRecord>) {
	const { store, state, group, cards } = p;
	const bodyRef = useRef<HTMLDivElement>(null);
	const estimate = 48 + Math.min(p.columns.length, 6) * 22;
	const host = store.config.views?.cards;

	const virtualizer = useVirtualizer({
		count: p.collapsed ? 0 : cards.length,
		getScrollElement: () => bodyRef.current,
		estimateSize: (i) => (host?.estimateHeight?.(cards[i]!.record) ?? estimate) + CARD_GAP,
		getItemKey: (i) => cards[i]!.id,
		overscan: 6,
	});
	const items = virtualizer.getVirtualItems();

	// The board asks a column to bring one of its cards on screen.
	useEffect(() => {
		const map = p.scrollers;
		map.set(group.id, (line) => {
			const index = cards.indexOf(line);
			if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
		});
		return () => {
			map.delete(group.id);
		};
	}, [p.scrollers, group.id, cards, virtualizer]);

	// Remote sources: page in more of this group as its end nears.
	const lastIndex = items[items.length - 1]?.index ?? -1;
	useEffect(() => {
		if (!store.paged || p.collapsed) return;
		if (lastIndex >= cards.length - 5) store.loadMore(group.id);
	}, [store, group.id, lastIndex, cards.length, p.collapsed]);

	const dropHere = p.dnd.valid && p.dnd.groupId === group.id ? p.dnd : null;
	const dropRef = useDrag().useGroupDrop(store, `__column__${group.id}`, {
		groupId: group.id,
		placement: InsertPlacement.End,
	});
	const rowClassName = store.config.chrome?.rowClassName;

	return (
		<div
			ref={dropRef}
			className="fg-board-column"
			role="rowgroup"
			style={p.style}
			data-board-group={group.id}
			data-collapsed={p.collapsed || undefined}
			data-drop-target={dropHere ? '' : undefined}
		>
			<div className="fg-board-head" data-group-header={group.id}>
				<GroupToggle store={store} group={group} collapsed={p.collapsed} />
			</div>
			{p.collapsed ? null : (
				<div ref={bodyRef} className="fg-board-body">
					<div className="fg-board-cards" style={{ height: virtualizer.getTotalSize() }}>
						{items.map((item) => {
							const line = cards[item.index];
							if (!line) return null;
							const isActive = state.activeCell?.lineId === line.id;
							return (
								<div
									key={line.id}
									ref={virtualizer.measureElement}
									data-index={item.index}
									className="fg-board-slot"
									role="presentation"
									style={{ transform: `translateY(${item.start}px)` }}
								>
									<Card
										store={store}
										line={line}
										columns={p.columns}
										idPrefix={p.idPrefix}
										activeKey={isActive ? state.activeCell!.key : null}
										editing={state.editing?.cell.lineId === line.id ? state.editing : null}
										selected={p.selected.has(line.recordId)}
										current={line.recordId === store.currentRecordId}
										className={rowClassName?.(line.record, store.ctx)}
										dragging={p.dnd.ids.includes(line.recordId)}
										drop={dropHere?.lineId === line.id ? dropHere.edge : undefined}
										render={host?.render}
									/>
								</div>
							);
						})}
					</div>
				</div>
			)}
			{store.canCreate && !p.collapsed ? (
				<div className="fg-board-foot">
					<AddButton store={store} groupId={group.id} />
				</div>
			) : null}
		</div>
	);
}

// ── Board ───────────────────────────────────────────────────────────────

function Board<TRecord>({
	store,
	state,
	groups,
}: { store: GridStore<TRecord>; state: GridState<TRecord>; groups: GroupInfo[] }) {
	const { RecordDnd } = useDrag();
	const view = store.view;
	const lines = store.lines;
	const columns = store.layout.columns;
	const size = view.card?.size ?? CardSize.Medium;
	const columnWidth = store.metrics.boardColumnWidth[size];
	const idPrefix = `fg${useId().replace(/[^\w-]/g, '')}`;
	const rootRef = useRef<HTMLDivElement>(null);
	// A card's press belongs to the reorder drag when there is one.
	const nativeDrag = useNativeDrag(store, rootRef, () => store.canReorder);
	const scrollerRef = useRef<HTMLDivElement>(null);
	const scrollers = useRef(new Map<string, ScrollToLine<TRecord>>());
	const byGroup = useMemo(() => linesByGroup(lines), [lines]);
	const collapsed = useMemo(() => new Set(view.groupBy?.collapsed ?? []), [view.groupBy?.collapsed]);
	const selected = useMemo(() => new Set(state.selection), [state.selection]);

	const virtualizer = useVirtualizer({
		horizontal: true,
		count: groups.length,
		getScrollElement: () => scrollerRef.current,
		estimateSize: () => columnWidth + GAP,
		getItemKey: (i) => groups[i]!.id,
		overscan: 2,
		paddingStart: PADDING,
		paddingEnd: PADDING - GAP,
	});
	useEffect(() => {
		virtualizer.measure();
	}, [virtualizer, columnWidth]);

	useViewWiring(store, rootRef, (line) => {
		const index = groups.findIndex((g) => g.id === line.groupId);
		if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
		// The column may only mount after that scroll.
		requestAnimationFrame(() => line.groupId !== undefined && scrollers.current.get(line.groupId)?.(line));
	});

	const handlers = cardHandlers(store, rootRef);

	return (
		<RecordDnd store={store}>
			{(dnd) => (
				<div
					ref={rootRef}
					{...nativeDrag}
					className="fg-grid fg-board"
					role="grid"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a grid is a composite widget; it holds focus and points at the active cell
					tabIndex={0}
					aria-label={view.name}
					aria-rowcount={store.total ?? store.nav.rows.length}
					aria-busy={state.loading || undefined}
					aria-activedescendant={activeCellId(store, idPrefix)}
					data-loading={state.loading || undefined}
					data-dragging={dnd.ids.length ? '' : undefined}
					data-size={size}
					onKeyDown={(e) => handleGridKeyDown(store, e)}
					onCopy={(e) => handleCopy(store, e)}
					onCut={(e) => handleCopy(store, e, true)}
					onPaste={(e) => handlePaste(store, e)}
				>
					<div ref={scrollerRef} className="fg-board-scroller">
						<div className="fg-board-canvas" style={{ width: virtualizer.getTotalSize() }} {...handlers}>
							{virtualizer.getVirtualItems().map((item) => {
								const group = groups[item.index];
								if (!group) return null;
								return (
									<BoardColumn
										key={group.id}
										store={store}
										state={state}
										group={group}
										cards={byGroup.get(group.id) ?? NO_CARDS}
										columns={columns}
										idPrefix={idPrefix}
										collapsed={collapsed.has(group.id)}
										selected={selected}
										dnd={dnd}
										style={{ transform: `translateX(${item.start}px)`, width: columnWidth }}
										scrollers={scrollers.current}
									/>
								);
							})}
						</div>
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

const NO_CARDS: RecordLine<any>[] = [];

export function BoardView<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);

	if (!state.groups) {
		// Not grouped (yet): a board has nothing to lay out.
		const canPick = store.groupable.length > 0 && store.config.menus?.[GridMenu.Group] !== false;
		return (
			<div className="fg-grid fg-board" data-loading={state.loading || undefined}>
				{state.loading ? null : (
					<div className="fg-empty">
						<p>{store.t(store.groupable.length ? 'boardNeedsGroup' : 'boardNoGroups')}</p>
						{canPick ? (
							<button
								type="button"
								className="fg-button"
								data-primary=""
								onClick={(e) => store.openMenu(GridMenu.Group, e.currentTarget)}
							>
								{store.t('chooseGroup')}
							</button>
						) : null}
					</div>
				)}
			</div>
		);
	}
	return <Board store={store} state={state} groups={state.groups} />;
}
