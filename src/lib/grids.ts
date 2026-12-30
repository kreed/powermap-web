import type { Map as MapLibreMap } from 'maplibre-gl';
import {
	EMPTY_GRID_FILTER,
	type GridFilter,
	hasGridFilter,
	POWER_LINE_LAYERS
} from '#lib/style/power-layers.js';

export { EMPTY_GRID_FILTER, type GridFilter, hasGridFilter };

export type GridSelectionState = 'none' | 'include' | 'exclude';

export interface GridFilterEntry {
	id: string;
	mode: 'include' | 'exclude';
}

export function activeGridEntries(filter: GridFilter): GridFilterEntry[] {
	return [
		...filter.include.map((id) => ({ id, mode: 'include' as const })),
		...filter.exclude.map((id) => ({ id, mode: 'exclude' as const }))
	];
}

export function toggleIncludedGrid(filter: GridFilter, id: string): GridFilter {
	if (filter.include.includes(id)) {
		return { include: filter.include.filter((g) => g !== id), exclude: filter.exclude };
	}
	return {
		include: [...filter.include, id],
		exclude: filter.exclude.filter((g) => g !== id)
	};
}

export function parseFeatureGridIds(props: Record<string, unknown>): string[] {
	if (typeof props.grid_ids === 'string' && props.grid_ids.length > 0) {
		const parsed = props.grid_ids.split(';').filter(Boolean);
		if (parsed.length > 0) return parsed;
	}
	return typeof props.grid_id === 'string' && props.grid_id.length > 0 ? [props.grid_id] : [];
}

export function getGridSelectionState(filter: GridFilter, id: string): GridSelectionState {
	if (filter.include.includes(id)) return 'include';
	if (filter.exclude.includes(id)) return 'exclude';
	return 'none';
}

export function cycleGridSelection(filter: GridFilter, id: string): GridFilter {
	const state = getGridSelectionState(filter, id);
	const include = filter.include.filter((g) => g !== id);
	const exclude = filter.exclude.filter((g) => g !== id);
	if (state === 'none') {
		return { include: [...include, id], exclude };
	}
	if (state === 'include') {
		return { include, exclude: [...exclude, id] };
	}
	return { include, exclude };
}

export function gridFiltersEqual(a: GridFilter, b: GridFilter): boolean {
	if (a.include.length !== b.include.length || a.exclude.length !== b.exclude.length) {
		return false;
	}
	return (
		a.include.every((id) => b.include.includes(id)) &&
		a.exclude.every((id) => b.exclude.includes(id))
	);
}

export interface GridSeamSummary {
	seedA: string;
	seedB: string;
	elementKind: string;
	reason: string;
	lat: number;
	lon: number;
	bbox: [number, number, number, number];
	circuitId?: number;
	osmType?: string;
	osmId?: number;
	label?: string;
}

export interface ViewportGrid {
	id: string;
	name: string | null;
	approxKm: number | null;
	featureCount: number;
	collidingSeeds: string[];
	seams: GridSeamSummary[];
}

export function parseCollidingSeeds(raw: unknown): string[] {
	if (typeof raw === 'string' && raw.length > 0) {
		return raw
			.split(';')
			.map((s) => s.trim())
			.filter(Boolean);
	}
	if (Array.isArray(raw)) {
		return raw
			.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
			.map((s) => s.trim());
	}
	return [];
}

function isBbox4(raw: unknown): raw is [number, number, number, number] {
	return (
		Array.isArray(raw) &&
		raw.length === 4 &&
		raw.every((n) => typeof n === 'number' && Number.isFinite(n))
	);
}

export function parseGridSeams(raw: unknown): GridSeamSummary[] {
	if (!raw) return [];
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(parsed)) return [];

	const out: GridSeamSummary[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const seedA = typeof rec.a === 'string' ? rec.a.trim() : '';
		const seedB = typeof rec.b === 'string' ? rec.b.trim() : '';
		const elementKind = typeof rec.k === 'string' ? rec.k.trim() : '';
		const reason = typeof rec.r === 'string' ? rec.r.trim() : '';
		const lat = typeof rec.lat === 'number' ? rec.lat : Number.NaN;
		const lon = typeof rec.lon === 'number' ? rec.lon : Number.NaN;
		if (
			!seedA ||
			!seedB ||
			!elementKind ||
			!reason ||
			!Number.isFinite(lat) ||
			!Number.isFinite(lon)
		) {
			continue;
		}
		const bbox: [number, number, number, number] = isBbox4(rec.bbox)
			? rec.bbox
			: [lon, lat, lon, lat];
		const seam: GridSeamSummary = { seedA, seedB, elementKind, reason, lat, lon, bbox };
		if (typeof rec.cid === 'number' && Number.isFinite(rec.cid) && rec.cid !== 0) {
			seam.circuitId = rec.cid;
		}
		if (typeof rec.ot === 'string' && rec.ot.trim()) {
			seam.osmType = rec.ot.trim();
		}
		if (typeof rec.oid === 'number' && Number.isFinite(rec.oid) && rec.oid > 0) {
			seam.osmId = rec.oid;
		}
		if (typeof rec.l === 'string' && rec.l.trim()) {
			seam.label = rec.l.trim();
		}
		out.push(seam);
	}
	return out;
}

export function seamKey(s: GridSeamSummary): string {
	return `${s.seedA}|${s.seedB}|${s.elementKind}|${s.reason}|${s.circuitId ?? ''}|${s.osmType ?? ''}|${s.osmId ?? ''}|${s.lat.toFixed(4)},${s.lon.toFixed(4)}`;
}

export function seamReasonLabel(reason: string): string {
	switch (reason) {
		case 'coarse_substation_bridge':
			return 'Coarse substation bridge (no internal wiring)';
		case 'unmarked_crossing':
			return 'Unmarked 4-way crossing (shared node)';
		case 'voltage_mismatch':
			return 'Voltage mismatch at shared node';
		case 'unsplit_substation_line':
			return 'Unsplit line entering substation';
		case 'synthetic_circuit':
			return 'Inferred link';
		case 'mapped_circuit':
			return 'Mapped circuit';
		case 'fine_substation_bus':
			return 'Inferred section link';
		case 'substation_endpoint':
			return 'Substation endpoint bridge';
		case 'shared_node':
			return 'Shared line node';
		default:
			return reason.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	}
}

export function seamElementKindLabel(kind: string): string {
	switch (kind) {
		case 'bus_coarse':
			return 'Inferred section (coarse)';
		case 'bus_fine':
			return 'Inferred section (detailed)';
		case 'circuit':
			return 'Circuit';
		case 'node':
			return 'Junction node';
		case 'way':
			return 'Power line way';
		default:
			return kind.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	}
}

export function seamToFeatureProps(seam: GridSeamSummary): Record<string, unknown> {
	const props: Record<string, unknown> = {
		kind: 'grid_seam',
		seed_a: seam.seedA,
		seed_b: seam.seedB,
		element_kind: seam.elementKind,
		reason: seam.reason,
		bbox: JSON.stringify(seam.bbox)
	};
	if (seam.circuitId !== undefined) props.circuit_id = seam.circuitId;
	if (seam.osmType) props.osm_type = seam.osmType;
	if (seam.osmId !== undefined) props.osm_id = seam.osmId;
	if (seam.label) props.label = seam.label;
	return props;
}

export function josmRemoteUrl(
	bbox: readonly [number, number, number, number],
	osmType?: string,
	osmId?: number
): string {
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
		const prefix = osmType === 'N' ? 'node' : osmType === 'R' ? 'relation' : 'way';
		params.set('select', `${prefix}${osmId}`);
	}
	return `http://127.0.0.1:8111/load_and_zoom?${params.toString()}`;
}

export function otherCollidingSeeds(gridId: string, collidingSeeds: readonly string[]): string[] {
	return collidingSeeds.filter((s) => s !== gridId);
}

/**
 * Live vector layers queried to discover synchronous grids visible in the current viewport.
 * Avoids duplicate symbol/outline layers while covering lines, substations, plants, and generators.
 */
export const GRID_QUERY_LAYER_IDS: readonly string[] = [
	...POWER_LINE_LAYERS.map((l) => l.id),
	'substation_point',
	'substation_fill',
	'plant_label',
	'plant_label_minor',
	'generator_label'
];

export interface GridFeatureLike {
	properties?: Record<string, unknown> | null;
}

/**
 * Aggregates synchronous grids present in a set of rendered features and orders them by
 * true global AC line length (`grid_km` descending), falling back to named grids first and
 * viewport feature count when `grid_km` is not yet present in tiles.
 */
export function extractViewportGrids(features: Iterable<GridFeatureLike>): ViewportGrid[] {
	const byId = new Map<string, ViewportGrid>();
	const seamKeysByGrid = new Map<string, Set<string>>();

	for (const feature of features) {
		const props = feature.properties;
		if (!props) continue;

		const primaryId =
			typeof props.grid_id === 'string' && props.grid_id.length > 0 ? props.grid_id : null;
		const ids = parseFeatureGridIds(props);
		if (ids.length === 0) continue;

		const rawKm = props.grid_km;
		const primaryKm =
			typeof rawKm === 'number' && Number.isFinite(rawKm) && rawKm >= 0 ? rawKm : null;
		const rawName = props.grid_name;
		const primaryName =
			typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : null;
		const primaryColliding = parseCollidingSeeds(props.grid_colliding_seeds);
		const primarySeams = parseGridSeams(props.grid_seams);

		const seenInFeature = new Set<string>();
		for (const id of ids) {
			if (seenInFeature.has(id)) continue;
			seenInFeature.add(id);

			let entry = byId.get(id);
			if (!entry) {
				entry = {
					id,
					name: null,
					approxKm: null,
					featureCount: 0,
					collidingSeeds: [],
					seams: []
				};
				byId.set(id, entry);
			}
			entry.featureCount += 1;

			// grid_km, grid_name, grid_colliding_seeds, and grid_seams in MVT describe the primary grid_id.
			if (id === primaryId) {
				if (primaryKm !== null && (entry.approxKm === null || primaryKm > entry.approxKm)) {
					entry.approxKm = primaryKm;
				}
				if (primaryName !== null && entry.name === null) {
					entry.name = primaryName;
				}
				if (primaryColliding.length > entry.collidingSeeds.length) {
					entry.collidingSeeds = primaryColliding;
				}
				if (primarySeams.length > 0) {
					let seenKeys = seamKeysByGrid.get(id);
					if (!seenKeys) {
						seenKeys = new Set();
						seamKeysByGrid.set(id, seenKeys);
					}
					for (const seam of primarySeams) {
						const k = seamKey(seam);
						if (!seenKeys.has(k)) {
							seenKeys.add(k);
							entry.seams.push(seam);
						}
					}
				}
			}
		}
	}

	return Array.from(byId.values()).sort((a, b) => {
		if (a.approxKm !== null && b.approxKm !== null && a.approxKm !== b.approxKm) {
			return b.approxKm - a.approxKm;
		}
		if (a.approxKm !== null && b.approxKm === null) return -1;
		if (a.approxKm === null && b.approxKm !== null) return 1;

		const aUnnamed = a.id.startsWith('#');
		const bUnnamed = b.id.startsWith('#');
		if (aUnnamed !== bUnnamed) return aUnnamed ? 1 : -1;

		if (a.featureCount !== b.featureCount) return b.featureCount - a.featureCount;
		return a.id.localeCompare(b.id);
	});
}

export function collectViewportGrids(map: MapLibreMap): ViewportGrid[] {
	if (!map.getSource('power')) return [];
	const layers = GRID_QUERY_LAYER_IDS.filter((id) => map.getLayer(id));
	if (layers.length === 0) return [];
	return extractViewportGrids(map.queryRenderedFeatures({ layers }));
}

export function formatGridKm(km: number | null): string | null {
	if (km === null) return null;
	if (km >= 100_000) {
		return `${Math.round(km / 1000).toLocaleString('en-US')}k km`;
	}
	if (km >= 10_000) {
		const rounded = (km / 1000).toFixed(1).replace(/\.0$/, '');
		return `${rounded}k km`;
	}
	return `${Math.round(km).toLocaleString('en-US')} km`;
}

export function gridDisplayLabel(grid: Pick<ViewportGrid, 'id' | 'name'>): string {
	return grid.name ?? grid.id;
}

export function gridSubLabel(grid: Pick<ViewportGrid, 'id' | 'name'>): string | null {
	if (!grid.name || grid.name === grid.id) return null;
	if (grid.name.toLowerCase().includes(grid.id.toLowerCase())) return null;
	return grid.id;
}
