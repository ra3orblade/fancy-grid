/**
 * BoardView — one column of cards per group. Columns are virtualised across,
 * the cards of each column down. Dragging a card to another column changes
 * the grouped property; dragging inside a column reorders.
 *
 * With lanes (`GroupByState.laneKey`) the columns repeat in each lane: lanes
 * are virtualised down, the cells of a lane across (sharing the columns'
 * virtualiser), and each cell's cards down inside it, up to
 * `--fg-lane-max-height`. Dragging into another lane changes the lane property.
 */

import { type Virtualizer, useVirtualizer } from '@tanstack/react-virtual';
import { type CSSProperties, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
	/** A cell of this lane: no header of its own (the board's head row has it). */
	laneId?: string;
}

/** Key of a board cell in the scrollers map: the group, and the lane when there are lanes. */
const cellKey = (groupId: string, laneId?: string) => (laneId === undefined ? groupId : `${groupId}\u0000${laneId}`);

function BoardColumn<TRecord>(p: ColumnProps<TRecord>) {
	const { store, state, group, cards, laneId } = p;
	const key = cellKey(group.id, laneId);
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
		map.set(key, (line) => {
			const index = cards.indexOf(line);
			if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
		});
		return () => {
			map.delete(key);
		};
	}, [p.scrollers, key, cards, virtualizer]);

	// Remote sources: page in more of this group as its end nears.
	const lastIndex = items[items.length - 1]?.index ?? -1;
	useEffect(() => {
		if (!store.paged || p.collapsed) return;
		if (lastIndex >= cards.length - 5) store.loadMore(group.id);
	}, [store, group.id, lastIndex, cards.length, p.collapsed]);

	const dropHere = p.dnd.valid && p.dnd.groupId === group.id && p.dnd.laneId === laneId ? p.dnd : null;
	const dropRef = useDrag().useGroupDrop(store, `__column__${key}`, {
		groupId: group.id,
		laneId,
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
			data-board-lane={laneId}
			data-collapsed={p.collapsed || undefined}
			data-drop-target={dropHere ? '' : undefined}
		>
			{laneId === undefined ? (
				<div className="fg-board-head" data-group-header={group.id}>
					<GroupToggle store={store} group={group} collapsed={p.collapsed} />
				</div>
			) : null}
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
					<AddButton store={store} groupId={group.id} laneId={laneId} />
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
	const lanes = store.lanes;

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

	const laneScroll = useRef<((laneId: string) => void) | null>(null);
	useViewWiring(store, rootRef, (line) => {
		const index = groups.findIndex((g) => g.id === line.groupId);
		if (index !== -1) virtualizer.scrollToIndex(index, { align: 'auto' });
		const laneId = store.laneOf(line.recordId);
		if (laneId !== undefined) laneScroll.current?.(laneId);
		// The cell may only mount after those scrolls.
		requestAnimationFrame(
			() => line.groupId !== undefined && scrollers.current.get(cellKey(line.groupId, laneId))?.(line)
		);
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
					<div ref={scrollerRef} className="fg-board-scroller" data-lanes={lanes ? '' : undefined}>
						{lanes ? (
							<LaneRows
								store={store}
								state={state}
								groups={groups}
								lanes={lanes.lanes}
								byGroup={byGroup}
								columns={columns}
								columnWidth={columnWidth}
								idPrefix={idPrefix}
								collapsed={collapsed}
								selected={selected}
								dnd={dnd}
								across={virtualizer}
								scrollerRef={scrollerRef}
								scrollers={scrollers.current}
								laneScroll={laneScroll}
								handlers={handlers}
							/>
						) : (
							<div
								className="fg-board-canvas"
								style={{ width: virtualizer.getTotalSize() }}
								{...handlers}
							>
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
						)}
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

// ── Lanes ───────────────────────────────────────────────────────────────

interface LaneRowsProps<TRecord> {
	store: GridStore<TRecord>;
	state: GridState<TRecord>;
	groups: GroupInfo[];
	lanes: GroupInfo[];
	byGroup: Map<string, RecordLine<TRecord>[]>;
	columns: ColumnLayout<TRecord>[];
	columnWidth: number;
	idPrefix: string;
	collapsed: Set<string>;
	selected: Set<string>;
	dnd: DndState;
	/** The board's column virtualiser, shared by the head row and every lane. */
	across: Virtualizer<HTMLDivElement, Element>;
	scrollerRef: React.RefObject<HTMLDivElement | null>;
	scrollers: Map<string, ScrollToLine<TRecord>>;
	laneScroll: React.MutableRefObject<((laneId: string) => void) | null>;
	handlers: ReturnType<typeof cardHandlers>;
}

/** Board with lanes: a sticky row of column heads, then one row of cells per lane. */
function LaneRows<TRecord>(p: LaneRowsProps<TRecord>) {
	const { store, groups, lanes, across } = p;
	const headRef = useRef<HTMLDivElement>(null);
	const [headHeight, setHeadHeight] = useState(0);
	useLayoutEffect(() => {
		setHeadHeight(headRef.current?.offsetHeight ?? 0);
	}, []);
	const collapsedLanes = useMemo(
		() => new Set(store.view.groupBy?.collapsedLanes ?? []),
		[store.view.groupBy?.collapsedLanes]
	);
	// Each lane's cards, by column.
	const cells = useMemo(() => {
		const out = new Map<string, RecordLine<TRecord>[]>();
		for (const [groupId, lines] of p.byGroup) {
			for (const line of lines) {
				const key = cellKey(groupId, store.laneOf(line.recordId));
				const list = out.get(key);
				if (list) list.push(line);
				else out.set(key, [line]);
			}
		}
		return out;
	}, [p.byGroup, store]);

	const down = useVirtualizer({
		count: lanes.length,
		getScrollElement: () => p.scrollerRef.current,
		estimateSize: () => 240,
		getItemKey: (i) => lanes[i]!.id,
		overscan: 2,
		scrollMargin: headHeight,
	});
	p.laneScroll.current = (laneId) => {
		const index = lanes.findIndex((l) => l.id === laneId);
		if (index !== -1) down.scrollToIndex(index, { align: 'auto' });
	};
	const columnsAcross = across.getVirtualItems();
	const lead = columnsAcross[0]?.start ?? 0;
	const width = across.getTotalSize();

	return (
		<div className="fg-board-canvas" style={{ width }} {...p.handlers}>
			<div ref={headRef} className="fg-board-heads" style={{ paddingLeft: lead }}>
				{columnsAcross.map((item) => {
					const group = groups[item.index];
					if (!group) return null;
					return (
						<div
							key={group.id}
							className="fg-board-head"
							data-group-header={group.id}
							data-collapsed={p.collapsed.has(group.id) || undefined}
							style={{ width: p.columnWidth }}
						>
							<GroupToggle store={store} group={group} collapsed={p.collapsed.has(group.id)} />
						</div>
					);
				})}
			</div>
			<div className="fg-board-lanes" style={{ height: down.getTotalSize() }}>
				{down.getVirtualItems().map((item) => {
					const lane = lanes[item.index];
					if (!lane) return null;
					const closed = collapsedLanes.has(lane.id);
					return (
						<div
							key={lane.id}
							ref={down.measureElement}
							data-index={item.index}
							className="fg-board-lane"
							role="rowgroup"
							data-lane={lane.id}
							data-collapsed={closed || undefined}
							style={{ transform: `translateY(${item.start - down.options.scrollMargin}px)` }}
						>
							<div className="fg-board-lane-head">
								<GroupToggle store={store} group={lane} collapsed={closed} lane />
							</div>
							{closed ? null : (
								<div className="fg-board-lane-cells" style={{ paddingLeft: lead }}>
									{columnsAcross.map((col) => {
										const group = groups[col.index];
										if (!group) return null;
										return (
											<BoardColumn
												key={group.id}
												store={store}
												state={p.state}
												group={group}
												laneId={lane.id}
												cards={cells.get(cellKey(group.id, lane.id)) ?? NO_CARDS}
												columns={p.columns}
												idPrefix={p.idPrefix}
												collapsed={p.collapsed.has(group.id)}
												selected={p.selected}
												dnd={p.dnd}
												style={{ width: p.columnWidth }}
												scrollers={p.scrollers}
											/>
										);
									})}
								</div>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}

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
