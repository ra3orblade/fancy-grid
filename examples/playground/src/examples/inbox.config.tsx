/**
 * Example 8 — a master/detail inbox. `views.list.render` draws three-line
 * rows and `views.cards.render` gallery cards; selection, focus, drag and
 * keys stay with the grid, and rows are measured after paint. A click or
 * the arrow keys make a message current (`RowOpenTrigger.RowClick`), and
 * `onCurrentRecordChange` shows it in the pane beside the list.
 * Messages drag out as text (`onRecordDragStart`); anything dropped on a
 * message flags it (`onRecordDrop`), and files dropped on the list become
 * messages (`onExternalDrop`).
 */

import { PropertyKind, RowOpenTrigger, SourceKind, ViewKind, defineGrid } from '@react-fancy-grid/core';
import { type ReactNode, useSyncExternalStore } from 'react';
import { people } from './data';

interface Message {
	id: string;
	from: string;
	subject: string;
	snippet: string;
	date: string;
	flagged: boolean;
}

const SUBJECTS = ['Weekly sync notes', 'Invoice #4821', 'Design review', 'Your build failed', 'Lunch?', 'Release plan'];
const SNIPPETS = [
	'Here is what we agreed on: the header sorts on click, the filter row ships next.',
	'Please find the invoice attached. Payment is due in 30 days.',
	'Two small notes on spacing, otherwise this looks ready to go.',
	'The size check failed: the grid entry grew past its limit.',
];

const messages: Message[] = Array.from({ length: 120 }, (_, i) => ({
	id: `m${i}`,
	from: people[i % people.length]!.name,
	subject: SUBJECTS[i % SUBJECTS.length]!,
	// Some snippets are long: those rows grow, and the list measures them.
	snippet: SNIPPETS[i % SNIPPETS.length]!.repeat(1 + (i % 3) * 3),
	date: new Date(Date.UTC(2026, 11, 18) - i * 3_600_000 * 7).toISOString().slice(0, 10),
	flagged: i % 5 === 0,
}));

const replies = new Map(
	messages
		.filter((_, i) => i % 4 === 0)
		.map((m) => [
			m.id,
			[1, 2].map((n) => ({
				...m,
				id: `${m.id}-re${n}`,
				subject: `Re: ${m.subject}`,
				from: people[(n + 1) % people.length]!.name,
				flagged: false,
			})),
		])
);

export const inboxGrid = defineGrid<Message>({
	id: 'inbox',
	description: 'views.list.render and views.cards.render: rows and cards drawn by the host.',
	properties: [
		{ key: 'subject', kind: PropertyKind.Text, name: 'Subject', primary: true },
		{ key: 'from', kind: PropertyKind.Text, name: 'From' },
		{ key: 'date', kind: PropertyKind.Date, name: 'Date' },
		{ key: 'flagged', kind: PropertyKind.Checkbox, name: 'Flagged' },
		{ key: 'snippet', kind: PropertyKind.LongText, name: 'Snippet' },
	],
	source: { kind: SourceKind.Memory, records: messages, getId: (m) => m.id },
	views: {
		// Every fourth message is a thread: its replies open under it, drawn by views.list.render too.
		expansion: { getChildren: (m) => replies.get(m.id) ?? [] },
		list: {
			estimateHeight: () => 76,
			render: (m, _ctx, { active }) => (
				<div className="message" data-active={active || undefined}>
					<div className="message-head">
						<b>{m.from}</b>
						<time>{m.date}</time>
					</div>
					<div className="message-subject">
						{m.subject}
						{m.flagged ? <span className="message-flag">●</span> : null}
					</div>
					<p className="message-snippet">{m.snippet}</p>
				</div>
			),
		},
		cards: {
			render: (m) => (
				<div className="message-card">
					<b>{m.subject}</b>
					<span>{m.from}</span>
				</div>
			),
		},
		initial: [
			{ id: 'inbox', name: 'Inbox', kind: ViewKind.List },
			{ id: 'cards', name: 'Cards', kind: ViewKind.Gallery },
		],
	},
	features: { rowReorder: false, rowOpen: { trigger: RowOpenTrigger.RowClick } },
	lifecycle: {
		onCurrentRecordChange: (id) => current.set(id),
		// A host menu would open here and return true; returning nothing keeps the built-in one.
		onRecordContextMenu: (records) =>
			console.log(
				'[inbox] context menu',
				records.map((m) => m.id)
			),
		onRecordDragStart: (records, dt) => {
			dt.setData('text/plain', records.map((m) => `${m.from}: ${m.subject}`).join('\n'));
			dt.effectAllowed = 'copy';
		},
		onRecordDrop: (target, _dt, ctx) => {
			if (target.recordId) ctx.setValue(target.recordId, 'flagged', true);
		},
		onExternalDrop: (dt, _target, ctx) => {
			for (const file of dt.files)
				void ctx.createRecord({ subject: file.name, from: 'You', snippet: `${file.size} bytes` });
		},
	},
});

/** The open message, outside React so the grid's config stays one object. */
const current = (() => {
	let id: string | null = null;
	const listeners = new Set<() => void>();
	return {
		get: () => id,
		set: (next: string | null) => {
			id = next;
			for (const listener of listeners) listener();
		},
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
})();

export function InboxPage({ children }: { children: ReactNode }) {
	const id = useSyncExternalStore(current.subscribe, current.get);
	const message = messages.find((m) => m.id === id);
	return (
		<div className="inbox-page">
			{children}
			<aside className="inbox-detail" aria-label="Message">
				{message ? (
					<>
						<h2>{message.subject}</h2>
						<p className="message-head">
							<b>{message.from}</b>
							<time>{message.date}</time>
						</p>
						<p>{message.snippet}</p>
					</>
				) : (
					<p className="inbox-empty">Select a message</p>
				)}
			</aside>
		</div>
	);
}
