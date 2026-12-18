/**
 * Menus with custom bodies: cell editors (select, reference, file), filter
 * and sort editors, view settings. Each body subscribes to the grid it was
 * opened from, so it always shows current state.
 */

import { Horizontal, type MenuCtx, Vertical } from '@react-fancy-menus/core';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { cardCover } from '../engine/cards';
import { CHART_AGGREGATES, chartCategoryProperties, chartValueProperties } from '../engine/chart';
import { isOffered } from '../engine/columns';
import { conditionNeedsValue, conditionsFor, flattenRules, isFilterGroup } from '../engine/filter';
import { graphColorProperties, graphLinkProperties } from '../engine/graph';
import { canLane } from '../engine/group';
import { timelineColorProperties, timelineDependencyProperties } from '../engine/timeline';
import { resolveOptions, toIdList, toTime } from '../engine/values';
import {
	appendFilterNode,
	calendarProperties,
	coverProperties,
	normalizeCalendar,
	normalizeChart,
	normalizeGraph,
	normalizeTimeline,
	uid,
	updateFilterNode,
} from '../engine/view';
import { Tag } from '../runtime/cells/display';
import { Glyph, type IconSet, KIND_ICONS } from '../runtime/icons';
import { storeOf } from '../runtime/store';
import {
	type AggregateKind,
	CardAspect,
	CardCover,
	CardSize,
	ChartKind,
	ChartSort,
	DateBucket,
	DateQuickOption,
	EmptyPlacement,
	FilterCondition,
	FilterOperator,
	FilterRefKind,
	GridIcon,
	GridMenu,
	PropertyKind,
	SortDirection,
	ViewKind,
} from '../types/enums';
import type { FileItem, PropertySpec, ReferenceItem, SelectOption } from '../types/property';
import type {
	CalendarState,
	ChartState,
	FilterGroup,
	FilterNode,
	FilterRule,
	GraphState,
	SortRule,
	TimelineState,
	ViewState,
} from '../types/view';
import { MenuSearch, Segmented, Select, Switch, useAutoFocus } from './controls';
import { type GridMenuData, customMenu, useMenuGrid } from './shared';

// ── Small building blocks ───────────────────────────────────────────────

function Option({
	active,
	checked,
	onClick,
	onHover,
	children,
	icons,
}: {
	icons: IconSet;
	active?: boolean;
	checked?: boolean;
	onClick: () => void;
	onHover?: () => void;
	children: ReactNode;
}) {
	return (
		<div
			role="option"
			aria-selected={!!checked}
			className="fg-menu-option"
			data-active={active || undefined}
			onMouseEnter={onHover}
			onMouseDown={(e) => e.preventDefault()}
			onClick={onClick}
		>
			<span className="fg-menu-option-body">{children}</span>
			{checked ? <Glyph icons={icons} name={GridIcon.Check} size={14} weight="bold" /> : null}
		</div>
	);
}

/** Arrow / Enter handling for a filterable option list. */
function useListKeys(count: number, onPick: (index: number) => void) {
	const [active, setActive] = useState(0);
	const index = Math.min(active, Math.max(0, count - 1));
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			setActive(count ? (index + 1) % count : 0);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			setActive(count ? (index - 1 + count) % count : 0);
		} else if (e.key === 'Enter' && count) {
			e.preventDefault();
			onPick(index);
		}
	};
	return { active: index, setActive, onKeyDown };
}

// ── Cell: select / multi-select ─────────────────────────────────────────

interface CellData extends GridMenuData {
	recordId: string;
	key: string;
	/** Text typed on the cell to open the menu. */
	filter?: string;
}

function CellSelectBody({ data, menu }: { data: CellData; menu: MenuCtx }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const property = grid.getProperty(data.key);
	const record = grid.getRecord(data.recordId);
	const [query, setQuery] = useState(data.filter ?? '');
	const inputRef = useAutoFocus<HTMLInputElement>();
	const multi = property?.kind === PropertyKind.MultiSelect;
	const isSelect = property?.kind === PropertyKind.Select || multi;
	const options: SelectOption[] = property && isSelect ? resolveOptions(property, grid) : [];
	const selected = record && property ? toIdList(grid.getValue(record, data.key)) : [];
	const q = query.trim().toLowerCase();
	const shown = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
	const create =
		property && isSelect
			? (property as { onOptionCreate?: (name: string, ctx: any) => SelectOption | Promise<SelectOption> })
					.onOptionCreate
			: undefined;
	const canCreate = !!create && !!q && !options.some((o) => o.name.toLowerCase() === q);
	const max = multi ? (property as { maxCount?: number }).maxCount : undefined;

	const pick = (id: string) => {
		if (!multi) {
			grid.setValue(data.recordId, data.key, selected[0] === id ? null : id);
			return menu.close();
		}
		const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
		if (max && next.length > max) return;
		grid.setValue(data.recordId, data.key, next);
		setQuery('');
	};
	const add = async () => {
		if (!create) return;
		try {
			const option = await create(query.trim(), grid);
			pick(option.id);
		} catch (error) {
			store.reportError(error);
		}
	};
	const keys = useListKeys(shown.length + (canCreate ? 1 : 0), (i) =>
		i < shown.length ? pick(shown[i]!.id) : void add()
	);
	if (!property || !record) return null;

	return (
		<div className="fg-menu" onKeyDown={keys.onKeyDown}>
			<MenuSearch
				icons={store.config.icons}
				inputRef={inputRef}
				value={query}
				placeholder={grid.t('placeholderSearch')}
				label={property.name}
				onChange={(value) => {
					setQuery(value);
					keys.setActive(0);
				}}
			/>
			<div className="fg-menu-list" role="listbox" aria-multiselectable={multi || undefined}>
				{shown.map((option, i) => (
					<Option
						icons={store.config.icons}
						key={option.id}
						active={keys.active === i}
						checked={selected.includes(option.id)}
						onHover={() => keys.setActive(i)}
						onClick={() => pick(option.id)}
					>
						<Tag name={option.name} color={option.color} />
					</Option>
				))}
				{canCreate ? (
					<Option
						icons={store.config.icons}
						active={keys.active === shown.length}
						onHover={() => keys.setActive(shown.length)}
						onClick={() => void add()}
					>
						<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
						{grid.t('addOption', { name: query.trim() })}
					</Option>
				) : null}
				{!shown.length && !canCreate ? <div className="fg-menu-empty">{grid.t('noResults')}</div> : null}
			</div>
		</div>
	);
}

// ── Cell: reference ─────────────────────────────────────────────────────

function CellReferenceBody({ data }: { data: CellData }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const property = grid.getProperty(data.key);
	const record = grid.getRecord(data.recordId);
	const [query, setQuery] = useState(data.filter ?? '');
	const [items, setItems] = useState<ReferenceItem[]>([]);
	const [loading, setLoading] = useState(true);
	const inputRef = useAutoFocus<HTMLInputElement>();
	const isRef = property?.kind === PropertyKind.Reference;

	useEffect(() => {
		if (!property || property.kind !== PropertyKind.Reference) return;
		let live = true;
		setLoading(true);
		const timer = setTimeout(() => {
			Promise.resolve(property.search(query, grid))
				.then((result) => live && setItems(result))
				.catch((error) => live && store.reportError(error))
				.finally(() => live && setLoading(false));
		}, 150);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [query, property, grid, store]);

	const selected = record && property ? toIdList(grid.getValue(record, data.key)) : [];
	const max = isRef ? (property as { maxCount?: number }).maxCount : undefined;
	const pick = (id: string) => {
		const next = selected.includes(id) ? selected.filter((s) => s !== id) : max === 1 ? [id] : [...selected, id];
		if (max && next.length > max) return;
		grid.setValue(data.recordId, data.key, next);
	};
	const keys = useListKeys(items.length, (i) => pick(items[i]!.id));
	if (!property || !record || !isRef) return null;

	return (
		<div className="fg-menu" onKeyDown={keys.onKeyDown}>
			<MenuSearch
				icons={store.config.icons}
				inputRef={inputRef}
				value={query}
				placeholder={grid.t('placeholderSearch')}
				label={property.name}
				onChange={setQuery}
			/>
			<div className="fg-menu-list" role="listbox" aria-multiselectable="true" aria-busy={loading || undefined}>
				{items.map((item, i) => (
					<Option
						icons={store.config.icons}
						key={item.id}
						active={keys.active === i}
						checked={selected.includes(item.id)}
						onHover={() => keys.setActive(i)}
						onClick={() => pick(item.id)}
					>
						<span className="fg-menu-option-text">
							{item.name}
							{item.description ? <small>{item.description}</small> : null}
						</span>
					</Option>
				))}
				{!items.length ? (
					<div className="fg-menu-empty">{grid.t(loading ? 'loading' : 'noResults')}</div>
				) : null}
			</div>
		</div>
	);
}

// ── Cell: files ─────────────────────────────────────────────────────────

function CellFileBody({ data }: { data: CellData }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const property = grid.getProperty(data.key);
	const record = grid.getRecord(data.recordId);
	const inputRef = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	if (!property || !record || property.kind !== PropertyKind.File) return null;
	const files: FileItem[] = grid.getValue(record, data.key) ?? [];
	const full = !!property.maxCount && files.length >= property.maxCount;

	const onFiles = async (list: FileList | null) => {
		if (!list?.length || !property.upload) return;
		setBusy(true);
		try {
			const added = await property.upload([...list], grid);
			const current: FileItem[] = grid.getValue(grid.getRecord(data.recordId)!, data.key) ?? [];
			const next = [...current, ...added];
			grid.setValue(data.recordId, data.key, property.maxCount ? next.slice(0, property.maxCount) : next);
		} catch (error) {
			store.reportError(error);
		} finally {
			setBusy(false);
			if (inputRef.current) inputRef.current.value = '';
		}
	};

	return (
		<div className="fg-menu">
			<div className="fg-menu-list">
				{files.map((file) => (
					<div key={file.id} className="fg-menu-option" data-static="">
						<span className="fg-menu-option-body">
							{file.url && /^https?:/i.test(file.url) ? (
								<a href={file.url} target="_blank" rel="noopener noreferrer">
									{file.name}
								</a>
							) : (
								file.name
							)}
						</span>
						<button
							type="button"
							className="fg-menu-remove"
							aria-label={grid.t('delete')}
							onClick={() =>
								grid.setValue(
									data.recordId,
									data.key,
									files.filter((f) => f.id !== file.id)
								)
							}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Remove} size={12} />
						</button>
					</div>
				))}
				{!files.length ? <div className="fg-menu-empty">{grid.t('noFiles')}</div> : null}
			</div>
			{property.upload && !full ? (
				<>
					<input
						ref={inputRef}
						type="file"
						hidden
						multiple={property.maxCount !== 1}
						accept={property.accept}
						onChange={(e) => void onFiles(e.target.files)}
					/>
					<div className="fg-menu-section" data-footer="">
						<button
							type="button"
							className="fg-menu-action"
							disabled={busy}
							onClick={() => inputRef.current?.click()}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
							{grid.t(busy ? 'loading' : 'uploadFile')}
						</button>
					</div>
				</>
			) : null}
		</div>
	);
}

// ── Filter ──────────────────────────────────────────────────────────────

const QUICK_WITH_DAYS = [
	DateQuickOption.DaysAgo,
	DateQuickOption.DaysFromNow,
	DateQuickOption.LastNDays,
	DateQuickOption.NextNDays,
];

/** The select value for a rule compared with a fixed value. */
const FIXED = 'value';

/** What a rule can compare with besides a fixed value (`features.filtering.refs`). */
function refSources(rule: FilterRule, property: PropertySpec, grid: GridMenuData['grid']) {
	const props = grid.config.properties.filter(
		(p: PropertySpec) => p.key !== rule.key && p.kind === property.kind && isOffered(p)
	);
	const context = Object.keys(grid.config.filterContext ?? {});
	const kinds: FilterRefKind[] = [];
	if (props.length) kinds.push(FilterRefKind.Property);
	if (property.kind === PropertyKind.Date) kinds.push(FilterRefKind.Now);
	if (context.length) kinds.push(FilterRefKind.Context);
	return { kinds, props, context };
}

/** "Compare with": a fixed value, another property, now, or a context value. */
function RuleSource({
	rule,
	property,
	grid,
	onChange,
}: {
	rule: FilterRule;
	property: PropertySpec;
	grid: GridMenuData['grid'];
	onChange: (patch: Partial<FilterRule>) => void;
}) {
	const { kinds, props, context } = refSources(rule, property, grid);
	if (!kinds.length && !rule.ref) return null;
	const ref = rule.ref;
	const firstKey = (kind: FilterRefKind) =>
		kind === FilterRefKind.Property ? props[0]?.key : kind === FilterRefKind.Context ? context[0] : undefined;
	const keys =
		ref?.kind === FilterRefKind.Property
			? props.map((p: PropertySpec) => p.key)
			: ref?.kind === FilterRefKind.Context
				? context
				: [];
	return (
		<>
			<Select
				icons={grid.config.icons}
				value={ref?.kind ?? FIXED}
				aria-label={grid.t('filterRefSource')}
				onChange={(e) => {
					const kind = e.target.value === FIXED ? undefined : (e.target.value as FilterRefKind);
					onChange({
						ref: kind ? { kind, key: firstKey(kind) } : undefined,
						value: undefined,
						quickOption: undefined,
					});
				}}
			>
				<option value={FIXED}>{grid.t('filterRefValue')}</option>
				{kinds.map((kind) => (
					<option key={kind} value={kind}>
						{grid.t(`filterRef.${kind}`)}
					</option>
				))}
			</Select>
			{keys.length ? (
				<Select
					icons={grid.config.icons}
					value={ref?.key ?? ''}
					aria-label={grid.t(`filterRef.${ref!.kind}`)}
					onChange={(e) => onChange({ ref: { kind: ref!.kind, key: e.target.value } })}
				>
					{keys.map((key) => (
						<option key={key} value={key}>
							{ref!.kind === FilterRefKind.Property ? grid.getProperty(key)?.name : key}
						</option>
					))}
				</Select>
			) : null}
		</>
	);
}

function toDateInput(value: any): string {
	const t = toTime(value);
	if (t === null) return '';
	const d = new Date(t);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function RuleValue({
	rule,
	property,
	grid,
	onChange,
}: {
	rule: FilterRule;
	property: PropertySpec;
	grid: GridMenuData['grid'];
	onChange: (patch: Partial<FilterRule>) => void;
}) {
	if (!conditionNeedsValue(rule.condition)) return null;
	const source = storeOf(grid).features.filtering.refs ? (
		<RuleSource rule={rule} property={property} grid={grid} onChange={onChange} />
	) : null;
	if (rule.ref) return source;
	const value = <FixedValue rule={rule} property={property} grid={grid} onChange={onChange} />;
	return source ? (
		<>
			{source}
			{value}
		</>
	) : (
		value
	);
}

function FixedValue({
	rule,
	property,
	grid,
	onChange,
}: {
	rule: FilterRule;
	property: PropertySpec;
	grid: GridMenuData['grid'];
	onChange: (patch: Partial<FilterRule>) => void;
}) {
	switch (property.kind) {
		case PropertyKind.Checkbox:
			return (
				<Select
					icons={grid.config.icons}
					value={rule.value === true ? '1' : '0'}
					aria-label={grid.t('value')}
					onChange={(e) => onChange({ value: e.target.value === '1' })}
				>
					<option value="1">{grid.t('checked')}</option>
					<option value="0">{grid.t('unchecked')}</option>
				</Select>
			);

		case PropertyKind.Date: {
			const quick = rule.quickOption ?? DateQuickOption.ExactDate;
			return (
				<>
					<Select
						icons={grid.config.icons}
						value={quick}
						aria-label={grid.t('value')}
						onChange={(e) => onChange({ quickOption: e.target.value as DateQuickOption, value: undefined })}
					>
						{Object.values(DateQuickOption).map((option) => (
							<option key={option} value={option}>
								{grid.t(`quick.${option}`)}
							</option>
						))}
					</Select>
					{quick === DateQuickOption.ExactDate ? (
						<input
							className="fg-menu-input"
							type="date"
							value={toDateInput(rule.value)}
							aria-label={grid.t('value')}
							onChange={(e) => onChange({ value: e.target.value || undefined })}
						/>
					) : QUICK_WITH_DAYS.includes(quick) ? (
						<input
							className="fg-menu-input"
							type="number"
							min={0}
							value={rule.value ?? ''}
							placeholder={grid.t('days')}
							aria-label={grid.t('days')}
							onChange={(e) =>
								onChange({ value: e.target.value === '' ? undefined : Number(e.target.value) })
							}
						/>
					) : null}
				</>
			);
		}

		case PropertyKind.Select:
		case PropertyKind.MultiSelect: {
			const options = resolveOptions(property, grid);
			const selected = toIdList(rule.value);
			return (
				<div className="fg-menu-tags">
					{options.map((option) => {
						const on = selected.includes(option.id);
						return (
							<button
								key={option.id}
								type="button"
								className="fg-menu-tag"
								aria-pressed={on}
								onClick={() =>
									onChange({
										value: on
											? selected.filter((id) => id !== option.id)
											: [...selected, option.id],
									})
								}
							>
								<Tag name={option.name} color={option.color} />
							</button>
						);
					})}
				</div>
			);
		}

		case PropertyKind.Number:
			return (
				<input
					className="fg-menu-input"
					type="number"
					value={rule.value ?? ''}
					placeholder={grid.t('value')}
					aria-label={grid.t('value')}
					onChange={(e) => onChange({ value: e.target.value === '' ? undefined : Number(e.target.value) })}
				/>
			);

		case PropertyKind.Reference:
		case PropertyKind.File:
			// Ids are not something a person types; these kinds filter by empty / not empty.
			return null;

		default:
			return (
				<input
					className="fg-menu-input"
					value={rule.value ?? ''}
					placeholder={grid.t('value')}
					aria-label={grid.t('value')}
					onChange={(e) => onChange({ value: e.target.value })}
				/>
			);
	}
}

function filterableConditions(property: PropertySpec): FilterCondition[] {
	const all = conditionsFor(property);
	// Reference and file values cannot be picked in the rule editor yet.
	if (property.kind === PropertyKind.Reference || property.kind === PropertyKind.File) {
		return all.filter((c) => !conditionNeedsValue(c));
	}
	return all;
}

function RuleEditor({
	rule,
	grid,
	prefix,
	onChange,
	onRemove,
}: {
	rule: FilterRule;
	grid: GridMenuData['grid'];
	/** Leading cell: "Where", the And/Or picker, or nothing when the rule stands alone. */
	prefix?: ReactNode;
	onChange: (next: FilterRule) => void;
	onRemove?: () => void;
}) {
	const properties = grid.properties.filter((p) => isOffered(p) && filterableConditions(p).length);
	const property = grid.getProperty(rule.key);
	if (!property) return null;
	const conditions = filterableConditions(property);

	return (
		<div className="fg-rule" data-prefixed={prefix !== undefined || undefined}>
			{prefix !== undefined ? <div className="fg-rule-prefix">{prefix}</div> : null}
			<Select
				icons={grid.config.icons}
				value={rule.key}
				aria-label={grid.t('properties')}
				onChange={(e) => {
					const next = grid.getProperty(e.target.value)!;
					onChange({ id: rule.id, key: next.key, condition: filterableConditions(next)[0]! });
				}}
			>
				{properties.map((p) => (
					<option key={p.key} value={p.key}>
						{p.name}
					</option>
				))}
			</Select>
			<Select
				icons={grid.config.icons}
				value={rule.condition}
				aria-label={grid.t('filter')}
				onChange={(e) => onChange({ ...rule, condition: e.target.value as FilterCondition })}
			>
				{conditions.map((condition) => (
					<option key={condition} value={condition}>
						{grid.t(`condition.${condition}`)}
					</option>
				))}
			</Select>
			{onRemove ? (
				<button type="button" className="fg-menu-remove" aria-label={grid.t('delete')} onClick={onRemove}>
					<Glyph icons={grid.config.icons} name={GridIcon.Remove} size={12} />
				</button>
			) : null}
			<div className="fg-rule-value">
				<RuleValue
					rule={rule}
					property={property}
					grid={grid}
					onChange={(patch) => onChange({ ...rule, ...patch })}
				/>
			</div>
		</div>
	);
}

function newRule(grid: GridMenuData['grid']): FilterRule | null {
	const property = grid.properties.find((p) => isOffered(p) && filterableConditions(p).length);
	return property ? { id: uid('rule'), key: property.key, condition: filterableConditions(property)[0]! } : null;
}

/** Groups are added one level under the root; deeper trees from stored views still render. */
const MAX_NESTING = 1;

function FilterGroupEditor({
	group,
	depth,
	grid,
	canNest,
}: {
	group: FilterGroup;
	depth: number;
	grid: GridMenuData['grid'];
	canNest: boolean;
}) {
	const root = grid.view.filter;
	const patch = (id: string, fn: (node: FilterNode) => FilterNode | null) =>
		grid.setFilter(updateFilterNode(root, id, fn));
	const setOperator = (operator: FilterOperator) =>
		group.id === root.id ? grid.setFilter({ ...root, operator }) : patch(group.id, () => ({ ...group, operator }));
	const operatorLabel = grid.t(`operator.${group.operator}`);

	// Reads as a sentence: "Where …", then the And/Or picker once, then its echo.
	const prefixOf = (index: number): ReactNode => {
		if (index === 0) return grid.t('where');
		if (index > 1) return operatorLabel;
		return (
			<Select
				icons={grid.config.icons}
				value={group.operator}
				aria-label={grid.t('where')}
				onChange={(e) => setOperator(e.target.value as FilterOperator)}
			>
				{Object.values(FilterOperator).map((operator) => (
					<option key={operator} value={operator}>
						{grid.t(`operator.${operator}`)}
					</option>
				))}
			</Select>
		);
	};
	const add = (parentId: string, node: FilterNode | null) => {
		if (node) grid.setFilter(appendFilterNode(root, parentId, node));
	};

	return (
		<>
			{group.rules.map((node, index) =>
				isFilterGroup(node) ? (
					<div key={node.id} className="fg-rule" data-prefixed="" data-group="">
						<div className="fg-rule-prefix">{prefixOf(index)}</div>
						<div className="fg-rule-group" role="group" aria-label={grid.t('filterGroup')}>
							<FilterGroupEditor group={node} depth={depth + 1} grid={grid} canNest={canNest} />
							{!node.rules.length ? (
								<div className="fg-menu-hint">{grid.t('emptyFilterGroup')}</div>
							) : null}
							<div className="fg-rule-group-actions">
								<button
									type="button"
									className="fg-menu-action"
									onClick={() => add(node.id, newRule(grid))}
								>
									<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
									{grid.t('addFilter')}
								</button>
								{canNest && depth + 1 < MAX_NESTING ? (
									<button
										type="button"
										className="fg-menu-action"
										onClick={() => add(node.id, newGroup(grid))}
									>
										<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
										{grid.t('addFilterGroup')}
									</button>
								) : null}
							</div>
						</div>
						<button
							type="button"
							className="fg-menu-remove"
							aria-label={grid.t('delete')}
							onClick={() => patch(node.id, () => null)}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Remove} size={12} />
						</button>
					</div>
				) : (
					<RuleEditor
						key={node.id}
						rule={node}
						grid={grid}
						prefix={prefixOf(index)}
						onChange={(next) => patch(next.id, () => next)}
						onRemove={() => patch(node.id, () => null)}
					/>
				)
			)}
		</>
	);
}

/** A new group starts with one rule, so it is never an empty box. */
function newGroup(grid: GridMenuData['grid']): FilterGroup | null {
	const rule = newRule(grid);
	return rule ? { id: uid('group'), operator: FilterOperator.Or, rules: [rule] } : null;
}

function FilterBody({ data }: { data: GridMenuData }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const filter = grid.view.filter;
	const canNest = store.features.filtering.nested;
	const add = (node: FilterNode | null) => {
		if (node) grid.setFilter(appendFilterNode(filter, filter.id, node));
	};

	return (
		<div className="fg-menu">
			<div className="fg-menu-section" data-padded="">
				<FilterGroupEditor group={filter} depth={0} grid={grid} canNest={canNest} />
				{!filter.rules.length ? <div className="fg-menu-hint">{grid.t('noFilters')}</div> : null}
			</div>
			<div className="fg-menu-section" data-footer="">
				<span className="fg-menu-actions">
					<button type="button" className="fg-menu-action" onClick={() => add(newRule(grid))}>
						<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
						{grid.t('addFilter')}
					</button>
					{canNest ? (
						<button type="button" className="fg-menu-action" onClick={() => add(newGroup(grid))}>
							<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
							{grid.t('addFilterGroup')}
						</button>
					) : null}
				</span>
				{filter.rules.length ? (
					<button
						type="button"
						className="fg-menu-action"
						data-quiet=""
						onClick={() => grid.setFilter({ ...filter, rules: [] })}
					>
						{grid.t('clearAll')}
					</button>
				) : null}
			</div>
		</div>
	);
}

interface FilterValueData extends GridMenuData {
	ruleId: string;
}

function FilterValueBody({ data, menu }: { data: FilterValueData; menu: MenuCtx }) {
	useMenuGrid(data.grid);
	const grid = data.grid;
	const filter = grid.view.filter;
	const rule = flattenRules(filter).find((r) => r.id === data.ruleId);
	useEffect(() => {
		if (!rule) menu.close();
	}, [rule, menu]);
	if (!rule) return null;
	return (
		<div className="fg-menu">
			<div className="fg-menu-section" data-padded="">
				<RuleEditor
					rule={rule}
					grid={grid}
					onChange={(next) => grid.setFilter(updateFilterNode(filter, next.id, () => next))}
					onRemove={() => grid.setFilter(updateFilterNode(filter, rule.id, () => null))}
				/>
			</div>
		</div>
	);
}

// ── Sort ────────────────────────────────────────────────────────────────

function SortBody({ data }: { data: GridMenuData }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const sorts = grid.view.sorts;
	const sortable = grid.properties.filter((p) => isOffered(p) && p.sort !== false);
	const unused = sortable.filter((p) => !sorts.some((s) => s.key === p.key));
	const setRule = (next: SortRule) => grid.setSorts(sorts.map((s) => (s.id === next.id ? next : s)));
	const canAdd = unused.length > 0 && (store.features.sorting.multi || sorts.length === 0);

	return (
		<div className="fg-menu">
			<div className="fg-menu-section" data-padded="">
				{sorts.map((rule) => (
					<div key={rule.id} className="fg-rule" data-sort="">
						<Select
							icons={store.config.icons}
							value={rule.key}
							aria-label={grid.t('sort')}
							onChange={(e) => setRule({ ...rule, key: e.target.value })}
						>
							{sortable
								.filter((p) => p.key === rule.key || unused.includes(p))
								.map((p) => (
									<option key={p.key} value={p.key}>
										{p.name}
									</option>
								))}
						</Select>
						<Segmented
							value={rule.direction}
							label={grid.t('sort')}
							options={Object.values(SortDirection).map((direction) => ({
								value: direction,
								label: grid.t(`directionShort.${direction}`),
							}))}
							onChange={(direction) => setRule({ ...rule, direction })}
						/>
						<button
							type="button"
							className="fg-menu-remove"
							aria-label={grid.t('delete')}
							onClick={() => grid.setSorts(sorts.filter((s) => s.id !== rule.id))}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Remove} size={12} />
						</button>
					</div>
				))}
				{!sorts.length ? <div className="fg-menu-hint">{grid.t('noSorts')}</div> : null}
			</div>
			{canAdd || sorts.length ? (
				<div className="fg-menu-section" data-footer="">
					{canAdd ? (
						<button
							type="button"
							className="fg-menu-action"
							onClick={() =>
								grid.setSorts([
									...sorts,
									{
										id: uid('sort'),
										key: unused[0]!.key,
										direction: SortDirection.Asc,
										empty: EmptyPlacement.End,
									},
								])
							}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Add} size={14} />
							{grid.t('addSort')}
						</button>
					) : (
						<span />
					)}
					{sorts.length ? (
						<button
							type="button"
							className="fg-menu-action"
							data-quiet=""
							onClick={() => grid.setSorts([])}
						>
							{grid.t('clearAll')}
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}

// ── View settings ───────────────────────────────────────────────────────

interface ViewData extends GridMenuData {
	viewId: string;
}

/** A labelled `<select>` row of the view settings. */
function SelectRow({
	label,
	value,
	options,
	onChange,
	icons,
}: {
	icons: IconSet;
	label: string;
	value: string;
	options: Array<{ value: string; label: ReactNode }>;
	onChange: (value: string) => void;
}) {
	return (
		<div className="fg-menu-row">
			<span>{label}</span>
			<Select icons={icons} value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</Select>
		</div>
	);
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
	return (
		<div className="fg-menu-row">
			<span>{label}</span>
			<Switch checked={checked} label={label} onChange={onChange} />
		</div>
	);
}

function ChartSettings({ grid, view }: { grid: GridMenuData['grid']; view: ViewState }) {
	const chart = view.chart ?? normalizeChart(undefined, grid.properties);
	const set = (patch: Partial<ChartState>) => grid.updateView({ chart: { ...chart, ...patch } }, view.id);
	const categories = chartCategoryProperties(grid.properties);
	const values = chartValueProperties(grid.properties);
	const options = grid.config.views?.chart;
	const kinds = (options?.kinds ?? Object.values(ChartKind)).filter(
		(kind) => kind !== ChartKind.Custom || !!options?.render
	);
	const pie = chart.kind === ChartKind.Pie || chart.kind === ChartKind.Donut;
	const bars = chart.kind === ChartKind.Bar || chart.kind === ChartKind.BarHorizontal;
	const x = categories.find((p) => p.key === chart.xKey);
	const named = (list: PropertySpec[]) => list.map((p) => ({ value: p.key, label: p.name as ReactNode }));
	return (
		<>
			<div className="fg-menu-section">
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('chartType')}
					value={chart.kind}
					options={kinds.map((kind) => ({
						value: kind,
						label: (kind === ChartKind.Custom && options?.label) || grid.t(`chartKind.${kind}`),
					}))}
					onChange={(kind) => set({ kind: kind as ChartKind })}
				/>
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('chartCategory')}
					value={chart.xKey ?? ''}
					options={named(categories)}
					onChange={(xKey) =>
						set({ xKey, seriesKey: chart.seriesKey === xKey ? undefined : chart.seriesKey })
					}
				/>
				{x?.kind === PropertyKind.Date ? (
					<SelectRow
						icons={grid.config.icons}
						label={grid.t('chartBucket')}
						value={chart.dateBucket}
						options={Object.values(DateBucket).map((b) => ({ value: b, label: grid.t(`dateBucket.${b}`) }))}
						onChange={(dateBucket) => set({ dateBucket: dateBucket as DateBucket })}
					/>
				) : null}
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('chartValue')}
					value={chart.yKey ?? ''}
					options={[{ value: '', label: grid.t('chartCount') }, ...named(values)]}
					onChange={(yKey) => set({ yKey: yKey || undefined })}
				/>
				{chart.yKey ? (
					<SelectRow
						icons={grid.config.icons}
						label={grid.t('chartAggregate')}
						value={chart.aggregate}
						options={CHART_AGGREGATES.map((a) => ({ value: a, label: grid.t(`aggregate.${a}`) }))}
						onChange={(aggregate) => set({ aggregate: aggregate as AggregateKind })}
					/>
				) : null}
				{pie ? null : (
					<SelectRow
						icons={grid.config.icons}
						label={grid.t('chartSeries')}
						value={chart.seriesKey ?? ''}
						options={[
							{ value: '', label: grid.t('chartSeriesNone') },
							...named(categories.filter((p) => p.key !== chart.xKey)),
						]}
						onChange={(seriesKey) => set({ seriesKey: seriesKey || undefined })}
					/>
				)}
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('chartSort')}
					value={chart.sort}
					options={Object.values(ChartSort).map((sort) => ({
						value: sort,
						label: grid.t(`chartSort.${sort}`),
					}))}
					onChange={(sort) => set({ sort: sort as ChartSort })}
				/>
			</div>
			<div className="fg-menu-section">
				{bars && chart.seriesKey ? (
					<SwitchRow
						label={grid.t('chartStacked')}
						checked={chart.stacked}
						onChange={(stacked) => set({ stacked })}
					/>
				) : null}
				{pie ? null : (
					<SwitchRow
						label={grid.t('chartShowValues')}
						checked={chart.showValues}
						onChange={(showValues) => set({ showValues })}
					/>
				)}
				<SwitchRow
					label={grid.t('chartShowLegend')}
					checked={chart.showLegend}
					onChange={(showLegend) => set({ showLegend })}
				/>
				<SwitchRow
					label={grid.t('chartShowEmpty')}
					checked={chart.showEmpty}
					onChange={(showEmpty) => set({ showEmpty })}
				/>
			</div>
		</>
	);
}

function CalendarSettings({ grid, view }: { grid: GridMenuData['grid']; view: ViewState }) {
	const store = storeOf(grid);
	const calendar = view.calendar ?? normalizeCalendar(undefined, grid.properties);
	const set = (patch: Partial<CalendarState>) =>
		grid.updateView({ calendar: normalizeCalendar({ ...calendar, ...patch }, grid.properties) }, view.id);
	const dates = calendarProperties(grid.properties);
	// Unset: the date property's own week start, as the calendar itself uses it.
	const weekStartOf = (key: string | undefined) =>
		(dates.find((p) => p.key === key) as { weekStart?: number } | undefined)?.weekStart ?? 1;
	const sunday = new Date(2024, 0, 7);
	const weekdays = Array.from({ length: 7 }, (_, i) => ({
		value: String(i),
		label: new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i).toLocaleDateString(
			store.calendarLocale,
			{ weekday: 'long' }
		),
	}));
	return (
		<div className="fg-menu-section">
			<SelectRow
				icons={grid.config.icons}
				label={grid.t('calendarDate')}
				value={calendar.dateKey ?? ''}
				options={dates.map((p) => ({ value: p.key, label: p.name }))}
				onChange={(dateKey) => set({ dateKey })}
			/>
			<SelectRow
				icons={grid.config.icons}
				label={grid.t('calendarEnd')}
				value={calendar.endKey ?? ''}
				options={[
					{ value: '', label: grid.t('calendarNoEnd') },
					...dates.filter((p) => p.key !== calendar.dateKey).map((p) => ({ value: p.key, label: p.name })),
				]}
				onChange={(endKey) => set({ endKey: endKey || undefined })}
			/>
			<SelectRow
				icons={grid.config.icons}
				label={grid.t('calendarWeekStart')}
				value={String(calendar.weekStart ?? weekStartOf(calendar.dateKey))}
				options={weekdays}
				onChange={(day) => set({ weekStart: Number(day) })}
			/>
		</div>
	);
}

function TimelineSettings({ grid, view }: { grid: GridMenuData['grid']; view: ViewState }) {
	const store = storeOf(grid);
	const timeline = view.timeline ?? normalizeTimeline(undefined, grid.properties);
	const set = (patch: Partial<TimelineState>) =>
		grid.updateView({ timeline: normalizeTimeline({ ...timeline, ...patch }, grid.properties) }, view.id);
	const dates = calendarProperties(grid.properties);
	const { grouping } = store.features;
	const lanes =
		grouping.enabled && grouping.lanes
			? grid.properties.filter((p) => isOffered(p) && canLane(p, grouping.allowedKinds))
			: [];
	const colors = timelineColorProperties(grid.properties);
	const dependencies = timelineDependencyProperties(grid.properties);
	const choices = (list: PropertySpec[], none: string) => [
		{ value: '', label: none },
		...list.map((p) => ({ value: p.key, label: String(p.name) })),
	];
	return (
		<div className="fg-menu-section">
			<SelectRow
				icons={grid.config.icons}
				label={grid.t('timelineStart')}
				value={timeline.startKey ?? ''}
				options={dates.map((p) => ({ value: p.key, label: String(p.name) }))}
				onChange={(startKey) => set({ startKey })}
			/>
			<SelectRow
				icons={grid.config.icons}
				label={grid.t('timelineEnd')}
				value={timeline.endKey ?? ''}
				options={choices(
					dates.filter((p) => p.key !== timeline.startKey),
					grid.t('timelineNoEnd')
				)}
				onChange={(endKey) => set({ endKey: endKey || undefined })}
			/>
			{lanes.length ? (
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('timelineLanes')}
					value={timeline.laneKey ?? ''}
					options={choices(lanes, grid.t('timelineNoLanes'))}
					onChange={(laneKey) => set({ laneKey: laneKey || undefined })}
				/>
			) : null}
			{colors.length ? (
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('timelineColor')}
					value={timeline.colorKey ?? ''}
					options={choices(colors, grid.t('timelineColorNone'))}
					onChange={(colorKey) => set({ colorKey: colorKey || undefined })}
				/>
			) : null}
			{dependencies.length ? (
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('timelineDependencies')}
					value={timeline.dependencyKey ?? ''}
					options={choices(dependencies, grid.t('timelineDependenciesNone'))}
					onChange={(dependencyKey) => set({ dependencyKey: dependencyKey || undefined })}
				/>
			) : null}
			<SwitchRow
				label={grid.t('timelineShowToday')}
				checked={timeline.showToday}
				onChange={(showToday) => set({ showToday })}
			/>
			<SwitchRow
				label={grid.t('timelineShowWeekends')}
				checked={timeline.showWeekends}
				onChange={(showWeekends) => set({ showWeekends })}
			/>
		</div>
	);
}

function GraphSettings({ grid, view }: { grid: GridMenuData['grid']; view: ViewState }) {
	const graph = view.graph ?? normalizeGraph(undefined, grid.properties);
	const set = (patch: Partial<GraphState>) => grid.updateView({ graph: { ...graph, ...patch } }, view.id);
	const links = graphLinkProperties(grid.properties);
	const colors = graphColorProperties(grid.properties);
	return (
		<div className="fg-menu-section">
			<div className="fg-menu-heading">{grid.t('graphLinks')}</div>
			{links.map((property) => (
				<SwitchRow
					key={property.key}
					label={String(property.name)}
					checked={graph.linkKeys.includes(property.key)}
					onChange={(on) =>
						set({
							// Kept in property order so the same choice always builds the same graph.
							linkKeys: links
								.map((p) => p.key)
								.filter((key) => (key === property.key ? on : graph.linkKeys.includes(key))),
						})
					}
				/>
			))}
			{colors.length ? (
				<SelectRow
					icons={grid.config.icons}
					label={grid.t('graphColor')}
					value={graph.colorKey ?? ''}
					options={[
						{ value: '', label: grid.t('graphColorNone') },
						...colors.map((p) => ({ value: p.key, label: p.name })),
					]}
					onChange={(colorKey) => set({ colorKey: colorKey || undefined })}
				/>
			) : null}
			<SwitchRow
				label={grid.t('graphLabels')}
				checked={graph.showLabels}
				onChange={(showLabels) => set({ showLabels })}
			/>
		</div>
	);
}

function ViewSettingsBody({ data, menu }: { data: ViewData; menu: MenuCtx }) {
	const store = useMenuGrid(data.grid);
	const grid = data.grid;
	const { features } = store;
	const view = grid.views.find((v) => v.id === data.viewId);
	const [name, setName] = useState(view?.name ?? '');
	if (!view) return null;
	const commitName = () => {
		const next = name.trim();
		if (next && next !== view.name) grid.updateView({ name: next }, view.id);
		else setName(view.name);
	};
	const canRemove = features.views.remove && grid.views.length > 1;
	const kinds = grid.viewKinds;
	const isGrid = view.kind === ViewKind.Grid;
	const hasCards = view.kind === ViewKind.Board || view.kind === ViewKind.Gallery;
	const gallery = view.kind === ViewKind.Gallery;
	const covers = gallery ? coverProperties(grid.properties) : [];
	const card = view.card ?? { size: CardSize.Medium };
	const cardsConfig = store.config.views?.cards;
	const computedCover = gallery && !!cardsConfig?.getCover;
	const cover = cardCover(card, computedCover);
	/** The picker's value: a property key, or the cover kind for the others. */
	const coverChoice = cover.kind === CardCover.Property ? cover.key! : cover.kind;
	// One choice per layout, and one per host layout of `views.custom`: "custom:<id>".
	const choices = kinds.flatMap((kind) =>
		kind === ViewKind.Custom
			? store.customViews.map((c) => ({
					value: `${kind}:${c.id}`,
					label: c.config.label || grid.t(`viewKind.${kind}`),
				}))
			: [{ value: kind as string, label: grid.t(`viewKind.${kind}`) }]
	);
	const chosen = view.kind === ViewKind.Custom ? `${view.kind}:${store.customViewOf(view)?.id}` : view.kind;
	const showRowHeight = isGrid && features.rowHeight.enabled;
	const showWrap = isGrid && features.wrap;

	return (
		<div className="fg-menu">
			{features.views.rename ? (
				<div className="fg-menu-section" data-padded="">
					<label className="fg-menu-field">
						<span>{grid.t('viewName')}</span>
						<input
							className="fg-menu-input"
							value={name}
							onChange={(e) => setName(e.target.value)}
							onBlur={commitName}
							onKeyDown={(e) => {
								if (e.key !== 'Enter') return;
								commitName();
								menu.close();
							}}
						/>
					</label>
				</div>
			) : null}
			{choices.length > 1 && kinds.includes(view.kind) ? (
				<div className="fg-menu-section" data-padded="">
					<div className="fg-menu-field">
						<span>{grid.t('layout')}</span>
						<Segmented
							fill
							value={chosen}
							label={grid.t('layout')}
							options={choices}
							onChange={(choice) => {
								const [kind, customId] = choice.split(':') as [ViewKind, string | undefined];
								store.setViewKind(kind, view.id, customId);
							}}
						/>
					</div>
				</div>
			) : null}
			{view.kind === ViewKind.Chart ? <ChartSettings grid={grid} view={view} /> : null}
			{view.kind === ViewKind.Graph ? <GraphSettings grid={grid} view={view} /> : null}
			{view.kind === ViewKind.Calendar ? <CalendarSettings grid={grid} view={view} /> : null}
			{view.kind === ViewKind.Timeline ? <TimelineSettings grid={grid} view={view} /> : null}
			{hasCards ? (
				<div className="fg-menu-section">
					<div className="fg-menu-row">
						<span>{grid.t('cardSize')}</span>
						<Segmented
							value={card.size}
							label={grid.t('cardSize')}
							options={Object.values(CardSize).map((size) => ({
								value: size,
								label: grid.t(`cardSize.${size}`),
							}))}
							onChange={(size) => grid.updateView({ card: { ...card, size } }, view.id)}
						/>
					</div>
					{covers.length || computedCover ? (
						<div className="fg-menu-row">
							<span>{grid.t('cover')}</span>
							<Select
								icons={store.config.icons}
								value={coverChoice}
								aria-label={grid.t('cover')}
								onChange={(e) => {
									const value = e.target.value;
									const kind =
										value === CardCover.None || value === CardCover.Computed
											? value
											: CardCover.Property;
									const coverKey = kind === CardCover.Property ? value : card.coverKey;
									grid.updateView({ card: { ...card, cover: kind, coverKey } }, view.id);
								}}
							>
								<option value={CardCover.None}>{grid.t('coverNone')}</option>
								{computedCover ? (
									<option value={CardCover.Computed}>
										{cardsConfig?.coverLabel ?? grid.t('coverComputed')}
									</option>
								) : null}
								{covers.map((p) => (
									<option key={p.key} value={p.key}>
										{p.name}
									</option>
								))}
							</Select>
						</div>
					) : null}
					{cover.kind !== CardCover.None ? (
						<div className="fg-menu-row">
							<span>{grid.t('cardAspect')}</span>
							<Segmented
								value={card.aspect ?? ''}
								label={grid.t('cardAspect')}
								options={[
									{ value: '', label: grid.t('cardAspectFixed') },
									...Object.values(CardAspect).map((aspect) => ({
										value: aspect,
										label: grid.t(`cardAspect.${aspect}`),
									})),
								]}
								onChange={(aspect) =>
									grid.updateView(
										{ card: { ...card, aspect: (aspect || undefined) as CardAspect | undefined } },
										view.id
									)
								}
							/>
						</div>
					) : null}
					<div className="fg-menu-row">
						<span>{grid.t('cardLabels')}</span>
						<Switch
							checked={!card.hideLabels}
							label={grid.t('cardLabels')}
							onChange={(show) => grid.updateView({ card: { ...card, hideLabels: !show } }, view.id)}
						/>
					</div>
				</div>
			) : null}
			{showRowHeight || showWrap ? (
				<div className="fg-menu-section">
					{showRowHeight ? (
						<div className="fg-menu-row">
							<span>{grid.t('rowHeight')}</span>
							<Segmented
								value={view.rowHeight}
								label={grid.t('rowHeight')}
								options={features.rowHeight.options.map((option) => ({
									value: option,
									label: grid.t(`rowHeight.${option}`),
								}))}
								onChange={(rowHeight) => grid.updateView({ rowHeight }, view.id)}
							/>
						</div>
					) : null}
					{showWrap ? (
						<div className="fg-menu-row">
							<span>{grid.t('wrap')}</span>
							<Switch
								checked={view.wrap}
								label={grid.t('wrap')}
								onChange={(wrap) => grid.updateView({ wrap }, view.id)}
							/>
						</div>
					) : null}
				</div>
			) : null}
			{features.views.duplicate || canRemove ? (
				<div className="fg-menu-section">
					{features.views.duplicate ? (
						<button
							type="button"
							className="fg-menu-action"
							onClick={() => {
								grid.duplicateView(view.id);
								menu.close();
							}}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Duplicate} size={14} />
							{grid.t('duplicate')}
						</button>
					) : null}
					{canRemove ? (
						<button
							type="button"
							className="fg-menu-action"
							data-danger=""
							onClick={() => {
								menu.close();
								grid.removeView(view.id);
							}}
						>
							<Glyph icons={grid.config.icons} name={GridIcon.Delete} size={14} />
							{grid.t('delete')}
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}

// ── Configs ─────────────────────────────────────────────────────────────

export const cellSelectMenu = customMenu<CellData>(
	GridMenu.CellSelect,
	(data, menu) => <CellSelectBody data={data} menu={menu} />,
	{ width: 260 }
);
export const cellReferenceMenu = customMenu<CellData>(
	GridMenu.CellReference,
	(data) => <CellReferenceBody data={data} />,
	{ width: 300 }
);
export const cellFileMenu = customMenu<CellData>(GridMenu.CellFile, (data) => <CellFileBody data={data} />, {
	width: 280,
});
export const filterMenu = customMenu<GridMenuData>(GridMenu.Filter, (data) => <FilterBody data={data} />, {
	width: 520,
	position: { horizontal: Horizontal.Right },
	refocus: false,
});
export const filterValueMenu = customMenu<FilterValueData>(
	GridMenu.FilterValue,
	(data, menu) => <FilterValueBody data={data} menu={menu} />,
	{
		width: 380,
		refocus: false,
	}
);
export const sortMenu = customMenu<GridMenuData>(GridMenu.Sort, (data) => <SortBody data={data} />, {
	width: 340,
	position: { horizontal: Horizontal.Right },
	refocus: false,
});
// ── New property ────────────────────────────────────────────────────────

interface PropertyCreateData extends GridMenuData {
	/** Column the new one goes after. Unset: at the end. */
	afterKey?: string;
}

function PropertyCreateBody({ data, menu }: { data: PropertyCreateData; menu: MenuCtx<PropertyCreateData> }) {
	const store = useMenuGrid(data.grid);
	const icons = store.config.icons;
	const kinds = store.features.propertyEditing.kinds;
	const [name, setName] = useState('');
	const input = useAutoFocus<HTMLInputElement>();
	const create = (index: number) => {
		const kind = kinds[index];
		if (!kind) return;
		menu.close();
		void store.createProperty({
			name: name.trim() || store.t(`propertyKind.${kind}`),
			kind,
			afterKey: data.afterKey,
		});
	};
	const list = useListKeys(kinds.length, create);
	return (
		<div className="fg-menu-section">
			<input
				ref={input}
				className="fg-menu-input"
				aria-label={store.t('propertyName')}
				placeholder={store.t('propertyName')}
				value={name}
				onChange={(e) => setName(e.target.value)}
				onKeyDown={list.onKeyDown}
			/>
			<div className="fg-menu-hint">{store.t('propertyType')}</div>
			<div role="listbox" aria-label={store.t('propertyType')}>
				{kinds.map((kind, i) => (
					<Option
						key={kind}
						icons={icons}
						active={i === list.active}
						onHover={() => list.setActive(i)}
						onClick={() => create(i)}
					>
						<Glyph icons={icons} name={KIND_ICONS[kind]} size={14} />
						<span>{store.t(`propertyKind.${kind}`)}</span>
					</Option>
				))}
			</div>
		</div>
	);
}

export const propertyCreateMenu = customMenu<PropertyCreateData>(
	GridMenu.PropertyCreate,
	(data, menu) => <PropertyCreateBody data={data} menu={menu} />,
	{ width: 240 }
);

export const viewSettingsMenu = customMenu<ViewData>(
	GridMenu.ViewSettings,
	(data, menu) => <ViewSettingsBody data={data} menu={menu} />,
	{
		width: 296,
		position: { vertical: Vertical.Bottom },
		refocus: false,
	}
);
