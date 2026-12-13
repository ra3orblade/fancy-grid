// Regenerates docs/screenshots/*.png from the running playground (bun run dev).
// Usage: bun scripts/screenshots.mjs [baseUrl]
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';

const base = process.argv[2] ?? 'http://localhost:5181/';
const out = path.resolve(import.meta.dirname, '../../../docs/screenshots');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: 'shell' });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
await page.goto(`${base}?example=tasks`, { waitUntil: 'networkidle0' });
// Start from the example's own views, not whatever an earlier visit saved.
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });

const tab = async (name) => {
	await page.evaluate(
		(n) => [...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === n).click(),
		name
	);
	await sleep(500);
};
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`), captureBeyondViewport: false });

await tab('All tasks');
await page.click('.fg-body .fg-row[data-index="2"] .fg-cell[data-key="status"]');
await shot('grid');

await tab('Board');
await shot('board');

await tab('Gallery');
await shot('gallery');

await tab('List');
await shot('list');

await tab('Chart');
const band = await (await page.$$('.fg-chart-hit'))[1].boundingBox();
await page.mouse.move(band.x + band.width / 2, band.y + band.height / 2);
await sleep(200);
await shot('chart');

await tab('Graph');
await sleep(3500);
await shot('graph');

// Filter menu with a nested group, in the dark theme.
await page.evaluate(() =>
	[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Dark').click()
);
await tab('All tasks');
const press = (label) =>
	page.evaluate(
		(l) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === l)?.click(),
		label
	);
await press('Filter');
await sleep(300);
await press('Add filter');
await sleep(150);
await press('Add group');
await sleep(300);
await shot('filters-dark');

await browser.close();
console.log(`saved to ${out}`);
