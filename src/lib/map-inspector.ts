import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import type { CircuitSummary, SubstationSolverInfo } from '#lib/circuits.js';
import {
	isDataViewerFeature,
	type ParsedDataViewerFeature,
	parseDataViewerFeature
} from '#lib/data-viewer.js';
import { GRAPH_OVERLAY_INTERACTIVE_LAYERS } from '#lib/graph-overlay.js';
import { type GridSeamSummary, parseSeamFromTileProps } from '#lib/grids.js';
import { extractFeatureAnchor } from '#lib/mvt-hydrate.js';

export interface GridContextMeta {
	gridName?: string;
	collidingSeeds?: string[];
	seams?: GridSeamSummary[];
}

export interface SubstationRef {
	osmType: string;
	osmId: number;
	name?: string;
}

export type InspectedFeature =
	| {
			kind: 'osm';
			props: Record<string, unknown>;
			lngLat: [number, number];
			anchorLngLat?: [number, number];
	  }
	| {
			kind: 'circuit';
			circuit: CircuitSummary;
			lngLat: [number, number];
			gridContext?: GridContextMeta;
			substationRef?: SubstationRef;
			subSolver?: SubstationSolverInfo | null;
	  }
	| {
			kind: 'seam';
			seam: GridSeamSummary;
			lngLat: [number, number];
	  }
	| {
			kind: 'data_viewer';
			data: ParsedDataViewerFeature;
			lngLat: [number, number];
	  };

const HOVER_QUERY_MIN_INTERVAL_MS = 32;

/**
 * Wires hover cursor feedback and click-to-inspect feature selection onto a
 * MapLibre map, deduplicating overlapping layer hits for the same OSM object
 * (e.g. parallel line tracks or substation point + polygon) by keeping the
 * representation with richer properties.
 */
export function attachFeatureInspector(
	map: MapLibreMap,
	getLayerIds: () => readonly string[],
	onSelect: (features: InspectedFeature[]) => void
): () => void {
	let cachedInputIds: readonly string[] | null = null;
	let cachedPresentLayers: string[] = [];
	let cachedOverlayLayers: string[] | null = null;
	let styleDirty = true;

	const invalidateLayerCache = () => {
		styleDirty = true;
		cachedOverlayLayers = null;
	};

	const activeLayers = (): string[] => {
		const ids = getLayerIds();
		if (!styleDirty && ids === cachedInputIds) {
			return cachedPresentLayers;
		}
		cachedInputIds = ids;
		cachedPresentLayers = ids.filter((id) => map.getLayer(id));
		styleDirty = false;
		return cachedPresentLayers;
	};

	const hitsGraphOverlay = (point: MapMouseEvent['point']): boolean => {
		if (cachedOverlayLayers === null) {
			cachedOverlayLayers = GRAPH_OVERLAY_INTERACTIVE_LAYERS.filter((id) => map.getLayer(id));
		}
		return (
			cachedOverlayLayers.length > 0 &&
			map.queryRenderedFeatures(point, { layers: cachedOverlayLayers }).length > 0
		);
	};

	const setCursor = (next: string) => {
		const canvas = map.getCanvas();
		if (canvas.style.cursor !== next) {
			canvas.style.cursor = next;
		}
	};

	let pendingPoint: MapMouseEvent['point'] | null = null;
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	let hoverRafId: number | undefined;
	let lastHoverQueryMs = 0;

	const cancelPendingHover = () => {
		pendingPoint = null;
		if (hoverTimer !== undefined) {
			clearTimeout(hoverTimer);
			hoverTimer = undefined;
		}
		if (hoverRafId !== undefined) {
			cancelAnimationFrame(hoverRafId);
			hoverRafId = undefined;
		}
	};

	const runHoverCheck = () => {
		hoverRafId = undefined;
		const pt = pendingPoint;
		pendingPoint = null;
		if (!pt || map.isMoving()) return;
		lastHoverQueryMs = performance.now();

		if (hitsGraphOverlay(pt)) {
			setCursor('pointer');
			return;
		}
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) {
			setCursor('');
			return;
		}
		const features = map.queryRenderedFeatures(pt, { layers: presentLayers });
		setCursor(features.length ? 'pointer' : '');
	};

	const scheduleHoverCheck = () => {
		if (hoverRafId !== undefined || hoverTimer !== undefined) return;
		const waitMs = HOVER_QUERY_MIN_INTERVAL_MS - (performance.now() - lastHoverQueryMs);
		if (waitMs > 0) {
			hoverTimer = setTimeout(() => {
				hoverTimer = undefined;
				if (pendingPoint !== null) {
					hoverRafId = requestAnimationFrame(runHoverCheck);
				}
			}, waitMs);
		} else {
			hoverRafId = requestAnimationFrame(runHoverCheck);
		}
	};

	const onMouseMove = (e: MapMouseEvent) => {
		if (map.isMoving()) return;
		pendingPoint = e.point;
		scheduleHoverCheck();
	};

	const onClearHover = () => {
		cancelPendingHover();
		setCursor('');
	};

	const onClick = (e: MapMouseEvent) => {
		if (hitsGraphOverlay(e.point)) return;
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			onSelect([]);
			return;
		}

		const clickLngLat: [number, number] = [e.lngLat.lng, e.lngLat.lat];
		const byKey = new Map<string, { feature: InspectedFeature; propCount: number }>();

		for (const f of features) {
			const raw = (f.properties ?? {}) as Record<string, unknown>;
			const propCount = Object.keys(raw).length;
			const isSeamLayer = f.layer.id === 'grid_seam_point' || f.layer.id === 'grid_seam_line';

			let key: string;
			let inspected: InspectedFeature | null = null;

			if (isSeamLayer) {
				key = `seam:${raw.seed_a ?? ''}:${raw.seed_b ?? ''}:${raw.corridor_idx ?? 0}:${raw.hop_idx ?? 0}`;
				inspected = {
					kind: 'seam',
					seam: parseSeamFromTileProps(raw, clickLngLat),
					lngLat: clickLngLat
				};
			} else if (isDataViewerFeature(raw)) {
				const parsed = parseDataViewerFeature(raw);
				if (!parsed) continue;
				key = `dv:${parsed.datasetId}:${parsed.groupId || parsed.title || f.layer.id}`;
				inspected = { kind: 'data_viewer', data: parsed, lngLat: clickLngLat };
			} else {
				key = raw.osm_id
					? `${raw.osm_type ?? 'W'}:${raw.osm_id}`
					: `${f.layer.id}:${raw.kind ?? ''}:${raw.name ?? ''}`;
				inspected = {
					kind: 'osm',
					props: raw,
					lngLat: clickLngLat,
					anchorLngLat: extractFeatureAnchor(f.geometry, clickLngLat)
				};
			}

			const existing = byKey.get(key);
			if (!existing || propCount > existing.propCount) {
				byKey.set(key, { feature: inspected, propCount });
			}
		}

		onSelect(Array.from(byKey.values(), (entry) => entry.feature));
	};

	map.on('styledata', invalidateLayerCache);
	map.on('mousemove', onMouseMove);
	map.on('movestart', onClearHover);
	map.on('mouseout', onClearHover);
	map.on('click', onClick);

	return () => {
		cancelPendingHover();
		map.off('styledata', invalidateLayerCache);
		map.off('mousemove', onMouseMove);
		map.off('movestart', onClearHover);
		map.off('mouseout', onClearHover);
		map.off('click', onClick);
	};
}
