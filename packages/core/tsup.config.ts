import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'tsup';
import { entrySources, gridCss } from './src/css/grid-css';

/** Every file under `src`, by path relative to it. */
function sourceFiles(dir = 'src', base = ''): Record<string, string> {
	const files: Record<string, string> = {};
	for (const entry of readdirSync(join(dir, base), { withFileTypes: true })) {
		const path = base ? `${base}/${entry.name}` : entry.name;
		if (entry.isDirectory()) Object.assign(files, sourceFiles(dir, path));
		else files[path] = readFileSync(join(dir, path), 'utf8');
	}
	return files;
}

// Entry points mirror the package "exports" map. Runtime deps + peerDeps are
// externalized by tsup automatically (read from package.json).
export default defineConfig({
	entry: {
		index: 'src/index.ts',
		// Lighter entries: the grid and list layouts without a drag layer, the drag layer, each layout.
		grid: 'src/grid.ts',
		drag: 'src/drag.ts',
		layouts: 'src/layouts.ts',
		'types/index': 'src/types/index.ts',
		'engine/index': 'src/engine/index.ts',
		'runtime/index': 'src/runtime/index.ts',
		'menus/index': 'src/menus/index.ts',
		// The graph view's worker. It sits at the root of dist, next to the chunk that starts it.
		'graph.worker': 'src/runtime/graph.worker.ts',
	},
	format: ['esm'],
	dts: true,
	sourcemap: false,
	clean: true,
	treeshake: true,
	// runtime.css is shipped verbatim so `@react-fancy-grid/core/runtime.css` resolves.
	onSuccess: async () => {
		copyFileSync('src/runtime/runtime.css', 'dist/runtime/runtime.css');
		// The grid-only entry's stylesheet: runtime.css without the other layouts' rules (SW-14).
		const { grid, layouts } = entrySources(sourceFiles());
		writeFileSync('dist/grid.css', gridCss(readFileSync('src/runtime/runtime.css', 'utf8'), grid, layouts));
		// The source names the worker by its .ts file (so dev servers resolve it); the build ships .js.
		let rewritten = 0;
		for (const name of readdirSync('dist')) {
			if (!name.endsWith('.js')) continue;
			const code = readFileSync(`dist/${name}`, 'utf8');
			if (!code.includes('./graph.worker.ts')) continue;
			writeFileSync(`dist/${name}`, code.replaceAll('./graph.worker.ts', './graph.worker.js'));
			rewritten += 1;
		}
		if (rewritten !== 1) throw new Error(`expected the graph worker URL in one root chunk, found ${rewritten}`);
	},
});
