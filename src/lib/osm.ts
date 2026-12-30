export function osmTypePath(osmType: unknown): 'node' | 'way' | 'relation' {
	if (osmType === 'N' || osmType === 'node') return 'node';
	if (osmType === 'R' || osmType === 'relation') return 'relation';
	return 'way';
}

export function osmUrl(osmType: unknown, osmId: number | string): string {
	return `https://www.openstreetmap.org/${osmTypePath(osmType)}/${osmId}`;
}

export function prettyTag(raw: unknown, fallback = ''): string {
	const text = String(raw || fallback)
		.replace(/[_:]+/g, ' ')
		.trim();
	return text ? text.replace(/^\w/, (c) => c.toUpperCase()) : '';
}

function trimLabel(raw: unknown): string {
	if (typeof raw === 'string') return raw.trim();
	if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
	return '';
}

/** Format an OSM/circuit display label using `name` and `ref` with shared fallback semantics. */
export function formatNameWithRef(name?: unknown, ref?: unknown): string | null {
	const n = trimLabel(name);
	const r = trimLabel(ref);
	if (n && r) return n.includes(r) ? n : `${n} (${r})`;
	return n || r || null;
}
