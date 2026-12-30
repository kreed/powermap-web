import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import {
	anomalyKindLabel,
	type CircuitAnomaly,
	type CircuitEdge,
	edgeDisplayLabel,
	edgeLinkKindLabel,
	isBoundaryEdge
} from '#lib/circuits.js';
import { voltageTextColor } from '#lib/style/palette.js';

const JUNCTION_SOURCE_ID = 'graph_junctions_src';
const BARRIER_SOURCE_ID = 'graph_barriers_src';
const QA_SOURCE_ID = 'graph_qa_src';
const PULSE_SOURCE_ID = 'graph_pulse_src';
const LEADER_SOURCE_ID = 'graph_leader_src';

const CLUSTER_MAX_ZOOM = 14;

export const GRAPH_OVERLAY_INTERACTIVE_LAYERS = [
	'graph_junction_cluster',
	'graph_junction_point',
	'graph_barrier_point',
	'graph_qa_point'
] as const;

export interface GraphOverlayState {
	active: boolean;
	edges: readonly CircuitEdge[];
	anomalies: readonly CircuitAnomaly[];
	activeQaNodeId: number | null;
	hoveredCircuitId: number | null;
	hoveredJunctionEdgeId: number | null;
	isDarkBg: boolean;
}

export interface GraphOverlayCallbacks {
	onSelectEdge: (edgeId: number) => void;
	onSelectAnomaly: (nodeId: number) => void;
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

const EARTH_CIRCUMFERENCE_M_PER_PX = 156543.03392;

interface PendingPoint {
	edge: CircuitEdge;
	origin: [number, number];
	isBarrier: boolean;
}

/**
 * Fan out markers that share the exact same coordinate (e.g. multiple lines
 * terminating at a coarse substation centroid or a 3-way shared node) once
 * zoomed past `CLUSTER_MAX_ZOOM`, keeping a consistent screen-space separation
 * oriented toward each peer's bbox when possible.
 */
function layoutEdgePoints(
	edges: readonly CircuitEdge[],
	zoom: number
): {
	placed: Array<{
		edge: CircuitEdge;
		origin: [number, number];
		coord: [number, number];
		isBarrier: boolean;
		fanned: boolean;
	}>;
	hasCoincident: boolean;
} {
	const groups = new Map<string, PendingPoint[]>();
	for (const edge of edges) {
		const pts = edge.pts;
		if (!pts || pts.length === 0) continue;
		const isBarrier = isBoundaryEdge(edge.lk);
		for (const origin of pts) {
			const key = `${origin[0].toFixed(5)},${origin[1].toFixed(5)}`;
			const list = groups.get(key);
			const item: PendingPoint = { edge, origin, isBarrier };
			if (list) list.push(item);
			else groups.set(key, [item]);
		}
	}

	const placed: Array<{
		edge: CircuitEdge;
		origin: [number, number];
		coord: [number, number];
		isBarrier: boolean;
		fanned: boolean;
	}> = [];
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

function ensureGraphOverlayLayers(map: MapLibreMap): void {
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
		map.addSource(BARRIER_SOURCE_ID, {
			type: 'geojson',
			data: EMPTY_POINTS
		});
	}
	if (!map.getSource(QA_SOURCE_ID)) {
		map.addSource(QA_SOURCE_ID, {
			type: 'geojson',
			data: EMPTY_POINTS
		});
	}
	if (!map.getSource(PULSE_SOURCE_ID)) {
		map.addSource(PULSE_SOURCE_ID, {
			type: 'geojson',
			data: EMPTY_POINTS
		});
	}
	if (!map.getSource(LEADER_SOURCE_ID)) {
		map.addSource(LEADER_SOURCE_ID, {
			type: 'geojson',
			data: EMPTY_LINES
		});
	}

	if (!map.getLayer('graph_junction_leader')) {
		map.addLayer({
			id: 'graph_junction_leader',
			type: 'line',
			source: LEADER_SOURCE_ID,
			paint: {
				'line-width': 1.5,
				'line-color': ['case', ['==', ['get', 'isDark'], true], '#e5e5e5', '#525252'],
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
				'circle-radius': ['case', ['==', ['get', 'highlighted'], true], 8, 5.5],
				'circle-color': ['case', ['==', ['get', 'isDark'], true], '#171717', '#ffffff'],
				'circle-stroke-width': ['case', ['==', ['get', 'highlighted'], true], 3, 2.2],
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
			paint: {
				'text-color': '#171717'
			}
		});
	}

	if (!map.getLayer('graph_junction_point')) {
		map.addLayer({
			id: 'graph_junction_point',
			type: 'circle',
			source: JUNCTION_SOURCE_ID,
			filter: ['!', ['has', 'point_count']],
			paint: {
				'circle-radius': ['case', ['==', ['get', 'highlighted'], true], 8.5, 6],
				'circle-color': '#ffffff',
				'circle-stroke-width': ['case', ['==', ['get', 'highlighted'], true], 3.2, 2.4],
				'circle-stroke-color': [
					'case',
					['==', ['get', 'highlighted'], true],
					'#f59e0b',
					['coalesce', ['get', 'color'], '#f59e0b']
				]
			}
		});
	}

	if (!map.getLayer('graph_qa_ring')) {
		map.addLayer({
			id: 'graph_qa_ring',
			type: 'circle',
			source: QA_SOURCE_ID,
			paint: {
				'circle-radius': ['case', ['==', ['get', 'isActive'], true], 16, 11],
				'circle-color': '#f59e0b',
				'circle-opacity': ['case', ['==', ['get', 'isActive'], true], 0.32, 0.18]
			}
		});
	}

	if (!map.getLayer('graph_qa_point')) {
		map.addLayer({
			id: 'graph_qa_point',
			type: 'circle',
			source: QA_SOURCE_ID,
			paint: {
				'circle-radius': ['case', ['==', ['get', 'isActive'], true], 7.5, 5.5],
				'circle-color': '#f59e0b',
				'circle-stroke-width': 2,
				'circle-stroke-color': '#ffffff'
			}
		});
	}
}

export function syncGraphOverlay(
	map: MapLibreMap | null,
	styleLoaded: boolean,
	state: GraphOverlayState
): boolean {
	if (!map || !styleLoaded) return false;
	ensureGraphOverlayLayers(map);

	const jSrc = map.getSource(JUNCTION_SOURCE_ID) as GeoJSONSource | undefined;
	const bSrc = map.getSource(BARRIER_SOURCE_ID) as GeoJSONSource | undefined;
	const qSrc = map.getSource(QA_SOURCE_ID) as GeoJSONSource | undefined;
	const pSrc = map.getSource(PULSE_SOURCE_ID) as GeoJSONSource | undefined;
	const lSrc = map.getSource(LEADER_SOURCE_ID) as GeoJSONSource | undefined;
	if (!jSrc || !bSrc || !qSrc || !pSrc || !lSrc) return false;

	if (!state.active) {
		jSrc.setData(EMPTY_POINTS);
		bSrc.setData(EMPTY_POINTS);
		qSrc.setData(EMPTY_POINTS);
		pSrc.setData(EMPTY_POINTS);
		lSrc.setData(EMPTY_LINES);
		return false;
	}

	const junctionFeatures: PointFeatureCollection['features'] = [];
	const barrierFeatures: PointFeatureCollection['features'] = [];
	const pulseFeatures: PointFeatureCollection['features'] = [];
	const leaderFeatures: LineFeatureCollection['features'] = [];

	const { placed, hasCoincident } = layoutEdgePoints(state.edges, map.getZoom());

	for (const item of placed) {
		const { edge, origin, coord, isBarrier, fanned } = item;
		const highlighted =
			state.hoveredCircuitId === edge.id || state.hoveredJunctionEdgeId === edge.id;
		const pulsing = state.hoveredJunctionEdgeId === edge.id;
		const label = edgeDisplayLabel(edge);
		const color = voltageTextColor(edge.mv, false, state.isDarkBg) ?? '#f59e0b';
		const kindLabel = edgeLinkKindLabel(edge.lk, edge.it === true);

		const feature = {
			type: 'Feature' as const,
			geometry: { type: 'Point' as const, coordinates: coord },
			properties: {
				edgeId: edge.id,
				label,
				voltage: edge.v ?? '',
				kindLabel,
				isIntertie: edge.it === true,
				isDark: state.isDarkBg,
				highlighted,
				color
			}
		};
		if (isBarrier) {
			barrierFeatures.push(feature);
		} else {
			junctionFeatures.push(feature);
		}
		if (fanned) {
			leaderFeatures.push({
				type: 'Feature',
				geometry: { type: 'LineString', coordinates: [origin, coord] },
				properties: { isDark: state.isDarkBg }
			});
		}
		if (pulsing) {
			pulseFeatures.push({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: coord },
				properties: {}
			});
		}
	}

	const qaFeatures: PointFeatureCollection['features'] = [];
	for (const anom of state.anomalies) {
		if (!anom.pt) continue;
		qaFeatures.push({
			type: 'Feature',
			geometry: { type: 'Point', coordinates: anom.pt },
			properties: {
				nid: anom.nid,
				kind: anom.k,
				label: anomalyKindLabel(anom.k),
				isActive: state.activeQaNodeId === anom.nid
			}
		});
	}

	jSrc.setData({ type: 'FeatureCollection', features: junctionFeatures });
	bSrc.setData({ type: 'FeatureCollection', features: barrierFeatures });
	qSrc.setData({ type: 'FeatureCollection', features: qaFeatures });
	pSrc.setData({ type: 'FeatureCollection', features: pulseFeatures });
	lSrc.setData({ type: 'FeatureCollection', features: leaderFeatures });
	return hasCoincident;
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

	const presentLayers = () =>
		GRAPH_OVERLAY_INTERACTIVE_LAYERS.filter((id) => Boolean(map.getLayer(id)));

	const clearHover = () => {
		tooltip.remove();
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

		if (top.layer.id === 'graph_qa_point') {
			if (hoveredOverlayCircuitId !== null) {
				hoveredOverlayCircuitId = null;
				callbacks.onHoverCircuitId(null);
			}
			const label = typeof props.label === 'string' ? props.label : 'Issue';
			tooltip
				.setLngLat(coords)
				.setHTML(
					`<div style="font-size:11px;font-weight:500;padding:2px 4px">⚠ ${escapeHtml(label)}</div>`
				)
				.addTo(map);
			return;
		}

		const edgeId = Number(props.edgeId);
		if (Number.isFinite(edgeId) && edgeId !== 0 && hoveredOverlayCircuitId !== edgeId) {
			hoveredOverlayCircuitId = edgeId;
			callbacks.onHoverCircuitId(edgeId);
		}
		const label = typeof props.label === 'string' ? props.label : 'Connection';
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
		if (top.layer.id === 'graph_qa_point') {
			const nid = Number(props.nid);
			if (Number.isFinite(nid) && nid > 0) {
				callbacks.onSelectAnomaly(nid);
			}
			return;
		}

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
