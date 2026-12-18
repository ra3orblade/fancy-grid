/**
 * Form controls shared by the custom menu bodies. They are styled entirely
 * through `.fg-*` classes so that menus match the grid's theme tokens.
 */

import { type ReactNode, type Ref, type SelectHTMLAttributes, useEffect, useRef } from 'react';
import { Glyph, type IconSet } from '../runtime/icons';
import { GridIcon } from '../types/enums';

/** Native `<select>` with the platform arrow replaced by our own caret. */
export function Select({
	className,
	children,
	icons,
	...props
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode; icons: IconSet }) {
	return (
		<span className={className ? `fg-select ${className}` : 'fg-select'}>
			<select {...props}>{children}</select>
			<Glyph icons={icons} name={GridIcon.Dropdown} size={10} weight="bold" aria-hidden="true" />
		</span>
	);
}

export function Switch({
	checked,
	label,
	onChange,
}: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
	return (
		<button
			type="button"
			role="switch"
			className="fg-switch"
			aria-checked={checked}
			aria-label={label}
			onClick={() => onChange(!checked)}
		/>
	);
}

export interface SegmentedOption<T extends string> {
	value: T;
	label: string;
}

/** A short list of exclusive choices shown side by side. */
export function Segmented<T extends string>({
	value,
	options,
	label,
	fill,
	onChange,
}: {
	value: T;
	options: SegmentedOption<T>[];
	label: string;
	/** Stretch across the available width, options sharing it equally. */
	fill?: boolean;
	onChange: (value: T) => void;
}) {
	return (
		<div className="fg-segmented" role="radiogroup" aria-label={label} data-fill={fill || undefined}>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="radio"
					aria-checked={option.value === value}
					onClick={() => onChange(option.value)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

/** Borderless search field that forms the header of a picker menu. */
export function MenuSearch({
	inputRef,
	value,
	placeholder,
	label,
	onChange,
	icons,
}: {
	icons: IconSet;
	inputRef?: Ref<HTMLInputElement>;
	value: string;
	placeholder: string;
	label: string;
	onChange: (value: string) => void;
}) {
	return (
		<div className="fg-menu-search">
			<Glyph icons={icons} name={GridIcon.Search} size={14} aria-hidden="true" />
			<input
				ref={inputRef}
				value={value}
				placeholder={placeholder}
				aria-label={label}
				onChange={(e) => onChange(e.target.value)}
			/>
		</div>
	);
}

/** Focus an element once the menu has been positioned. */
export function useAutoFocus<T extends HTMLElement>() {
	const ref = useRef<T>(null);
	useEffect(() => {
		// The menu positions itself after mount; focusing a frame later avoids a scroll jump.
		const frame = requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
		return () => cancelAnimationFrame(frame);
	}, []);
	return ref;
}
