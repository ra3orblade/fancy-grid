/**
 * GridConfig — one typed object literal per grid. Declared in code and may
 * hold functions; user-editable state lives in `ViewState` instead.
 */

import type { IconParam, MenuConfig, StorageAdapter } from '@react-fancy-menus/core/types';
import type { ChromeConfig } from './chrome';
import type { GridIcon, GridMenu } from './enums';
import type { FeaturesConfig } from './features';
import type { KeyboardConfig, LifecycleConfig } from './lifecycle';
import type { LocaleStrings } from './locale';
import type { PropertySpec } from './property';
import type { DataSource } from './source';
import type { ViewsConfig } from './view';

/** `false` disables a menu; a config replaces it; a function patches the default. */
export type MenuOverride = false | MenuConfig | ((dflt: MenuConfig) => MenuConfig);

export interface GridConfig<TRecord = any> {
	id: string;
	description?: string;
	properties: PropertySpec<TRecord>[];
	source: DataSource<TRecord>;
	views?: ViewsConfig<TRecord>;
	features?: FeaturesConfig;
	chrome?: ChromeConfig<TRecord>;
	menus?: Partial<Record<GridMenu, MenuOverride>>;
	keyboard?: KeyboardConfig<TRecord>;
	lifecycle?: LifecycleConfig<TRecord>;
	/**
	 * The record open beside the grid (master/detail), marked
	 * `aria-current`. Set it to control it, `null` for none, with
	 * `lifecycle.onCurrentRecordChange`; leave it out and the grid keeps it.
	 */
	currentRecordId?: string | null;
	/**
	 * Values filter rules can point at (`FilterRule.ref` of kind `Context`), by
	 * key: the page an embedded list sits in, the signed-in user. A new value
	 * reloads the view; new records take it on as the filter's default.
	 */
	filterContext?: Record<string, unknown>;
	locale?: Partial<LocaleStrings>;
	/** Storage for persisted views. Default: localStorage. */
	storage?: StorageAdapter;
	/**
	 * Replace built-in icons, by role. A property's or toolbar item's own
	 * `icon` still wins over these. Defaults are Phosphor.
	 */
	icons?: Partial<Record<GridIcon, IconParam>>;
	/** Scoped `--fg-*` token overrides. */
	theme?: Record<`--${string}`, string>;
}

/** Identity helper that pins `TRecord` for inference inside the literal. */
export function defineGrid<TRecord = any>(config: GridConfig<TRecord>): GridConfig<TRecord> {
	return config;
}
