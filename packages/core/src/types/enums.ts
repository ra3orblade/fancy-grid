/**
 * Every discriminator and text constant in the schema. String-valued so
 * serialised view state stays readable.
 */

export enum PropertyKind {
	Text = 'text',
	LongText = 'longText',
	Number = 'number',
	Select = 'select',
	MultiSelect = 'multiSelect',
	Date = 'date',
	Checkbox = 'checkbox',
	Url = 'url',
	Email = 'email',
	Phone = 'phone',
	File = 'file',
	Reference = 'reference',
	Custom = 'custom',
}

export enum ViewKind {
	Grid = 'grid',
	/** Records placed on their dates: a day, week, month, year or agenda. */
	Calendar = 'calendar',
	/** A row per record with a bar along a time axis. */
	Timeline = 'timeline',
	/** One line per record: title plus its filled properties. */
	List = 'list',
	/** A column of cards per group; needs a grouped view. */
	Board = 'board',
	/** Cards in a responsive grid, with an optional cover image. */
	Gallery = 'gallery',
	/** Records as nodes, their links as edges; drawn on an offscreen canvas. */
	Graph = 'graph',
	/** Records aggregated into a bar, line, area or pie chart. */
	Chart = 'chart',
	/** Rendered by `views.custom.render`. */
	Custom = 'custom',
}

export enum ChartKind {
	Bar = 'bar',
	BarHorizontal = 'barHorizontal',
	Line = 'line',
	Area = 'area',
	Pie = 'pie',
	Donut = 'donut',
	/** Rendered by `views.chart.render`. */
	Custom = 'custom',
}

/** Order of a chart's categories. */
export enum ChartSort {
	/** Option order, date order, number order; names otherwise. */
	Natural = 'natural',
	ValueAsc = 'valueAsc',
	ValueDesc = 'valueDesc',
}

/** Span a chart groups dates into. */
export enum DateBucket {
	Day = 'day',
	Week = 'week',
	Month = 'month',
	Quarter = 'quarter',
	Year = 'year',
	/** Upcoming, Today, Yesterday, Previous 7 days, Previous 30 days, then months. */
	Relative = 'relative',
}

/** The named spans of `DateBucket.Relative`; older dates fall into months. */
export enum RelativeSpan {
	Upcoming = 'upcoming',
	Today = 'today',
	Yesterday = 'yesterday',
	Previous7 = 'previous7',
	Previous30 = 'previous30',
}

/** Key held at the press that starts a native drag where the layout would otherwise select or reorder. */
export enum DragModifier {
	Alt = 'alt',
	Shift = 'shift',
	Meta = 'meta',
	Ctrl = 'ctrl',
	/** No key: a native drag starts only where nothing else claims the press. */
	None = 'none',
}

/** How the groups of a grouped view are ordered. */
export enum GroupOrder {
	/** The natural order (options, dates, `group.compare`), then `GroupByState.order`. */
	Manual = 'manual',
	CountAsc = 'countAsc',
	CountDesc = 'countDesc',
}

export enum GraphNodeKind {
	/** A record of the view. */
	Record = 'record',
	/** A value several records share: an option, or a linked object outside the view. */
	Value = 'value',
}

export enum CardSize {
	Small = 'small',
	Medium = 'medium',
	Large = 'large',
}

/** Where a card's cover image comes from (`CardState.cover`). */
export enum CardCover {
	None = 'none',
	/** A file or URL property: `CardState.coverKey`. */
	Property = 'property',
	/** `views.cards.getCover`. */
	Computed = 'computed',
}

/** Shape of a card's cover. Unset: a fixed height (`--fg-cover-height`). */
export enum CardAspect {
	Square = 'square',
	Landscape = 'landscape',
	Portrait = 'portrait',
}

export enum SourceKind {
	Memory = 'memory',
	Remote = 'remote',
	/** Records live in the host's own store (MobX, TanStack Query, Redux…). */
	Store = 'store',
	Custom = 'custom',
}

/** How a cell enters edit mode. */
export enum EditorKind {
	None = 'none',
	Inline = 'inline',
	Menu = 'menu',
	Toggle = 'toggle',
	Custom = 'custom',
}

export enum FilterOperator {
	And = 'and',
	Or = 'or',
}

export enum FilterCondition {
	Equal = 'equal',
	NotEqual = 'notEqual',
	Greater = 'greater',
	Less = 'less',
	GreaterOrEqual = 'greaterOrEqual',
	LessOrEqual = 'lessOrEqual',
	Contains = 'contains',
	NotContains = 'notContains',
	/** Value shares at least one member with the filter list. */
	AnyOf = 'anyOf',
	/** Value contains every member of the filter list. */
	AllOf = 'allOf',
	/** Value shares no member with the filter list. */
	NoneOf = 'noneOf',
	Empty = 'empty',
	NotEmpty = 'notEmpty',
}

/** Relative date presets for date filters. */
export enum DateQuickOption {
	ExactDate = 'exactDate',
	Yesterday = 'yesterday',
	Today = 'today',
	Tomorrow = 'tomorrow',
	LastWeek = 'lastWeek',
	CurrentWeek = 'currentWeek',
	NextWeek = 'nextWeek',
	LastMonth = 'lastMonth',
	CurrentMonth = 'currentMonth',
	NextMonth = 'nextMonth',
	LastYear = 'lastYear',
	CurrentYear = 'currentYear',
	NextYear = 'nextYear',
	DaysAgo = 'daysAgo',
	DaysFromNow = 'daysFromNow',
	/** The last `value` days, today included. */
	LastNDays = 'lastNDays',
	/** The next `value` days, today included. */
	NextNDays = 'nextNDays',
}

/** Where a filter rule's value comes from when it is not fixed (`FilterRule.ref`). */
export enum FilterRefKind {
	/** Another property of the same record: "Due before Start". */
	Property = 'property',
	/** The current moment (dates compare by day): "Updated before now". */
	Now = 'now',
	/** A value the host supplies in `GridConfig.filterContext`: "Project is this page". */
	Context = 'context',
}

export enum SortDirection {
	Asc = 'asc',
	Desc = 'desc',
}

/** How tall the grid is (`chrome.height`, besides a fixed number or CSS length). */
export enum GridHeight {
	/** Fill the parent. */
	Fill = 'fill',
	/**
	 * As tall as the rows (up to `chrome.maxHeight`); without a max height the
	 * rows scroll with the page and virtualise against its scrolling ancestor.
	 */
	Auto = 'auto',
}

/** A column fixed to an edge of the grid, outside the user's column order. */
export enum Pin {
	/** After the gutter, before every other column. */
	Start = 'start',
	/** In the trailing column, after every other column. */
	End = 'end',
}

/** What a click on a column header does. */
export enum HeaderClick {
	/** Opens the column's menu. */
	Menu = 'menu',
	/** Steps the column through `features.sorting.cycle`; the menu moves to a caret and right-click. */
	Sort = 'sort',
}

/** Where empty values land when sorting. */
export enum EmptyPlacement {
	Start = 'start',
	End = 'end',
}

export enum AggregateKind {
	None = 'none',
	Count = 'count',
	CountValues = 'countValues',
	CountDistinct = 'countDistinct',
	CountEmpty = 'countEmpty',
	CountNotEmpty = 'countNotEmpty',
	PercentEmpty = 'percentEmpty',
	PercentNotEmpty = 'percentNotEmpty',
	Sum = 'sum',
	Average = 'average',
	Median = 'median',
	Min = 'min',
	Max = 'max',
	Range = 'range',
}

export enum Align {
	Left = 'left',
	Center = 'center',
	Right = 'right',
}

export enum RowHeight {
	Short = 'short',
	Medium = 'medium',
	Tall = 'tall',
}

/** One virtualised line of the grid body. */
export enum LineKind {
	Record = 'record',
	GroupHeader = 'groupHeader',
	GroupFooter = 'groupFooter',
	AddRow = 'addRow',
	/** The panel under an expanded record (`views.expansion.render`). */
	Detail = 'detail',
}

export enum ToolbarItemKind {
	ViewTabs = 'viewTabs',
	Search = 'search',
	Filter = 'filter',
	Sort = 'sort',
	Group = 'group',
	Properties = 'properties',
	ViewSettings = 'viewSettings',
	New = 'new',
	Spacer = 'spacer',
	Custom = 'custom',
}

/** Ids of the menus fancy-grid registers with fancy-menus. */
/** The span a calendar view shows (`CalendarState.range`). */
export enum CalendarRange {
	Day = 'day',
	Week = 'week',
	Month = 'month',
	Year = 'year',
	/** The coming days as a list. */
	Agenda = 'agenda',
}

/** The unit of a timeline's axis (`TimelineState.scale`). */
export enum TimelineScale {
	Day = 'day',
	Week = 'week',
	Month = 'month',
	Quarter = 'quarter',
}

/** What part of a timeline bar a drag holds. */
export enum TimelineEdge {
	/** The whole bar: both ends move. */
	Both = 'both',
	Start = 'start',
	End = 'end',
}

export enum GridMenu {
	CellSelect = 'fg.cellSelect',
	CellReference = 'fg.cellReference',
	CellFile = 'fg.cellFile',
	CellDate = 'fg.cellDate',
	PropertyEdit = 'fg.propertyEdit',
	PropertyList = 'fg.propertyList',
	/** A name and a kind for a new property (`lifecycle.onPropertyCreate`). */
	PropertyCreate = 'fg.propertyCreate',
	/** The kinds a property can change to (`lifecycle.onPropertyChangeKind`). */
	PropertyKind = 'fg.propertyKind',
	Filter = 'fg.filter',
	FilterValue = 'fg.filterValue',
	Sort = 'fg.sort',
	Group = 'fg.group',
	Aggregate = 'fg.aggregate',
	ViewSettings = 'fg.viewSettings',
	RowContext = 'fg.rowContext',
	/** The records of one calendar day ("+N more"). */
	CalendarDay = 'fg.calendarDay',
}

export enum SelectionMode {
	None = 'none',
	Single = 'single',
	Multiple = 'multiple',
}

/** What opens a record (`lifecycle.onRecordOpen`). */
export enum RowOpenTrigger {
	Button = 'button',
	PrimaryClick = 'primaryClick',
	DoubleClick = 'doubleClick',
	/** A plain click anywhere on the row or card. */
	RowClick = 'rowClick',
}

/** Where a newly created record is inserted. */
export enum InsertPlacement {
	Start = 'start',
	End = 'end',
	Before = 'before',
	After = 'after',
}

export enum RecordChangeKind {
	Update = 'update',
	Create = 'create',
	Remove = 'remove',
	Reorder = 'reorder',
}

export enum SourceEventKind {
	/** Records changed in place. */
	Upsert = 'upsert',
	Remove = 'remove',
	/** Anything may have changed; refetch. */
	Invalidate = 'invalidate',
}

export enum NavDirection {
	Up = 'up',
	Down = 'down',
	Left = 'left',
	Right = 'right',
	RowStart = 'rowStart',
	RowEnd = 'rowEnd',
	GridStart = 'gridStart',
	GridEnd = 'gridEnd',
	PageUp = 'pageUp',
	PageDown = 'pageDown',
	Next = 'next',
	Prev = 'prev',
}

export enum AnalyticsEventKind {
	ViewSwitch = 'viewSwitch',
	ViewCreate = 'viewCreate',
	ViewRemove = 'viewRemove',
	FilterChange = 'filterChange',
	SortChange = 'sortChange',
	GroupChange = 'groupChange',
	ColumnResize = 'columnResize',
	ColumnReorder = 'columnReorder',
	ColumnToggle = 'columnToggle',
	CellEdit = 'cellEdit',
	RecordCreate = 'recordCreate',
	RecordRemove = 'recordRemove',
	Copy = 'copy',
	Paste = 'paste',
}

/**
 * Every built-in glyph, named by what it does. `GridConfig.icons` replaces
 * any of them; the defaults are Phosphor.
 */
export enum GridIcon {
	// One per property kind.
	KindText = 'kind.text',
	KindLongText = 'kind.longText',
	KindNumber = 'kind.number',
	KindSelect = 'kind.select',
	KindMultiSelect = 'kind.multiSelect',
	KindDate = 'kind.date',
	KindCheckbox = 'kind.checkbox',
	KindUrl = 'kind.url',
	KindEmail = 'kind.email',
	KindPhone = 'kind.phone',
	KindFile = 'kind.file',
	KindReference = 'kind.reference',
	KindCustom = 'kind.custom',
	// One per layout.
	ViewGrid = 'view.grid',
	ViewList = 'view.list',
	ViewBoard = 'view.board',
	ViewGallery = 'view.gallery',
	ViewChart = 'view.chart',
	ViewGraph = 'view.graph',
	ViewCalendar = 'view.calendar',
	ViewTimeline = 'view.timeline',
	ViewCustom = 'view.custom',
	// Toolbar and menus.
	Search = 'search',
	Filter = 'filter',
	Sort = 'sort',
	Group = 'group',
	Properties = 'properties',
	Settings = 'settings',
	Add = 'add',
	/** Clear a field, drop a chip or an option. */
	Remove = 'remove',
	Delete = 'delete',
	Duplicate = 'duplicate',
	Open = 'open',
	Hide = 'hide',
	Freeze = 'freeze',
	Calculate = 'calculate',
	AlignLeft = 'alignLeft',
	AlignCenter = 'alignCenter',
	AlignRight = 'alignRight',
	SortAsc = 'sortAsc',
	SortDesc = 'sortDesc',
	// Grid.
	/** The header's trailing button that opens the property list. */
	HeaderTail = 'headerTail',
	/** Opens a column's menu when a header click sorts. */
	HeaderMenu = 'headerMenu',
	DragHandle = 'dragHandle',
	Check = 'check',
	/** Some, not all, rows selected. */
	Indeterminate = 'indeterminate',
	GroupExpanded = 'groupExpanded',
	GroupCollapsed = 'groupCollapsed',
	Dropdown = 'dropdown',
	Previous = 'previous',
	Next = 'next',
	File = 'file',
	ExternalLink = 'externalLink',
	ZoomIn = 'zoomIn',
	ZoomOut = 'zoomOut',
	ZoomFit = 'zoomFit',
	Rename = 'rename',
	Wrap = 'wrap',
	IconOnly = 'iconOnly',
}
