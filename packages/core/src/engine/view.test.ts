import { describe, expect, it } from 'vitest';
import { FilterCondition, FilterOperator, ViewKind } from '../types/enums';
import type { FilterGroup, FilterRule } from '../types/view';
import { flattenRules } from './filter';
import { properties } from './fixtures';
import { appendFilterNode, filterDepth, normalizeView, updateFilterNode } from './view';

const rule = (id: string, key = 'name'): FilterRule => ({ id, key, condition: FilterCondition.NotEmpty });
const tree = (): FilterGroup => ({
	id: 'root',
	operator: FilterOperator.And,
	rules: [rule('a'), { id: 'g', operator: FilterOperator.Or, rules: [rule('b'), rule('c', 'points')] }],
});

describe('filter tree edits', () => {
	it('appends to the root and to a nested group without mutating', () => {
		const before = tree();
		const top = appendFilterNode(before, 'root', rule('d'));
		expect(top.rules.map((n) => n.id)).toEqual(['a', 'g', 'd']);
		const nested = appendFilterNode(before, 'g', rule('d'));
		expect(flattenRules(nested).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
		expect((nested.rules[1] as FilterGroup).rules).toHaveLength(3);
		expect(before).toEqual(tree());
	});

	it('updates and removes nodes at any depth, groups included', () => {
		const flipped = updateFilterNode(tree(), 'g', (g) => ({ ...(g as FilterGroup), operator: FilterOperator.And }));
		expect((flipped.rules[1] as FilterGroup).operator).toBe(FilterOperator.And);
		expect(flattenRules(updateFilterNode(tree(), 'c', () => null)).map((r) => r.id)).toEqual(['a', 'b']);
		expect(updateFilterNode(tree(), 'g', () => null).rules.map((n) => n.id)).toEqual(['a']);
	});

	it('measures nesting depth', () => {
		expect(filterDepth({ id: 'root', operator: FilterOperator.And, rules: [rule('a')] })).toBe(0);
		expect(filterDepth(tree())).toBe(1);
		expect(filterDepth(appendFilterNode(tree(), 'g', { id: 'h', operator: FilterOperator.And, rules: [] }))).toBe(
			2
		);
	});
});

describe('normalizeView', () => {
	it('drops rules for removed properties inside nested groups', () => {
		const view = normalizeView({ id: 'v', filter: appendFilterNode(tree(), 'g', rule('x', 'gone')) }, properties);
		expect(flattenRules(view.filter).map((r) => r.id)).toEqual(['a', 'b', 'c']);
	});

	it('defaults to a grid and keeps a declared kind', () => {
		expect(normalizeView({ id: 'v' }, properties).kind).toBe(ViewKind.Grid);
		expect(normalizeView({ id: 'v', kind: ViewKind.Custom }, properties).kind).toBe(ViewKind.Custom);
	});
});
