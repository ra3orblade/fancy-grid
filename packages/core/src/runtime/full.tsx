/**
 * The package's `FancyGrid`: every layout and the dnd-kit drag layer. For a
 * smaller bundle, import `FancyGrid` from `@react-fancy-grid/core/grid`, or
 * build your own with `createFancyGrid`.
 */

import { ViewKind } from '../types/enums';
import { BoardView } from './board-view';
import { CalendarView } from './calendar-view';
import { ChartView } from './chart-view';
import { dndKitDrag } from './dnd';
import { GalleryView } from './gallery-view';
import { GraphView } from './graph-lazy';
import { type GridModules, createFancyGrid } from './grid';
import { GridView } from './grid-view';
import { ListView } from './list-view';
import { TimelineView } from './timeline-view';

export const ALL_LAYOUTS: GridModules['layouts'] = {
	[ViewKind.Grid]: GridView,
	[ViewKind.List]: ListView,
	[ViewKind.Board]: BoardView,
	[ViewKind.Gallery]: GalleryView,
	[ViewKind.Chart]: ChartView,
	[ViewKind.Graph]: GraphView,
	[ViewKind.Calendar]: CalendarView,
	[ViewKind.Timeline]: TimelineView,
};

export const FancyGrid = createFancyGrid({ layouts: ALL_LAYOUTS, drag: dndKitDrag });
