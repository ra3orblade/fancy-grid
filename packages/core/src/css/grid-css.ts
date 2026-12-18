/**
 * Build-time: the stylesheet of the grid-only entry (SW-14).
 *
 * `runtime.css` styles every layout. `@react-fancy-grid/core/grid` ships only the grid and list
 * layouts, so its stylesheet drops the rules that can only ever match inside the others. Which
 * classes those are is read from the source rather than listed by hand: a class is layout-only
 * when it appears in a layout file the grid entry does not ship and in no file it does. A selector
 * that names a layout-only class matches nothing without that layout, so it goes; a rule whose
 * selectors all go is dropped, and an at-rule left empty is dropped with it. Everything else —
 * tokens, keyframes, menus, the shared card and record rules — stays as written.
 */

/** An `fg-*` name, ending in `-` when it is the stem of a built name (`fg-tag-${color}`, `'fg-tag-' + c`). */
const NAME = /(?<![\w-])fg-[a-z0-9]+(?:-[a-z0-9]+)*(?:-(?=\$\{|['"`]))?/g;
/** A class in a selector: the same name after a dot, so `--fg-*` custom properties are not read as classes. */
const SELECTOR_CLASS = /\.(fg-[a-z0-9]+(?:-[a-z0-9]+)*)/g;

/** Every `fg-*` name a source file mentions, including the stem of a built name. */
export function classesIn(source: string): Set<string> {
	// An `id: 'fg-…'` value names a filter or rule, not a class (store.ts builds `fg-calendar-${key}` ids).
	const text = source.replace(/\bid:\s*(['"`])fg-[^'"`]*\1/g, '');
	return new Set(text.match(NAME) ?? []);
}

/** The `fg-*` classes a selector or stylesheet names. */
export function selectorClasses(css: string): Set<string> {
	return new Set([...css.matchAll(SELECTOR_CLASS)].map((m) => m[1]!));
}

/** Classes that appear in the layout files and nowhere the grid entry ships. */
export function layoutOnlyClasses(gridSources: string[], layoutSources: string[]): Set<string> {
	const used = new Set<string>();
	for (const source of gridSources) for (const c of classesIn(source)) used.add(c);
	const stems = [...used].filter((c) => c.endsWith('-'));
	const only = new Set<string>();
	for (const source of layoutSources) {
		for (const c of classesIn(source)) {
			if (used.has(c) || stems.some((stem) => c.startsWith(stem))) continue;
			only.add(c);
		}
	}
	return only;
}

interface Block {
	/** Selector list or at-rule prelude, trimmed; empty for text outside any block. */
	head: string;
	/** Declarations, or the nested blocks of an at-rule. */
	body: string | Block[];
}

/** Split a stylesheet into top-level blocks, recursing into at-rules that hold rules. */
function parse(css: string): Block[] {
	const blocks: Block[] = [];
	let i = 0;
	while (i < css.length) {
		const open = css.indexOf('{', i);
		if (open === -1) break;
		const head = css
			.slice(i, open)
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.trim();
		let depth = 1;
		let j = open + 1;
		while (j < css.length && depth > 0) {
			if (css.startsWith('/*', j)) {
				j = css.indexOf('*/', j + 2) + 2;
				continue;
			}
			if (css[j] === '{') depth += 1;
			else if (css[j] === '}') depth -= 1;
			j += 1;
		}
		const inner = css.slice(open + 1, j - 1);
		const nested = head.startsWith('@') && !head.startsWith('@keyframes') && inner.includes('{');
		blocks.push({ head, body: nested ? parse(inner) : inner });
		i = j;
	}
	return blocks;
}

function print(blocks: Block[], indent = ''): string {
	return blocks
		.map((b) =>
			typeof b.body === 'string'
				? `${indent}${b.head} {${b.body}}\n`
				: `${indent}${b.head} {\n${print(b.body, `${indent}\t`)}${indent}}\n`
		)
		.join('\n');
}

function filter(blocks: Block[], drop: Set<string>): Block[] {
	const out: Block[] = [];
	for (const block of blocks) {
		if (typeof block.body !== 'string') {
			const body = filter(block.body, drop);
			if (body.length > 0) out.push({ head: block.head, body });
			continue;
		}
		if (block.head.startsWith('@')) {
			out.push(block);
			continue;
		}
		const kept = block.head
			.split(',')
			.map((s) => s.trim())
			.filter((selector) => ![...selectorClasses(selector)].some((c) => drop.has(c)));
		if (kept.length > 0) out.push({ head: kept.join(',\n'), body: block.body });
	}
	return out;
}

/** The grid entry's stylesheet: `runtime.css` without the rules only the other layouts use. */
export function gridCss(css: string, gridSources: string[], layoutSources: string[]): string {
	const drop = layoutOnlyClasses(gridSources, layoutSources);
	const banner =
		'/* @react-fancy-grid/core/grid.css — runtime.css without the board, gallery, chart, graph,\n' +
		'   calendar and timeline rules. Generated at build time; edit runtime.css. */\n';
	return banner + print(filter(parse(css), drop));
}

/** Layout files `@react-fancy-grid/core/grid` leaves out; keep in step with src/grid.ts. */
export const LAYOUT_FILES = [
	'runtime/board-view.tsx',
	'runtime/gallery-view.tsx',
	'runtime/chart-view.tsx',
	'runtime/graph-view.tsx',
	'runtime/graph.worker.ts',
	'runtime/calendar-view.tsx',
	'runtime/timeline-view.tsx',
];

/**
 * Split source text by entry, from paths relative to `src`: the files the grid entry ships, and
 * the layout files it leaves out. Tests and the build-time helpers in `src/css` count as neither.
 */
export function entrySources(files: Record<string, string>): { grid: string[]; layouts: string[] } {
	const grid: string[] = [];
	const layouts: string[] = [];
	for (const [path, text] of Object.entries(files)) {
		if (!/\.tsx?$/.test(path) || /\.test\.tsx?$/.test(path) || /^(css|test)\//.test(path)) continue;
		(LAYOUT_FILES.includes(path) ? layouts : grid).push(text);
	}
	return { grid, layouts };
}
