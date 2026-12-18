# Theming

The runtime is styled with plain CSS: `.fg-*` classes and `--fg-*` custom properties, all in `@react-fancy-grid/core/runtime.css`. There are no utility classes to scan for.

## Tokens

Set tokens on any ancestor, on a class passed through `chrome.className`, or per grid with `theme`:

```css
.theme-forest {
	--fg-accent: hsl(152 60% 32%);
	--fg-range-bg: hsl(152 60% 32% / 0.1);
	--fg-row-selected-bg: hsl(152 45% 94%);
	--fg-head-bg: hsl(150 25% 97%);
	--fg-radius: 2px;
	--fg-font: ui-serif, Georgia, serif;
}
```

```ts
defineGrid({ /* … */ chrome: { className: 'theme-forest' } });
defineGrid({ /* … */ theme: { '--fg-accent': 'rebeccapurple' } });
```

| Group | Tokens |
| --- | --- |
| Surface | `--fg-bg`, `--fg-fg`, `--fg-muted-fg`, `--fg-border`, `--fg-radius` |
| Header and rows | `--fg-head-bg`, `--fg-head-fg`, `--fg-row-hover-bg`, `--fg-row-selected-bg`, `--fg-row-current-bg`, `--fg-group-bg` |
| Cells | `--fg-cell-padding-x`, `--fg-cell-padding-y`, `--fg-filter-inset` (filter row) |
| Cards (list, board, gallery) | `--fg-card-bg`, `--fg-card-border`, `--fg-card-radius`, `--fg-card-shadow`, `--fg-board-column-bg`, `--fg-cover-bg`, `--fg-cover-height` |
| Charts and graph | `--fg-data-1` … `--fg-data-8` (series colours, in slot order), `--fg-data-other`, `--fg-chart-grid`, `--fg-graph-edge` |
| Accent and selection | `--fg-accent`, `--fg-accent-fg`, `--fg-range-bg`, `--fg-frozen-shadow`, `--fg-danger` |
| Controls | `--fg-control-hover-bg`, `--fg-control-active-bg` |
| Menu fields | `--fg-field-border`, `--fg-field-hover-border`, `--fg-field-shadow`, `--fg-knob-shadow`, `--fg-focus-ring`, `--fg-danger-bg` |
| Tags | `--fg-tag-bg`, `--fg-tag-fg`, `--fg-tag-{gray,red,orange,yellow,green,teal,blue,purple,pink}` |
| Type | `--fg-font`, `--fg-font-size`, `--fg-font-size-small`, `--fg-line-height` |
| Motion and layers | `--fg-duration`, `--fg-duration-control`, `--fg-z-frozen`, `--fg-z-head` |

## Sizes and density

Row heights, header and footer heights, the gutter, default column widths and card widths are numbers the virtualiser needs, so they are set in `chrome.metrics` rather than CSS. Every key is optional and merges over `DEFAULT_METRICS`:

```ts
// A compact table.
defineGrid({
	/* … */
	chrome: {
		metrics: {
			rowHeights: { [RowHeight.Short]: 28 },
			headerHeight: 30,
			footerHeight: 30,
			gutterWidth: 36,
			columnWidth: { default: 140, kinds: { [PropertyKind.Checkbox]: 64 } },
		},
	},
	theme: { '--fg-cell-padding-x': '6px', '--fg-font-size': '12px' },
});
```

The grid writes the resolved sizes back as tokens (`--fg-row-height`, `--fg-head-height`, `--fg-foot-height`, `--fg-group-height`, `--fg-add-height`, …) for your own CSS to read. Set them through `metrics`, not CSS, or rows and virtual positions will disagree.

## Icons

Every built-in icon goes through `icons`, keyed by `GridIcon`. Pass any `IconParam` (a component, element or name your fancy-menus setup knows):

```ts
defineGrid({ /* … */ icons: { [GridIcon.Search]: MySearchIcon, [GridIcon.KindText]: <TextIcon /> } });
```

Surface, text, border, danger, font-size and duration tokens fall back to the matching fancy-menus token (`--fm-surface-bg`, `--fm-surface-fg`, …), so theming fancy-menus themes the grid with it.

Menus open outside the grid's element, so the grid passes its `chrome.className` and `theme` on to its own menu bodies (filter, sort, pickers, view settings). The list-style menus drawn by fancy-menus (column, group, properties) follow the `--fm-*` tokens instead.

## Dark mode

Dark values apply under `.dark` or `[data-theme="dark"]` on any ancestor.

## Option colours

A select option's `color` is one of the tag names above (`'green'` → `--fg-tag-green`) or any CSS colour.

## State hooks

Elements carry `data-*` attributes for state, which are safe to style against:

| Selector | Meaning |
| --- | --- |
| `.fg-cell[data-active]` | The active cell |
| `.fg-cell[data-in-range]` | Inside the selected range |
| `.fg-cell[data-editing]` | Being edited |
| `.fg-cell[data-readonly]` | Not editable |
| `.fg-cell[data-frozen]` | In a frozen column |
| `.fg-cell[data-kind="number"]` | By property kind; `[data-key="…"]` by property |
| `.fg-row[data-selected]` | Selected row |
| `.fg-grid[data-loading]` | A query is in flight |

`chrome.rowClassName(record)` and `cell.className(value, record)` add your own classes per row and per cell.
