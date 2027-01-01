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
/** High-detail tile zoom used to match z0-z7 simplified/merged lowzoom lines back to canonical ways. */
export const LOWZOOM_HYDRATION_ZOOM = 14;

export interface HydratedCircuitProps {
	circuit_rels?: string;
	sub_solver?: string;
	grid_id?: string;
	circuit_ids?: string;
	osmType?: string;
	osmId?: number;
	substationName?: string;
	fullProps?: Record<string, unknown>;
}

export interface HydratedCircuitSummaryResult {
	summary: CircuitSummary;
	subSolver: SubstationSolverInfo | null;
	substationRef?: SubstationRef;
}

export interface FeatureAnchors {
	segmentAnchor: [number, number];
	vertexAnchor: [number, number];
}

interface LowzoomLineCandidate {
	osmId: number;
	kind?: string;
	maxVoltage?: number;
	isDc: boolean;
	circuitIds?: string;
	props: Record<string, unknown>;
	/** Line rings normalized into [0, 1] tile coordinates. */
	lines: Array<Array<{ x: number; y: number }>>;
}

interface ParsedHydrationTile {
	byOsmKey: Map<string, HydratedCircuitProps[]>;
	lineGeoms: LowzoomLineCandidate[];
}

const HYDRATION_LAYERS = ['power-point', 'power-line'] as const;
const MAX_CACHED_TILES = 32;
const EDGE_FALLBACK_MARGIN = 0.18;
const LOWZOOM_MATCH_MAX_DIST_SQ = 0.25 * 0.25;

const tileCache = new Map<string, ParsedHydrationTile>();
const inFlightTiles = new Map<string, Promise<ParsedHydrationTile | null>>();

function nonEmptyString(v: unknown): string | undefined {
	if (typeof v !== 'string') return undefined;
	const t = v.trim();
	return t.length > 0 ? t : undefined;
}

export function parseHydrationMvt(buffer: ArrayBuffer): ParsedHydrationTile {
	const tile = new VectorTile(new PbfReader(buffer));
	const byOsmKey = new Map<string, HydratedCircuitProps[]>();
	const lineGeoms: LowzoomLineCandidate[] = [];

	for (const layerName of HYDRATION_LAYERS) {
		const layer = tile.layers[layerName];
		if (!layer) continue;
		const defaultType = layerName === 'power-line' ? 'W' : '';
		const invExtent = layer.extent > 0 ? 1 / layer.extent : 1 / 8192;

		for (let i = 0; i < layer.length; i++) {
			const feat = layer.feature(i);
			const p = feat.properties;
			const osmId = Number(p.osm_id);

			if (layerName === 'power-line' && Number.isFinite(osmId) && osmId !== 0) {
				const rawGeom = feat.loadGeometry();
				if (rawGeom.length > 0) {
					lineGeoms.push({
						osmId,
						kind: nonEmptyString(p.kind),
						maxVoltage:
							typeof p.max_voltage === 'number' && Number.isFinite(p.max_voltage)
								? p.max_voltage
								: undefined,
						isDc: p.is_dc === true,
						circuitIds: nonEmptyString(p.circuit_ids),
						props: { ...p },
						lines: rawGeom.map((ring) =>
							ring.map((pt) => ({ x: pt.x * invExtent, y: pt.y * invExtent }))
						)
					});
				}
			}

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
			const bucket = byOsmKey.get(key);
			if (bucket) bucket.push(entry);
			else byOsmKey.set(key, [entry]);
		}
	}
	return { byOsmKey, lineGeoms };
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

function isConductorKind(kind: unknown): boolean {
	return kind === 'line' || kind === 'minor_line' || kind === 'cable' || kind === 'minor_cable';
}

export function needsCircuitHydration(props: Record<string, unknown>): boolean {
	if (featureOsmKey(props)) {
		if (nonEmptyString(props.circuit_rels)) return false;
		if (nonEmptyString(props.circuit_ids)) return true;
		return props.kind === 'substation' && !nonEmptyString(props.sub_solver);
	}
	return isConductorKind(props.kind);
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

	const isLine = isConductorKind(props.kind);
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

/** Looks up the canonical loaded `power-point` polylabel anchor for `substation_fill` polygons. */
export function findLoadedPointAnchor(
	map: MapLibreMap | undefined,
	osmType: string,
	osmId: number
): [number, number] | null {
	if (!map?.getSource('power') || !Number.isFinite(osmId) || osmId === 0) return null;
	let queried: Array<{ geometry?: GeoJSON.Geometry | null }>;
	try {
		queried = map.querySourceFeatures('power', {
			sourceLayer: 'power-point',
			filter: [
				'all',
				['==', ['get', 'osm_type'], osmType],
				['==', ['get', 'osm_id'], osmId]
			] as unknown as FilterSpecification
		});
	} catch {
		return null;
	}
	for (const f of queried) {
		if (f.geometry?.type === 'Point') {
			const [lng, lat] = f.geometry.coordinates;
			if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
		}
	}
	return null;
}

function closestPointOnSegment(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number
): [number, number, number] {
	const dx = bx - ax;
	const dy = by - ay;
	const lenSq = dx * dx + dy * dy;
	const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
	const cx = ax + t * dx;
	const cy = ay + t * dy;
	const ddx = cx - px;
	const ddy = cy - py;
	return [cx, cy, ddx * ddx + ddy * ddy];
}

/**
 * Extracts closest point along rendered line segments (`segmentAnchor`, exact even along long
 * simplified z0-z7 spans) plus nearest surviving vertex (`vertexAnchor`) for fallback lookup.
 */
export function extractFeatureAnchors(
	geometry: GeoJSON.Geometry | null | undefined,
	fallback: [number, number]
): FeatureAnchors {
	if (!geometry) return { segmentAnchor: fallback, vertexAnchor: fallback };
	if (geometry.type === 'Point') {
		const [lng, lat] = geometry.coordinates;
		const pt: [number, number] =
			Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : fallback;
		return { segmentAnchor: pt, vertexAnchor: pt };
	}

	let bestVertex: [number, number] = fallback;
	let bestVertexDistSq = Number.POSITIVE_INFINITY;
	let bestSeg: [number, number] = fallback;
	let bestSegDistSq = Number.POSITIVE_INFINITY;

	const considerCoord = (pt: number[]): void => {
		const dx = pt[0] - fallback[0];
		const dy = pt[1] - fallback[1];
		const d2 = dx * dx + dy * dy;
		if (d2 < bestVertexDistSq) {
			bestVertexDistSq = d2;
			bestVertex = [pt[0], pt[1]];
		}
	};

	const walkRing = (ring: number[][]): void => {
		for (let i = 0; i < ring.length; i++) {
			const pt = ring[i];
			considerCoord(pt);
			if (i > 0) {
				const prev = ring[i - 1];
				const [cx, cy, d2] = closestPointOnSegment(
					fallback[0],
					fallback[1],
					prev[0],
					prev[1],
					pt[0],
					pt[1]
				);
				if (d2 < bestSegDistSq) {
					bestSegDistSq = d2;
					bestSeg = [cx, cy];
				}
			}
		}
	};

	if (geometry.type === 'LineString') {
		walkRing(geometry.coordinates);
	} else if (geometry.type === 'MultiLineString') {
		for (const line of geometry.coordinates) walkRing(line);
	} else if (geometry.type === 'Polygon') {
		for (const ring of geometry.coordinates) walkRing(ring);
	} else if (geometry.type === 'MultiPolygon') {
		for (const poly of geometry.coordinates) {
			for (const ring of poly) walkRing(ring);
		}
	}

	return {
		segmentAnchor: bestSegDistSq < Number.POSITIVE_INFINITY ? bestSeg : bestVertex,
		vertexAnchor: bestVertex
	};
}

export function extractFeatureAnchor(
	geometry: GeoJSON.Geometry | null | undefined,
	fallback: [number, number]
): [number, number] {
	return extractFeatureAnchors(geometry, fallback).segmentAnchor;
}

function lngLatToTileFraction(lng: number, lat: number, zoom: number) {
	const n = 2 ** zoom;
	const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
	const latRad = (clampedLat * Math.PI) / 180;
	const xFloat = ((lng + 180) / 360) * n;
	const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
	const x = Math.floor(xFloat);
	const y = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));
	return { n, x, y, fx: xFloat - Math.floor(xFloat), fy: yFloat - Math.floor(yFloat) };
}

async function fetchParsedTile(
	tilesUrlTemplate: string,
	z: number,
	x: number,
	y: number
): Promise<ParsedHydrationTile | null> {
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
	zoom: number,
	tilesUrlTemplate: string,
	match: (tile: ParsedHydrationTile, localX: number, localY: number) => T | null,
	signal?: AbortSignal
): Promise<T | null> {
	const { n, x, y, fx, fy } = lngLatToTileFraction(anchorLngLat[0], anchorLngLat[1], zoom);

	const dx = fx < EDGE_FALLBACK_MARGIN ? -1 : fx > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const dy = fy < EDGE_FALLBACK_MARGIN ? -1 : fy > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const coords: Array<[number, number, number, number]> = [[x, y, fx, fy]];
	if (dx !== 0) coords.push([x + dx, y, fx - dx, fy]);
	if (dy !== 0) coords.push([x, y + dy, fx, fy - dy]);
	if (dx !== 0 && dy !== 0) coords.push([x + dx, y + dy, fx - dx, fy - dy]);

	for (const [tx, ty, lx, ly] of coords) {
		if (signal?.aborted || ty < 0 || ty >= n) return null;
		const wrappedX = ((tx % n) + n) % n;
		const tile = await fetchParsedTile(tilesUrlTemplate, zoom, wrappedX, ty);
		if (signal?.aborted) return null;
		if (!tile) continue;
		const hit = match(tile, lx, ly);
		if (hit) return hit;
	}
	return null;
}

function minTileDistSq(
	lines: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>,
	px: number,
	py: number
): number {
	let best = Number.POSITIVE_INFINITY;
	for (const ring of lines) {
		for (let i = 1; i < ring.length; i++) {
			const a = ring[i - 1];
			const b = ring[i];
			const [, , d2] = closestPointOnSegment(px, py, a.x, a.y, b.x, b.y);
			if (d2 < best) best = d2;
		}
		if (ring.length === 1) {
			const dx = ring[0].x - px;
			const dy = ring[0].y - py;
			const d2 = dx * dx + dy * dy;
			if (d2 < best) best = d2;
		}
	}
	return best;
}

function sharesCircuitId(a: string | undefined, b: string | undefined): boolean {
	if (!a || !b) return false;
	for (const part of a.split(';')) {
		if (part && b.includes(`;${part};`)) return true;
	}
	return false;
}

function matchLowzoomLineCandidate(
	tile: ParsedHydrationTile,
	lx: number,
	ly: number,
	props: Record<string, unknown>
): HydratedCircuitProps | null {
	const targetKind = nonEmptyString(props.kind);
	const targetMaxV =
		typeof props.max_voltage === 'number' && Number.isFinite(props.max_voltage)
			? props.max_voltage
			: undefined;
	const targetDc = props.is_dc === true;
	const targetCids = nonEmptyString(props.circuit_ids);

	let best: LowzoomLineCandidate | null = null;
	let bestScore = Number.POSITIVE_INFINITY;

	for (const cand of tile.lineGeoms) {
		if (cand.isDc !== targetDc) continue;
		if (
			targetMaxV !== undefined &&
			cand.maxVoltage !== undefined &&
			cand.maxVoltage !== targetMaxV
		) {
			continue;
		}
		if (targetKind && cand.kind && cand.kind !== targetKind) continue;

		const distSq = minTileDistSq(cand.lines, lx, ly);
		if (distSq > LOWZOOM_MATCH_MAX_DIST_SQ) continue;
		// Strongly prefer candidates sharing an explicit circuit_ids member with the clicked segment.
		const penalty = targetCids && !sharesCircuitId(targetCids, cand.circuitIds) ? 10 : 0;
		const score = distSq + penalty;
		if (score < bestScore) {
			bestScore = score;
			best = cand;
		}
	}

	if (!best) return null;
	return {
		osmType: 'W',
		osmId: best.osmId,
		circuit_rels: nonEmptyString(best.props.circuit_rels),
		grid_id: nonEmptyString(best.props.grid_id),
		circuit_ids: best.circuitIds,
		fullProps: best.props
	};
}

export async function hydrateFeatureFromTile(
	props: Record<string, unknown>,
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	signal?: AbortSignal,
	fallbackAnchorLngLat?: [number, number]
): Promise<HydratedCircuitProps | null> {
	const key = featureOsmKey(props);
	if (key) {
		return scanNearbyTiles(
			anchorLngLat,
			CIRCUIT_HYDRATION_ZOOM,
			tilesUrlTemplate,
			(tile) => {
				const candidates = tile.byOsmKey.get(key);
				return candidates ? pickBestCandidate(candidates, props) : null;
			},
			signal
		);
	}

	if (isConductorKind(props.kind)) {
		const primary = await scanNearbyTiles(
			anchorLngLat,
			LOWZOOM_HYDRATION_ZOOM,
			tilesUrlTemplate,
			(tile, lx, ly) => matchLowzoomLineCandidate(tile, lx, ly, props),
			signal
		);
		if (primary || !fallbackAnchorLngLat) return primary;
		if (
			fallbackAnchorLngLat[0] === anchorLngLat[0] &&
			fallbackAnchorLngLat[1] === anchorLngLat[1]
		) {
			return null;
		}
		return scanNearbyTiles(
			fallbackAnchorLngLat,
			LOWZOOM_HYDRATION_ZOOM,
			tilesUrlTemplate,
			(tile, lx, ly) => matchLowzoomLineCandidate(tile, lx, ly, props),
			signal
		);
	}

	return null;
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
		CIRCUIT_HYDRATION_ZOOM,
		tilesUrlTemplate,
		(tile) => {
			for (const entries of tile.byOsmKey.values()) {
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
	if (hydrated.fullProps && !featureOsmKey(props)) {
		return { ...hydrated.fullProps, ...props };
	}
	let next: Record<string, unknown> | null = null;
	if (hydrated.circuit_rels && !props.circuit_rels) {
		next = { ...props, circuit_rels: hydrated.circuit_rels };
	}
	if (hydrated.sub_solver && !props.sub_solver) {
		next = { ...(next ?? props), sub_solver: hydrated.sub_solver };
	}
	return next ?? props;
}
