import {
	ArrowUpRight,
	At,
	CalendarBlank,
	CaretCircleDown,
	CheckSquare,
	Hash,
	type Icon,
	Link,
	ListChecks,
	Paperclip,
	Phone,
	Shapes,
	TextAa,
	TextAlignLeft,
} from '@phosphor-icons/react';
import type { IconParam } from '@react-fancy-menus/core/types';
import { PropertyKind } from '../types/enums';
import type { PropertySpec } from '../types/property';

const KIND_ICONS: Record<PropertyKind, Icon> = {
	[PropertyKind.Text]: TextAa,
	[PropertyKind.LongText]: TextAlignLeft,
	[PropertyKind.Number]: Hash,
	[PropertyKind.Select]: CaretCircleDown,
	[PropertyKind.MultiSelect]: ListChecks,
	[PropertyKind.Date]: CalendarBlank,
	[PropertyKind.Checkbox]: CheckSquare,
	[PropertyKind.Url]: Link,
	[PropertyKind.Email]: At,
	[PropertyKind.Phone]: Phone,
	[PropertyKind.File]: Paperclip,
	[PropertyKind.Reference]: ArrowUpRight,
	[PropertyKind.Custom]: Shapes,
};

/** Icon spec for a property: its own, or the default for its kind. */
export function propertyIcon(property: PropertySpec, size = 14): IconParam {
	return property.icon ?? { icon: KIND_ICONS[property.kind] as IconParam['icon'], size };
}

export function PropertyIcon({ property, size = 14 }: { property: PropertySpec; size?: number }) {
	const spec = propertyIcon(property, size);
	const Component = spec.icon;
	return (
		<span className="fg-icon" aria-hidden="true">
			<Component size={spec.size ?? size} weight={spec.weight} color={spec.color} className={spec.className} />
		</span>
	);
}
