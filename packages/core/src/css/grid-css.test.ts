import { describe, expect, it } from 'vitest';
import { classesIn, entrySources, gridCss, layoutOnlyClasses, selectorClasses } from './grid-css';

declare global {
	interface ImportMeta {
		glob(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, string>;
	}
}

const raw = import.meta.glob('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true });
const files = Object.fromEntries(
	Object.entries(raw).map(([path, text]) => [path.replace(/^\.\.\//, '').replace(/^\.\//, 'css/'), text])
);
const runtime = files['runtime/runtime.css']!;
const { grid, layouts } = entrySources(files);

describe('gridCss', () => {
	const out = gridCss(runtime, grid, layouts);

	it('drops the classes only the other layouts use', () => {
		const left = selectorClasses(out);
		for (const prefix of ['fg-board', 'fg-gallery', 'fg-chart', 'fg-graph', 'fg-calendar', 'fg-timeline']) {
			expect([...left].filter((c) => c.startsWith(prefix))).toEqual([]);
		}
		expect(out.length).toBeLessThan(runtime.length * 0.8);
	});

	it('keeps every class the grid entry renders that runtime.css styles', () => {
		const styled = selectorClasses(runtime);
		const left = selectorClasses(out);
		const used = new Set(grid.flatMap((s) => [...classesIn(s)]));
		const lost = [...used].filter((c) => styled.has(c) && !left.has(c));
		expect(lost).toEqual([]);
	});

	it('reads every layout file and the grid entry', () => {
		expect(layouts).toHaveLength(7);
		expect(grid.length).toBeGreaterThan(20);
	});

	it('keeps the tokens and both themes', () => {
		expect(out).toContain('--fg-row-hover-bg');
		expect(out).toContain('[data-theme="dark"]');
	});

	it('filters selector lists and at-rules one selector at a time', () => {
		const css = `/* a { brace } */
.fg-row, .fg-board-x { color: red; }
.fg-board-x .fg-card { color: blue; }
@media (max-width: 600px) {
	.fg-board-x { gap: 0; }
	.fg-cell { gap: 1px; }
}
@media print {
	.fg-board-x { display: none; }
}
@keyframes fg-spin { from { opacity: 0; } to { opacity: 1; } }`;
		const result = gridCss(css, ['fg-row fg-cell fg-card'], ['fg-board-x']);
		expect(result).toContain('.fg-row {');
		expect(result).not.toContain('fg-board-x');
		expect(result).not.toContain('color: blue');
		expect(result).toContain('.fg-cell { gap: 1px; }');
		expect(result).not.toContain('@media print');
		expect(result).toContain('@keyframes fg-spin');
	});

	it('does not read an id as a class', () => {
		expect(classesIn("const r = { id: `fg-calendar-${key}`, cls: 'fg-row' };")).toEqual(new Set(['fg-row']));
	});

	it('reads a template stem as using every class it can produce', () => {
		expect(layoutOnlyClasses(['`fg-tag-${color}`'], ['fg-tag-red fg-board'])).toEqual(new Set(['fg-board']));
	});
});
