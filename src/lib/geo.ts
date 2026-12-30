import type { Map as MapLibreMap } from 'maplibre-gl';

export type Bbox = [number, number, number, number];

export function isBbox(raw: unknown): raw is Bbox {
	return (
		Array.isArray(raw) &&
		raw.length === 4 &&
		raw.every((n) => typeof n === 'number' && Number.isFinite(n))
	);
}

export function parseBbox(raw: unknown): Bbox | null {
	if (isBbox(raw)) return raw;
	if (typeof raw === 'string') {
		try {
			const parsed: unknown = JSON.parse(raw);
			if (isBbox(parsed)) return parsed;
		} catch {
			return null;
		}
	}
	return null;
}

export function unionBboxes(bboxes: readonly (Bbox | null | undefined)[]): Bbox | null {
	let minW = Number.POSITIVE_INFINITY;
	let minS = Number.POSITIVE_INFINITY;
	let maxE = Number.NEGATIVE_INFINITY;
	let maxN = Number.NEGATIVE_INFINITY;
	for (const b of bboxes) {
		if (!b) continue;
		if (b[0] < minW) minW = b[0];
		if (b[1] < minS) minS = b[1];
		if (b[2] > maxE) maxE = b[2];
		if (b[3] > maxN) maxN = b[3];
	}
	return Number.isFinite(minW) ? [minW, minS, maxE, maxN] : null;
}

export function bboxCenter(bbox: Bbox): [number, number] {
	return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
}

export function bboxFromPoints(pts: readonly [number, number][]): Bbox | null {
	if (pts.length === 0) return null;
	let minW = Number.POSITIVE_INFINITY;
	let minS = Number.POSITIVE_INFINITY;
	let maxE = Number.NEGATIVE_INFINITY;
	let maxN = Number.NEGATIVE_INFINITY;
	for (const [lon, lat] of pts) {
		if (lon < minW) minW = lon;
		if (lat < minS) minS = lat;
		if (lon > maxE) maxE = lon;
		if (lat > maxN) maxN = lat;
	}
	return Number.isFinite(minW) ? [minW, minS, maxE, maxN] : null;
}

export function fitMapToBbox(
	map: MapLibreMap,
	bbox: Bbox,
	opts?: { padding?: number; maxZoom?: number; pointZoom?: number; duration?: number }
): void {
	const [w, s, e, n] = bbox;
	const span = Math.max(Math.abs(e - w), Math.abs(n - s));
	const duration = opts?.duration ?? 500;
	if (span < 1e-4) {
		map.flyTo({
			center: bboxCenter(bbox),
			zoom: Math.max(map.getZoom(), opts?.pointZoom ?? opts?.maxZoom ?? 16.5),
			duration
		});
		return;
	}
	map.fitBounds(
		[
			[w, s],
			[e, n]
		],
		{
			padding: opts?.padding ?? 80,
			maxZoom: opts?.maxZoom ?? (span < 0.01 ? 16.5 : 15),
			duration
		}
	);
}
