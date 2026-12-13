import { EditorKind, GridMenu, PropertyKind } from '../../types/enums';
import type { PropertySpec } from '../../types/property';

/** How a property's cell is edited, honouring `cell.editor`. */
export function editorKindOf(property: PropertySpec, menus?: Partial<Record<GridMenu, unknown>>): EditorKind {
	if (property.cell?.editor) return property.cell.editor;
	switch (property.kind) {
		case PropertyKind.Date:
			// With the date picker disabled, dates fall back to the browser's own date input.
			return menus?.[GridMenu.CellDate] === false ? EditorKind.Inline : EditorKind.Menu;
		case PropertyKind.Checkbox:
			return EditorKind.Toggle;
		case PropertyKind.Select:
		case PropertyKind.MultiSelect:
		case PropertyKind.Reference:
		case PropertyKind.File:
			return EditorKind.Menu;
		case PropertyKind.Custom:
			return property.cell.renderEditor
				? EditorKind.Custom
				: property.cell.parse
					? EditorKind.Inline
					: EditorKind.None;
		default:
			return EditorKind.Inline;
	}
}

/** Menu a property's cell opens when its editor is `EditorKind.Menu`. */
export function cellMenuOf(property: PropertySpec): GridMenu | null {
	switch (property.kind) {
		case PropertyKind.Select:
		case PropertyKind.MultiSelect:
			return GridMenu.CellSelect;
		case PropertyKind.Reference:
			return GridMenu.CellReference;
		case PropertyKind.File:
			return GridMenu.CellFile;
		case PropertyKind.Date:
			return GridMenu.CellDate;
		default:
			return null;
	}
}

/** Resolve a tag colour: a token name becomes `var(--fg-tag-<name>)`, anything else is used as CSS. */
export function tagColor(color: string | undefined): string | undefined {
	if (!color) return undefined;
	return /^[a-z]+$/i.test(color) ? `var(--fg-tag-${color}, ${color})` : color;
}

export function hrefOf(kind: PropertyKind, value: string): string | null {
	const v = value.trim();
	if (!v) return null;
	if (kind === PropertyKind.Email) return `mailto:${v}`;
	if (kind === PropertyKind.Phone) return `tel:${v.replace(/[^\d+]/g, '')}`;
	if (kind === PropertyKind.Url) {
		const url = /^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v}`;
		// Only web links are opened from a cell.
		return /^https?:/i.test(url) ? url : null;
	}
	return null;
}

/** DOM id of a body cell, built from positions so it never needs escaping. */
export function cellDomId(prefix: string, recordIndex: number, columnIndex: number): string {
	return `${prefix}-r${recordIndex}-c${columnIndex}`;
}

const INTERACTIVE = 'button, a, input, textarea, select, [role="checkbox"]';

/** True when an event landed on a control or editor, which keeps its own pointer behaviour. */
export function isInteractive(target: EventTarget | null): boolean {
	return !!(target as HTMLElement | null)?.closest?.(INTERACTIVE);
}
