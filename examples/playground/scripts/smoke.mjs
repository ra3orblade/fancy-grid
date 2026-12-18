// Drives the playground in headless Chrome and checks the main behaviours.
// Needs the dev server on port 5181:  bun run dev  (then)  bun scripts/smoke.mjs
import puppeteer from 'puppeteer';

const BASE = process.env.FG_BASE_URL ?? 'http://localhost:5181';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cell = (row, key) => `.fg-body .fg-row[data-index="${row}"] [data-key="${key}"]`;

const browser = await puppeteer.launch({
	// The headless shell paints without a display; full headless Chrome stops
	// producing frames when the screen sleeps, which hangs every click.
	// CI passes the runner's own Chrome, which has no shell mode (and a display that never sleeps).
	headless: process.env.PUPPETEER_EXECUTABLE_PATH ? true : 'shell',
	executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
	// The graph draws with WebGL in a worker. A machine without a GPU (CI) needs the software renderer,
	// which current Chrome only uses when asked.
	args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});
const failures = [];
let checks = 0;

async function open(example) {
	const page = await browser.newPage();
	await page.setViewport({ width: 1400, height: 800 });
	page.on('pageerror', (e) => failures.push(`${example}: page error: ${e.message}`));
	page.on('console', (m) => {
		if (m.type() === 'error' && !m.text().includes('favicon')) failures.push(`${example}: console: ${m.text()}`);
	});
	await page.goto(`${BASE}/?example=${example}`, { waitUntil: 'networkidle0' });
	await page.evaluate(() => localStorage.clear());
	await page.reload({ waitUntil: 'networkidle0' });
	await page.waitForSelector('.fg-body .fg-row');
	return page;
}

function expect(name, actual, expected) {
	checks++;
	const ok = typeof expected === 'function' ? expected(actual) : JSON.stringify(actual) === JSON.stringify(expected);
	if (!ok) failures.push(`${name}: got ${JSON.stringify(actual)}`);
	console.log(`${ok ? '✓' : '✗'} ${name}`);
}

const rowCount = (page) => page.$eval('.fg-grid', (el) => Number(el.getAttribute('aria-rowcount')));
const text = (page, selector) => page.$eval(selector, (el) => el.textContent);
const menuRows = (page) => page.$$eval('.fm-row', (l) => l.map((el) => el.textContent.trim()));

// ── In-memory example ───────────────────────────────────────────────────
{
	const page = await open('tasks');
	expect('tasks: renders 400 records plus header', await rowCount(page), 401);
	expect('tasks: rows are virtualised', await page.$$eval('.fg-body > .fg-row', (l) => l.length), (n) => n < 60);

	// Keyboard: select, move, type to edit, commit.
	await page.click(cell(1, 'name'));
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	expect(
		'tasks: arrows move the active cell',
		await page.$eval('.fg-cell[data-active]', (el) => el.dataset.key),
		'points'
	);
	await page.keyboard.type('42');
	await page.keyboard.press('Enter');
	await sleep(100);
	expect('tasks: typing edits and Enter commits', await text(page, cell(1, 'points')), '42');
	expect('tasks: focus returns to the grid', await page.evaluate(() => document.activeElement?.className), 'fg-grid');

	// Range selection and copy.
	await page.click(cell(1, 'points'));
	await page.keyboard.down('Shift');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.up('Shift');
	expect('tasks: Shift+arrow extends a range', await page.$$eval('.fg-cell[data-in-range]', (l) => l.length), 2);
	const copied = await page.evaluate(() => {
		const dt = new DataTransfer();
		document
			.querySelector('.fg-grid')
			.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
		return dt.getData('text/plain');
	});
	expect('tasks: copy writes TSV', copied.split('\n')[0], '42');

	// Paste.
	await page.click(cell(3, 'name'));
	await page.evaluate(() => {
		const dt = new DataTransfer();
		dt.setData('text/plain', 'Pasted A\nPasted B');
		document
			.querySelector('.fg-grid')
			.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	});
	await sleep(100);
	expect(
		'tasks: paste fills cells downwards',
		[await text(page, `${cell(3, 'name')} .fg-text`), await text(page, `${cell(4, 'name')} .fg-text`)],
		['Pasted A', 'Pasted B']
	);
	await page.keyboard.press('Escape');

	// Select menu.
	await page.click(cell(2, 'status'));
	await page.keyboard.press('Enter');
	await sleep(300);
	expect('tasks: Enter on a select cell opens its menu', await page.$$eval('.fg-menu-option', (l) => l.length), 5);
	await page.keyboard.press('Escape');
	await sleep(200);

	// Date picker.
	await page.click(cell(0, 'due'));
	await page.keyboard.press('Enter');
	await sleep(350);
	expect('tasks: Enter on a date cell opens the calendar', await page.$$eval('.fg-cal-day', (l) => l.length), 42);
	const dueBefore = await text(page, cell(0, 'due'));
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await sleep(300);
	expect(
		'tasks: arrow + Enter picks the next day',
		await text(page, cell(0, 'due')),
		(t) => t !== dueBefore && t !== ''
	);
	expect('tasks: picking a date closes the calendar', await page.$$eval('.fg-cal', (l) => l.length), 0);

	// Column header menu → sort.
	await page.click('.fg-head [data-key="points"]');
	await sleep(300);
	expect('tasks: header menu lists actions', (await menuRows(page))[1], 'Sort descending');
	await (await page.$$('.fm-row'))[1].click();
	await sleep(200);
	expect('tasks: sort descending', await text(page, cell(0, 'points')), '42');

	// Filter.
	await page.click('.fg-toolbar-item[data-kind="filter"] button');
	await sleep(300);
	await page.click('.fg-menu-action');
	await sleep(100);
	await page.type('.fg-rule-value .fg-menu-input', 'billing');
	await sleep(200);
	expect('tasks: filter narrows the rows', await rowCount(page), (n) => n > 1 && n < 401);
	expect('tasks: filter bar shows chips', await page.$$eval('.fg-chip', (l) => l.length), 2);
	await page.keyboard.press('Escape');
	await sleep(200);
	await page.click('.fg-chip-clear');
	await sleep(100);
	expect('tasks: clear all restores the rows', await rowCount(page), 401);

	// Column resize.
	const before = await page.$eval('.fg-head [data-key="status"]', (el) => el.offsetWidth);
	const handle = await (await page.$('.fg-head [data-key="status"] .fg-resize')).boundingBox();
	await page.mouse.move(handle.x + 3, handle.y + 10);
	await page.mouse.down();
	await page.mouse.move(handle.x + 83, handle.y + 10, { steps: 4 });
	await page.mouse.up();
	await sleep(100);
	expect(
		'tasks: column resize',
		(await page.$eval('.fg-head [data-key="status"]', (el) => el.offsetWidth)) - before,
		80
	);
	expect('tasks: resizing does not open the header menu', (await menuRows(page)).length, 0);

	// Row selection and delete.
	await page.hover(cell(0, 'name'));
	await page.click('.fg-body .fg-row[data-index="0"] .fg-row-check');
	expect('tasks: selection bar', await text(page, '.fg-selection-bar'), (t) => t.startsWith('1 selected'));
	await page.click('.fg-selection-bar [data-danger]');
	await sleep(150);
	expect('tasks: delete selected', await rowCount(page), 400);

	// New record.
	await page.click('.fg-toolbar-item[data-kind="new"] button');
	// Type only once the new row's editor has focus: until then keys would press the New button again.
	await page.waitForFunction(() => document.activeElement?.matches('.fg-editor'), { timeout: 3000 });
	await page.keyboard.type('Brand new task');
	await page.keyboard.press('Enter');
	await sleep(150);
	expect('tasks: New creates a record', await rowCount(page), 401);

	// Grouped view, and persistence across a reload.
	await page.click('.fg-tab:nth-of-type(2)');
	await sleep(300);
	expect(
		'tasks: grouped view shows group headers',
		await page.$$eval('.fg-group-toggle', (l) => l.length),
		(n) => n >= 1
	);
	await page.reload({ waitUntil: 'networkidle0' });
	await page.waitForSelector('.fg-body .fg-row');
	expect(
		'tasks: the active view survives a reload',
		await page.$eval('.fg-tab[data-active]', (el) => el.textContent),
		'By status'
	);
	await page.close();
}

// ── Remote example ──────────────────────────────────────────────────────
{
	const page = await open('remote');
	expect('remote: total comes from the server', await rowCount(page), 100001);
	expect(
		'remote: no New button without source.create',
		await page.$$eval('.fg-toolbar-item[data-kind="new"]', (l) => l.length),
		0
	);
	const height = () => page.$eval('.fg-body', (el) => Number.parseInt(el.style.height));
	const first = await height();
	await page.$eval('.fg-scroller', (el) => {
		el.scrollTop = el.scrollHeight;
	});
	await sleep(900);
	expect('remote: scrolling loads the next page', await height(), (h) => h > first);

	await page.click('.fg-toolbar-item[data-kind="group"] button');
	await sleep(300);
	await (await page.$$('.fm-row'))[1].click();
	await sleep(1500);
	expect('remote: grouping resets scroll', await page.$eval('.fg-scroller', (el) => el.scrollTop), 0);
	expect('remote: server-side groups', await text(page, '.fg-group-toggle'), (t) => t.startsWith('Backlog'));
	await page.close();
}

// ── Layouts, nested filters, accessibility ──────────────────────────────
{
	const page = await open('tasks');
	const tab = async (name) => {
		await page.evaluate(
			(n) => [...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === n).click(),
			name
		);
		await sleep(400);
	};
	const clickText = (selector, label) =>
		page.evaluate(
			(s, l) => [...document.querySelectorAll(s)].find((el) => el.textContent.trim() === l)?.click(),
			selector,
			label
		);
	const groupCounts = () =>
		page.$$eval('.fg-board-column .fg-group-count', (l) => l.map((el) => Number(el.textContent)));

	// The grid points assistive tech at the active cell.
	await page.click(cell(2, 'status'));
	await page.keyboard.press('ArrowRight');
	expect(
		'a11y: aria-activedescendant follows the active cell',
		await page.$eval(
			'.fg-grid',
			(el) => document.getElementById(el.getAttribute('aria-activedescendant'))?.dataset.key
		),
		'tags'
	);
	await page.keyboard.press('Escape');

	// Nested filter group.
	await page.click('.fg-toolbar-item[data-kind="filter"] button');
	await sleep(300);
	await clickText('.fg-menu-action', 'Add filter');
	await clickText('.fg-menu-action', 'Add group');
	await sleep(150);
	expect('filter: a nested group is framed', await page.$$eval('.fg-rule-group .fg-rule', (l) => l.length), 1);
	expect(
		'filter: badge counts nested rules',
		await text(page, '.fg-toolbar-item[data-kind="filter"] .fg-badge'),
		'2'
	);
	await page.click('.fg-rule[data-group] > .fg-menu-remove');
	await sleep(100);
	expect('filter: removing the group keeps the rest', await page.$$eval('.fg-rule', (l) => l.length), 1);
	await clickText('.fg-menu-action', 'Clear all');
	await page.keyboard.press('Escape');
	await sleep(200);

	// Board: columns per status, cards virtualised, drag changes the group.
	await tab('Board');
	expect('board: one column per group', await page.$$eval('.fg-board-column', (l) => l.length), 6);
	expect('board: cards are virtualised', await page.$$eval('.fg-card', (l) => l.length), (n) => n > 6 && n < 150);
	const before = await groupCounts();
	const from = await (await page.$('.fg-board-column:nth-child(1) .fg-card')).boundingBox();
	const to = await (await page.$('.fg-board-column:nth-child(3) .fg-card')).boundingBox();
	await page.mouse.move(from.x + 80, from.y + 12);
	await page.mouse.down();
	await page.mouse.move(from.x + 120, from.y + 30, { steps: 3 });
	await page.mouse.move(to.x + 80, to.y + 8, { steps: 6 });
	expect('board: drop position is marked', await page.$$eval('.fg-card[data-drop]', (l) => l.length), 1);
	await page.mouse.up();
	await sleep(300);
	const after = await groupCounts();
	expect('board: dragging a card moves it between groups', [after[0] - before[0], after[2] - before[2]], [-1, 1]);
	expect('board: a drag does not start editing', await page.$$eval('[data-editing]', (l) => l.length), 0);

	await page.click('.fg-board-column:nth-child(2) .fg-card .fg-field[data-title]');
	await sleep(150);
	await page.keyboard.type('Renamed on the board');
	await page.keyboard.press('Enter');
	await sleep(200);
	expect(
		'board: a card title edits in place',
		await text(page, '.fg-board-column:nth-child(2) .fg-card .fg-field[data-title]'),
		'Renamed on the board'
	);

	// Rows and cards drag with dnd-kit in every layout.
	const dragTo = async (from, to) => {
		const a = await (await page.$(from.selector)).boundingBox();
		const b = await (await page.$(to.selector)).boundingBox();
		await page.mouse.move(a.x + a.width * (from.x ?? 0.5), a.y + a.height * (from.y ?? 0.5));
		await page.mouse.down();
		await page.mouse.move(a.x + a.width * (from.x ?? 0.5) + 10, a.y + a.height * (from.y ?? 0.5) + 10, {
			steps: 3,
		});
		await page.mouse.move(b.x + b.width * (to.x ?? 0.5), b.y + b.height * (to.y ?? 0.5), { steps: 8 });
		await sleep(150);
		const ghost = await page.$$eval('.fg-drag-ghost', (l) => l.length);
		await page.mouse.up();
		await sleep(300);
		return ghost;
	};
	const firstTitles = (selector) =>
		page.$$eval(`${selector} [data-title]`, (l) => l.slice(0, 3).map((el) => el.textContent));

	await tab('List');
	const listOrder = await firstTitles('.fg-list-row');
	expect(
		'list: a drag shows a ghost',
		await dragTo({ selector: '.fg-list-row:nth-child(1)' }, { selector: '.fg-list-row:nth-child(3)', y: 0.8 }),
		1
	);
	expect('list: dragging a row reorders it', await firstTitles('.fg-list-row'), [
		listOrder[1],
		listOrder[2],
		listOrder[0],
	]);

	await tab('Gallery');
	const cardOrder = await firstTitles('.fg-gallery .fg-card');
	await dragTo(
		{ selector: '.fg-gallery-row .fg-card:nth-child(1)', y: 0.3 },
		{ selector: '.fg-gallery-row .fg-card:nth-child(3)', x: 0.8, y: 0.3 }
	);
	expect('gallery: dragging a card reorders it', await firstTitles('.fg-gallery .fg-card'), [
		cardOrder[1],
		cardOrder[2],
		cardOrder[0],
	]);

	// Gallery: covers, and the layout menu.
	expect('gallery: covers render', await page.$$eval('.fg-card-cover img', (l) => l.length), (n) => n > 0);
	const perRow = () => page.$eval('.fg-gallery-row', (el) => el.children.length);
	const medium = await perRow();
	await page.click('.fg-tab[data-active]');
	await sleep(300);
	await clickText('.fg-segmented button', 'Small');
	await sleep(300);
	expect('gallery: smaller cards fit more per row', await perRow(), (n) => n > medium);
	await clickText('.fg-segmented button', 'List');
	await sleep(400);
	expect(
		'layout: the menu switches a view to a list',
		await page.$$eval('.fg-list-row', (l) => l.length),
		(n) => n > 5
	);
	await clickText('.fg-segmented button', 'Gallery');
	await page.keyboard.press('Escape');
	await sleep(300);

	// List.
	await tab('List');
	expect('list: rows are virtualised', await page.$$eval('.fg-list-row', (l) => l.length), (n) => n > 5 && n < 80);
	const tick = '.fg-list-row .fg-field[data-kind="checkbox"] .fg-check';
	const wasChecked = await page.$eval(tick, (el) => el.dataset.checked === 'true');
	await page.click(tick);
	await sleep(200);
	expect(
		'list: a checkbox toggles from the row',
		await page.$eval(tick, (el) => el.dataset.checked === 'true'),
		!wasChecked
	);

	// Chart: bars per category and series, a tooltip, and a different kind from the settings.
	await tab('Chart');
	expect('chart: draws stacked bars', (await page.$$eval('.fg-chart-bar', (l) => l.length)) > 6, true);
	expect('chart: has a legend for its series', (await page.$$eval('.fg-chart-legend li', (l) => l.length)) > 1, true);
	const band = await (await page.$('.fg-chart-hit')).boundingBox();
	await page.mouse.move(band.x + band.width / 2, band.y + band.height / 2);
	await sleep(150);
	expect('chart: hovering a category shows its values', await text(page, '.fg-chart-tip-title'), 'Backlog');
	await page.evaluate(() => document.querySelector('.fg-tab[aria-selected="true"]').click());
	await sleep(300);
	await page.select('select[aria-label="Chart type"]', 'donut');
	await sleep(300);
	expect('chart: switches to a donut', (await page.$$eval('.fg-chart-slice', (l) => l.length)) > 2, true);
	await page.select('select[aria-label="Chart type"]', 'bar');
	await page.keyboard.press('Escape');
	await sleep(200);

	// Graph: the canvas belongs to a worker; the page only sees its size and the summary.
	await tab('Graph');
	// The view and its worker load on demand; give a cold server time to serve them.
	await page.waitForSelector('.fg-graph-canvas, .fg-graph .fg-empty', { timeout: 30_000 });
	await sleep(1500);
	expect('graph: a canvas fills the view', await page.$$eval('.fg-graph-canvas', (l) => l.length), 1);
	expect('graph: no fallback message', await page.$$eval('.fg-graph .fg-empty', (l) => l.length), 0);
	expect(
		'graph: counts records and links',
		/^400 records · \d+ links$/.test(await text(page, '.fg-graph-summary')),
		true
	);
	// Hovering the centre of the layout finds a node sooner or later; the worker reports it back.
	const surface = await (await page.$('.fg-graph-surface')).boundingBox();
	let hovered = false;
	for (let i = 0; i < 400 && !hovered; i++) {
		const angle = i * 2.4;
		const r = 4 * Math.sqrt(i);
		await page.mouse.move(
			surface.x + surface.width / 2 + Math.cos(angle) * r,
			surface.y + surface.height / 2 + Math.sin(angle) * r
		);
		if (i % 8 === 7) {
			await sleep(40);
			hovered = await page.$eval('.fg-graph-surface', (el) => el.hasAttribute('data-hover'));
		}
	}
	expect('graph: the worker reports the node under the pointer', hovered, true);
	await page.close();
}

// ── Customised example ──────────────────────────────────────────────────
{
	const page = await open('custom');
	expect('custom: view tabs are off', await page.$$eval('.fg-tab', (l) => l.length), 0);
	expect('custom: add row is off', await page.$$eval('.fg-add', (l) => l.length), 0);
	expect('custom: two frozen columns', await page.$$eval('.fg-head [data-frozen]', (l) => l.length), 2);
	expect('custom: translated toolbar', await text(page, '.fg-toolbar-item[data-kind="filter"]'), 'Filtern');
	await page.click(cell(1, 'progress'));
	await page.keyboard.press('Enter');
	await sleep(100);
	expect('custom: custom editor renders', await page.$$eval('.fg-body input[type="range"]', (l) => l.length), 1);
	await page.close();
}

// ── Store sources: MobX and TanStack Query ──────────────────────────────
for (const [example, settle] of [
	['mobx', 100],
	['query', 1200],
]) {
	const page = await open(example);
	expect(`${example}: reads the store's records`, await rowCount(page), 301);

	await page.click(cell(1, 'points'));
	await page.keyboard.type('77');
	await page.keyboard.press('Enter');
	await sleep(60);
	expect(`${example}: an edit shows at once`, await text(page, cell(1, 'points')), '77');
	await sleep(settle);
	expect(`${example}: and stays once the store has it`, await text(page, cell(1, 'points')), '77');

	// A row drag goes through the store's `reorder`; the store's order is the row order.
	const names = () => Promise.all([1, 2, 3].map((i) => text(page, cell(i, 'name'))));
	const order = await names();
	await page.hover(cell(1, 'name'));
	const from = await (await page.$('.fg-body .fg-row[data-index="1"] .fg-handle')).boundingBox();
	const to = await (await page.$('.fg-body .fg-row[data-index="3"]')).boundingBox();
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(from.x + 12, from.y + 14, { steps: 3 });
	await page.mouse.move(from.x + 12, to.y + to.height * 0.8, { steps: 8 });
	await sleep(150);
	await page.mouse.up();
	await sleep(100);
	expect(`${example}: a dragged row moves at once`, await names(), [order[1], order[2], order[0]]);
	await sleep(settle);
	expect(`${example}: and keeps its place in the store's order`, await names(), [order[1], order[2], order[0]]);

	// The add row goes through the store's `create`.
	await page.$eval('.fg-scroller', (el) => el.scrollTo(0, el.scrollHeight));
	await sleep(200);
	await page.click('.fg-add-button');
	await sleep(settle + 200);
	expect(`${example}: a new record comes back from the store`, await rowCount(page), 302);
	await page.close();
}

// ── Date spans and group order (GroupByState.dateBucket, orderMode) ──
{
	const page = await open('tasks');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === 'By date').click()
	);
	await page.waitForSelector('.fg-list .fg-group-toggle');
	const headings = () =>
		page.$$eval('.fg-group-toggle', (l) =>
			l.map((b) => b.textContent.slice(0, -b.querySelector('.fg-group-count').textContent.length))
		);
	expect(
		'dates: relative spans head the groups',
		await headings(),
		(h) => h.includes('Today') || h.includes('Yesterday') || h.includes('Upcoming')
	);
	const pick = async (label) => {
		await page.click('.fg-toolbar-item[data-kind="group"] button');
		await page.waitForSelector('.fm-row');
		await page.evaluate(
			(l) => [...document.querySelectorAll('.fm-row')].find((r) => r.textContent.trim() === l).click(),
			label
		);
		await sleep(300);
		await page.keyboard.press('Escape');
		await sleep(150);
	};
	await pick('Month');
	expect('dates: grouped by month', await headings(), (h) => h.some((x) => /^[A-Z][a-z]{2} \d{4}$/.test(x)));
	await pick('Most first');
	const counts = await page.$$eval('.fg-group-count', (l) => l.map((el) => Number(el.textContent)));
	expect('dates: groups ordered by count', counts.join(), [...counts].sort((a, b) => b - a).join());
	await page.close();
}

// ── Host layouts (views.custom with several ids) ───────────────────────
{
	const page = await open('tasks');
	const pick = async (label) => {
		await page.click('.fg-tab[data-active]');
		await page.waitForSelector('.fg-segmented[data-fill] button');
		const buttons = await page.$$('.fg-segmented[data-fill] button');
		for (const b of buttons) if ((await b.evaluate((el) => el.textContent)) === label) await b.click();
		await page.keyboard.press('Escape');
		await sleep(150);
	};
	await pick('Agenda');
	expect('custom: the agenda layout draws', await page.$$eval('.agenda li', (l) => l.length), (n) => n > 0);
	await pick('Summary');
	expect(
		'custom: switching to another host layout',
		[!!(await page.$('.summary')), !!(await page.$('.agenda'))],
		[true, false]
	);
	await page.close();
}

// ── Host-drawn rows and cards (views.list.render, views.cards.render) ──
{
	const page = await open('inbox');
	const rowsInfo = await page.$$eval('.fg-list-row', (l) =>
		l
			.slice(0, 6)
			.map((el) => ({ drawn: !!el.querySelector('.message'), h: Math.round(el.getBoundingClientRect().height) }))
	);
	expect(
		'inbox: rows are drawn by the host',
		rowsInfo.every((r) => r.drawn),
		true
	);
	expect('inbox: rows are measured to their content', new Set(rowsInfo.map((r) => r.h)).size, (n) => n > 1);
	expect('inbox: rows are still virtualised', await page.$$eval('.fg-list-row', (l) => l.length), (n) => n < 60);
	await page.click('.fg-list-row[data-line] .message');
	await page.keyboard.press('ArrowDown');
	await sleep(100);
	expect(
		'inbox: arrows move the active row',
		await page.$$eval('.fg-list-row[data-active] .message', (l) => l.length),
		1
	);
	const pane = () => page.$eval('.inbox-detail h2', (h) => h.textContent).catch(() => null);
	const currentSubject = () =>
		page.$eval('.fg-list-row[aria-current="true"] .message-subject', (el) => el.textContent.replace('●', ''));
	expect('inbox: the current row is the open message', await pane(), await currentSubject());
	await page.keyboard.press('ArrowDown');
	await sleep(100);
	expect('inbox: arrows change the open message', await pane(), await currentSubject());
	expect('inbox: one current row', await page.$$eval('.fg-list-row[data-current]', (l) => l.length), 1);
	await page.click('.fg-tab:not([data-active])');
	await page.waitForSelector('.fg-gallery .fg-card');
	expect('inbox: gallery cards are drawn by the host', !!(await page.$('.fg-gallery .fg-card .message-card')), true);
	await page.close();
}

// ── Record icons (chrome.getRecordIcon) ──────────────────────────────
{
	const page = await open('tasks');
	expect(
		'icons: finished tasks carry their icon before the title',
		await page.$$eval('.fg-body > .fg-row[data-line] [data-primary] .fg-record-icon', (l) =>
			l.every((el) => el.textContent === '✅')
		),
		true
	);
	expect('icons: some rows have one', await page.$$eval('.fg-record-icon', (l) => l.length), (n) => n > 0);
	await page.close();
}

// ── Filter refs (now, filterContext) ───────────────────────────────
{
	const page = await open('tasks');
	const found = await page.evaluate(() => {
		const tab = [...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.includes('Mine, overdue'));
		tab?.click();
		return !!tab;
	});
	expect('refs: the view has a tab', found, true);
	await sleep(300);
	const owners = await page.$$eval('.fg-body > .fg-row[data-line] [data-key="owner"]', (l) =>
		l.map((c) => c.textContent.trim())
	);
	expect("refs: only the signed-in user's tasks", owners, (o) => o.length > 0 && o.every((t) => t === 'Ada Novak'));
	const dues = await page.$$eval('.fg-body > .fg-row[data-line] [data-key="due"]', (l) =>
		l.map((c) => c.textContent.trim())
	);
	expect(
		'refs: every one is due before today',
		dues,
		(d) => d.length > 0 && d.every((t) => t && new Date(t) < new Date(new Date().toDateString()))
	);
	await page.close();
}

// ── Calendar (ViewKind.Calendar) ───────────────────────────────────────
{
	const page = await open('tasks');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === 'Calendar')?.click()
	);
	await page.waitForSelector('.fg-calendar-month');
	await sleep(300);
	// The sample data sits around December 2026.
	const shots = process.env.SHOTS ?? '/tmp';
	await page.screenshot({ path: `${shots}/calendar-month.png` });
	expect(
		'calendar: a month of six weeks',
		await page.$$eval('.fg-calendar-month .fg-calendar-row', (l) => l.length),
		6
	);
	expect('calendar: records draw as bars', await page.$$eval('.fg-calendar-bar', (l) => l.length), (n) => n > 10);
	expect(
		'calendar: busy days list the rest under "+N more"',
		await page.$$eval('.fg-calendar-more', (l) => l.length),
		(n) => n > 0
	);

	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-segmented button')].find((b) => b.textContent === 'Week')?.click()
	);
	await sleep(300);
	await page.screenshot({ path: `${shots}/calendar-week.png` });
	expect(
		'calendar: a week is one row of seven days',
		await page.$$eval('.fg-calendar-days .fg-calendar-day', (l) => l.length),
		7
	);

	// Drag a one-day bar two days to the right (a week shows every bar).
	const pick = await page.evaluate(() => {
		const bar = [...document.querySelectorAll('.fg-calendar-bar')].find((b) => {
			const r = b.getBoundingClientRect();
			return r.width < 200 && r.left > 50 && r.left < window.innerWidth - 450;
		});
		const r = bar.getBoundingClientRect();
		return { id: bar.dataset.record, x: r.left + 20, y: r.top + r.height / 2, width: r.width };
	});
	const day = (x, y) =>
		page.evaluate(({ x, y }) => Number(document.elementsFromPoint(x, y).find((e) => e.dataset?.day).dataset.day), {
			x,
			y,
		});
	const before = await day(pick.x, pick.y);
	const cell = await page.$eval('.fg-calendar-day', (el) => el.getBoundingClientRect().width);
	await page.mouse.move(pick.x, pick.y);
	await page.mouse.down();
	await page.mouse.move(pick.x + cell, pick.y, { steps: 4 });
	await page.mouse.move(pick.x + cell * 2, pick.y, { steps: 4 });
	expect(
		'calendar: the target day is marked',
		await page.$$eval('.fg-calendar-day[data-drop-target]', (l) => l.length),
		1
	);
	await page.mouse.up();
	await sleep(300);
	const moved = await page.$eval(`.fg-calendar-bar[data-record="${pick.id}"]`, (b) => {
		const r = b.getBoundingClientRect();
		return { x: r.left + 20, y: r.top + r.height / 2 };
	});
	const after = await day(moved.x, moved.y);
	expect('calendar: dragging a bar moves it two days', Math.round((after - before) / 86_400_000), 2);

	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-segmented button')].find((b) => b.textContent === 'Year')?.click()
	);
	await sleep(300);
	await page.screenshot({ path: `${shots}/calendar-year.png` });
	expect('calendar: a year is twelve months', await page.$$eval('.fg-calendar-mini', (l) => l.length), 12);
	await page.close();
}

// ── Timeline (ViewKind.Timeline) ───────────────────────────────────────
{
	const page = await open('tasks');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === 'Timeline')?.click()
	);
	await page.waitForSelector('.fg-timeline-bar');
	await sleep(300);
	const shots = process.env.SHOTS ?? '/tmp';
	await page.screenshot({ path: `${shots}/timeline.png` });
	expect(
		'timeline: a section heads the rows',
		await page.$$eval('.fg-timeline-section', (l) => l.length),
		(n) => n >= 1
	);
	expect('timeline: bars are drawn', await page.$$eval('.fg-timeline-bar', (l) => l.length), (n) => n > 5);
	expect('timeline: rows are virtualised', await page.$$eval('.fg-timeline-row', (l) => l.length), (n) => n < 100);
	expect(
		'timeline: arrows from blockers',
		await page.$$eval('.fg-timeline-arrows > path', (l) => l.length),
		(n) => n > 0
	);
	expect('timeline: today is marked', await page.$$eval('.fg-timeline-today', (l) => l.length), 1);

	// A bar in view, away from the label column.
	const pick = await page.evaluate(() => {
		const scroll = document.querySelector('.fg-timeline-scroll').getBoundingClientRect();
		const bar = [...document.querySelectorAll('.fg-timeline-bar')].find((b) => {
			const r = b.getBoundingClientRect();
			return (
				r.left > scroll.left + 300 &&
				r.right < scroll.right - 200 &&
				r.width > 60 &&
				r.top > scroll.top + 40 &&
				r.bottom < scroll.bottom
			);
		});
		const r = bar.getBoundingClientRect();
		return { id: bar.dataset.record, x: r.left, y: r.top + r.height / 2, width: r.width };
	});
	const box = () =>
		page.$eval(`.fg-timeline-bar[data-record="${pick.id}"]`, (b) => {
			const r = b.getBoundingClientRect();
			return { left: r.left, width: r.width };
		});
	const day = await page.evaluate(() =>
		Number.parseFloat(
			getComputedStyle(document.querySelector('.fg-timeline-scroll')).getPropertyValue('--fg-timeline-day')
		)
	);
	// Move: grab the middle, two days right.
	await page.mouse.move(pick.x + pick.width / 2, pick.y);
	await page.mouse.down();
	await page.mouse.move(pick.x + pick.width / 2 + day * 2, pick.y, { steps: 6 });
	await page.mouse.up();
	await sleep(300);
	const moved = await box();
	expect('timeline: dragging a bar moves it two days', Math.round((moved.left - pick.x) / day), 2);
	expect('timeline: moving keeps the length', Math.round(moved.width - pick.width), 0);
	// Resize: pull the end one day further.
	await page.mouse.move(moved.left + moved.width - 2, pick.y);
	await page.mouse.down();
	await page.mouse.move(moved.left + moved.width - 2 + day, pick.y, { steps: 6 });
	await page.mouse.up();
	await sleep(300);
	const resized = await box();
	expect('timeline: dragging the end resizes it', Math.round((resized.width - moved.width) / day), 1);
	expect('timeline: resizing the end keeps the start', Math.round(resized.left - moved.left), 0);
	await page.close();
}

// ── Board lanes (GroupByState.laneKey) ────────────────────────────────
{
	const page = await open('tasks');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-tab')].find((t) => t.textContent.trim() === 'Lanes')?.click()
	);
	await page.waitForSelector('.fg-board-lane');
	await sleep(300);
	await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/lanes.png` });
	const lanes = () =>
		page.$$eval('.fg-board-lane', (l) =>
			l.map((lane) => ({
				id: lane.dataset.lane,
				name: lane.querySelector('.fg-board-lane-head').textContent,
				cards: lane.querySelectorAll('.fg-card').length,
			}))
		);
	const first = await lanes();
	expect(
		'lanes: one per owner, with names',
		first.map((l) => l.name),
		(n) => n.length >= 3 && n[0].startsWith('Ada Novak')
	);
	expect(
		'lanes: every lane has cells and cards',
		first.every((l) => l.cards > 0),
		true
	);
	const heads = await page.$$eval('.fg-board-heads .fg-board-head', (l) => l.length);
	const cells = await page.$eval('.fg-board-lane', (l) => l.querySelectorAll('.fg-board-column').length);
	expect('lanes: each lane repeats the columns', cells, heads);

	// Drag the first card of the first lane into the second lane's first column.
	const count = () => page.$$eval('.fg-board-lane-head .fg-group-count', (l) => l.map((e) => Number(e.textContent)));
	const before = await count();
	const from = await (await page.$('.fg-board-lane:nth-child(1) .fg-card')).boundingBox();
	const to = await (await page.$('.fg-board-lane:nth-child(2) .fg-board-column .fg-card')).boundingBox();
	await page.mouse.move(from.x + 60, from.y + 12);
	await page.mouse.down();
	await page.mouse.move(from.x + 90, from.y + 30, { steps: 3 });
	await page.mouse.move(to.x + 60, to.y + 8, { steps: 8 });
	await sleep(100);
	expect(
		'lanes: the drop is marked in the other lane',
		await page.$$eval('.fg-board-lane:nth-child(2) .fg-card[data-drop]', (l) => l.length),
		1
	);
	await page.mouse.up();
	await sleep(300);
	const after = await count();
	expect(
		'lanes: dragging into another lane changes the lane property',
		[after[0] - before[0], after[1] - before[1]],
		[-1, 1]
	);
	await page.close();
}

// ── Column options per view (label, icon only, wrap) and row numbers ──
{
	const page = await open('tasks');
	expect(
		'columns: the view names the column its own way',
		await page.$$eval('.fg-head-cell .fg-head-name', (l) => l.map((e) => e.textContent)),
		(names) => names.includes('Estimate') && !names.includes('Points')
	);
	const numbers = await page.$$eval('.fg-body > .fg-row[data-line] .fg-row-number', (l) =>
		l.slice(0, 3).map((e) => e.textContent)
	);
	expect('columns: rows are numbered', numbers, ['1', '2', '3']);
	// Rename from the column menu.
	await page.click('.fg-head-cell[data-key="name"]', { button: 'right' });
	await page.waitForSelector('.fm-row');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fm-row')].find((r) => r.textContent.trim() === 'Rename').click()
	);
	await page.waitForSelector('.fg-head-rename');
	await page.keyboard.type('Task');
	await page.keyboard.press('Enter');
	await sleep(150);
	expect(
		'columns: renamed from the header',
		await page.$eval('.fg-head-cell[data-key="name"] .fg-head-name', (e) => e.textContent),
		'Task'
	);
	await page.close();
}

// ── Properties added, retyped and deleted from the grid (lifecycle hooks) ──
{
	const page = await open('tasks');
	page.on('dialog', (d) => d.accept());
	const names = () => page.$$eval('.fg-head-cell .fg-head-name', (l) => l.map((e) => e.textContent));
	// Wait for the row itself: a menu that is closing still has rows.
	const row = async (label) => {
		await page.waitForFunction(
			(l) => [...document.querySelectorAll('.fm-row')].some((r) => r.textContent.trim().startsWith(l)),
			{},
			label
		);
		return page.evaluate(
			(l) => [...document.querySelectorAll('.fm-row')].find((r) => r.textContent.trim().startsWith(l)).click(),
			label
		);
	};
	const columnMenu = async (name) => {
		const key = await page.$$eval(
			'.fg-head-cell',
			(l, n) => l.find((e) => e.querySelector('.fg-head-name')?.textContent === n)?.dataset.key,
			name
		);
		await page.click(`.fg-head-cell[data-key="${key}"]`, { button: 'right' });
		// The column menu, not one still closing.
		await page.waitForFunction(() =>
			[...document.querySelectorAll('.fm-row')].some((r) => r.textContent.trim().startsWith('Type'))
		);
	};
	await columnMenu('Status');
	await row('Insert right');
	await page.waitForSelector('.fg-menu-option');
	await page.keyboard.type('Budget');
	await page.evaluate(() =>
		[...document.querySelectorAll('.fg-menu-option')].find((o) => o.textContent.trim() === 'Number').click()
	);
	await sleep(250);
	const after = await names();
	expect('properties: a new one shows right of its anchor', after[after.indexOf('Status') + 1], 'Budget');
	await columnMenu('Budget');
	expect(
		'properties: the menu names the kind',
		(await menuRows(page)).find((r) => r.startsWith('Type')),
		'TypeNumber'
	);
	await row('Type');
	await row('Checkbox');
	await sleep(250);
	await columnMenu('Budget');
	expect(
		'properties: the kind changes',
		(await menuRows(page)).find((r) => r.startsWith('Type')),
		'TypeCheckbox'
	);
	await row('Delete property');
	await sleep(250);
	expect('properties: a deleted one leaves', (await names()).includes('Budget'), false);
	await page.close();
}

// ── Rows open in place (views.expansion) ─────────────────────────────
{
	const page = await open('tasks');
	await page.click('.fg-body > .fg-row[data-line] [data-primary] .fg-disclosure');
	await page.waitForSelector('.fg-detail .task-detail');
	const layout = await page.evaluate(() => {
		const detail = document.querySelector('.fg-detail').getBoundingClientRect();
		const rows = [...document.querySelectorAll('.fg-body > .fg-row')].map((r) => r.getBoundingClientRect());
		const below = rows.filter((r) => r.top > detail.top).sort((x, y) => x.top - y.top)[0];
		const above = rows.filter((r) => r.bottom <= detail.top + 1).sort((x, y) => y.bottom - x.bottom)[0];
		return {
			height: detail.height,
			gapAbove: Math.round(detail.top - above.bottom),
			gapBelow: Math.round(below.top - detail.bottom),
		};
	});
	expect('expansion: the detail is measured', layout.height, (h) => h > 20);
	expect('expansion: the detail sits between its row and the next', [layout.gapAbove, layout.gapBelow], [0, 0]);
	// Alt+← on the open row closes it.
	await page.click('.fg-body > .fg-row[aria-expanded="true"] [data-key="points"]');
	await page.keyboard.down('Alt');
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.up('Alt');
	await sleep(150);
	expect('expansion: Alt+← closes the row', await page.$$eval('.fg-detail', (l) => l.length), 0);
	await page.close();
}
{
	const page = await open('inbox');
	await page.click('.fg-list-row .fg-disclosure');
	await sleep(200);
	const subjects = await page.$$eval('.fg-list-row .message-subject', (l) => l.slice(0, 3).map((e) => e.textContent));
	expect(
		'expansion: a thread shows its replies under it',
		subjects.slice(1).every((s) => s.startsWith('Re: ')),
		true
	);
	await page.close();
}

// ── Native drag across the grid's edge (onRecordDragStart, onRecordDrop) ──
{
	const page = await open('inbox');
	const center = (i) =>
		page.$$eval(
			'.fg-list-row',
			(l, i) => {
				const r = l[i].getBoundingClientRect();
				return { x: r.x + 40, y: r.y + r.height / 2 };
			},
			i
		);
	const flagged = (i) => page.$$eval('.fg-list-row', (l, i) => !!l[i].querySelector('.message-flag'), i);
	const before = await flagged(2);
	await page.setDragInterception(true);
	const from = await center(1);
	const to = await center(2);
	const data = await page.mouse.drag(from, to);
	expect('native drag: carries what the host put on it', data.items[0]?.data, (d) => /^.+: .+$/.test(d ?? ''));
	await page.mouse.dragEnter(to, data);
	await page.mouse.dragOver(to, data);
	expect(
		'native drag: marks the record it would land on',
		await page.$$eval('.fg-list-row[data-drop-target]', (l) => l.length),
		1
	);
	await page.mouse.drop(to, data);
	await sleep(200);
	expect('native drag: dropping on a record reaches the host', [before, await flagged(2)], [false, true]);
	expect('native drag: the mark goes with the drop', await page.$$eval('[data-drop-target]', (l) => l.length), 0);
	await page.close();
}

// ── A grid inside a page: auto height, flex and pinned columns ─────────
{
	const page = await open('embedded');
	const geometry = () =>
		page.evaluate(() => {
			const r = (s) => document.querySelector(s)?.getBoundingClientRect();
			const scroller = document.querySelector('.fg-scroller');
			return {
				pageScroll: document.querySelector('.page').scrollTop,
				headTop: Math.round(r('.fg-head-wrap').top),
				pageTop: Math.round(r('.page').top),
				scrollerScrolls: scroller.scrollHeight > scroller.clientHeight + 1,
				rows: document.querySelectorAll('.fg-body > .fg-row[data-line]').length,
				firstVisible: [...document.querySelectorAll('.fg-body > .fg-row[data-line]')]
					.filter((el) => el.getBoundingClientRect().bottom > r('.fg-head-wrap').bottom)
					.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]
					?.getAttribute('data-index'),
				grid: Math.round(r('.fg-grid').height),
				canvas: Math.round(r('.fg-canvas').width),
				scrollerWidth: scroller.clientWidth,
				name: Math.round(r('.fg-head-cell[data-key="name"]').width),
				tail: Math.round(r('.fg-head-add').right),
				gridRight: Math.round(r('.fg-grid').right),
				dot: !!document.querySelector('.fg-body .fg-pin-cell[data-pin="start"] .dot'),
				menu: !!document.querySelector('.fg-body .fg-tail .row-menu'),
			};
		});
	const before = await geometry();
	expect('embedded: the grid is as tall as its 400 rows', before.grid, (h) => h > 400 * 36);
	expect('embedded: its scroller does not scroll down', before.scrollerScrolls, false);
	expect('embedded: rows are still virtualised', before.rows, (n) => n > 5 && n < 60);
	expect('embedded: the flex column fills the width', before.canvas, before.scrollerWidth);
	expect('embedded: the name column flexed past its min', before.name, (w) => w > 200);
	expect('embedded: the tail sits at the right edge', before.tail, before.gridRight);
	expect('embedded: pinned cells render', [before.dot, before.menu], [true, true]);

	// The filter row filters, and sticks under the header.
	await page.type('.fg-filter-row [data-key="name"] input', 'fix');
	await sleep(400);
	const filtered = await rowCount(page);
	expect('embedded: the filter row filters', filtered, (n) => n > 1 && n < 401);
	await page.$eval('.page', (el) => el.scrollTo(0, 600));
	await sleep(200);
	const stuck = await page.evaluate(() => {
		const head = document.querySelector('.fg-head').getBoundingClientRect();
		const row = document.querySelector('.fg-filter-row').getBoundingClientRect();
		return Math.round(row.top - head.bottom);
	});
	expect('embedded: the filter row sticks under the header', stuck, (d) => Math.abs(d) <= 1);
	await page.$eval('.fg-filter-row [data-key="name"] input', (el) => el.focus());
	await page.keyboard.press('Escape');
	await sleep(100);
	expect('embedded: Escape clears the filter', await rowCount(page), 401);
	await page.$eval('.page', (el) => el.scrollTo(0, 0));
	await sleep(100);

	await page.$eval('.page', (el) => el.scrollTo(0, 3000));
	await sleep(300);
	const after = await geometry();
	expect('embedded: the page scrolls', after.pageScroll, 3000);
	expect('embedded: the header sticks to the top of the page', after.headTop, after.pageTop);
	expect('embedded: rows follow the page scroll', Number(after.firstVisible), (i) => i > 60 && i < 90);
	expect('embedded: still virtualised after scrolling', after.rows, (n) => n > 5 && n < 60);

	// The row menu button keeps its click; a click elsewhere on the row opens it.
	// (The first visible row is partly under the sticky header, so use one further down.)
	const logs = [];
	page.on('console', (m) => logs.push(m.text()));
	const row = await page.$(`.fg-body .fg-row[data-index="${Number(after.firstVisible) + 3}"]`);
	await (await row.$('.row-menu')).click();
	await (await row.$('.fg-pin-cell[data-pin="start"]')).click();
	await sleep(100);
	expect(
		'embedded: menu button, then row click',
		logs.map((l) => l.split(' ')[0]),
		['menu', 'open']
	);
	await page.close();
}

// ── Static tables (presets.staticTable) ────────────────────────────────
{
	const page = await open('static');
	const shape = await page.evaluate(() => {
		const grids = [...document.querySelectorAll('.fg-grid')];
		return grids.map((g) => ({
			rows: g.querySelectorAll('.fg-body > .fg-row[data-line]').length,
			gutter: !!g.querySelector('.fg-gutter'),
			toolbar: !!g.closest('.fg-root').querySelector('.fg-toolbar'),
			fills:
				Math.round(g.querySelector('.fg-canvas').getBoundingClientRect().width) ===
				g.querySelector('.fg-scroller').clientWidth,
			fits: g.querySelector('.fg-scroller').scrollHeight <= g.querySelector('.fg-scroller').clientHeight + 1,
		}));
	});
	expect(
		'static: two tables, every row shown',
		shape.map((s) => s.rows),
		[5, 3]
	);
	expect(
		'static: no gutter or toolbar',
		shape.every((s) => !s.gutter && !s.toolbar),
		true
	);
	expect(
		'static: columns fill the width',
		shape.every((s) => s.fills),
		true
	);
	expect(
		'static: tables are as tall as their rows',
		shape.every((s) => s.fits),
		true
	);

	// Drag across a path: the text is selected, no cell becomes active.
	const box = await (await page.$('.fg-body .fg-row[data-index="1"] [data-key="path"]')).boundingBox();
	await page.mouse.move(box.x + 12, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2, { steps: 5 });
	await page.mouse.up();
	const selected = await page.evaluate(() => window.getSelection().toString());
	expect('static: cell text can be selected', selected, (t) => t.includes('node_modules'));
	expect('static: no active cell', await page.$('.fg-cell[data-active]'), null);

	// The second table opted back into sorting by header click.
	const hits = () =>
		page.$$eval('.fg-root:nth-of-type(2) .fg-body .fg-row [data-key="hits"]', (l) => l.map((el) => el.textContent));
	// The records start in ascending order of hits, so sort twice: ascending, then descending.
	await page.click('.fg-root:nth-of-type(2) .fg-head-cell[data-key="hits"]');
	await page.click('.fg-root:nth-of-type(2) .fg-head-cell[data-key="hits"]');
	await sleep(100);
	expect('static: an override turns header sorting back on', await hits(), ['2', '0', '0']);
	await page.close();
}

await browser.close();
console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length) {
	console.error(failures.map((f) => `  ✗ ${f}`).join('\n'));
	process.exit(1);
}
