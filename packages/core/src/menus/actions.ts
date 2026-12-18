/**
 * Menus that are plain lists: column actions, aggregate picker, group picker,
 * row context menu and the property (column) list.
 */

import {
	BodyKind,
	Horizontal,
	type IconParam,
	type MenuConfig,
	RowKind,
	SortAxis,
	SourceKind,
	Vertical,
	defineMenu,
} from '@react-fancy-menus/core';
import { aggregatesFor } from '../engine/aggregate';
import { arrayMove } from '../engine/columns';
import { conditionsFor } from '../engine/filter';
import { canGroupBy, canLane, groupSpecOf } from '../engine/group';
import { uid } from '../engine/view';
import { KIND_ICONS, iconParam, propertyIcon } from '../runtime/icons';
import { storeOf } from '../runtime/store';
import type { GridCtx } from '../types/context';
import {
	AggregateKind,
	Align,
	DateBucket,
	EmptyPlacement,
	GridIcon,
	GridMenu,
	GroupOrder,
	PropertyKind,
	SortDirection,
	ViewKind,
} from '../types/enums';
import { type ActionItem, type GridMenuData, MENU_GROUP, actionMenu, divider, focusGridOf, section } from './shared';

// ── Column header menu ──────────────────────────────────────────────────

interface PropertyData extends GridMenuData {
	key: string;
}

export const propertyEditMenu = actionMenu<PropertyData>(
	GridMenu.PropertyEdit,
	({ grid, key }) => {
		const store = storeOf(grid);
		const { features } = store;
		const property = grid.getProperty(key);
		const column = store.layout.columns.find((c) => c.key === key);
		if (!property || !column) return [];
		const view = grid.view;
		const t = grid.t;
		const items: ActionItem[] = [];
		const sort = view.sorts.find((s) => s.key === key);

		if (features.sorting.enabled && property.sort !== false) {
			const setSort = (direction: SortDirection) => {
				const rule = { id: sort?.id ?? uid('sort'), key, direction, empty: sort?.empty ?? EmptyPlacement.End };
				const others = features.sorting.multi ? view.sorts.filter((s) => s.key !== key) : [];
				grid.setSorts(sort?.direction === direction ? others : [...others, rule]);
			};
			items.push(
				{
					id: 'asc',
					name: t('sortAsc'),
					icon: iconParam(grid.config.icons, GridIcon.SortAsc),
					checked: sort?.direction === SortDirection.Asc,
					run: () => setSort(SortDirection.Asc),
				},
				{
					id: 'desc',
					name: t('sortDesc'),
					icon: iconParam(grid.config.icons, GridIcon.SortDesc),
					checked: sort?.direction === SortDirection.Desc,
					run: () => setSort(SortDirection.Desc),
				}
			);
		}
		const conditions = conditionsFor(property);
		if (features.filtering.enabled && conditions.length) {
			items.push({
				id: 'filter',
				name: t('filterBy'),
				icon: iconParam(grid.config.icons, GridIcon.Filter),
				run: (g) => {
					const rule = { id: uid('rule'), key, condition: conditions[0]! };
					g.setFilter({ ...g.view.filter, rules: [...g.view.filter.rules, rule] });
					g.openMenu(GridMenu.FilterValue, store.headElement(key), { ruleId: rule.id });
				},
			});
		}
		if (grid.canGroup && canGroupBy(property, features.grouping.allowedKinds)) {
			const grouped = view.groupBy?.key === key;
			items.push({
				id: 'group',
				name: t('groupBy'),
				icon: iconParam(grid.config.icons, GridIcon.Group),
				checked: grouped,
				run: (g) => g.setGroupBy(grouped ? undefined : key),
			});
		}
		if (store.canAggregate && aggregatesFor(property).length) {
			items.push({
				id: 'calculate',
				name: t('calculate'),
				icon: iconParam(grid.config.icons, GridIcon.Calculate),
				caption: column.view.aggregate ? t(`aggregate.${column.view.aggregate}`) : undefined,
				run: (g) => g.openMenu(GridMenu.Aggregate, store.headElement(key), { key }),
			});
		}

		const layout: ActionItem[] = [];
		if (features.columnRename) {
			layout.push({
				id: 'rename',
				name: t('renameColumn'),
				icon: iconParam(grid.config.icons, GridIcon.Rename),
				run: (g) => {
					g.closeMenus();
					store.startColumnRename(key);
				},
			});
		}
		layout.push({
			id: 'icon-only',
			name: t('iconOnly'),
			icon: iconParam(grid.config.icons, GridIcon.IconOnly),
			checked: !!column.view.iconOnly,
			run: (g) => g.updateColumn(key, { iconOnly: !column.view.iconOnly || undefined }),
		});
		if (features.wrap) {
			layout.push({
				id: 'wrap',
				name: t('wrapColumn'),
				icon: iconParam(grid.config.icons, GridIcon.Wrap),
				checked: !!column.view.wrap,
				run: (g) => g.updateColumn(key, { wrap: !column.view.wrap || undefined }),
			});
		}
		const current =
			column.view.align ?? property.align ?? (property.kind === PropertyKind.Number ? Align.Right : Align.Left);
		const alignIcons = {
			[Align.Left]: GridIcon.AlignLeft,
			[Align.Center]: GridIcon.AlignCenter,
			[Align.Right]: GridIcon.AlignRight,
		};
		for (const align of [Align.Left, Align.Center, Align.Right]) {
			layout.push({
				id: `align-${align}`,
				name: `${t('align')}: ${t(`align.${align}`).toLowerCase()}`,
				icon: iconParam(grid.config.icons, alignIcons[align]),
				checked: current === align,
				run: (g) => g.updateColumn(key, { align }),
			});
		}
		if (features.frozen.userConfigurable) {
			const upTo = column.index + 1;
			if (view.frozenCount === upTo) {
				layout.push({
					id: 'unfreeze',
					name: t('unfreeze'),
					icon: iconParam(grid.config.icons, GridIcon.Freeze),
					run: (g) => g.setFrozenCount(0),
				});
			} else if (upTo <= features.frozen.max) {
				layout.push({
					id: 'freeze',
					name: t('freezeUpTo'),
					icon: iconParam(grid.config.icons, GridIcon.Freeze),
					run: (g) => g.setFrozenCount(upTo),
				});
			}
		}
		if (features.columnVisibility && !property.primary) {
			layout.push({
				id: 'hide',
				name: t('hide'),
				icon: iconParam(grid.config.icons, GridIcon.Hide),
				run: (g) => g.updateColumn(key, { visible: false }),
			});
		}
		// Changes to the property itself, for every view: through the host's hooks.
		const edit: ActionItem[] = [];
		if (store.canChangePropertyKind(key)) {
			edit.push({
				id: 'kind',
				name: t('propertyType'),
				icon: iconParam(grid.config.icons, KIND_ICONS[property.kind]),
				caption: t(`propertyKind.${property.kind}`),
				run: () => store.openMenu(GridMenu.PropertyKind, store.headElement(key), { key }),
			});
		}
		if (store.canCreateProperty) {
			edit.push({
				id: 'insert-right',
				name: t('insertPropertyRight'),
				icon: iconParam(grid.config.icons, GridIcon.Add),
				run: () => store.openMenu(GridMenu.PropertyCreate, store.headElement(key), { afterKey: key }),
			});
		}
		if (store.canDeleteProperty(key)) {
			edit.push({
				id: 'delete-property',
				name: t('deleteProperty'),
				icon: iconParam(grid.config.icons, GridIcon.Delete),
				danger: true,
				run: () => void store.deleteProperty(key),
			});
		}
		const out: ActionItem[] = [];
		for (const [i, part] of [items, layout, edit].filter((p) => p.length).entries()) {
			if (i) out.push(divider(`d${i}`));
			out.push(...part);
		}
		return out;
	},
	{ width: 248 }
);

// ── Property kind picker ────────────────────────────────────────────────

export const propertyKindMenu = actionMenu<PropertyData>(
	GridMenu.PropertyKind,
	({ grid, key }) => {
		const store = storeOf(grid);
		const property = grid.getProperty(key);
		if (!property) return [];
		return store.features.propertyEditing.kinds.map((kind) => ({
			id: kind,
			name: grid.t(`propertyKind.${kind}`),
			icon: iconParam(grid.config.icons, KIND_ICONS[kind]),
			checked: property.kind === kind,
			run: () => void store.changePropertyKind(key, kind),
		}));
	},
	{ width: 220, title: ({ grid }) => grid.t('propertyType') }
);

// ── Aggregate picker ────────────────────────────────────────────────────

export const aggregateMenu = actionMenu<PropertyData>(
	GridMenu.Aggregate,
	({ grid, key }) => {
		const property = grid.getProperty(key);
		if (!property) return [];
		const current = grid.view.properties.find((p) => p.key === key)?.aggregate ?? AggregateKind.None;
		return [AggregateKind.None, ...aggregatesFor(property)].map((kind) => ({
			id: kind,
			name: grid.t(`aggregate.${kind}`),
			checked: current === kind,
			run: (g) => {
				g.setAggregate(key, kind);
				g.closeMenus();
			},
		}));
	},
	{ width: 200 }
);

// ── Group picker ────────────────────────────────────────────────────────

export const groupMenu = actionMenu<GridMenuData>(GridMenu.Group, ({ grid }) => {
	const store = storeOf(grid);
	const current = grid.view.groupBy?.key;
	const options = grid.properties.filter((p) => canGroupBy(p, store.features.grouping.allowedKinds));
	return [
		{ id: '__none__', name: grid.t('groupNone'), checked: !current, run: (g) => g.setGroupBy(undefined) },
		...(options.length ? [divider('d')] : []),
		...options.map(
			(p): ActionItem => ({
				id: p.key,
				name: p.name,
				icon: propertyIcon(p, 14, grid.config.icons),
				checked: current === p.key,
				run: (g) => g.setGroupBy(p.key),
			})
		),
		...groupOptionItems(grid),
	];
});

/** The grouped view's date span and group order, each shown when there is a choice. */
function groupOptionItems(grid: GridCtx): ActionItem[] {
	const store = storeOf(grid);
	const groupBy = grid.view.groupBy;
	const property = groupBy ? store.getProperty(groupBy.key) : undefined;
	if (!groupBy || !property) return [];
	const { dateBuckets, orders } = store.features.grouping;
	const items: ActionItem[] = [];
	if (property.kind === PropertyKind.Date && !groupSpecOf(property)?.getGroupId && dateBuckets.length > 1) {
		const bucket = groupBy.dateBucket ?? DateBucket.Day;
		items.push(
			divider('d-bucket'),
			section('s-bucket', grid.t('groupDateBucket')),
			...dateBuckets.map(
				(b): ActionItem => ({
					id: `bucket:${b}`,
					name: grid.t(`dateBucket.${b}`),
					checked: bucket === b,
					keepOpen: true,
					run: (g) => g.setGroupOptions({ dateBucket: b }),
				})
			)
		);
	}
	if (store.features.grouping.lanes && grid.view.kind === ViewKind.Board) {
		const lanes = grid.properties.filter(
			(p) => p.key !== groupBy.key && canLane(p, store.features.grouping.allowedKinds)
		);
		if (lanes.length) {
			items.push(
				divider('d-lanes'),
				section('s-lanes', grid.t('groupLanes')),
				{
					id: 'lane:',
					name: grid.t('laneNone'),
					checked: !groupBy.laneKey,
					keepOpen: true,
					run: (g) => g.setLane(undefined),
				},
				...lanes.map(
					(p): ActionItem => ({
						id: `lane:${p.key}`,
						name: p.name,
						icon: propertyIcon(p, 14, grid.config.icons),
						checked: groupBy.laneKey === p.key,
						keepOpen: true,
						run: (g) => g.setLane(p.key),
					})
				)
			);
		}
	}
	if (orders.length > 1) {
		const mode = groupBy.orderMode ?? GroupOrder.Manual;
		items.push(
			divider('d-order'),
			section('s-order', grid.t('groupOrderBy')),
			...orders.map(
				(o): ActionItem => ({
					id: `order:${o}`,
					name: grid.t(`groupOrder.${o}`),
					checked: mode === o,
					keepOpen: true,
					run: (g) => g.setGroupOptions({ orderMode: o }),
				})
			)
		);
	}
	if (store.features.grouping.showEmpty) {
		items.push(divider('d-empty'), {
			id: 'hide-empty',
			name: grid.t('hideEmptyGroups'),
			checked: !!groupBy.hideEmpty,
			keepOpen: true,
			run: (g) => g.setGroupOptions({ hideEmpty: !groupBy.hideEmpty || undefined }),
		});
	}
	return items;
}

// ── Calendar day ("+N more") ───────────────────────────────────────────

interface DayData extends GridMenuData {
	/** The day, as a timestamp. */
	day: number;
}

export const calendarDayMenu = actionMenu<DayData>(
	GridMenu.CalendarDay,
	({ grid, day }) => {
		const store = storeOf(grid);
		return store.recordsOnDay(new Date(day)).map(
			(record): ActionItem => ({
				id: store.adapter.getId(record),
				name: store.recordTitle(record) || grid.t('untitled'),
				run: () => store.activateRecord(store.adapter.getId(record)),
			})
		);
	},
	{
		width: 260,
		title: ({ grid, day }) =>
			new Date(day).toLocaleDateString(storeOf(grid).calendarLocale, {
				weekday: 'long',
				month: 'long',
				day: 'numeric',
			}),
	}
);

// ── Row context menu ────────────────────────────────────────────────────

interface RowData extends GridMenuData {
	recordId: string;
}

export const rowContextMenu = actionMenu<RowData>(
	GridMenu.RowContext,
	({ grid, recordId }) => {
		const ids = grid.selection.includes(recordId) ? grid.selection : [recordId];
		const items: ActionItem[] = [];
		if (storeOf(grid).canOpen && ids.length === 1) {
			items.push({
				id: 'open',
				name: grid.t('open'),
				icon: iconParam(grid.config.icons, GridIcon.Open),
				run: (g) => g.openRecord(recordId),
			});
		}
		if (grid.canRemove) {
			if (items.length) items.push(divider('d'));
			items.push({
				id: 'delete',
				name: ids.length > 1 ? `${grid.t('delete')} (${ids.length})` : grid.t('delete'),
				icon: iconParam(grid.config.icons, GridIcon.Delete),
				danger: true,
				run: (g) => g.removeRecords(ids),
			});
		}
		return items.length ? items : [section('empty', grid.t('empty'))];
	},
	{ width: 200 }
);

// ── Property list: show / hide / reorder ────────────────────────────────

interface PropertyItem {
	id: string;
	name: string;
	visible: boolean;
	primary: boolean;
	icon?: IconParam;
	/** The line above the filter-row switch. */
	divider?: boolean;
	/** The switch that shows the filter row (`features.filterRow`). */
	filterRow?: boolean;
	/** Opens `GridMenu.PropertyCreate`. */
	create?: boolean;
}

/** Entries after the properties: a divider and the filter-row switch, when the grid has a filter row. */
function propertyListExtras(grid: GridMenuData['grid']): PropertyItem[] {
	const store = storeOf(grid);
	const base = { visible: false, primary: false };
	const create: PropertyItem[] = store.canCreateProperty
		? [
				{ ...base, id: 'fg-divider-create', name: '', divider: true },
				{
					...base,
					id: 'fg-create',
					name: grid.t('newProperty'),
					icon: iconParam(grid.config.icons, GridIcon.Add, 14),
					create: true,
				},
			]
		: [];
	if (!store.features.filterRow.enabled || grid.view.kind !== ViewKind.Grid) return create;
	return [
		...create,
		{ ...base, id: 'fg-divider', name: '', divider: true },
		{
			...base,
			id: 'fg-filter-row',
			name: grid.t('filterRow'),
			visible: store.filterRowVisible,
			icon: iconParam(grid.config.icons, GridIcon.Filter, 14),
			filterRow: true,
		},
	];
}

export const propertyListMenu: MenuConfig<GridMenuData, any, PropertyItem> = defineMenu<
	GridMenuData,
	any,
	PropertyItem
>({
	id: GridMenu.PropertyList,
	group: MENU_GROUP,
	position: { vertical: Vertical.Bottom, horizontal: Horizontal.Right, width: 280, offsetY: 4, maxHeight: 420 },
	chrome: { title: (ctx) => (ctx.data as GridMenuData).grid.t('properties') },
	body: {
		kind: BodyKind.List,
		source: {
			kind: SourceKind.Prop,
			getItems: ({ grid }) => [
				...grid.view.properties.flatMap((vp): PropertyItem[] => {
					const property = grid.getProperty(vp.key);
					if (!property || property.hidden) return [];
					return [
						{
							id: vp.key,
							name: vp.label || property.name,
							visible: vp.visible,
							primary: !!property.primary,
							icon: propertyIcon(property, 14, grid.config.icons),
						},
					];
				}),
				...propertyListExtras(grid),
			],
		},
		rows: [
			{ kind: RowKind.Divider, match: (it) => !!it.divider },
			{
				kind: RowKind.Item,
				match: (it) => !!it.create,
				name: (it) => it.name,
				icon: (it) => it.icon,
				onClick: (_, e, ctx) => {
					// Open where this menu was: its row goes away with it.
					const rect = (e.currentTarget as Element | null)?.getBoundingClientRect() ?? null;
					ctx.close();
					storeOf((ctx.data as GridMenuData).grid).openMenu(GridMenu.PropertyCreate, rect);
				},
			},
			{
				kind: RowKind.Switch,
				match: (it) => !!it.filterRow,
				name: (it) => it.name,
				icon: (it) => it.icon,
				switchValue: (it) => it.visible,
				onSwitch: (_, value, ctx) => storeOf((ctx.data as GridMenuData).grid).showFilterRow(value),
			},
			{
				kind: RowKind.Switch,
				match: (it) => it.primary,
				name: (it) => it.name,
				icon: (it) => it.icon,
				switchValue: () => true,
				readonly: true,
				onSwitch: () => {},
			},
			{
				kind: RowKind.Sortable,
				inner: {
					kind: RowKind.Switch,
					name: (it) => it.name,
					icon: (it) => it.icon,
					switchValue: (it) => it.visible,
					onSwitch: (it, value, ctx) =>
						(ctx.data as GridMenuData).grid.updateColumn(it.id, { visible: value }),
				},
				onReorder: () => {},
			},
		],
		sortable: {
			axis: SortAxis.Y,
			isDraggable: (it) => !it.primary,
			onReorder: (oldIndex, newIndex, ctx) => {
				const grid = (ctx.data as GridMenuData).grid;
				// Indices are positions in the menu, which lists every non-hidden property in view order.
				const listed = grid.view.properties.filter((vp) => {
					const p = grid.getProperty(vp.key);
					return p && !p.hidden;
				});
				const moved = arrayMove(listed, oldIndex, newIndex);
				const rest = grid.view.properties.filter((vp) => !listed.includes(vp));
				grid.updateView({ properties: [...moved, ...rest] });
			},
		},
	},
	lifecycle: { onClose: (ctx) => focusGridOf(ctx.data as GridMenuData) },
});
