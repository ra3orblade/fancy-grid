/**
 * Rows that open in place (`views.expansion`): the disclosure and indent at
 * the start of a primary cell or list row, and the detail panel line.
 */

import type { CSSProperties } from 'react';
import type { DetailLine, RecordLine } from '../engine/lines';
import { GridIcon } from '../types/enums';
import { Glyph } from './icons';
import type { GridStore } from './store';

/**
 * The start of a primary cell or list row when rows open in place: one
 * indent per level, the last holding the disclosure of an expandable row.
 */
export function RowTree<TRecord>({ store, line }: { store: GridStore<TRecord>; line: RecordLine<TRecord> }) {
	if (!store.canExpandRows) return null;
	const open = line.expanded;
	return (
		<span className="fg-tree" style={{ '--fg-depth': line.depth ?? 0 } as CSSProperties}>
			{open === undefined ? null : (
				<button
					type="button"
					className="fg-disclosure"
					tabIndex={-1}
					aria-expanded={open}
					aria-label={store.t(open ? 'collapseRow' : 'expandRow')}
					onMouseDown={(e) => e.stopPropagation()}
					onClick={(e) => {
						e.stopPropagation();
						store.toggleExpanded(line.recordId);
					}}
				>
					<Glyph
						icons={store.config.icons}
						name={open ? GridIcon.GroupExpanded : GridIcon.GroupCollapsed}
						size={12}
						weight="bold"
					/>
				</button>
			)}
		</span>
	);
}

/** The panel under an expanded record, measured by the virtualiser. */
export function DetailRow<TRecord>({
	store,
	line,
	index,
	measure,
	style,
	width,
}: {
	store: GridStore<TRecord>;
	line: DetailLine<TRecord>;
	index: number;
	measure: (el: HTMLElement | null) => void;
	style: CSSProperties;
	/** Width of the visible area: the panel stays in view when the columns scroll. */
	width?: number;
}) {
	return (
		<div
			ref={measure}
			data-index={index}
			role="row"
			className="fg-row fg-detail"
			style={style}
			data-line-detail={line.recordId}
		>
			<div role="gridcell" className="fg-detail-body" style={{ width }}>
				{store.config.views?.expansion?.render?.(line.record, store.ctx)}
			</div>
		</div>
	);
}
