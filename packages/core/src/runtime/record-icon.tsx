import type { GridStore } from './store';

/** The host's icon or emoji before a record's title (`chrome.getRecordIcon`). */
export function RecordIcon<TRecord>({ store, record }: { store: GridStore<TRecord>; record: TRecord }) {
	const icon = store.config.chrome?.getRecordIcon?.(record, store.ctx);
	if (icon === null || icon === undefined || icon === false) return null;
	return (
		<span className="fg-record-icon" aria-hidden="true">
			{icon}
		</span>
	);
}
