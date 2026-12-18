/**
 * Example 8 — host-drawn records: `views.list.render` draws three-line
 * inbox rows and `views.cards.render` draws gallery cards. Selection,
 * focus, drag and keys stay with the grid; rows are measured after paint.
 */

import { PropertyKind, SourceKind, ViewKind, defineGrid } from '@react-fancy-grid/core';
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
	features: { rowReorder: false },
});
