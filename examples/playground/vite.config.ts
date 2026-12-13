import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const core = path.resolve(__dirname, '../../packages/core/src');

export default defineConfig({
	base: process.env.BASE_PATH ?? '/',
	plugins: [react()],
	resolve: {
		// Run against core's source so there is no build step during dev.
		alias: [
			{ find: /^@react-fancy-grid\/core\/runtime\.css$/, replacement: path.join(core, 'runtime/runtime.css') },
			{ find: /^@react-fancy-grid\/core\/engine$/, replacement: path.join(core, 'engine/index.ts') },
			{ find: /^@react-fancy-grid\/core$/, replacement: path.join(core, 'index.ts') },
		],
		// One copy of React and of fancy-menus: the grid and the app must share the MenuProvider context.
		dedupe: ['react', 'react-dom', '@react-fancy-menus/core'],
	},
	// The graph view loads on demand. Naming its dependencies up front keeps the dev server from
	// discovering them on first use and reloading the page in the middle of a session.
	optimizeDeps: {
		include: ['d3-drag', 'd3-selection', 'd3-zoom', 'd3-force', 'pixi.js'].map(
			(name) => `@react-fancy-grid/core > ${name}`
		),
	},
	// The graph view's worker imports pixi, which splits into chunks: that needs a module worker.
	worker: { format: 'es' },
	server: {
		// Fixed port so dev URLs and the smoke scripts stay stable. 5180 is fancy-menus.
		port: 5181,
		strictPort: true,
	},
});
