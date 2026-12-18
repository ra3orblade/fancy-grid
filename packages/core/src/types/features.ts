/**
 * Feature switches. Every entry is `boolean | { …options }`; `false` removes
 * the behaviour and its UI (hard rule 4). Unless noted, a feature is on.
 */

import type {
	DateBucket,
	DragModifier,
	FilterCondition,
	GroupOrder,
	HeaderClick,
	InsertPlacement,
	PropertyKind,
	RowHeight,
	RowOpenTrigger,
	SelectionMode,
	SortDirection,
	ViewKind,
} from './enums';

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
	/** Spans offered for grouping a date property. Default every `DateBucket`; fewer than two hides the choice. */
	dateBuckets?: DateBucket[];
	/** Group orders offered. Default every `GroupOrder`; fewer than two hides the choice. */
	orders?: GroupOrder[];
	/** Board swimlanes (`GroupByState.laneKey`), in the group menu. Default true. */
	lanes?: boolean;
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

export interface SortingOptions {
	/** Several sorts at once. Default true. */
	multi?: boolean;
	/** What a header click does. Default `HeaderClick.Menu`. */
	headerClick?: HeaderClick;
	/** Directions a sorting header click steps through before unsorting. Default asc, desc. */
	cycle?: SortDirection[];
}

export interface FilterRowOptions {
	/** Shown in views that have not set it themselves (`ViewState.filterRow`). Default false. */
	visible?: boolean;
	/**
	 * Condition the input of each property kind writes; `false` leaves that
	 * kind without an input. Merged over `DEFAULT_FILTER_ROW_CONDITIONS`
	 * (text kinds and custom: contains; number: equal). A property overrides
	 * it with `filter.row`.
	 */
	conditions?: Partial<Record<PropertyKind, FilterCondition | false>>;
	/** Wait after the last keystroke before filtering. Default 200. */
	debounceMs?: number;
}

export interface InteractiveContentOptions {
	/**
	 * Elements inside a cell or card that keep their own clicks and keys:
	 * they do not activate the cell, start a range, open the record or start
	 * a drag. Default `DEFAULT_INTERACTIVE_SELECTOR`; an element marked
	 * `data-fg-interactive` always counts.
	 */
	selector?: string;
}

/** Native (HTML5) drag and drop across the grid's edge: `lifecycle.onRecordDragStart`, `onRecordDrop`, `onExternalDrop`. */
export interface ExternalDragOptions {
	/**
	 * Held at the press, starts a native drag of the record where the press
	 * would otherwise select cells or reorder rows. Without it a native drag
	 * starts only where nothing else claims the press (a list without
	 * reordering, a grid without cell navigation). Default `DragModifier.Alt`.
	 */
	modifier?: DragModifier;
	/** `DataTransfer.types` a drop must carry, e.g. `['Files']`. Default: any. */
	accept?: string[];
}

export interface PropertyEditingOptions {
	/** Kinds offered for a new property or a change of kind. Default every kind but `Custom`, which needs a renderer. */
	kinds?: PropertyKind[];
}

export interface FeaturesConfig {
	columnResize?: Feature;
	columnReorder?: Feature;
	columnVisibility?: Feature;
	/** Rename a column for one view (`ViewProperty.label`), from its menu. Default on. */
	columnRename?: Feature;
	/**
	 * Add, retype and delete properties from the grid. Default on; each
	 * action shows only where its lifecycle hook is set
	 * (`onPropertyCreate`, `onPropertyChangeKind`, `onPropertyDelete`).
	 */
	propertyEditing?: Feature<PropertyEditingOptions>;
	frozen?: Feature<FrozenOptions>;
	stickyHeader?: Feature;
	rowSelection?: Feature<RowSelectionOptions>;
	rowReorder?: Feature;
	/** Rows that open in place, when `views.expansion` says how. Default on. */
	rowExpansion?: Feature;
	/** Native drags of records out of the grid and drops into it, for the lifecycle hooks that handle them. Default on. */
	externalDrag?: Feature<ExternalDragOptions>;
	cellNavigation?: Feature;
	rangeSelection?: Feature;
	clipboard?: Feature<ClipboardOptions>;
	editing?: Feature;
	grouping?: Feature<GroupingOptions>;
	aggregates?: Feature;
	inlineCreate?: Feature<InlineCreateOptions>;
	search?: Feature<SearchOptions>;
	/**
	 * `nested`: rule groups (default on). `refs`: rules can compare with another
	 * property, now, or `GridConfig.filterContext` (`FilterRule.ref`), offered in
	 * the filter menu (default on).
	 */
	filtering?: Feature<{ nested?: boolean; refs?: boolean }>;
	/**
	 * A row of inputs under the grid header, one per filterable column, each
	 * writing one rule into the view's filter. Toggled from the property list
	 * menu. Off when `filtering` is off.
	 */
	filterRow?: Feature<FilterRowOptions>;
	sorting?: Feature<SortingOptions>;
	wrap?: Feature;
	rowHeight?: Feature<{ options?: RowHeight[]; default?: RowHeight }>;
	views?: Feature<ViewsFeatureOptions>;
	rowOpen?: Feature<{ trigger?: RowOpenTrigger }>;
	/** Controls inside cells and cards (buttons, links, inputs) keep their own events. */
	interactiveContent?: Feature<InteractiveContentOptions>;
}
