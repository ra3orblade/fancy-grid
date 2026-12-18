/**
 * Every built-in glyph goes through here: the only file that imports an icon
 * set. `GridConfig.icons` replaces any glyph by its `GridIcon` role.
 */

import {
	ArrowDown,
	ArrowElbowDownLeft,
	ArrowLineLeft,
	ArrowSquareOut,
	ArrowUp,
	ArrowUpRight,
	ArrowsDownUp,
	ArrowsOut,
	At,
	Calculator,
	CalendarBlank,
	CaretCircleDown,
	CaretDown,
	CaretLeft,
	CaretRight,
	ChartBar,
	ChartBarHorizontal,
	Check,
	CheckSquare,
	Columns,
	Copy,
	DotsSixVertical,
	EyeSlash,
	Funnel,
	GearSix,
	Graph,
	Hash,
	Kanban,
	Link,
	ListBullets,
	ListChecks,
	MagnifyingGlass,
	Minus,
	Paperclip,
	PencilSimple,
	Phone,
	Placeholder,
	Plus,
	Rows,
	Shapes,
	SquaresFour,
	Table,
	TextAa,
	TextAlignCenter,
	TextAlignLeft,
	TextAlignRight,
	Trash,
	X,
} from '@phosphor-icons/react';
import type { IconParam } from '@react-fancy-menus/core/types';
import type { SVGAttributes } from 'react';
import { GridIcon, PropertyKind, ViewKind } from '../types/enums';
import type { GridConfig } from '../types/grid-config';
import type { PropertySpec } from '../types/property';

type IconComponent = IconParam['icon'];
export type IconSet = GridConfig['icons'];
type Weight = IconParam['weight'];

const icon = (component: unknown) => component as IconComponent;

export const DEFAULT_ICONS: Record<GridIcon, IconComponent> = {
	[GridIcon.KindText]: icon(TextAa),
	[GridIcon.KindLongText]: icon(TextAlignLeft),
	[GridIcon.KindNumber]: icon(Hash),
	[GridIcon.KindSelect]: icon(CaretCircleDown),
	[GridIcon.KindMultiSelect]: icon(ListChecks),
	[GridIcon.KindDate]: icon(CalendarBlank),
	[GridIcon.KindCheckbox]: icon(CheckSquare),
	[GridIcon.KindUrl]: icon(Link),
	[GridIcon.KindEmail]: icon(At),
	[GridIcon.KindPhone]: icon(Phone),
	[GridIcon.KindFile]: icon(Paperclip),
	[GridIcon.KindReference]: icon(ArrowUpRight),
	[GridIcon.KindCustom]: icon(Shapes),
	[GridIcon.ViewGrid]: icon(Table),
	[GridIcon.ViewList]: icon(ListBullets),
	[GridIcon.ViewBoard]: icon(Kanban),
	[GridIcon.ViewGallery]: icon(SquaresFour),
	[GridIcon.ViewChart]: icon(ChartBar),
	[GridIcon.ViewGraph]: icon(Graph),
	[GridIcon.ViewCalendar]: icon(CalendarBlank),
	[GridIcon.ViewTimeline]: icon(ChartBarHorizontal),
	[GridIcon.ViewCustom]: icon(Table),
	[GridIcon.Search]: icon(MagnifyingGlass),
	[GridIcon.Filter]: icon(Funnel),
	[GridIcon.Sort]: icon(ArrowsDownUp),
	[GridIcon.Group]: icon(Rows),
	[GridIcon.Properties]: icon(Columns),
	[GridIcon.Settings]: icon(GearSix),
	[GridIcon.Add]: icon(Plus),
	[GridIcon.Remove]: icon(X),
	[GridIcon.Delete]: icon(Trash),
	[GridIcon.Duplicate]: icon(Copy),
	[GridIcon.Open]: icon(ArrowSquareOut),
	[GridIcon.Hide]: icon(EyeSlash),
	[GridIcon.Freeze]: icon(ArrowLineLeft),
	[GridIcon.Calculate]: icon(Calculator),
	[GridIcon.AlignLeft]: icon(TextAlignLeft),
	[GridIcon.AlignCenter]: icon(TextAlignCenter),
	[GridIcon.AlignRight]: icon(TextAlignRight),
	[GridIcon.SortAsc]: icon(ArrowUp),
	[GridIcon.SortDesc]: icon(ArrowDown),
	[GridIcon.HeaderTail]: icon(Plus),
	[GridIcon.HeaderMenu]: icon(CaretDown),
	[GridIcon.DragHandle]: icon(DotsSixVertical),
	[GridIcon.Check]: icon(Check),
	[GridIcon.Indeterminate]: icon(Minus),
	[GridIcon.GroupExpanded]: icon(CaretDown),
	[GridIcon.GroupCollapsed]: icon(CaretRight),
	[GridIcon.Dropdown]: icon(CaretDown),
	[GridIcon.Previous]: icon(CaretLeft),
	[GridIcon.Next]: icon(CaretRight),
	[GridIcon.File]: icon(Paperclip),
	[GridIcon.ExternalLink]: icon(ArrowSquareOut),
	[GridIcon.ZoomIn]: icon(Plus),
	[GridIcon.ZoomOut]: icon(Minus),
	[GridIcon.ZoomFit]: icon(ArrowsOut),
	[GridIcon.Rename]: icon(PencilSimple),
	[GridIcon.Wrap]: icon(ArrowElbowDownLeft),
	[GridIcon.IconOnly]: icon(Placeholder),
};

export const KIND_ICONS: Record<PropertyKind, GridIcon> = {
	[PropertyKind.Text]: GridIcon.KindText,
	[PropertyKind.LongText]: GridIcon.KindLongText,
	[PropertyKind.Number]: GridIcon.KindNumber,
	[PropertyKind.Select]: GridIcon.KindSelect,
	[PropertyKind.MultiSelect]: GridIcon.KindMultiSelect,
	[PropertyKind.Date]: GridIcon.KindDate,
	[PropertyKind.Checkbox]: GridIcon.KindCheckbox,
	[PropertyKind.Url]: GridIcon.KindUrl,
	[PropertyKind.Email]: GridIcon.KindEmail,
	[PropertyKind.Phone]: GridIcon.KindPhone,
	[PropertyKind.File]: GridIcon.KindFile,
	[PropertyKind.Reference]: GridIcon.KindReference,
	[PropertyKind.Custom]: GridIcon.KindCustom,
};

export const VIEW_ICONS: Record<ViewKind, GridIcon> = {
	[ViewKind.Grid]: GridIcon.ViewGrid,
	[ViewKind.List]: GridIcon.ViewList,
	[ViewKind.Board]: GridIcon.ViewBoard,
	[ViewKind.Gallery]: GridIcon.ViewGallery,
	[ViewKind.Chart]: GridIcon.ViewChart,
	[ViewKind.Graph]: GridIcon.ViewGraph,
	[ViewKind.Calendar]: GridIcon.ViewCalendar,
	[ViewKind.Timeline]: GridIcon.ViewTimeline,
	[ViewKind.Custom]: GridIcon.ViewCustom,
};

/**
 * The spec for a glyph: the host's override, filled in with the default
 * glyph and the size and weight the call site asks for.
 */
export function iconParam(icons: IconSet, name: GridIcon, size = 14, weight?: Weight): IconParam {
	return { icon: DEFAULT_ICONS[name], size, weight, ...icons?.[name] };
}

/** Icon spec for a property: its own, or its kind's. */
export function propertyIcon(property: PropertySpec, size = 14, icons?: IconSet): IconParam {
	return property.icon ?? iconParam(icons, KIND_ICONS[property.kind], size);
}

/** Draw an icon spec. */
export function IconView({ spec, ...rest }: { spec: IconParam } & SVGAttributes<SVGElement>) {
	const Component = spec.icon as (props: Record<string, unknown>) => JSX.Element;
	return (
		<Component
			{...rest}
			size={spec.size}
			weight={spec.weight}
			color={spec.color}
			className={spec.className}
			aria-label={spec['aria-label']}
		/>
	);
}

/** A built-in glyph by role. */
export function Glyph({
	icons,
	name,
	size = 14,
	weight,
	...rest
}: { icons: IconSet; name: GridIcon; size?: number; weight?: Weight } & SVGAttributes<SVGElement>) {
	return <IconView spec={iconParam(icons, name, size, weight)} {...rest} />;
}

export function PropertyIcon({
	property,
	size = 14,
	icons,
}: { property: PropertySpec; size?: number; icons?: IconSet }) {
	return (
		<span className="fg-icon" aria-hidden="true">
			<IconView spec={propertyIcon(property, size, icons)} />
		</span>
	);
}
