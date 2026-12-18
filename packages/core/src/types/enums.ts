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
}

export enum SortDirection {
	Asc = 'asc',
	Desc = 'desc',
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
export enum GridMenu {
	CellSelect = 'fg.cellSelect',
	CellReference = 'fg.cellReference',
	CellFile = 'fg.cellFile',
	CellDate = 'fg.cellDate',
	PropertyEdit = 'fg.propertyEdit',
	PropertyList = 'fg.propertyList',
	Filter = 'fg.filter',
	FilterValue = 'fg.filterValue',
	Sort = 'fg.sort',
	Group = 'fg.group',
	Aggregate = 'fg.aggregate',
	ViewSettings = 'fg.viewSettings',
	RowContext = 'fg.rowContext',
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
