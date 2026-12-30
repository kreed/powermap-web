import type { FilterSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { type CircuitSummary, isSolvedCircuitProps, parseCircuitSummaries } from '#lib/circuits.js';
import { isDataViewerFeature } from '#lib/data-viewer.js';

/** Minimum zoom at which live tiles emit full `circuit_rels` / `sub_solver` payloads. */
export const CIRCUIT_HYDRATION_ZOOM = 13;

export interface HydratedCircuitProps {
	circuit_rels?: string;
	sub_solver?: string;
	grid_id?: string;
	circuit_ids?: string;
}

type TileFeatureIndex = Map<string, HydratedCircuitProps[]>;

const HYDRATION_LAYERS = new Set(['power-point', 'power-line']);
const MAX_CACHED_TILES = 32;
const EDGE_FALLBACK_MARGIN = 0.18;

const tileCache = new Map<string, TileFeatureIndex>();
const inFlightTiles = new Map<string, Promise<TileFeatureIndex>>();
const utf8Decoder = new TextDecoder();

function readVarintBigInt(buf: Uint8Array, pos: number): [bigint, number] {
	let result = 0n;
	let shift = 0n;
	let i = pos;
	while (i < buf.length) {
		const b = buf[i++];
		result |= BigInt(b & 0x7f) << shift;
		if ((b & 0x80) === 0) break;
		shift += 7n;
	}
	return [result, i];
}

function readVarintNum(buf: Uint8Array, pos: number): [number, number] {
	let result = 0;
	let shift = 0;
	let i = pos;
	while (i < buf.length) {
		const b = buf[i++];
		if (shift < 28) {
			result |= (b & 0x7f) << shift;
		} else {
			result += (b & 0x7f) * 2 ** shift;
		}
		if ((b & 0x80) === 0) break;
		shift += 7;
	}
	return [result, i];
}

function skipField(buf: Uint8Array, pos: number, wireType: number): number {
	if (wireType === 0) {
		let i = pos;
		while (i < buf.length && (buf[i++] & 0x80) !== 0) {
			// advance past varint
		}
		return i;
	}
	if (wireType === 1) return pos + 8;
	if (wireType === 2) {
		const [len, next] = readVarintNum(buf, pos);
		return next + len;
	}
	if (wireType === 5) return pos + 4;
	return buf.length;
}

function decodeMvtValue(
	buf: Uint8Array,
	start: number,
	end: number
): string | number | boolean | null {
	let i = start;
	while (i < end) {
		const [tag, next] = readVarintNum(buf, i);
		i = next;
		const field = tag >>> 3;
		const wt = tag & 7;
		if (field === 1 && wt === 2) {
			const [len, s] = readVarintNum(buf, i);
			return utf8Decoder.decode(buf.subarray(s, s + len));
		}
		if (field === 2 && wt === 5) {
			return new DataView(buf.buffer, buf.byteOffset + i, 4).getFloat32(0, true);
		}
		if (field === 3 && wt === 1) {
			return new DataView(buf.buffer, buf.byteOffset + i, 8).getFloat64(0, true);
		}
		if (field === 4 && wt === 0) {
			const [raw] = readVarintBigInt(buf, i);
			const signed = raw >= 1n << 63n ? raw - (1n << 64n) : raw;
			return Number(signed);
		}
		if (field === 5 && wt === 0) {
			const [raw] = readVarintBigInt(buf, i);
			return Number(raw);
		}
		if (field === 6 && wt === 0) {
			const [raw] = readVarintBigInt(buf, i);
			const signed = (raw >> 1n) ^ -(raw & 1n);
			return Number(signed);
		}
		if (field === 7 && wt === 0) {
			const [raw] = readVarintNum(buf, i);
			return raw !== 0;
		}
		i = skipField(buf, i, wt);
	}
	return null;
}

/**
 * Lightweight zero-dependency MVT protobuf extractor that decodes only
 * `osm_type`, `osm_id`, `grid_id`, `circuit_ids`, `circuit_rels`, and `sub_solver`
 * from `power-point` and `power-line` layers, skipping geometry completely.
 */
export function parseHydrationMvt(buffer: ArrayBuffer): TileFeatureIndex {
	const buf = new Uint8Array(buffer);
	const index: TileFeatureIndex = new Map();
	let pos = 0;

	while (pos < buf.length) {
		const [tag, next] = readVarintNum(buf, pos);
		pos = next;
		const field = tag >>> 3;
		const wt = tag & 7;
		if (field !== 3 || wt !== 2) {
			pos = skipField(buf, pos, wt);
			continue;
		}
		const [layerLen, layerStart] = readVarintNum(buf, pos);
		const layerEnd = layerStart + layerLen;
		pos = layerEnd;

		let layerName = '';
		const keys: string[] = [];
		const values: Array<string | number | boolean | null> = [];
		const featureRanges: Array<[number, number]> = [];

		let li = layerStart;
		while (li < layerEnd) {
			const [ltag, lnext] = readVarintNum(buf, li);
			li = lnext;
			const lf = ltag >>> 3;
			const lwt = ltag & 7;
			if (lf === 1 && lwt === 2) {
				const [len, s] = readVarintNum(buf, li);
				layerName = utf8Decoder.decode(buf.subarray(s, s + len));
				li = s + len;
				if (!HYDRATION_LAYERS.has(layerName)) {
					break;
				}
			} else if (lf === 2 && lwt === 2) {
				const [len, s] = readVarintNum(buf, li);
				featureRanges.push([s, s + len]);
				li = s + len;
			} else if (lf === 3 && lwt === 2) {
				const [len, s] = readVarintNum(buf, li);
				keys.push(utf8Decoder.decode(buf.subarray(s, s + len)));
				li = s + len;
			} else if (lf === 4 && lwt === 2) {
				const [len, s] = readVarintNum(buf, li);
				values.push(decodeMvtValue(buf, s, s + len));
				li = s + len;
			} else {
				li = skipField(buf, li, lwt);
			}
		}

		if (!HYDRATION_LAYERS.has(layerName)) continue;

		const keyOsmType = keys.indexOf('osm_type');
		const keyOsmId = keys.indexOf('osm_id');
		const keyCircuitRels = keys.indexOf('circuit_rels');
		const keySubSolver = keys.indexOf('sub_solver');
		const keyGridId = keys.indexOf('grid_id');
		const keyCircuitIds = keys.indexOf('circuit_ids');

		if (keyOsmId < 0 || (keyCircuitRels < 0 && keySubSolver < 0)) continue;

		const defaultOsmType = layerName === 'power-line' ? 'W' : '';

		for (const [fStart, fEnd] of featureRanges) {
			let fi = fStart;
			let osmType = defaultOsmType;
			let osmId: number | null = null;
			let circuitRels: string | undefined;
			let subSolver: string | undefined;
			let gridId: string | undefined;
			let circuitIds: string | undefined;

			while (fi < fEnd) {
				const [ftag, fnext] = readVarintNum(buf, fi);
				fi = fnext;
				const ff = ftag >>> 3;
				const fwt = ftag & 7;
				if (ff === 2 && fwt === 2) {
					const [tlen, tStart] = readVarintNum(buf, fi);
					const tEnd = tStart + tlen;
					fi = tEnd;
					let ti = tStart;
					while (ti < tEnd) {
						const [ki, ti1] = readVarintNum(buf, ti);
						const [vi, ti2] = readVarintNum(buf, ti1);
						ti = ti2;
						if (ki === keyOsmId) {
							const v = values[vi];
							if (typeof v === 'number' && Number.isFinite(v)) osmId = v;
						} else if (ki === keyOsmType) {
							const v = values[vi];
							if (typeof v === 'string') osmType = v;
						} else if (ki === keyCircuitRels) {
							const v = values[vi];
							if (typeof v === 'string' && v.length > 0) circuitRels = v;
						} else if (ki === keySubSolver) {
							const v = values[vi];
							if (typeof v === 'string' && v.length > 0) subSolver = v;
						} else if (ki === keyGridId) {
							const v = values[vi];
							if (typeof v === 'string' && v.length > 0) gridId = v;
						} else if (ki === keyCircuitIds) {
							const v = values[vi];
							if (typeof v === 'string' && v.length > 0) circuitIds = v;
						}
					}
				} else {
					fi = skipField(buf, fi, fwt);
				}
			}

			if (osmId === null || (!circuitRels && !subSolver)) continue;
			const mapKey = `${osmType || 'W'}:${osmId}`;
			const entry: HydratedCircuitProps = {};
			if (circuitRels) entry.circuit_rels = circuitRels;
			if (subSolver) entry.sub_solver = subSolver;
			if (gridId) entry.grid_id = gridId;
			if (circuitIds) entry.circuit_ids = circuitIds;
			const bucket = index.get(mapKey);
			if (bucket) {
				bucket.push(entry);
			} else {
				index.set(mapKey, [entry]);
			}
		}
	}

	return index;
}

function featureOsmKey(props: Record<string, unknown>): string | null {
	const rawId = Number(props.osm_id);
	if (!Number.isFinite(rawId) || rawId === 0) return null;
	const osmType =
		typeof props.osm_type === 'string' && props.osm_type.length > 0 ? props.osm_type : 'W';
	return `${osmType}:${rawId}`;
}

function pickBestCandidate(
	candidates: readonly HydratedCircuitProps[],
	props: Record<string, unknown>
): HydratedCircuitProps | null {
	if (candidates.length === 0) return null;
	if (candidates.length === 1) return candidates[0];
	const targetCids = typeof props.circuit_ids === 'string' ? props.circuit_ids : undefined;
	if (targetCids) {
		const exactCids = candidates.find((c) => c.circuit_ids === targetCids);
		if (exactCids) return exactCids;
	}
	const targetGrid = typeof props.grid_id === 'string' ? props.grid_id : undefined;
	if (targetGrid) {
		const exactGrid = candidates.find((c) => c.grid_id === targetGrid);
		if (exactGrid) return exactGrid;
	}
	return candidates[0];
}

/**
 * Returns true if a live map feature is missing `circuit_rels` / `sub_solver`
 * that can be hydrated from a canonical z13+ `power-point` / `power-line` tile.
 */
export function needsCircuitHydration(props: Record<string, unknown>): boolean {
	if (
		isDataViewerFeature(props) ||
		isSolvedCircuitProps(props) ||
		props.kind === 'grid_seam' ||
		props.kind === 'qa_warning'
	) {
		return false;
	}
	if (!featureOsmKey(props)) return false;
	const hasCircuitIds = typeof props.circuit_ids === 'string' && props.circuit_ids.length > 0;
	const hasCircuitRels = typeof props.circuit_rels === 'string' && props.circuit_rels.length > 0;
	if (hasCircuitIds && !hasCircuitRels) return true;
	if (props.kind === 'substation') {
		const hasSubSolver = typeof props.sub_solver === 'string' && props.sub_solver.length > 0;
		if (!hasCircuitRels && !hasSubSolver) return true;
	}
	return false;
}

/**
 * Synchronously looks up canonical `circuit_rels` / `sub_solver` from already-loaded
 * `power-point` or `power-line` tiles in MapLibre's viewport cache.
 * Handles `power-polygon` deduplication at z13+ with zero network latency.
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
	const osmType =
		typeof props.osm_type === 'string' && props.osm_type.length > 0 ? props.osm_type : 'W';

	const filter = isLine
		? (['==', ['get', 'osm_id'], rawId] as const)
		: (['all', ['==', ['get', 'osm_type'], osmType], ['==', ['get', 'osm_id'], rawId]] as const);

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
		const circuitRels =
			typeof p.circuit_rels === 'string' && p.circuit_rels.length > 0 ? p.circuit_rels : undefined;
		const subSolver =
			typeof p.sub_solver === 'string' && p.sub_solver.length > 0 ? p.sub_solver : undefined;
		if (!circuitRels && !subSolver) continue;
		candidates.push({
			circuit_rels: circuitRels,
			sub_solver: subSolver,
			grid_id: typeof p.grid_id === 'string' ? p.grid_id : undefined,
			circuit_ids: typeof p.circuit_ids === 'string' ? p.circuit_ids : undefined
		});
	}
	return pickBestCandidate(candidates, props);
}

/**
 * Extracts a representative `[lng, lat]` on the feature's actual rendered geometry
 * (point coordinate for `Point`, nearest vertex to click for lines/polygons) so
 * low-zoom tile hydration resolves to the true z13 tile rather than a wide click offset.
 */
export function extractFeatureAnchor(
	geometry: GeoJSON.Geometry | null | undefined,
	fallback: [number, number]
): [number, number] {
	if (!geometry) return fallback;
	if (geometry.type === 'Point') {
		const [lng, lat] = geometry.coordinates;
		if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
		return fallback;
	}

	let best: [number, number] = fallback;
	let bestDistSq = Number.POSITIVE_INFINITY;
	const consider = (pt: GeoJSON.Position) => {
		const lng = pt[0];
		const lat = pt[1];
		if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
		const dx = lng - fallback[0];
		const dy = lat - fallback[1];
		const d2 = dx * dx + dy * dy;
		if (d2 < bestDistSq) {
			bestDistSq = d2;
			best = [lng, lat];
		}
	};

	if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
		for (const pt of geometry.coordinates) consider(pt);
	} else if (geometry.type === 'MultiLineString' || geometry.type === 'Polygon') {
		for (const ring of geometry.coordinates) {
			for (const pt of ring) consider(pt);
		}
	} else if (geometry.type === 'MultiPolygon') {
		for (const poly of geometry.coordinates) {
			for (const ring of poly) {
				for (const pt of ring) consider(pt);
			}
		}
	}
	return best;
}

function lngLatToTileFloat(
	lng: number,
	lat: number,
	z: number
): {
	x: number;
	y: number;
	fx: number;
	fy: number;
	n: number;
} {
	const n = 2 ** z;
	const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
	const latRad = (clampedLat * Math.PI) / 180;
	const xFloat = ((lng + 180) / 360) * n;
	const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
	const x = Math.floor(xFloat);
	const y = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));
	return {
		x: ((x % n) + n) % n,
		y,
		fx: xFloat - Math.floor(xFloat),
		fy: yFloat - Math.floor(yFloat),
		n
	};
}

function cacheTile(key: string, index: TileFeatureIndex): void {
	if (tileCache.has(key)) {
		tileCache.delete(key);
	} else if (tileCache.size >= MAX_CACHED_TILES) {
		const oldest = tileCache.keys().next().value;
		if (oldest !== undefined) tileCache.delete(oldest);
	}
	tileCache.set(key, index);
}

async function fetchParsedTile(
	tilesUrlTemplate: string,
	z: number,
	x: number,
	y: number,
	signal?: AbortSignal
): Promise<TileFeatureIndex> {
	const url = tilesUrlTemplate
		.replace('{z}', String(z))
		.replace('{x}', String(x))
		.replace('{y}', String(y));

	const cached = tileCache.get(url);
	if (cached) return cached;

	let pending = inFlightTiles.get(url);
	if (!pending) {
		pending = (async () => {
			const res = await fetch(url);
			if (!res.ok) return new Map();
			const buf = await res.arrayBuffer();
			const parsed = parseHydrationMvt(buf);
			cacheTile(url, parsed);
			return parsed;
		})().finally(() => {
			inFlightTiles.delete(url);
		});
		inFlightTiles.set(url, pending);
	}

	if (!signal) return pending;
	if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
	return new Promise<TileFeatureIndex>((resolve, reject) => {
		const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
		signal.addEventListener('abort', onAbort, { once: true });
		pending.then(
			(val) => {
				signal.removeEventListener('abort', onAbort);
				resolve(val);
			},
			(err) => {
				signal.removeEventListener('abort', onAbort);
				reject(err);
			}
		);
	});
}

/**
 * Fetches the canonical z13 tile at `anchorLngLat` (with nearest-edge neighbor
 * fallback for low-zoom coordinate quantization) and extracts `circuit_rels`
 * and `sub_solver` for the matching OSM feature.
 */
export async function hydrateFeatureFromTile(
	props: Record<string, unknown>,
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	signal?: AbortSignal
): Promise<HydratedCircuitProps | null> {
	const key = featureOsmKey(props);
	if (!key) return null;

	const { x, y, fx, fy, n } = lngLatToTileFloat(
		anchorLngLat[0],
		anchorLngLat[1],
		CIRCUIT_HYDRATION_ZOOM
	);

	const lookupInTile = async (tx: number, ty: number): Promise<HydratedCircuitProps | null> => {
		const wrappedX = ((tx % n) + n) % n;
		if (ty < 0 || ty >= n) return null;
		const index = await fetchParsedTile(
			tilesUrlTemplate,
			CIRCUIT_HYDRATION_ZOOM,
			wrappedX,
			ty,
			signal
		);
		const candidates = index.get(key);
		return candidates ? pickBestCandidate(candidates, props) : null;
	};

	const primary = await lookupInTile(x, y);
	if (primary) return primary;

	// Low-zoom (z5-z7) quantized point coordinates can sit up to ~300 m from truth;
	// if near a z13 tile boundary, check the closest neighboring tile(s).
	const dx = fx < EDGE_FALLBACK_MARGIN ? -1 : fx > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const dy = fy < EDGE_FALLBACK_MARGIN ? -1 : fy > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const neighbors: Array<[number, number]> = [];
	if (dx !== 0) neighbors.push([x + dx, y]);
	if (dy !== 0) neighbors.push([x, y + dy]);
	if (dx !== 0 && dy !== 0) neighbors.push([x + dx, y + dy]);

	for (const [nx, ny] of neighbors) {
		if (signal?.aborted) return null;
		const hit = await lookupInTile(nx, ny);
		if (hit) return hit;
	}
	return null;
}

/**
 * Fetches the canonical z13 tile at `anchorLngLat` and looks up a solved/mapped
 * circuit summary by `circuitId` (used when focusing a long corridor whose
 * fitted bbox stays below z13).
 */
export async function hydrateCircuitSummaryFromTile(
	circuitId: number,
	anchorLngLat: [number, number],
	tilesUrlTemplate: string,
	signal?: AbortSignal
): Promise<{ summary: CircuitSummary; parentProps: HydratedCircuitProps } | null> {
	const needle = `;${circuitId};`;
	const { x, y, fx, fy, n } = lngLatToTileFloat(
		anchorLngLat[0],
		anchorLngLat[1],
		CIRCUIT_HYDRATION_ZOOM
	);

	const scanTile = async (
		tx: number,
		ty: number
	): Promise<{ summary: CircuitSummary; parentProps: HydratedCircuitProps } | null> => {
		const wrappedX = ((tx % n) + n) % n;
		if (ty < 0 || ty >= n) return null;
		const index = await fetchParsedTile(
			tilesUrlTemplate,
			CIRCUIT_HYDRATION_ZOOM,
			wrappedX,
			ty,
			signal
		);
		for (const entries of index.values()) {
			for (const entry of entries) {
				if (!entry.circuit_rels) continue;
				if (entry.circuit_ids && !entry.circuit_ids.includes(needle)) continue;
				const match = parseCircuitSummaries(entry as unknown as Record<string, unknown>).find(
					(c) => c.id === circuitId
				);
				if (match) return { summary: match, parentProps: entry };
			}
		}
		return null;
	};

	const primary = await scanTile(x, y);
	if (primary) return primary;

	const dx = fx < EDGE_FALLBACK_MARGIN ? -1 : fx > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const dy = fy < EDGE_FALLBACK_MARGIN ? -1 : fy > 1 - EDGE_FALLBACK_MARGIN ? 1 : 0;
	const neighbors: Array<[number, number]> = [];
	if (dx !== 0) neighbors.push([x + dx, y]);
	if (dy !== 0) neighbors.push([x, y + dy]);
	if (dx !== 0 && dy !== 0) neighbors.push([x + dx, y + dy]);

	for (const [nx, ny] of neighbors) {
		if (signal?.aborted) return null;
		const hit = await scanTile(nx, ny);
		if (hit) return hit;
	}
	return null;
}

/** Merge hydrated `circuit_rels` / `sub_solver` onto a feature's property bag without clobbering existing fields. */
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
