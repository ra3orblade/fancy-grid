/**
 * Example 6 — a grid inside a page: `chrome.height: GridHeight.Auto` makes it
 * as tall as its rows, so it scrolls with the page (still virtualised), the
 * name column flexes to fill the width, and two pinned columns sit at the
 * edges: a status dot and a row-menu button. The filter row is shown
 * (it can be hidden from the column list, the + in the header).
 */

import {
	GridHeight,
	Pin,
	PropertyKind,
	RowOpenTrigger,
	SourceKind,
	ToolbarItemKind,
	defineGrid,
} from '@react-fancy-grid/core';
import { type Task, makeTasks, statusOptions } from './data';

export const embeddedGrid = defineGrid<Task>({
	id: 'embedded',
	description: 'Auto height in a scrolling page, a flex column and pinned edge columns.',
	chrome: {
		height: GridHeight.Auto,
		toolbar: { left: [{ kind: ToolbarItemKind.Search }], right: [{ kind: ToolbarItemKind.Sort }] },
	},
	properties: [
		{
			key: 'dot',
			kind: PropertyKind.Custom,
			name: 'Done',
			pin: Pin.Start,
			width: { default: 28 },
			getValue: (t) => t.done,
			cell: { render: (done: boolean) => <span className="dot" data-done={done || undefined} /> },
		},
		{ key: 'name', kind: PropertyKind.Text, name: 'Task', primary: true, width: { flex: 1, min: 200 } },
		{ key: 'status', kind: PropertyKind.Select, name: 'Status', options: statusOptions },
		{ key: 'points', kind: PropertyKind.Number, name: 'Points' },
		{ key: 'due', kind: PropertyKind.Date, name: 'Due' },
		{
			key: 'menu',
			kind: PropertyKind.Custom,
			name: 'Actions',
			pin: Pin.End,
			width: { default: 40 },
			cell: {
				render: (_: unknown, task: Task) => (
					<button type="button" className="row-menu" onClick={() => console.log('menu', task.id)}>
						⋯
					</button>
				),
			},
		},
	],
	source: { kind: SourceKind.Memory, records: makeTasks(400, 11), getId: (t) => t.id },
	features: {
		rowOpen: { trigger: RowOpenTrigger.RowClick },
		filterRow: { visible: true },
		frozen: false,
	},
	lifecycle: { onRecordOpen: (task) => console.log('open', task.id) },
});

/** The page around the grid: it scrolls, and the grid scrolls with it. */
export function EmbeddedPage({ children }: { children: React.ReactNode }) {
	return (
		<div className="page">
			<article>
				<h2>Sprint backlog</h2>
				<p>
					The grid below is as tall as its rows. It has no scroller of its own: the page scrolls, the header
					sticks to the top, and only the rows in view are rendered.
				</p>
			</article>
			{children}
			<p className="page-foot">End of page.</p>
		</div>
	);
}
