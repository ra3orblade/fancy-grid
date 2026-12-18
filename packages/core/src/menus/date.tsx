/**
 * Date cell menu: a month calendar, an optional time field, Today and Clear.
 * The calendar holds focus, so the whole picker works from the keyboard.
 */

import type { MenuCtx } from '@react-fancy-menus/core';
import { type KeyboardEvent, useMemo, useState } from 'react';
import {
	addCalendarDays,
	addCalendarMonths,
	isSameDay,
	monthMatrix,
	startOfDay,
	startOfWeek,
	withTimeOf,
} from '../engine/calendar';
import { toTime } from '../engine/values';
import { Glyph } from '../runtime/icons';
import { GridIcon, GridMenu, PropertyKind } from '../types/enums';
import { useAutoFocus } from './controls';
import { type GridMenuData, customMenu, useMenuGrid } from './shared';

interface CellDateData extends GridMenuData {
	recordId: string;
	key: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function CellDateBody({ data, menu }: { data: CellDateData; menu: MenuCtx }) {
	useMenuGrid(data.grid);
	const grid = data.grid;
	const property = grid.getProperty(data.key);
	const record = grid.getRecord(data.recordId);
	const isDate = property?.kind === PropertyKind.Date;
	const locale = isDate ? property.locale : undefined;
	const weekStart = isDate ? (property.weekStart ?? 1) : 1;
	const withTime = isDate && !!property.includeTime;

	const time = record ? toTime(grid.getValue(record, data.key)) : null;
	const selected = time === null ? null : new Date(time);
	const today = startOfDay(new Date());
	// The day the keyboard is on; the visible month follows it.
	const [cursor, setCursor] = useState(() => startOfDay(selected ?? today));
	const calendarRef = useAutoFocus<HTMLDivElement>();

	const weeks = useMemo(
		() => monthMatrix(cursor.getFullYear(), cursor.getMonth(), weekStart),
		[cursor.getFullYear(), cursor.getMonth(), weekStart]
	);
	const title = useMemo(
		() => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(cursor),
		[locale, cursor.getFullYear(), cursor.getMonth()]
	);
	const weekdays = useMemo(() => {
		const short = new Intl.DateTimeFormat(locale, { weekday: 'short' });
		const long = new Intl.DateTimeFormat(locale, { weekday: 'long' });
		return weeks[0]!.map((day) => ({ short: short.format(day), long: long.format(day) }));
	}, [locale, weeks]);
	const dayLabel = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'full' }), [locale]);

	if (!property || !record || !isDate) return null;

	const write = (day: Date, close: boolean) => {
		// A new date keeps the time already set; without one, the day starts at midnight.
		const next = withTime && selected ? withTimeOf(day, selected) : day;
		grid.setValue(data.recordId, data.key, next.toISOString());
		setCursor(startOfDay(day));
		if (close) menu.close();
	};
	const clear = () => {
		grid.setValue(data.recordId, data.key, null);
		menu.close();
	};

	const onKeyDown = (e: KeyboardEvent) => {
		const move = (next: Date) => {
			e.preventDefault();
			e.stopPropagation();
			setCursor(next);
		};
		switch (e.key) {
			case 'ArrowLeft':
				return move(addCalendarDays(cursor, -1));
			case 'ArrowRight':
				return move(addCalendarDays(cursor, 1));
			case 'ArrowUp':
				return move(addCalendarDays(cursor, -7));
			case 'ArrowDown':
				return move(addCalendarDays(cursor, 7));
			case 'PageUp':
				return move(addCalendarMonths(cursor, e.shiftKey ? -12 : -1));
			case 'PageDown':
				return move(addCalendarMonths(cursor, e.shiftKey ? 12 : 1));
			case 'Home':
				return move(startOfWeek(cursor, weekStart));
			case 'End':
				return move(addCalendarDays(startOfWeek(cursor, weekStart), 6));
			case 'Enter':
			case ' ':
				e.preventDefault();
				e.stopPropagation();
				write(cursor, true);
				return;
			case 'Backspace':
			case 'Delete':
				e.preventDefault();
				e.stopPropagation();
				clear();
				return;
		}
	};

	return (
		<div className="fg-menu">
			<div className="fg-menu-section" data-padded="">
				<div className="fg-cal-head">
					<span className="fg-cal-title" aria-live="polite">
						{title}
					</span>
					<button
						type="button"
						className="fg-menu-remove"
						aria-label={grid.t('prevMonth')}
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => setCursor(addCalendarMonths(cursor, -1))}
					>
						<Glyph icons={grid.config.icons} name={GridIcon.Previous} size={12} weight="bold" />
					</button>
					<button
						type="button"
						className="fg-menu-remove"
						aria-label={grid.t('nextMonth')}
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => setCursor(addCalendarMonths(cursor, 1))}
					>
						<Glyph icons={grid.config.icons} name={GridIcon.Next} size={12} weight="bold" />
					</button>
				</div>
				<div
					ref={calendarRef}
					className="fg-cal"
					role="grid"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: the calendar is a composite widget; it holds focus and points at the active day
					tabIndex={0}
					aria-label={property.name}
					aria-activedescendant={`fg-cal-${cursor.getTime()}`}
					onKeyDown={onKeyDown}
				>
					<div className="fg-cal-row" role="row">
						{weekdays.map((day) => (
							<span key={day.long} className="fg-cal-weekday" role="columnheader" aria-label={day.long}>
								{day.short}
							</span>
						))}
					</div>
					{weeks.map((week) => (
						<div key={week[0]!.getTime()} className="fg-cal-row" role="row">
							{week.map((day) => (
								<button
									key={day.getTime()}
									id={`fg-cal-${day.getTime()}`}
									type="button"
									role="gridcell"
									tabIndex={-1}
									className="fg-cal-day"
									aria-label={dayLabel.format(day)}
									aria-selected={isSameDay(day, selected)}
									data-outside={day.getMonth() !== cursor.getMonth() || undefined}
									data-today={isSameDay(day, today) || undefined}
									data-cursor={isSameDay(day, cursor) || undefined}
									// Focus stays on the calendar so the arrow keys keep working.
									onMouseDown={(e) => e.preventDefault()}
									onClick={() => write(day, !withTime)}
								>
									{day.getDate()}
								</button>
							))}
						</div>
					))}
				</div>
			</div>
			{withTime ? (
				<div className="fg-menu-section">
					<label className="fg-menu-row">
						<span>{grid.t('time')}</span>
						<input
							className="fg-menu-input fg-cal-time"
							type="time"
							value={selected ? `${pad(selected.getHours())}:${pad(selected.getMinutes())}` : ''}
							onChange={(e) => {
								const [hours, minutes] = e.target.value.split(':').map(Number);
								if (hours === undefined || minutes === undefined || Number.isNaN(hours + minutes))
									return;
								const day = selected ?? cursor;
								const next = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
								grid.setValue(data.recordId, data.key, next.toISOString());
							}}
						/>
					</label>
				</div>
			) : null}
			<div className="fg-menu-section" data-footer="">
				<button type="button" className="fg-menu-action" onClick={() => write(today, !withTime)}>
					{grid.t('today')}
				</button>
				{selected ? (
					<button type="button" className="fg-menu-action" data-quiet="" onClick={clear}>
						{grid.t('clear')}
					</button>
				) : null}
			</div>
		</div>
	);
}

export const cellDateMenu = customMenu<CellDateData>(
	GridMenu.CellDate,
	(data, menu) => <CellDateBody data={data} menu={menu} />,
	{ width: 276 }
);
