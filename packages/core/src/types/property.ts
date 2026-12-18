/**
 * Property (column) specs. A discriminated union keyed by `PropertyKind`;
 * `PropertyKind.Custom` is the escape hatch.
 */

import type { IconParam } from '@react-fancy-menus/core/types';
import type { ReactNode } from 'react';
import type { GridCtx } from './context';
import type { AggregateKind, Align, EditorKind, FilterCondition, Pin, PropertyKind } from './enums';

/** Handed to a custom cell editor. */
export interface CellEditorProps<TRecord = any, TValue = any> {
	value: TValue;
	record: TRecord;
	property: PropertySpec<TRecord>;
	/** Text typed to start the edit (type-to-edit), if any. */
	initialText?: string;
	commit: (value: TValue) => void;
	cancel: () => void;
	ctx: GridCtx<TRecord>;
}

/** Per-property cell overrides. Everything is optional except on Custom. */
export interface CellOverride<TRecord = any, TValue = any> {
	/** Display renderer. */
	render?: (value: TValue, record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
	editor?: EditorKind;
	/** Required when `editor` is `EditorKind.Custom`. */
	renderEditor?: (props: CellEditorProps<TRecord, TValue>) => ReactNode;
	/** Value → text for display, search and inline editing. */
	format?: (value: TValue, record: TRecord) => string;
	/** Text → value when committing an inline edit or pasting. */
	parse?: (text: string, record: TRecord) => TValue;
	className?: string | ((value: TValue, record: TRecord) => string | undefined);
}

export interface PropertyWidth {
	default?: number;
	min?: number;
	max?: number;
	/**
	 * Grow into the width the fixed columns leave, sharing it by this weight
	 * with the other flex columns; never below `min`. Resizing the column by
	 * hand gives it a fixed width in the view; resetting it makes it flex again.
	 */
	flex?: number;
}

export interface PropertyBase<TRecord = any, TValue = any> {
	key: string;
	name: string;
	icon?: IconParam;
	/** The record's title column: cannot be hidden, first by default. */
	primary?: boolean;
	/** Defaults to `record[key]`. */
	getValue?: (record: TRecord) => TValue;
	/** Defaults to `{ ...record, [key]: value }`. */
	setValue?: (record: TRecord, value: TValue) => TRecord;
	readonly?: boolean | ((record: TRecord) => boolean);
	/** Never shown and never offered to the user. */
	hidden?: boolean;
	/** Hidden in views that do not list it. */
	defaultHidden?: boolean;
	/**
	 * Fix the column to an edge (a status dot, a row-actions button). It sits
	 * outside the column order, has no header label or menu, cannot be hidden,
	 * moved or resized, is not offered to filter, sort, group or search, and
	 * is left out of copy and paste. Its width is `width.default`.
	 */
	pin?: Pin;
	width?: PropertyWidth;
	align?: Align;
	cell?: CellOverride<TRecord, TValue>;
	filter?:
		| false
		| {
				conditions?: FilterCondition[];
				/** Condition this column's filter-row input writes; `false` for no input. Default by kind (`features.filterRow.conditions`). */
				row?: FilterCondition | false;
		  };
	sort?: false | { compare?: (a: TValue, b: TValue) => number };
	group?: false | GroupSpec<TValue>;
	aggregates?: false | AggregateKind[];
	clipboard?: {
		serialize?: (value: TValue, record: TRecord) => string;
		parse?: (text: string, record: TRecord) => TValue;
	};
	placeholder?: string;
}

/** How a property's records fall into groups (board columns, group headers, chart categories). */
export interface GroupSpec<TValue = any> {
	/** Group ids of a value; several put the record in each. */
	getGroupId?: (value: TValue) => string | string[];
	/** A group's heading. Default: the option name, the formatted value, or the id. */
	getLabel?: (groupId: string, ctx: GridCtx) => string;
	/** Natural order of group ids. Default: options in order, dates and numbers ascending, text A–Z. */
	compare?: (a: string, b: string) => number;
}

export interface SelectOption {
	id: string;
	name: string;
	/** Any CSS colour, or a token name resolved as `var(--fg-tag-<color>)`. */
	color?: string;
}

interface OptionsMixin<TRecord = any> {
	options: SelectOption[] | ((ctx: GridCtx<TRecord>) => SelectOption[]);
	/** Enables "create option" in the picker. */
	onOptionCreate?: (name: string, ctx: GridCtx<TRecord>) => SelectOption | Promise<SelectOption>;
}

export interface TextProperty<TRecord = any> extends PropertyBase<TRecord, string> {
	kind: PropertyKind.Text;
}

export interface LongTextProperty<TRecord = any> extends PropertyBase<TRecord, string> {
	kind: PropertyKind.LongText;
}

export interface NumberProperty<TRecord = any> extends PropertyBase<TRecord, number | null> {
	kind: PropertyKind.Number;
	/** `Intl.NumberFormat` options for display. */
	format?: Intl.NumberFormatOptions;
	locale?: string;
}

export interface SelectProperty<TRecord = any> extends PropertyBase<TRecord, string | null>, OptionsMixin<TRecord> {
	kind: PropertyKind.Select;
}

export interface MultiSelectProperty<TRecord = any> extends PropertyBase<TRecord, string[]>, OptionsMixin<TRecord> {
	kind: PropertyKind.MultiSelect;
	maxCount?: number;
}

/** Date values are epoch milliseconds, ISO strings or `Date`; written back as ISO strings unless `parse` says otherwise. */
export interface DateProperty<TRecord = any> extends PropertyBase<TRecord, string | number | Date | null> {
	kind: PropertyKind.Date;
	includeTime?: boolean;
	/** First day of the week in the date picker: 0 = Sunday … 6 = Saturday. Default 1 (Monday). */
	weekStart?: number;
	/** `Intl.DateTimeFormat` options for display. */
	format?: Intl.DateTimeFormatOptions;
	locale?: string;
}

export interface CheckboxProperty<TRecord = any> extends PropertyBase<TRecord, boolean> {
	kind: PropertyKind.Checkbox;
}

export interface UrlProperty<TRecord = any> extends PropertyBase<TRecord, string> {
	kind: PropertyKind.Url;
}

export interface EmailProperty<TRecord = any> extends PropertyBase<TRecord, string> {
	kind: PropertyKind.Email;
}

export interface PhoneProperty<TRecord = any> extends PropertyBase<TRecord, string> {
	kind: PropertyKind.Phone;
}

export interface FileItem {
	id: string;
	name: string;
	url?: string;
	mime?: string;
}

export interface FileProperty<TRecord = any> extends PropertyBase<TRecord, FileItem[]> {
	kind: PropertyKind.File;
	accept?: string;
	maxCount?: number;
	/** Enables adding files from the cell menu. */
	upload?: (files: File[], ctx: GridCtx<TRecord>) => Promise<FileItem[]>;
}

export interface ReferenceItem {
	id: string;
	name: string;
	icon?: IconParam;
	description?: string;
}

/** Links to other objects; values are ids. */
export interface ReferenceProperty<TRecord = any> extends PropertyBase<TRecord, string[]> {
	kind: PropertyKind.Reference;
	maxCount?: number;
	search: (query: string, ctx: GridCtx<TRecord>) => ReferenceItem[] | Promise<ReferenceItem[]>;
	/** Resolve ids to display items. Must be synchronous (read your cache). */
	resolve: (ids: string[], ctx: GridCtx<TRecord>) => ReferenceItem[];
}

export interface CustomProperty<TRecord = any, TValue = any> extends PropertyBase<TRecord, TValue> {
	kind: PropertyKind.Custom;
	cell: CellOverride<TRecord, TValue> & {
		render: (value: TValue, record: TRecord, ctx: GridCtx<TRecord>) => ReactNode;
	};
	/** Comparison used for sorting and min/max. Defaults to string compare of `format`. */
	compare?: (a: TValue, b: TValue) => number;
	isEmpty?: (value: TValue) => boolean;
}

export type PropertySpec<TRecord = any> =
	| TextProperty<TRecord>
	| LongTextProperty<TRecord>
	| NumberProperty<TRecord>
	| SelectProperty<TRecord>
	| MultiSelectProperty<TRecord>
	| DateProperty<TRecord>
	| CheckboxProperty<TRecord>
	| UrlProperty<TRecord>
	| EmailProperty<TRecord>
	| PhoneProperty<TRecord>
	| FileProperty<TRecord>
	| ReferenceProperty<TRecord>
	| CustomProperty<TRecord>;
