/**
 * Feature switches. Every entry is `boolean | { …options }`; `false` removes
 * the behaviour and its UI (hard rule 4). Unless noted, a feature is on.
 */

import type { InsertPlacement, PropertyKind, RowHeight, RowOpenTrigger, SelectionMode, ViewKind } from './enums';

export type Feature<TOptions = {}> = boolean | TOptions;

export interface FrozenOptions {
	/** Default frozen column count for new views. Default 1. */
	count?: number;
	/** Upper bound the user can freeze. Default 3. */
	max?: number;
	/** Let the user change the count from the column menu. Default true. */
	userConfigurable?: boolean;
}

export interface RowSelectionOptions {
	mode?: SelectionMode;
	/** Show the leading checkbox column. Default true. */
	checkboxColumn?: boolean;
}

export interface ClipboardOptions {
	copy?: boolean;
	paste?: boolean;
	cut?: boolean;
	/** Include the header row when copying. Default false. */
	copyHeaders?: boolean;
}

export interface GroupingOptions {
	/** Property kinds offered for grouping. Default Select, MultiSelect, Checkbox, Date. */
	allowedKinds?: PropertyKind[];
	/** Show an aggregates footer under each group. Default false. */
	footers?: boolean;
	/** Show groups with no records. Default true. */
	showEmpty?: boolean;
}

export interface InlineCreateOptions {
	placement?: InsertPlacement.Start | InsertPlacement.End;
	/** Shift+Enter in a cell creates a record below. Default true. */
	shiftEnterCreatesBelow?: boolean;
}

export interface SearchOptions {
	debounceMs?: number;
	/** Property keys searched by the memory source. Default: all text-like. */
	keys?: string[];
}

export interface ViewsFeatureOptions {
	create?: boolean;
	rename?: boolean;
	duplicate?: boolean;
	remove?: boolean;
	reorder?: boolean;
	/**
	 * Layouts the user can switch a view between. Default grid, list, board and
	 * gallery (plus custom when `views.custom` is set). One entry hides the picker.
	 */
	kinds?: ViewKind[];
}

export interface FeaturesConfig {
	columnResize?: Feature;
	columnReorder?: Feature;
	columnVisibility?: Feature;
	frozen?: Feature<FrozenOptions>;
	stickyHeader?: Feature;
	rowSelection?: Feature<RowSelectionOptions>;
	rowReorder?: Feature;
	cellNavigation?: Feature;
	rangeSelection?: Feature;
	clipboard?: Feature<ClipboardOptions>;
	editing?: Feature;
	grouping?: Feature<GroupingOptions>;
	aggregates?: Feature;
	inlineCreate?: Feature<InlineCreateOptions>;
	search?: Feature<SearchOptions>;
	filtering?: Feature<{ nested?: boolean }>;
	sorting?: Feature<{ multi?: boolean }>;
	wrap?: Feature;
	rowHeight?: Feature<{ options?: RowHeight[]; default?: RowHeight }>;
	views?: Feature<ViewsFeatureOptions>;
	rowOpen?: Feature<{ trigger?: RowOpenTrigger }>;
}
