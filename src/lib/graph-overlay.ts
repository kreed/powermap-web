import type {
	ExpressionSpecification,
	GeoJSONSource,
	Map as MapLibreMap,
	MapMouseEvent
} from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import {
	type CircuitEdge,
	edgeDisplayLabel,
	edgeLinkKindLabel,
	isBoundaryEdge
} from '#lib/circuits.js';
import { formatVoltage, voltageTextColor } from '#lib/style/palette.js';
import { EARTH_CIRCUMFERENCE_M_PER_PX } from '#lib/style/power-layers.js';

const JUNCTION_SOURCE_ID = 'graph_junctions_src';
const BARRIER_SOURCE_ID = 'graph_barriers_src';
const PULSE_SOURCE_ID = 'graph_pulse_src';
const LEADER_SOURCE_ID = 'graph_leader_src';

const CLUSTER_MAX_ZOOM = 14;

export const GRAPH_OVERLAY_INTERACTIVE_LAYERS = [
	'graph_junction_cluster',
	'graph_junction_point',
	'graph_barrier_point'
] as const;

export interface GraphOverlayState {
	active: boolean;
	edges: readonly CircuitEdge[];
	isDarkBg: boolean;
}

export interface GraphOverlayCallbacks {
	onSelectEdge: (edgeId: number) => void;
	onHoverCircuitId: (circuitId: number | null) => void;
}

type PointFeatureCollection = {
	type: 'FeatureCollection';
	features: Array<{
		type: 'Feature';
		geometry: { type: 'Point'; coordinates: [number, number] };
		properties: Record<string, unknown>;
	}>;
};

type LineFeatureCollection = {
	type: 'FeatureCollection';
	features: Array<{
		type: 'Feature';
		geometry: { type: 'LineString'; coordinates: [number, number][] };
		properties: Record<string, unknown>;
	}>;
};

const EMPTY_POINTS: PointFeatureCollection = { type: 'FeatureCollection', features: [] };
const EMPTY_LINES: LineFeatureCollection = { type: 'FeatureCollection', features: [] };

interface PlacedEdgePoint {
	edge: CircuitEdge;
	origin: [number, number];
	coord: [number, number];
	isBarrier: boolean;
	fanned: boolean;
}

interface MapOverlayCache {
	sentinel: unknown;
	placed: PlacedEdgePoint[];
	hoveredCircuitId: number | null;
	hoveredJunctionEdgeId: number | null;
}

const cacheByMap = new WeakMap<MapLibreMap, MapOverlayCache>();

/**
 * Fan out markers that share the exact same coordinate (e.g. multiple lines
 * terminating at a coarse substation centroid or a 3-way shared node) once
 * zoomed past `CLUSTER_MAX_ZOOM`, keeping a consistent screen-space separation
 * oriented toward each peer's bbox when possible.
 */
function layoutEdgePoints(
	edges: readonly CircuitEdge[],
	zoom: number
): { placed: PlacedEdgePoint[]; hasCoincident: boolean } {
	const groups = new Map<
		string,
		Array<{ edge: CircuitEdge; origin: [number, number]; isBarrier: boolean }>
	>();
	for (const edge of edges) {
		const pts = edge.pts;
		if (!pts || pts.length === 0) continue;
		const isBarrier = isBoundaryEdge(edge.lk);
		for (const origin of pts) {
			const key = `${origin[0].toFixed(5)},${origin[1].toFixed(5)}`;
			const list = groups.get(key);
			const item = { edge, origin, isBarrier };
			if (list) list.push(item);
			else groups.set(key, [item]);
		}
	}

	const placed: PlacedEdgePoint[] = [];
	let hasCoincident = false;

	for (const items of groups.values()) {
		if (items.length === 1) {
			const it = items[0];
			placed.push({ ...it, coord: it.origin, fanned: false });
			continue;
		}
		hasCoincident = true;
		if (zoom <= CLUSTER_MAX_ZOOM) {
			for (const it of items) {
				placed.push({ ...it, coord: it.origin, fanned: false });
			}
			continue;
		}

		const [originLon, originLat] = items[0].origin;
		const cosLat = Math.max(0.1, Math.cos((originLat * Math.PI) / 180));
		const metersPerPx = (EARTH_CIRCUMFERENCE_M_PER_PX * cosLat) / 2 ** zoom;
		const radiusPx = items.length <= 3 ? 11 : Math.min(18, 9 + items.length * 1.4);
		const radiusM = radiusPx * metersPerPx;

		// Compute preferred bearing toward each peer's bbox midpoint
		const preferred = items.map((it) => {
			if (!it.edge.bbox) return null;
			const [w, s, e, n] = it.edge.bbox;
			const dx = ((w + e) / 2 - originLon) * cosLat;
			const dy = (s + n) / 2 - originLat;
			if (Math.hypot(dx, dy) < 1e-6) return null;
			return Math.atan2(dy, dx);
		});

		const minSep = (Math.PI * 2) / Math.max(items.length, 4);
		let anglesValid = preferred.every((a) => a !== null);
		if (anglesValid) {
			for (let i = 0; i < preferred.length && anglesValid; i++) {
				for (let j = i + 1; j < preferred.length; j++) {
					let diff = Math.abs((preferred[i] as number) - (preferred[j] as number));
					if (diff > Math.PI) diff = Math.PI * 2 - diff;
					if (diff < minSep) {
						anglesValid = false;
						break;
					}
				}
			}
		}

		const baseAngle = preferred.find((a) => a !== null) ?? Math.PI / 4;
		for (let i = 0; i < items.length; i++) {
			const it = items[i];
			const theta = anglesValid
				? (preferred[i] as number)
				: baseAngle + (i * Math.PI * 2) / items.length;
			const dLon = (radiusM * Math.cos(theta)) / (111320 * cosLat);
			const dLat = (radiusM * Math.sin(theta)) / 110574;
			placed.push({
				...it,
				coord: [originLon + dLon, originLat + dLat],
				fanned: true
			});
		}
	}

	return { placed, hasCoincident };
}

function ensureGraphOverlayLayers(map: MapLibreMap, isDarkBg: boolean): void {
	if (!map.getSource(JUNCTION_SOURCE_ID)) {
		map.addSource(JUNCTION_SOURCE_ID, {
			type: 'geojson',
			data: EMPTY_POINTS,
			cluster: true,
			clusterMaxZoom: CLUSTER_MAX_ZOOM,
			clusterRadius: 28
		});
	}
	if (!map.getSource(BARRIER_SOURCE_ID)) {
		map.addSource(BARRIER_SOURCE_ID, { type: 'geojson', data: EMPTY_POINTS });
	}
	if (!map.getSource(PULSE_SOURCE_ID)) {
		map.addSource(PULSE_SOURCE_ID, { type: 'geojson', data: EMPTY_POINTS });
	}
	if (!map.getSource(LEADER_SOURCE_ID)) {
		map.addSource(LEADER_SOURCE_ID, { type: 'geojson', data: EMPTY_LINES });
	}

	if (!map.getLayer('graph_junction_leader')) {
		map.addLayer({
			id: 'graph_junction_leader',
			type: 'line',
			source: LEADER_SOURCE_ID,
			paint: {
				'line-width': 1.5,
				'line-color': isDarkBg ? '#e5e5e5' : '#525252',
				'line-opacity': 0.55,
				'line-dasharray': [2, 2]
			}
		});
	}

	if (!map.getLayer('graph_junction_pulse_ring')) {
		map.addLayer({
			id: 'graph_junction_pulse_ring',
			type: 'circle',
			source: PULSE_SOURCE_ID,
			paint: {
				'circle-radius': 10,
				'circle-color': '#f59e0b',
				'circle-opacity': 0.25,
				'circle-stroke-width': 2,
				'circle-stroke-color': '#f59e0b',
				'circle-stroke-opacity': 0.75
			}
		});
	}

	if (!map.getLayer('graph_barrier_point')) {
		map.addLayer({
			id: 'graph_barrier_point',
			type: 'circle',
			source: BARRIER_SOURCE_ID,
			paint: {
				'circle-radius': 5.5,
				'circle-color': isDarkBg ? '#171717' : '#ffffff',
				'circle-stroke-width': 2.2,
				'circle-stroke-color': ['case', ['==', ['get', 'isIntertie'], true], '#6366f1', '#94a3b8'],
				'circle-opacity': 0.92
			}
		});
	}

	if (!map.getLayer('graph_junction_cluster')) {
		map.addLayer({
			id: 'graph_junction_cluster',
			type: 'circle',
			source: JUNCTION_SOURCE_ID,
			filter: ['has', 'point_count'],
			paint: {
				'circle-radius': ['step', ['get', 'point_count'], 10, 5, 12, 10, 14],
				'circle-color': '#f59e0b',
				'circle-stroke-width': 2,
				'circle-stroke-color': '#ffffff',
				'circle-opacity': 0.92
			}
		});
	}

	if (!map.getLayer('graph_junction_cluster_count')) {
		map.addLayer({
			id: 'graph_junction_cluster_count',
			type: 'symbol',
			source: JUNCTION_SOURCE_ID,
			filter: ['has', 'point_count'],
			layout: {
				'text-field': ['get', 'point_count_abbreviated'],
				'text-size': 10,
				'text-font': ['Noto Sans Bold'],
				'text-allow-overlap': true
			},
			paint: { 'text-color': '#171717' }
		});
	}

	if (!map.getLayer('graph_junction_point')) {
		map.addLayer({
			id: 'graph_junction_point',
			type: 'circle',
			source: JUNCTION_SOURCE_ID,
			filter: ['!', ['has', 'point_count']],
			paint: {
				'circle-radius': 6,
				'circle-color': '#ffffff',
				'circle-stroke-width': 2.4,
				'circle-stroke-color': ['coalesce', ['get', 'color'], '#f59e0b']
			}
		});
	}
}

function highlightMatchExpr(
	hoveredCircuitId: number | null,
	hoveredJunctionEdgeId: number | null
): ExpressionSpecification | null {
	const ids: number[] = [];
	if (hoveredCircuitId !== null) ids.push(hoveredCircuitId);
	if (hoveredJunctionEdgeId !== null && hoveredJunctionEdgeId !== hoveredCircuitId) {
		ids.push(hoveredJunctionEdgeId);
	}
	if (ids.length === 0) return null;
	if (ids.length === 1) return ['==', ['get', 'edgeId'], ids[0]];
	return ['in', ['get', 'edgeId'], ['literal', ids]];
}

function applyHoverPaint(
	map: MapLibreMap,
	hoveredCircuitId: number | null,
	hoveredJunctionEdgeId: number | null
): void {
	const hl = highlightMatchExpr(hoveredCircuitId, hoveredJunctionEdgeId);
	const pickNum = (on: number, off: number): number | ExpressionSpecification =>
		hl ? ['case', hl, on, off] : off;
	if (map.getLayer('graph_barrier_point')) {
		map.setPaintProperty('graph_barrier_point', 'circle-radius', pickNum(8, 5.5));
		map.setPaintProperty('graph_barrier_point', 'circle-stroke-width', pickNum(3, 2.2));
	}
	if (map.getLayer('graph_junction_point')) {
		const baseColor: ExpressionSpecification = ['coalesce', ['get', 'color'], '#f59e0b'];
		map.setPaintProperty('graph_junction_point', 'circle-radius', pickNum(8.5, 6));
		map.setPaintProperty('graph_junction_point', 'circle-stroke-width', pickNum(3.2, 2.4));
		map.setPaintProperty(
			'graph_junction_point',
			'circle-stroke-color',
			hl ? ['case', hl, '#f59e0b', baseColor] : baseColor
		);
	}
}

function syncPulseSource(
	map: MapLibreMap,
	placed: readonly PlacedEdgePoint[],
	hoveredJunctionEdgeId: number | null
): void {
	const pSrc = map.getSource(PULSE_SOURCE_ID) as GeoJSONSource | undefined;
	if (!pSrc) return;
	if (hoveredJunctionEdgeId === null || placed.length === 0) {
		pSrc.setData(EMPTY_POINTS);
		return;
	}
	const features: PointFeatureCollection['features'] = [];
	for (const item of placed) {
		if (item.edge.id === hoveredJunctionEdgeId) {
			features.push({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: item.coord },
				properties: {}
			});
		}
	}
	pSrc.setData({ type: 'FeatureCollection', features });
}

export function syncGraphOverlay(
	map: MapLibreMap | null,
	styleLoaded: boolean,
	state: GraphOverlayState
): boolean {
	if (!map || !styleLoaded) return false;
	ensureGraphOverlayLayers(map, state.isDarkBg);

	const jSrc = map.getSource(JUNCTION_SOURCE_ID) as GeoJSONSource | undefined;
	const bSrc = map.getSource(BARRIER_SOURCE_ID) as GeoJSONSource | undefined;
	const pSrc = map.getSource(PULSE_SOURCE_ID) as GeoJSONSource | undefined;
	const lSrc = map.getSource(LEADER_SOURCE_ID) as GeoJSONSource | undefined;
	if (!jSrc || !bSrc || !pSrc || !lSrc) return false;

	map.setPaintProperty(
		'graph_junction_leader',
		'line-color',
		state.isDarkBg ? '#e5e5e5' : '#525252'
	);
	map.setPaintProperty(
		'graph_barrier_point',
		'circle-color',
		state.isDarkBg ? '#171717' : '#ffffff'
	);

	const sentinel = map.getLayer('graph_junction_point');
	const prev = cacheByMap.get(map);
	const hoveredCircuitId = prev?.hoveredCircuitId ?? null;
	const hoveredJunctionEdgeId = prev?.hoveredJunctionEdgeId ?? null;

	if (!state.active) {
		jSrc.setData(EMPTY_POINTS);
		bSrc.setData(EMPTY_POINTS);
		pSrc.setData(EMPTY_POINTS);
		lSrc.setData(EMPTY_LINES);
		cacheByMap.set(map, { sentinel, placed: [], hoveredCircuitId, hoveredJunctionEdgeId });
		return false;
	}

	const junctionFeatures: PointFeatureCollection['features'] = [];
	const barrierFeatures: PointFeatureCollection['features'] = [];
	const leaderFeatures: LineFeatureCollection['features'] = [];

	const { placed, hasCoincident } = layoutEdgePoints(state.edges, map.getZoom());

	for (const { edge, origin, coord, isBarrier, fanned } of placed) {
		const feature = {
			type: 'Feature' as const,
			geometry: { type: 'Point' as const, coordinates: coord },
			properties: {
				edgeId: edge.id,
				label: edgeDisplayLabel(edge),
				voltage: edge.mv !== undefined && edge.mv > 0 ? formatVoltage(edge.mv) : '',
				kindLabel: edgeLinkKindLabel(edge.lk, edge.it === true),
				isIntertie: edge.it === true,
				color: voltageTextColor(edge.mv, edge.dc === true, state.isDarkBg)
			}
		};
		if (isBarrier) barrierFeatures.push(feature);
		else junctionFeatures.push(feature);

		if (fanned) {
			leaderFeatures.push({
				type: 'Feature',
				geometry: { type: 'LineString', coordinates: [origin, coord] },
				properties: {}
			});
		}
	}

	jSrc.setData({ type: 'FeatureCollection', features: junctionFeatures });
	bSrc.setData({ type: 'FeatureCollection', features: barrierFeatures });
	lSrc.setData({ type: 'FeatureCollection', features: leaderFeatures });

	cacheByMap.set(map, { sentinel, placed, hoveredCircuitId, hoveredJunctionEdgeId });
	applyHoverPaint(map, hoveredCircuitId, hoveredJunctionEdgeId);
	syncPulseSource(map, placed, hoveredJunctionEdgeId);
	return hasCoincident;
}

/**
 * Updates hover highlight styling via MapLibre paint expressions without calling `setData()`
 * on the clustered junction/barrier/leader sources.
 */
export function updateGraphOverlayHover(
	map: MapLibreMap | null,
	styleLoaded: boolean,
	hoveredCircuitId: number | null,
	hoveredJunctionEdgeId: number | null
): void {
	if (!map || !styleLoaded) return;
	const sentinel = map.getLayer('graph_junction_point');
	if (!sentinel) return;

	const prev = cacheByMap.get(map);
	const sameSentinel = prev?.sentinel === sentinel;
	const prevCircuitId = sameSentinel ? prev.hoveredCircuitId : null;
	const prevJunctionId = sameSentinel ? prev.hoveredJunctionEdgeId : null;
	const placed = sameSentinel ? prev.placed : [];

	if (
		sameSentinel &&
		prevCircuitId === hoveredCircuitId &&
		prevJunctionId === hoveredJunctionEdgeId
	) {
		return;
	}

	cacheByMap.set(map, { sentinel, placed, hoveredCircuitId, hoveredJunctionEdgeId });
	applyHoverPaint(map, hoveredCircuitId, hoveredJunctionEdgeId);
	if (!sameSentinel || prevJunctionId !== hoveredJunctionEdgeId) {
		syncPulseSource(map, placed, hoveredJunctionEdgeId);
	}
}

/** Update the subtle expanding sonar ring phase (0..1) on the hovered junction(s). */
export function setGraphJunctionPulsePhase(
	map: MapLibreMap | null,
	styleLoaded: boolean,
	phase: number
): void {
	if (!map || !styleLoaded || !map.getLayer('graph_junction_pulse_ring')) return;
	const t = Math.max(0, Math.min(1, phase));
	map.setPaintProperty('graph_junction_pulse_ring', 'circle-radius', 7 + t * 13);
	map.setPaintProperty('graph_junction_pulse_ring', 'circle-opacity', 0.3 * (1 - t));
	map.setPaintProperty('graph_junction_pulse_ring', 'circle-stroke-opacity', 0.85 * (1 - t));
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export function attachGraphOverlayInteractions(
	map: MapLibreMap,
	callbacks: GraphOverlayCallbacks
): () => void {
	const tooltip = new maplibregl.Popup({
		closeButton: false,
		closeOnClick: false,
		offset: 12,
		className: 'graph-overlay-tooltip'
	});
	let hoveredOverlayCircuitId: number | null = null;
	let hasOverlayHover = false;

	const presentLayers = () =>
		GRAPH_OVERLAY_INTERACTIVE_LAYERS.filter((id) => Boolean(map.getLayer(id)));

	const clearHover = () => {
		tooltip.remove();
		if (hasOverlayHover) {
			hasOverlayHover = false;
			if (map.getCanvas().style.cursor === 'pointer') {
				map.getCanvas().style.cursor = '';
			}
		}
		if (hoveredOverlayCircuitId !== null) {
			hoveredOverlayCircuitId = null;
			callbacks.onHoverCircuitId(null);
		}
	};

	const onMouseMove = (e: MapMouseEvent) => {
		const layers = presentLayers();
		if (layers.length === 0) return;
		const hits = map.queryRenderedFeatures(e.point, { layers });
		if (hits.length === 0) {
			clearHover();
			return;
		}
		hasOverlayHover = true;
		map.getCanvas().style.cursor = 'pointer';
		const top = hits[0];
		const props = (top.properties ?? {}) as Record<string, unknown>;
		const coords =
			top.geometry.type === 'Point'
				? (top.geometry.coordinates as [number, number])
				: ([e.lngLat.lng, e.lngLat.lat] as [number, number]);

		if (top.layer.id === 'graph_junction_cluster') {
			const count = Number(props.point_count) || 0;
			if (hoveredOverlayCircuitId !== null) {
				hoveredOverlayCircuitId = null;
				callbacks.onHoverCircuitId(null);
			}
			tooltip
				.setLngLat(coords)
				.setHTML(
					`<div style="font-size:11px;font-weight:500;padding:2px 4px">${count} junctions · click to zoom</div>`
				)
				.addTo(map);
			return;
		}

		const edgeId = Number(props.edgeId);
		if (Number.isFinite(edgeId) && edgeId !== 0 && hoveredOverlayCircuitId !== edgeId) {
			hoveredOverlayCircuitId = edgeId;
			callbacks.onHoverCircuitId(edgeId);
		}
		const label = typeof props.label === 'string' ? props.label : 'Path';
		const voltage = typeof props.voltage === 'string' && props.voltage ? ` · ${props.voltage}` : '';
		const prefix =
			top.layer.id === 'graph_barrier_point' ? `${props.kindLabel ?? 'Barrier'}: ` : '→ ';
		tooltip
			.setLngLat(coords)
			.setHTML(
				`<div style="font-size:11px;font-weight:500;padding:2px 4px">${escapeHtml(prefix + label + voltage)}</div>`
			)
			.addTo(map);
	};

	const onClick = (e: MapMouseEvent) => {
		const layers = presentLayers();
		if (layers.length === 0) return;
		const hits = map.queryRenderedFeatures(e.point, { layers });
		if (hits.length === 0) return;
		const top = hits[0];
		const props = (top.properties ?? {}) as Record<string, unknown>;

		if (top.layer.id === 'graph_junction_cluster') {
			const clusterId = Number(props.cluster_id);
			const src = map.getSource(JUNCTION_SOURCE_ID) as GeoJSONSource | undefined;
			if (src && Number.isFinite(clusterId) && top.geometry.type === 'Point') {
				const coords = top.geometry.coordinates as [number, number];
				void src.getClusterExpansionZoom(clusterId).then((zoom) => {
					map.easeTo({ center: coords, zoom: Math.max(zoom, 15), duration: 400 });
				});
			}
			return;
		}

		clearHover();
		const edgeId = Number(props.edgeId);
		if (Number.isFinite(edgeId) && edgeId !== 0) {
			callbacks.onSelectEdge(edgeId);
		}
	};

	map.on('mousemove', onMouseMove);
	map.on('mouseout', clearHover);
	map.on('click', onClick);

	return () => {
		clearHover();
		map.off('mousemove', onMouseMove);
		map.off('mouseout', clearHover);
		map.off('click', onClick);
	};
}
