import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'happy-dom',
		include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
		globals: false,
		// Let runtime.css through as text, for the test that derives grid.css from it.
		css: { include: [/runtime\.css/] },
	},
});
