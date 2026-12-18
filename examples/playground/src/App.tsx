import { FancyGrid, type GridConfig } from '@react-fancy-grid/core';
import { type ReactNode, useEffect, useState } from 'react';
import { customGrid } from './examples/custom.config';
import customSource from './examples/custom.config.tsx?raw';
import { EmbeddedPage, embeddedGrid } from './examples/embedded.config';
import embeddedSource from './examples/embedded.config.tsx?raw';
import { InboxPage, inboxGrid } from './examples/inbox.config';
import inboxSource from './examples/inbox.config.tsx?raw';
import { mobxGrid } from './examples/mobx.config';
import mobxSource from './examples/mobx.config.tsx?raw';
import { queryGrid } from './examples/query.config';
import querySource from './examples/query.config.tsx?raw';
import { remoteGrid } from './examples/remote.config';
import remoteSource from './examples/remote.config.tsx?raw';
import { StaticPage, staticGrid } from './examples/static.config';
import staticSource from './examples/static.config.tsx?raw';
import { TasksGrid, tasksGrid } from './examples/tasks.config';
import tasksSource from './examples/tasks.config.tsx?raw';

const examples: Array<{
	id: string;
	label: string;
	file: string;
	source: string;
	config: GridConfig<any>;
	/** Page around the grid, for examples that show it embedded. */
	Page?: (props: { children: ReactNode }) => ReactNode;
	/** Renders the grid itself, for examples whose config changes at runtime. */
	Grid?: () => ReactNode;
}> = [
	{
		id: 'tasks',
		label: 'Tasks (in memory)',
		file: 'tasks.config.tsx',
		source: tasksSource,
		config: tasksGrid,
		Grid: TasksGrid,
	},
	{ id: 'remote', label: '100k rows (remote)', file: 'remote.config.tsx', source: remoteSource, config: remoteGrid },
	{ id: 'mobx', label: 'MobX store', file: 'mobx.config.tsx', source: mobxSource, config: mobxGrid },
	{ id: 'query', label: 'TanStack Query', file: 'query.config.tsx', source: querySource, config: queryGrid },
	{ id: 'custom', label: 'Customised', file: 'custom.config.tsx', source: customSource, config: customGrid },
	{
		id: 'embedded',
		label: 'In a page',
		file: 'embedded.config.tsx',
		source: embeddedSource,
		config: embeddedGrid,
		Page: EmbeddedPage,
	},
	{ id: 'inbox', label: 'Inbox', file: 'inbox.config.tsx', source: inboxSource, config: inboxGrid, Page: InboxPage },
	{
		id: 'static',
		label: 'Static tables',
		file: 'static.config.tsx',
		source: staticSource,
		config: staticGrid,
		Page: StaticPage,
	},
];

const REPO = 'https://github.com/ra3orblade/fancy-grid';

export default function App() {
	const [id, setId] = useState(() => new URLSearchParams(location.search).get('example') ?? 'tasks');
	const [dark, setDark] = useState(false);
	const [code, setCode] = useState(false);
	const [copied, setCopied] = useState(false);
	const example = examples.find((e) => e.id === id) ?? examples[0]!;
	const grid = example.Grid ? (
		<example.Grid key={example.id} />
	) : (
		<FancyGrid key={example.id} config={example.config} />
	);

	useEffect(() => {
		document.documentElement.classList.toggle('dark', dark);
	}, [dark]);

	useEffect(() => {
		const url = new URL(location.href);
		url.searchParams.set('example', example.id);
		history.replaceState(null, '', url);
	}, [example.id]);

	return (
		<div className="app">
			<header className="app-bar">
				<h1>fancy-grid</h1>
				{examples.map((e) => (
					<button
						key={e.id}
						type="button"
						aria-pressed={e.id === example.id}
						data-example={e.id}
						onClick={() => setId(e.id)}
					>
						{e.label}
					</button>
				))}
				<span className="app-note">{example.config.description}</span>
				<a className="app-link" href={REPO}>
					GitHub
				</a>
				<button type="button" aria-pressed={code} data-action="source" onClick={() => setCode((c) => !c)}>
					Source
				</button>
				<button type="button" aria-pressed={dark} onClick={() => setDark((d) => !d)}>
					Dark
				</button>
			</header>
			<main className="app-main">
				{example.Page ? <example.Page>{grid}</example.Page> : grid}
				{code ? (
					<aside className="app-code" aria-label={`Source of ${example.label}`}>
						<header>
							<a href={`${REPO}/blob/main/examples/playground/src/examples/${example.file}`}>
								{example.file}
							</a>
							<button
								type="button"
								onClick={() => {
									void navigator.clipboard?.writeText(example.source);
									setCopied(true);
									setTimeout(() => setCopied(false), 1200);
								}}
							>
								{copied ? 'Copied' : 'Copy'}
							</button>
							<button type="button" aria-label="Close source" onClick={() => setCode(false)}>
								✕
							</button>
						</header>
						<pre>
							<code>{example.source}</code>
						</pre>
					</aside>
				) : null}
			</main>
		</div>
	);
}
