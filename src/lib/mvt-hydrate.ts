import { VectorTile } from '@mapbox/vector-tile';
import type { FilterSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { PbfReader } from 'pbf';
import {
	type CircuitSummary,
	parseCircuitSummariesRaw,
	parseSubstationSolver,
	type SubstationSolverInfo
} from '#lib/circuits.js';
import type { SubstationRef } from '#lib/map-inspector.js';

/** Minimum zoom at which live tiles emit full `circuit_rels` / `sub_solver` payloads. */
export const CIRCUIT_HYDRATION_ZOOM = 13;

export interface HydratedCircuitProps {
	circuit_rels?: string;
	sub_solver?: string;
	grid_id?: string;
	circuit_ids?: string;
	osmType?: string;
	osmId?: number;
	substationName?: string;
}

export interface HydratedCircuitSummaryResult {
	summary: CircuitSummary;
	subSolver: SubstationSolverInfo | null;
	substationRef?: SubstationRef;
}

type TileFeatureIndex = Map<string, HydratedCircuitProps[]>;

const HYDRATION_LAYERS = ['power-point', 'power-line'] as const;
const MAX_CACHED_TILES = 32;
const EDGE_FALLBACK_MARGIN = 0.18;

const tileCache = new Map<string, TileFeatureIndex>();
const inFlightTiles = new Map<string, Promise<TileFeatureIndex | null>>();

function nonEmptyString(v: unknown): string | undefined {
	if (typeof v !== 'string') return undefined;
	const t = v.trim();
	return t.length > 0 ? t : undefined;
}

export function parseHydrationMvt(buffer: ArrayBuffer): TileFeatureIndex {
	const tile = new VectorTile(new PbfReader(buffer));
	const index: TileFeatureIndex = new Map();

	for (const layerName of HYDRATION_LAYERS) {
		const layer = tile.layers[layerName];
		if (!layer) continue;
		const defaultType = layerName === 'power-line' ? 'W' : '';

		for (let i = 0; i < layer.length; i++) {
			const p = layer.feature(i).properties;
			const osmId = Number(p.osm_id);
			const circuitRels = nonEmptyString(p.circuit_rels);
			const subSolver = nonEmptyString(p.sub_solver);
			if (!Number.isFinite(osmId) || osmId === 0 || (!circuitRels && !subSolver)) continue;

			const osmType = nonEmptyString(p.osm_type) ?? (defaultType || 'W');
			const key = `${osmType}:${osmId}`;
			const entry: HydratedCircuitProps = {
				circuit_rels: circuitRels,
				sub_solver: subSolver,
				grid_id: nonEmptyString(p.grid_id),
				circuit_ids: nonEmptyString(p.circuit_ids),
				osmType,
				osmId
			};
			if (p.kind === 'substation') {
				entry.substationName = nonEmptyString(p.name) ?? nonEmptyString(p.ref);
			}
			const bucket = index.get(key);
			if (bucket) bucket.push(entry);
			else index.set(key, [entry]);
		}
	}
	return index;
}

function featureOsmKey(props: Record<string, unknown>): string | null {
	const rawId = Number(props.osm_id);
	if (!Number.isFinite(rawId) || rawId === 0) return null;
	return `${nonEmptyString(props.osm_type) ?? 'W'}:${rawId}`;
}

function pickBestCandidate(
	candidates: readonly HydratedCircuitProps[],
	props: Record<string, unknown>
): HydratedCircuitProps | null {
	if (candidates.length <= 1) return candidates[0] ?? null;
	const targetCids = nonEmptyString(props.circuit_ids);
	if (targetCids) {
		const hit = candidates.find((c) => c.circuit_ids === targetCids);
		if (hit) return hit;
	}
	const targetGrid = nonEmptyString(props.grid_id);
	if (targetGrid) {
		const hit = candidates.find((c) => c.grid_id === targetGrid);
		if (hit) return hit;
	}
	return candidates[0];
}

export function needsCircuitHydration(props: Record<string, unknown>): boolean {
	if (!featureOsmKey(props) || nonEmptyString(props.circuit_rels)) return false;
	if (nonEmptyString(props.circuit_ids)) return true;
	return props.kind === 'substation' && !nonEmptyString(props.sub_solver);
}

/**
 * Synchronously looks up canonical `circuit_rels` / `sub_solver` from already-loaded
 * `power-point` or `power-line` tiles (handles `power-polygon` dedupe at z13+ with 0ms latency).
 */
export function findLoadedCircuitMetadata(
	map: MapLibreMap | undefined,
	props: Record<string, unknown>
): HydratedCircuitProps | null {
	if (!map?.getSource('power')) return null;
	const rawId = Number(props.osm_id);
	if (!Number.isFinite(rawId) || rawId === 0) return null;

	const isLine =
		props.kind === 'line' ||
		props.kind === 'minor_line' ||
		props.kind === 'cable' ||
		props.kind === 'minor_cable';
	const sourceLayer = isLine ? 'power-line' : 'power-point';
	const osmType = nonEmptyString(props.osm_type) ?? 'W';
	const filter = isLine
		? ['==', ['get', 'osm_id'], rawId]
		: ['all', ['==', ['get', 'osm_type'], osmType], ['==', ['get', 'osm_id'], rawId]];

	let queried: Array<{ properties?: Record<string, unknown> | null }>;
	try {
		queried = map.querySourceFeatures('power', {
			sourceLayer,
			filter: filter as unknown as FilterSpecification
		});
	} catch {
		return null;
	}

	const candidates: HydratedCircuitProps[] = [];
	for (const f of queried) {
		const p = f.properties;
		if (!p) continue;
		const circuitRels = nonEmptyString(p.circuit_rels);
		const subSolver = nonEmptyString(p.sub_solver);
		if (!circuitRels && !subSolver) continue;
		candidates.push({
			circuit_rels: circuitRels,
			sub_solver: subSolver,
			grid_id: nonEmptyString(p.grid_id),
			circuit_ids: nonEmptyString(p.circuit_ids)
		});
	}
	return pickBestCandidate(candidates, props);
}

/** Extracts a `[lng, lat]` on the feature's actual geometry (centroid for Point, nearest vertex otherwise). */
export function extractFeatureAnchor(
	geometry: GeoJSON.Geometry | null | undefined,
	fallback: [number, number]
): [number, number] {
	if (!geometry) return fallback;
	if (geometry.type === 'Point') {
		const [lng, lat] = geometry.coordinates;
		return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : fallback;
	}

	let best: [number, number] = fallback;
	let bestDistSq = Number.POSITIVE_INFINITY;
	const walk = (coords: unknown): void => {
		if (!Array.isArray(coords) || coords.length === 0) return;
		if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
			const dx = coords[0] - fallback[0];
			const dy = coords[1] - fallback[1];
			const d2 = dx * dx + dy * dy;
			if (d2 < bestDistSq) {
				bestDistSq = d2;
				best = [coords[0], coords[1]];
			}
			return;
		}
		for (const child of coords) walk(child);
	};
	if ('coordinates' in geometry) walk(geometry.coordinates);
	return best;
}

async function fetchParsedTile(
	tilesUrlTemplate: string,
	z: number,
	x: number,
	y: number
): Promise<TileFeatureIndex | null> {
	const url = tilesUrlTemplate
		.replace('{z}', String(z))
		.replace('{x}', String(x))
		.replace('{y}', String(y));

	const cached = tileCache.get(url);
	if (cached) {
		tileCache.delete(url);
		tileCache.set(url, cached);
		return cached;
	}

	let pending = inFlightTiles.get(url);
	if (!pending) {
		pending = fetch(url)
			.then(async (res) => {
				if (!res.ok) return null;
				const buf = await res.arrayBuffer();
				const parsed = parseHydrationMvt(buf);
				if (tileCache.size >= MAX_CACHED_TILES) {
					const oldest = tileCache.keys().next().value;
					if (oldest !== undefined) tileCache.delete(oldest);
				}
				tileCache.set(url, parsed);
				return parsed;
			})
			.catch(() => null)
			.finally(() => inFlightTiles.delete(url));
		inFlightTiles.set(url, pending);
	}
	return pending;
}

async function scanNearbyTiles<T>(
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	match: (index: TileFeatureIndex) => T | null,
	signal?: AbortSignal
): Promise<T | null> {
	const n = 2 ** CIRCUIT_HYDRATION_ZOOM;
	const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, anchorLngLat[1]));
	const latRad = (clampedLat * Math.PI) / 180;
	const xFloat = ((anchorLngLat[0] + 180) / 360) * n;
	const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
	const x = Math.floor(xFloat);
	const y = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));
	const fx = xFloat - Math.floor(xFloat);
	const fy = yFloat - Math.floor(yFloat);

	// Check primary z13 tile first, then nearest neighbor(s) if close to a tile edge (z5-z7 quantization).
	const dx = fx < EDGE_FALLBACK_MARGIN ? -1 : fx > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const dy = fy < EDGE_FALLBACK_MARGIN ? -1 : fy > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const coords: Array<[number, number]> = [[x, y]];
	if (dx !== 0) coords.push([x + dx, y]);
	if (dy !== 0) coords.push([x, y + dy]);
	if (dx !== 0 && dy !== 0) coords.push([x + dx, y + dy]);

	for (const [tx, ty] of coords) {
		if (signal?.aborted || ty < 0 || ty >= n) return null;
		const wrappedX = ((tx % n) + n) % n;
		const index = await fetchParsedTile(tilesUrlTemplate, CIRCUIT_HYDRATION_ZOOM, wrappedX, ty);
		if (signal?.aborted) return null;
		if (!index) continue;
		const hit = match(index);
		if (hit) return hit;
	}
	return null;
}

export async function hydrateFeatureFromTile(
	props: Record<string, unknown>,
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	signal?: AbortSignal
): Promise<HydratedCircuitProps | null> {
	const key = featureOsmKey(props);
	if (!key) return null;
	return scanNearbyTiles(
		anchorLngLat,
		tilesUrlTemplate,
		(index) => {
			const candidates = index.get(key);
			return candidates ? pickBestCandidate(candidates, props) : null;
		},
		signal
	);
}

export async function hydrateCircuitSummaryFromTile(
	circuitId: number,
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	signal?: AbortSignal
): Promise<HydratedCircuitSummaryResult | null> {
	const needle = `;${circuitId};`;
	return scanNearbyTiles(
		anchorLngLat,
		tilesUrlTemplate,
		(index) => {
			for (const entries of index.values()) {
				for (const entry of entries) {
					if (!entry.circuit_rels) continue;
					if (entry.circuit_ids && !entry.circuit_ids.includes(needle)) continue;
					const summary = parseCircuitSummariesRaw(entry.circuit_rels).find(
						(c) => c.id === circuitId
					);
					if (!summary) continue;
					const substationRef: SubstationRef | undefined =
						entry.osmType && entry.osmId && entry.substationName !== undefined
							? {
									osmType: entry.osmType,
									osmId: entry.osmId,
									name: entry.substationName
								}
							: undefined;
					return {
						summary,
						subSolver: parseSubstationSolver(entry.sub_solver),
						substationRef
					};
				}
			}
			return null;
		},
		signal
	);
}

export function mergeHydratedProps(
	props: Record<string, unknown>,
	hydrated: HydratedCircuitProps
): Record<string, unknown> {
	let next: Record<string, unknown> | null = null;
	if (hydrated.circuit_rels && !props.circuit_rels) {
		next = { ...props, circuit_rels: hydrated.circuit_rels };
	}
	if (hydrated.sub_solver && !props.sub_solver) {
		next = { ...(next ?? props), sub_solver: hydrated.sub_solver };
	}
	return next ?? props;
}
