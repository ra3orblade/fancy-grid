/**
 * Bundle size check for the built entries (run `bun run build` first).
 * Bundles each entry the way a host that ships one file would (IIFE,
 * minified, React and fancy-menus external) and fails when one grows past
 * its limit in size-limits.json. `--update` rewrites the limits to the
 * current sizes plus the headroom.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

interface Limit {
	/** Module the host imports, relative to the package. */
	entry: string;
	/** What it exports to bundle. */
	export: string;
	/** Largest allowed minified size, in KB. */
	maxKB: number;
}

const root = join(import.meta.dir, '..');
const limitsFile = join(root, 'size-limits.json');
interface StyleLimit {
	/** Stylesheet the host imports, relative to the package. */
	file: string;
	/** Largest allowed minified size, in KB. */
	maxKB: number;
}

const {
	headroom,
	entries,
	styles = [],
} = JSON.parse(readFileSync(limitsFile, 'utf8')) as {
	headroom: number;
	entries: Limit[];
	styles?: StyleLimit[];
};
const update = process.argv.includes('--update');
const tmp = join(root, 'node_modules', '.size');

mkdirSync(tmp, { recursive: true });
let failed = false;
const measured: Limit[] = [];
for (const limit of entries) {
	const stub = join(tmp, `${limit.entry.replace(/\W+/g, '_')}.ts`);
	writeFileSync(
		stub,
		`import { ${limit.export} } from '${join(root, limit.entry)}';\n(globalThis as any).__fg = ${limit.export};\n`,
		{ flag: 'w' }
	);
	const result = await Bun.build({
		entrypoints: [stub],
		format: 'iife',
		minify: true,
		target: 'browser',
		external: [
			'react',
			'react-dom',
			'react/*',
			'react-dom/*',
			'@react-fancy-menus/core',
			'@react-fancy-menus/core/*',
		],
	});
	if (!result.success) {
		console.error(result.logs);
		process.exit(1);
	}
	const code = Buffer.from(await result.outputs[0]!.arrayBuffer());
	const kb = code.length / 1024;
	const gz = gzipSync(code).length / 1024;
	const over = kb > limit.maxKB;
	if (over) failed = true;
	console.log(
		`${over ? '✗' : '✓'} ${limit.entry} (${limit.export}): ${kb.toFixed(1)} KB min, ${gz.toFixed(1)} KB gzip; limit ${limit.maxKB} KB`
	);
	measured.push({ ...limit, maxKB: Math.ceil(kb * (1 + headroom)) });
}
const measuredStyles: StyleLimit[] = [];
for (const limit of styles) {
	const result = await Bun.build({ entrypoints: [join(root, limit.file)], minify: true });
	if (!result.success) {
		console.error(result.logs);
		process.exit(1);
	}
	const css = Buffer.from(await result.outputs[0]!.arrayBuffer());
	const kb = css.length / 1024;
	const gz = gzipSync(css).length / 1024;
	const over = kb > limit.maxKB;
	if (over) failed = true;
	console.log(
		`${over ? '✗' : '✓'} ${limit.file}: ${kb.toFixed(1)} KB min, ${gz.toFixed(1)} KB gzip; limit ${limit.maxKB} KB`
	);
	measuredStyles.push({ ...limit, maxKB: Math.ceil(kb * (1 + headroom)) });
}
rmSync(tmp, { recursive: true, force: true });

if (update) {
	writeFileSync(
		limitsFile,
		`${JSON.stringify({ headroom, entries: measured, styles: measuredStyles }, null, '\t')}\n`
	);
	console.log('size-limits.json updated');
} else if (failed) {
	console.error('An entry grew past its limit. If that is intended, run `bun run size -- --update`.');
	process.exit(1);
}
