/**
 * Read-only cell content. One `switch` on `PropertyKind` (hard rule 3).
 */

import type { ReactNode } from 'react';
import { formatValue, resolveOptions, toIdList } from '../../engine/values';
import type { GridCtx } from '../../types/context';
import { GridIcon, PropertyKind } from '../../types/enums';
import type { FileItem, PropertySpec } from '../../types/property';
import { Glyph } from '../icons';
import { hrefOf, tagColor } from './util';

export function Tag({ name, color }: { name: string; color?: string }) {
	return (
		<span className="fg-tag" style={color ? { background: tagColor(color) } : undefined}>
			{name}
		</span>
	);
}

export function renderCellDisplay<TRecord>(
	value: any,
	record: TRecord,
	property: PropertySpec<TRecord>,
	ctx: GridCtx<TRecord>
): ReactNode {
	if (property.cell?.render)
		return (property.cell.render as (v: any, r: TRecord, c: GridCtx<TRecord>) => ReactNode)(value, record, ctx);

	switch (property.kind) {
		case PropertyKind.Checkbox:
			return (
				<span className="fg-check" data-checked={value === true || undefined} aria-hidden="true">
					{value === true ? (
						<Glyph icons={ctx.config.icons} name={GridIcon.Check} size={12} weight="bold" />
					) : null}
				</span>
			);

		case PropertyKind.Select:
		case PropertyKind.MultiSelect: {
			const options = resolveOptions(property, ctx);
			const ids = toIdList(value);
			if (!ids.length) return null;
			return (
				<span className="fg-tags">
					{ids.map((id) => {
						const option = options.find((o) => o.id === id);
						return <Tag key={id} name={option?.name ?? id} color={option?.color} />;
					})}
				</span>
			);
		}

		case PropertyKind.Reference: {
			const ids = toIdList(value);
			if (!ids.length) return null;
			const items = property.resolve(ids, ctx);
			return (
				<span className="fg-tags">
					{ids.map((id) => (
						<span key={id} className="fg-ref">
							{items.find((i) => i.id === id)?.name ?? id}
						</span>
					))}
				</span>
			);
		}

		case PropertyKind.File: {
			const files: FileItem[] = Array.isArray(value) ? value : [];
			if (!files.length) return null;
			return (
				<span className="fg-tags">
					{files.map((file) => (
						<span key={file.id} className="fg-file">
							<Glyph icons={ctx.config.icons} name={GridIcon.File} size={12} />
							{file.name}
						</span>
					))}
				</span>
			);
		}

		case PropertyKind.Url:
		case PropertyKind.Email:
		case PropertyKind.Phone: {
			const text = typeof value === 'string' ? value : '';
			if (!text) return null;
			const href = hrefOf(property.kind, text);
			return (
				<>
					<span className="fg-text fg-link">{text}</span>
					{href ? (
						<a
							className="fg-cell-action"
							href={href}
							target="_blank"
							rel="noopener noreferrer"
							tabIndex={-1}
							aria-label={ctx.t('openLink')}
							onMouseDown={(e) => e.stopPropagation()}
							onClick={(e) => e.stopPropagation()}
						>
							<Glyph icons={ctx.config.icons} name={GridIcon.ExternalLink} size={14} />
						</a>
					) : null}
				</>
			);
		}

		default: {
			const text = formatValue(value, property, record, ctx);
			return text ? <span className="fg-text">{text}</span> : null;
		}
	}
}
