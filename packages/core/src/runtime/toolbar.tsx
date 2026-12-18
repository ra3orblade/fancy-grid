/**
 * Toolbar, filter bar and selection bar. The toolbar is declarative:
 * `chrome.toolbar.left/right` list `ToolbarItem`s, dispatched by a switch.
 */

import { DndContext, type DragEndEvent, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { conditionNeedsValue, flattenRules } from '../engine/filter';
import { formatValue } from '../engine/values';
import { updateFilterNode } from '../engine/view';
import type { SelectionAction, ToolbarItem } from '../types/chrome';
import {
	DateQuickOption,
	GridIcon,
	GridMenu,
	PropertyKind,
	SortDirection,
	ToolbarItemKind,
	ViewKind,
} from '../types/enums';
import type { PropertySpec } from '../types/property';
import type { FilterRule, ViewState } from '../types/view';
import { useGridStore, useStoreState } from './hooks';
import { Glyph, IconView, VIEW_ICONS, iconParam } from './icons';
import type { GridStore } from './store';

const DEFAULT_LEFT: ToolbarItem[] = [{ kind: ToolbarItemKind.ViewTabs }];
const DEFAULT_RIGHT: ToolbarItem[] = [
	{ kind: ToolbarItemKind.Search },
	{ kind: ToolbarItemKind.Filter },
	{ kind: ToolbarItemKind.Sort },
	{ kind: ToolbarItemKind.Group },
	{ kind: ToolbarItemKind.Properties },
	{ kind: ToolbarItemKind.ViewSettings },
	{ kind: ToolbarItemKind.New },
];

function iconOf(item: ToolbarItem, fallback: ReactNode): ReactNode {
	if (item.kind === ToolbarItemKind.Custom || !item.icon) return fallback;
	const Component = item.icon.icon;
	return <Component size={item.icon.size ?? 14} weight={item.icon.weight} color={item.icon.color} />;
}

// ── View tabs ───────────────────────────────────────────────────────────

function viewIcon<TRecord>(store: GridStore<TRecord>, kind: ViewKind): ReactNode {
	const own = kind === ViewKind.Custom ? store.config.views?.custom?.icon : undefined;
	return <IconView spec={own ?? iconParam(store.config.icons, VIEW_ICONS[kind])} />;
}

function ViewTab<TRecord>({ store, view, active }: { store: GridStore<TRecord>; view: ViewState; active: boolean }) {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: view.id,
		disabled: !store.features.views.reorder,
	});
	const { role: _role, ...rest } = attributes;
	return (
		<button
			ref={setNodeRef}
			type="button"
			role="tab"
			aria-selected={active}
			className="fg-tab"
			data-active={active || undefined}
			data-dragging={isDragging || undefined}
			style={{ transform: CSS.Translate.toString(transform), transition }}
			{...rest}
			{...listeners}
			onClick={(e) => {
				if (active) store.openMenu(GridMenu.ViewSettings, e.currentTarget, { viewId: view.id });
				else store.setActiveView(view.id);
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				store.openMenu(GridMenu.ViewSettings, e.currentTarget, { viewId: view.id });
			}}
		>
			{viewIcon(store, view.kind)}
			{view.name}
		</button>
	);
}

function ViewTabs<TRecord>({ store }: { store: GridStore<TRecord> }) {
	const { views, activeViewId } = store.getState();
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
	const onDragEnd = (e: DragEndEvent) => {
		if (!e.over || e.active.id === e.over.id) return;
		const to = views.findIndex((v) => v.id === e.over!.id);
		if (to !== -1) store.moveView(String(e.active.id), to);
	};
	return (
		<div className="fg-tabs" role="tablist">
			<DndContext
				sensors={sensors}
				collisionDetection={closestCenter}
				modifiers={[restrictToHorizontalAxis]}
				onDragEnd={onDragEnd}
			>
				<SortableContext items={views.map((v) => v.id)} strategy={horizontalListSortingStrategy}>
					{views.map((view) => (
						<ViewTab key={view.id} store={store} view={view} active={view.id === activeViewId} />
					))}
				</SortableContext>
			</DndContext>
			{store.features.views.create ? (
				<button
					type="button"
					className="fg-button fg-icon-button"
					aria-label={store.t('addView')}
					onClick={() => store.createView()}
				>
					<Glyph icons={store.config.icons} name={GridIcon.Add} size={14} />
				</button>
			) : null}
		</div>
	);
}

// ── Search ──────────────────────────────────────────────────────────────

function SearchBox<TRecord>({ store }: { store: GridStore<TRecord> }) {
	const search = store.getState().search;
	const [open, setOpen] = useState(!!search);
	const [text, setText] = useState(search);
	const ref = useRef<HTMLInputElement>(null);
	const delay = store.features.search.debounceMs;

	useEffect(() => {
		if (text === store.getState().search) return;
		const timer = setTimeout(() => store.setSearch(text), delay);
		return () => clearTimeout(timer);
	}, [text, delay, store]);

	if (!open) {
		return (
			<button
				type="button"
				className="fg-button fg-icon-button"
				aria-label={store.t('search')}
				onClick={() => {
					setOpen(true);
					requestAnimationFrame(() => ref.current?.focus());
				}}
			>
				<Glyph icons={store.config.icons} name={GridIcon.Search} size={14} />
			</button>
		);
	}
	return (
		<label className="fg-search">
			<Glyph icons={store.config.icons} name={GridIcon.Search} size={14} />
			<input
				ref={ref}
				value={text}
				placeholder={store.t('placeholderSearch')}
				aria-label={store.t('search')}
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					if (e.key !== 'Escape') return;
					setText('');
					store.setSearch('');
					setOpen(false);
				}}
				onBlur={() => !text && setOpen(false)}
			/>
			{text ? (
				<button
					type="button"
					className="fg-icon-button"
					aria-label={store.t('clear')}
					onClick={() => {
						setText('');
						store.setSearch('');
						ref.current?.focus();
					}}
				>
					<Glyph icons={store.config.icons} name={GridIcon.Remove} size={12} />
				</button>
			) : null}
		</label>
	);
}

// ── Toolbar ─────────────────────────────────────────────────────────────

function ToolbarButton({
	label,
	icon,
	count,
	primary,
	className,
	onClick,
}: {
	label: string;
	icon: ReactNode;
	count?: number;
	primary?: boolean;
	className?: string;
	onClick: (el: HTMLElement) => void;
}) {
	return (
		<button
			type="button"
			className={clsx('fg-button', className)}
			data-active={count ? '' : undefined}
			data-primary={primary || undefined}
			onClick={(e) => onClick(e.currentTarget)}
		>
			{icon}
			<span>{label}</span>
			{count ? <span className="fg-badge">{count}</span> : null}
		</button>
	);
}

function renderToolbarItem<TRecord>(store: GridStore<TRecord>, item: ToolbarItem<TRecord>): ReactNode {
	const { features } = store;
	const view = store.view;
	const label = (key: string) => (item.kind !== ToolbarItemKind.Custom && item.label) || store.t(key);

	switch (item.kind) {
		case ToolbarItemKind.ViewTabs:
			return features.views.enabled ? <ViewTabs store={store} /> : null;
		case ToolbarItemKind.Search:
			return features.search.enabled ? <SearchBox store={store} /> : null;
		case ToolbarItemKind.Filter:
			if (!features.filtering.enabled) return null;
			return (
				<ToolbarButton
					label={label('filter')}
					icon={iconOf(item, <Glyph icons={store.config.icons} name={GridIcon.Filter} size={14} />)}
					count={flattenRules(view.filter).length}
					className={item.className}
					onClick={(el) => store.openMenu(GridMenu.Filter, el)}
				/>
			);
		case ToolbarItemKind.Sort:
			if (!features.sorting.enabled || store.isFlat()) return null;
			return (
				<ToolbarButton
					label={label('sort')}
					icon={iconOf(item, <Glyph icons={store.config.icons} name={GridIcon.Sort} size={14} />)}
					count={view.sorts.length}
					className={item.className}
					onClick={(el) => store.openMenu(GridMenu.Sort, el)}
				/>
			);
		case ToolbarItemKind.Group:
			if (!store.canGroup || store.isFlat()) return null;
			return (
				<ToolbarButton
					label={label('group')}
					icon={iconOf(item, <Glyph icons={store.config.icons} name={GridIcon.Group} size={14} />)}
					count={view.groupBy ? 1 : 0}
					className={item.className}
					onClick={(el) => store.openMenu(GridMenu.Group, el)}
				/>
			);
		case ToolbarItemKind.Properties:
			if (!features.columnVisibility || store.isFlat()) return null;
			return (
				<ToolbarButton
					label={label('properties')}
					icon={iconOf(item, <Glyph icons={store.config.icons} name={GridIcon.Properties} size={14} />)}
					className={item.className}
					onClick={(el) => store.openMenu(GridMenu.PropertyList, el)}
				/>
			);
		case ToolbarItemKind.ViewSettings:
			return (
				<button
					type="button"
					className={clsx('fg-button fg-icon-button', item.className)}
					aria-label={label('settings')}
					onClick={(e) => store.openMenu(GridMenu.ViewSettings, e.currentTarget, { viewId: view.id })}
				>
					{iconOf(item, <Glyph icons={store.config.icons} name={GridIcon.Settings} size={14} />)}
				</button>
			);
		case ToolbarItemKind.New:
			if (!store.canCreate) return null;
			return (
				<ToolbarButton
					label={label('new')}
					icon={iconOf(
						item,
						<Glyph icons={store.config.icons} name={GridIcon.Add} size={14} weight="bold" />
					)}
					primary
					className={item.className}
					onClick={() => void store.createRecord()}
				/>
			);
		case ToolbarItemKind.Spacer:
			return <span className="fg-toolbar-spacer" />;
		case ToolbarItemKind.Custom:
			return item.render(store.ctx);
	}
}

// ── Selection bar ───────────────────────────────────────────────────────

function SelectionBar<TRecord>({ store, actions }: { store: GridStore<TRecord>; actions: SelectionAction<TRecord>[] }) {
	const ids = store.getState().selection;
	return (
		<div className="fg-toolbar fg-selection-bar" role="toolbar">
			<span className="fg-selection-count">{store.t('selected', { count: ids.length })}</span>
			{actions
				.filter((a) => !a.hidden?.(ids, store.ctx))
				.map((action) => {
					const Icon = action.icon?.icon;
					return (
						<button
							key={action.id}
							type="button"
							className="fg-button"
							data-danger={action.danger || undefined}
							onClick={() => void action.onClick(ids, store.ctx)}
						>
							{Icon ? <Icon size={action.icon!.size ?? 14} /> : null}
							<span>{action.label}</span>
						</button>
					);
				})}
			<span className="fg-toolbar-spacer" />
			<button type="button" className="fg-button" onClick={() => store.setSelection([])}>
				{store.t('deselect')}
			</button>
		</div>
	);
}

export function Toolbar<TRecord = any>() {
	const store = useGridStore<TRecord>();
	const state = useStoreState(store);
	const chrome = store.config.chrome;

	if (state.selection.length && chrome?.selectionBar !== false) {
		const actions: SelectionAction<TRecord>[] = chrome?.selectionBar?.actions ?? [
			{
				id: 'delete',
				label: store.t('delete'),
				icon: iconParam(store.config.icons, GridIcon.Delete),
				danger: true,
				hidden: (_ids, ctx) => !ctx.canRemove,
				onClick: (ids, ctx) => ctx.removeRecords(ids),
			},
		];
		return <SelectionBar store={store} actions={actions} />;
	}
	if (chrome?.toolbar === false) return null;

	const left = chrome?.toolbar?.left ?? DEFAULT_LEFT;
	const right = chrome?.toolbar?.right ?? DEFAULT_RIGHT;
	const render = (item: ToolbarItem<TRecord>, i: number) => {
		const node = renderToolbarItem(store, item);
		return node ? (
			<div key={item.id ?? `${item.kind}-${i}`} className="fg-toolbar-item" data-kind={item.kind}>
				{node}
			</div>
		) : null;
	};
	return (
		<div className={clsx('fg-toolbar', chrome?.toolbar?.className)} role="toolbar">
			<div className="fg-toolbar-side" data-side="left">
				{left.map(render)}
			</div>
			<div className="fg-toolbar-side" data-side="right">
				{right.map(render)}
			</div>
		</div>
	);
}

// ── Filter bar ──────────────────────────────────────────────────────────

function rulePreview<TRecord>(store: GridStore<TRecord>, rule: FilterRule, property: PropertySpec<TRecord>): string {
	const condition = store.t(`condition.${rule.condition}`).toLowerCase();
	if (!conditionNeedsValue(rule.condition)) return condition;
	let value: string;
	if (property.kind === PropertyKind.Date && rule.quickOption && rule.quickOption !== DateQuickOption.ExactDate) {
		const days = rule.value !== undefined && rule.value !== null && rule.value !== '' ? `${rule.value} · ` : '';
		value = `${days}${store.t(`quick.${rule.quickOption}`).toLowerCase()}`;
	} else if (property.kind === PropertyKind.Checkbox) {
		value = store.t(rule.value === true ? 'checked' : 'unchecked').toLowerCase();
	} else value = formatValue(rule.value, property, undefined, store.ctx);
	return value ? `${condition} ${value}` : condition;
}

export function FilterBar<TRecord = any>() {
	const store = useGridStore<TRecord>();
	useStoreState(store);
	const view = store.view;
	const { features } = store;
	if (store.config.chrome?.filterBar === false) return null;
	const rules = features.filtering.enabled ? flattenRules(view.filter) : [];
	const sorts = features.sorting.enabled ? view.sorts : [];
	if (!rules.length && !sorts.length) return null;

	return (
		<div className="fg-filter-bar">
			{sorts.map((sort) => {
				const property = store.getProperty(sort.key);
				if (!property) return null;
				return (
					<span key={sort.id} className="fg-chip" data-kind="sort">
						<button
							type="button"
							className="fg-chip-body"
							onClick={(e) => store.openMenu(GridMenu.Sort, e.currentTarget)}
						>
							{sort.direction === SortDirection.Asc ? (
								<Glyph icons={store.config.icons} name={GridIcon.SortAsc} size={12} />
							) : (
								<Glyph icons={store.config.icons} name={GridIcon.SortDesc} size={12} />
							)}
							{property.name}
						</button>
						<button
							type="button"
							className="fg-chip-remove"
							aria-label={store.t('clear')}
							onClick={() => store.setSorts(view.sorts.filter((s) => s.id !== sort.id))}
						>
							<Glyph icons={store.config.icons} name={GridIcon.Remove} size={10} weight="bold" />
						</button>
					</span>
				);
			})}
			{rules.map((rule) => {
				const property = store.getProperty(rule.key);
				if (!property) return null;
				return (
					<span key={rule.id} className="fg-chip" data-kind="filter">
						<button
							type="button"
							className="fg-chip-body"
							onClick={(e) => store.openMenu(GridMenu.FilterValue, e.currentTarget, { ruleId: rule.id })}
						>
							<strong>{property.name}</strong>
							<span>{rulePreview(store, rule, property)}</span>
						</button>
						<button
							type="button"
							className="fg-chip-remove"
							aria-label={store.t('clear')}
							onClick={() => store.setFilter(updateFilterNode(view.filter, rule.id, () => null))}
						>
							<Glyph icons={store.config.icons} name={GridIcon.Remove} size={10} weight="bold" />
						</button>
					</span>
				);
			})}
			<button
				type="button"
				className="fg-button fg-chip-clear"
				onClick={() => {
					store.updateView({ filter: { ...view.filter, rules: [] }, sorts: [] });
				}}
			>
				{store.t('clearAll')}
			</button>
		</div>
	);
}
