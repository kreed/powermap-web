import type { Bbox } from '#lib/geo.js';

export function osmTypePath(osmType: unknown): 'node' | 'way' | 'relation' {
	if (osmType === 'N' || osmType === 'node') return 'node';
	if (osmType === 'R' || osmType === 'relation') return 'relation';
	return 'way';
}

export function osmUrl(osmType: unknown, osmId: number | string): string {
	return `https://www.openstreetmap.org/${osmTypePath(osmType)}/${osmId}`;
}

export function josmRemoteUrl(bbox: Readonly<Bbox>, osmType?: string, osmId?: number): string {
	const minSpan = 0.004;
	const midLon = (bbox[0] + bbox[2]) / 2;
	const midLat = (bbox[1] + bbox[3]) / 2;
	const halfW = Math.max((bbox[2] - bbox[0]) / 2 + 0.001, minSpan / 2);
	const halfH = Math.max((bbox[3] - bbox[1]) / 2 + 0.001, minSpan / 2);
	const params = new URLSearchParams({
		left: (midLon - halfW).toFixed(6),
		right: (midLon + halfW).toFixed(6),
		bottom: (midLat - halfH).toFixed(6),
		top: (midLat + halfH).toFixed(6)
	});
	if (osmId && osmId > 0) {
		params.set('select', `${osmTypePath(osmType)}${osmId}`);
	}
	return `http://127.0.0.1:8111/load_and_zoom?${params.toString()}`;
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
