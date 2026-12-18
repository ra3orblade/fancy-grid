/** Deterministic sample data shared by the examples. */

export interface Task {
	id: string;
	name: string;
	status: string | null;
	tags: string[];
	owner: string[];
	/** Ids of tasks that must finish first. */
	blockedBy: string[];
	points: number | null;
	due: string | null;
	/** When work begins: the due day or a few days before it. */
	start: string | null;
	done: boolean;
	url: string;
	notes: string;
	files: { id: string; name: string; url?: string; mime?: string }[];
	progress: number;
}

export const statusOptions = [
	{ id: 'backlog', name: 'Backlog', color: 'gray' },
	{ id: 'todo', name: 'To do', color: 'blue' },
	{ id: 'doing', name: 'In progress', color: 'yellow' },
	{ id: 'review', name: 'In review', color: 'purple' },
	{ id: 'done', name: 'Done', color: 'green' },
];

export const tagOptions = [
	{ id: 'bug', name: 'Bug', color: 'red' },
	{ id: 'feature', name: 'Feature', color: 'teal' },
	{ id: 'design', name: 'Design', color: 'pink' },
	{ id: 'infra', name: 'Infra', color: 'orange' },
	{ id: 'docs', name: 'Docs', color: 'gray' },
];

export const people = [
	{ id: 'u1', name: 'Ada Novak', description: 'Engineering' },
	{ id: 'u2', name: 'Ben Okafor', description: 'Design' },
	{ id: 'u3', name: 'Chen Li', description: 'Engineering' },
	{ id: 'u4', name: 'Dara Singh', description: 'Product' },
	{ id: 'u5', name: 'Elif Demir', description: 'Support' },
];

const VERBS = ['Fix', 'Design', 'Refactor', 'Document', 'Ship', 'Review', 'Test', 'Migrate', 'Profile', 'Rename'];
const NOUNS = [
	'login flow',
	'grid header',
	'billing page',
	'search index',
	'onboarding',
	'export job',
	'dark theme',
	'API client',
	'sync engine',
	'settings panel',
];

/** Small seeded PRNG so every reload shows the same rows. */
function rng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

/** A small generated picture, so the gallery has covers without any network. */
export function coverImage(hue: number): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360} 70% 48%)"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><circle cx="250" cy="40" r="70" fill="hsl(${hue} 80% 80% / 0.35)"/></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function makeTasks(count: number, seed = 7): Task[] {
	const rand = rng(seed);
	const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;
	const base = new Date('2026-12-01T09:00:00').getTime();
	const list = Array.from({ length: count }, (_, i) => {
		const status = rand() < 0.08 ? null : pick(statusOptions).id;
		const tags = tagOptions.filter(() => rand() < 0.28).map((t) => t.id);
		return {
			id: `t${i + 1}`,
			name: `${pick(VERBS)} ${pick(NOUNS)}`,
			status,
			tags,
			owner: rand() < 0.2 ? [] : [pick(people).id],
			blockedBy: [],
			points: rand() < 0.1 ? null : pick([1, 2, 3, 5, 8, 13]),
			due: rand() < 0.15 ? null : new Date(base + Math.floor(rand() * 60 - 20) * 86_400_000).toISOString(),
			start: null,
			done: status === 'done',
			url: rand() < 0.5 ? `example.com/t/${i + 1}` : '',
			notes:
				rand() < 0.4
					? `Follow up with ${pick(people).name} before starting.\nSee the linked ticket for context.`
					: '',
			files: rand() < 0.15 ? [{ id: `f${i}`, name: 'spec.pdf' }] : [],
			progress: Math.round(rand() * 100),
		} as Task;
	});
	// Drawn after the rows so adding covers did not reshuffle the sample data.
	for (const [i, task] of list.entries()) {
		if (rand() < 0.45) {
			task.files = [
				{ id: `c${i}`, name: 'cover.svg', url: coverImage(Math.floor(rand() * 360)), mime: 'image/svg+xml' },
				...task.files,
			];
		}
	}
	// Dependencies between tasks, for the graph. Also drawn last, for the same reason.
	for (const [i, task] of list.entries()) {
		if (i === 0 || rand() > 0.5) continue;
		const near = list[Math.max(0, i - 1 - Math.floor(rand() * 12))]!;
		task.blockedBy = rand() < 0.2 && i > 20 ? [near.id, list[Math.floor(rand() * i)]!.id] : [near.id];
	}
	// Start dates, for spans on the calendar and timeline. Drawn last, for the same reason.
	for (const task of list) {
		const lead = rand() < 0.6 ? 0 : 1 + Math.floor(rand() * 4);
		task.start = task.due ? new Date(new Date(task.due).getTime() - lead * 86_400_000).toISOString() : null;
	}
	return list;
}

/** Where a new task goes in a list, for the examples whose store or server keeps the order. */
export function placeTask(list: Task[], task: Task, at: { placement: string; anchorId?: string }): Task[] {
	const anchor = at.anchorId ? list.findIndex((t) => t.id === at.anchorId) : -1;
	const index =
		at.placement === 'start'
			? 0
			: anchor === -1 || at.placement === 'end'
				? list.length
				: at.placement === 'before'
					? anchor
					: anchor + 1;
	return [...list.slice(0, index), task, ...list.slice(index)];
}
