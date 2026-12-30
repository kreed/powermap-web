<script module lang="ts">
export type MapTool = 'none' | 'history' | 'grid' | 'data';
</script>

<script lang="ts">
import { Columns2, Database, Filter, History, Upload, X } from '@lucide/svelte';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mode } from 'mode-watcher';
import { onMount, untrack } from 'svelte';
import { slide } from 'svelte/transition';
import {
	type AnomalyKind,
	anomalyToFeatureProps,
	type CircuitAnomaly,
	type CircuitBbox,
	type CircuitEdge,
	type CircuitSummary,
	edgeToCircuitProps,
	extractSolvedCircuitId,
	isQaWarningProps,
	isSolvedCircuitProps,
	parseCircuitAnomalies,
	parseCircuitEdges,
	parseCircuitSummaries,
	parseQaPoint,
	parseQaWayIds,
	summaryToCircuitProps,
	unionCircuitBboxes
} from '#lib/circuits.js';
import { config } from '#lib/config.js';
import {
	collectGlobalColorModes,
	collectGlobalFilters,
	type DatasetBbox,
	isDataViewerFeature,
	type LoadedDataset,
	parseDataViewerGeoJson,
	unionDatasetBboxes
} from '#lib/data-viewer.js';
import {
	attachGraphOverlayInteractions,
	type GraphOverlayState,
	setGraphJunctionPulsePhase,
	syncGraphOverlay
} from '#lib/graph-overlay.js';
import {
	collectViewportGrids,
	EMPTY_GRID_FILTER,
	type GridFilter,
	type GridSeamSummary,
	gridFiltersEqual,
	hasGridFilter,
	seamToFeatureProps,
	toggleIncludedGrid,
	type ViewportGrid
} from '#lib/grids.js';
import {
	loadPersistedShowComputed,
	resolveInitialBasemap,
	resolveInitialView,
	savePersistedBasemap,
	savePersistedShowComputed,
	writeMapHash
} from '#lib/location.js';
import {
	bindMapNavigation,
	currentMapView,
	ensureMapLibreWorker,
	isDarkBasemap,
	resolveBasemap,
	toAbsoluteUrl
} from '#lib/map.js';
import {
	attachMapOverlays,
	createFilterScheduler,
	createModeHandoff,
	HISTORY_CLICKABLE_LAYER_IDS
} from '#lib/map-overlays.js';
import {
	findLoadedCircuitMetadata,
	hydrateCircuitSummaryFromTile,
	hydrateFeatureFromTile,
	mergeHydratedProps,
	needsCircuitHydration
} from '#lib/mvt-hydrate.js';
import { type BasemapId, getBasemapStyle, type ImageryMode } from '#lib/style/basemaps.js';
import {
	type DataViewerHighlightItem,
	getDataViewerClickableLayerIds,
	syncDataViewerOverlay
} from '#lib/style/data-viewer-layers.js';
import {
	CLICKABLE_LAYER_IDS,
	HISTORY_LAYER_PREFIX,
	HISTORY_MIN_TS,
	HISTORY_SOURCE_ID,
	type LayerVisibility,
	POWER_LINE_LAYERS,
	setPowerCircuitHoverHighlight,
	updatePowerGridHighlight,
	updatePowerParallax,
	updatePowerSeamVisibility
} from '#lib/style/power-layers.js';
import DataViewerBar from './DataViewerBar.svelte';
import FeaturePopup, {
	attachFeatureInspector,
	type InspectedFeature
} from './FeaturePopup.svelte';
import GridFilterBar from './GridFilterBar.svelte';
import HistoryBar from './HistoryBar.svelte';
import MapAttribution from './MapAttribution.svelte';
import MapControls from './MapControls.svelte';
import SplitDivider from './SplitDivider.svelte';

interface Props {
	initialTool?: MapTool;
}

let { initialTool = 'none' }: Props = $props();

const nowTs = Math.floor(Date.now() / 1000);
const defaultSplitLeftTs = Math.floor(Date.UTC(2015, 0, 1) / 1000);

let activeTool = $state<MapTool>(untrack(() => initialTool));
let showComputed = $state(untrack(() => initialTool === 'grid' || loadPersistedShowComputed()));
let imagery = $state<ImageryMode>(resolveInitialBasemap());
let splitView = $state(false);
let splitPercent = $state(50);

// History tool state
let leftTs = $state<number | null>(HISTORY_MIN_TS);
let rightTs = $state<number | null>(null); // null = Live tiles (Today)

// Grid filter tool state
let leftGrid = $state<GridFilter>(EMPTY_GRID_FILTER);
let rightGrid = $state<GridFilter>(EMPTY_GRID_FILTER);
let viewportGrids = $state<ViewportGrid[]>([]);

// Data viewer tool state (only appears in toolbar once at least one dataset is loaded)
let datasets = $state<LoadedDataset[]>([]);
let dataColorModeId = $state<string | null>(null);
let hiddenDataCategories = $state<Set<string>>(new Set());
let activeDataFilterIds = $state<Set<string>>(new Set());
let showDataLabels = $state(true);
let dragDepth = $state(0);
let dataDropError = $state<string | null>(null);
let nextFallbackColorIdx = 0;

const toolTabs = $derived.by(() => {
	const tabs: Array<{ id: Exclude<MapTool, 'none'>; label: string; icon: typeof History }> = [
		{ id: 'history', label: 'History', icon: History }
	];
	if (showComputed) {
		tabs.push({ id: 'grid', label: 'Grid Filter', icon: Filter });
	}
	if (datasets.length > 0) {
		tabs.push({
			id: 'data',
			label: datasets.length > 1 ? `Data (${datasets.length})` : 'Data',
			icon: Database
		});
	}
	return tabs;
});

const globalColorModes = $derived(collectGlobalColorModes(datasets));
const globalDataFilters = $derived(collectGlobalFilters(datasets));
const effectiveDataColorModeId = $derived(
	globalColorModes.some((m) => m.id === dataColorModeId)
		? dataColorModeId
		: (globalColorModes[0]?.id ?? null)
);

const dataOverlayLabel = $derived.by(() => {
	const visible = datasets.filter((d) => d.visible);
	if (visible.length === 0) return 'Data (hidden)';
	if (visible.length === 1) return visible[0].name;
	return `${visible.length} datasets`;
});

const visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let selectedFeatures = $state<InspectedFeature[]>([]);
let selectedPane = $state<'left' | 'right'>('left');
let hydratingCircuits = $state(false);
let hydrateAbortController: AbortController | null = null;
let circuitReturnStack = $state<InspectedFeature[][]>([]);
let hoveredCircuitId = $state<number | null>(null);
let hoveredJunctionEdge = $state<CircuitEdge | null>(null);

const activeCircuitIds = $derived.by(() => {
	const ids: number[] = [];
	for (const f of selectedFeatures) {
		const solvedId = extractSolvedCircuitId(f.props);
		if (solvedId !== null) {
			ids.push(solvedId);
			continue;
		}
		if (f.props.kind === 'grid_seam') {
			const cid = Number(f.props.circuit_id);
			if (Number.isFinite(cid) && cid !== 0) ids.push(cid);
		}
	}
	return Array.from(new Set(ids));
});

const highlightedCircuitIds = $derived(
	hoveredCircuitId !== null && !activeCircuitIds.includes(hoveredCircuitId)
		? [...activeCircuitIds, hoveredCircuitId]
		: activeCircuitIds
);

const highlightedWayIds = $derived.by(() => {
	if (selectedFeatures.length !== 1) return [];
	const p = selectedFeatures[0].props;
	return isQaWarningProps(p) ? parseQaWayIds(p) : [];
});

const canZoomSelectedBbox = $derived(
	selectedFeatures.some(
		(f) =>
			isSolvedCircuitProps(f.props) ||
			isQaWarningProps(f.props) ||
			f.props.kind === 'grid_seam'
	)
);

const focusedGraphOverlayState = $derived.by<GraphOverlayState>(() => {
	const empty: GraphOverlayState = {
		active: false,
		edges: [],
		anomalies: [],
		activeQaNodeId: null,
		hoveredCircuitId: null,
		hoveredJunctionEdgeId: null,
		isDarkBg
	};
	if (!showComputed || selectedFeatures.length !== 1) return empty;
	const p = selectedFeatures[0].props;
	if (isSolvedCircuitProps(p)) {
		return {
			active: true,
			edges: parseCircuitEdges(p.circuit_edges),
			anomalies: parseCircuitAnomalies(p.circuit_anomalies),
			activeQaNodeId: null,
			hoveredCircuitId,
			hoveredJunctionEdgeId: hoveredJunctionEdge?.id ?? null,
			isDarkBg
		};
	}
	if (p.kind === 'substation' && hoveredJunctionEdge) {
		return {
			active: true,
			edges: [hoveredJunctionEdge],
			anomalies: [],
			activeQaNodeId: null,
			hoveredCircuitId,
			hoveredJunctionEdgeId: hoveredJunctionEdge.id,
			isDarkBg
		};
	}
	if (isQaWarningProps(p)) {
		const nid = Number(p.qa_node_id);
		const pt = parseQaPoint(p);
		const ways = parseQaWayIds(p);
		const k = (typeof p.qa_kind === 'string' ? p.qa_kind : 'voltage_mismatch') as AnomalyKind;
		const anomalies: CircuitAnomaly[] =
			Number.isFinite(nid) && nid > 0 && pt
				? [{ nid, k, pt, ...(ways.length > 0 ? { w: ways } : {}) }]
				: [];
		return {
			active: anomalies.length > 0,
			edges: [],
			anomalies,
			activeQaNodeId: Number.isFinite(nid) && nid > 0 ? nid : null,
			hoveredCircuitId: null,
			hoveredJunctionEdgeId: null,
			isDarkBg
		};
	}
	return empty;
});

const dataViewerHighlight = $derived.by<DataViewerHighlightItem[]>(() => {
	const items: DataViewerHighlightItem[] = [];
	for (const f of selectedFeatures) {
		if (
			typeof f.props._dv_dataset_id === 'string' &&
			typeof f.props._dv_group === 'string'
		) {
			items.push({
				datasetId: f.props._dv_dataset_id,
				groupId: f.props._dv_group
			});
		}
	}
	return items;
});

let wrapperEl: HTMLElement | undefined;
let container: HTMLDivElement | undefined;
let compareContainer = $state<HTMLDivElement | undefined>(undefined);
let navControlContainer: HTMLDivElement | undefined;

function createPaneRuntime() {
	let map: maplibregl.Map | undefined;
	let styleLoaded = false;
	let styleVersion = $state(0);
	let mountedBasemap: BasemapId | undefined;
	const handoff = createModeHandoff();
	const filterScheduler = createFilterScheduler(() => map);

	return {
		get map() {
			return map;
		},
		set map(v: maplibregl.Map | undefined) {
			map = v;
		},
		get styleLoaded() {
			return styleLoaded;
		},
		set styleLoaded(v: boolean) {
			styleLoaded = v;
		},
		get styleVersion() {
			return styleVersion;
		},
		bumpStyleVersion() {
			styleVersion += 1;
		},
		get mountedBasemap() {
			return mountedBasemap;
		},
		set mountedBasemap(v: BasemapId | undefined) {
			mountedBasemap = v;
		},
		handoff,
		filterScheduler,
		switchBasemap(next: BasemapId) {
			if (map && next !== mountedBasemap) {
				mountedBasemap = next;
				styleLoaded = false;
				map.setStyle(getBasemapStyle(next));
			}
		},
		syncGridHighlight(
			filter: GridFilter,
			dark: boolean,
			circuitIds: readonly number[],
			wayIds: readonly number[] = []
		) {
			void styleVersion;
			if (!map || !styleLoaded || !map.getSource('power')) return;
			updatePowerGridHighlight(map, filter, dark, circuitIds, wayIds);
		},
		syncSeamVisibility(visible: boolean) {
			void styleVersion;
			if (!map || !styleLoaded || !map.getSource('power')) return;
			updatePowerSeamVisibility(map, visible);
		},
		setCircuitHoverHighlight(circuitId: number | null, dark: boolean) {
			void styleVersion;
			if (!map || !styleLoaded || !map.getSource('power')) return;
			setPowerCircuitHoverHighlight(map, circuitId, dark);
		},
		syncTimeFilter(ts: number | null) {
			void styleVersion;
			if (ts === null) {
				filterScheduler.cancel();
				return;
			}
			if (!map?.getSource(HISTORY_SOURCE_ID)) return;
			filterScheduler.schedule(ts);
		},
		teardown() {
			handoff.cancel();
			filterScheduler.cancel();
			map?.remove();
			map = undefined;
			styleLoaded = false;
			mountedBasemap = undefined;
		}
	};
}

const mainPane = createPaneRuntime();
const comparePane = createPaneRuntime();

const basemap = $derived<BasemapId>(resolveBasemap(imagery, mode.current));
const isDarkBg = $derived(isDarkBasemap(basemap));

// Primary (base) map shows the sole view when unsplit, or the Right half when split.
const mainTs = $derived<number | null>(
	activeTool === 'history' ? (splitView ? rightTs : leftTs) : null
);
const compareTs = $derived<number | null>(activeTool === 'history' ? leftTs : null);
const mainIsLive = $derived(mainTs === null);
const compareIsLive = $derived(compareTs === null);

const mainGridFilter = $derived<GridFilter>(
	activeTool === 'grid' ? (splitView ? rightGrid : leftGrid) : EMPTY_GRID_FILTER
);
const compareGridFilter = $derived<GridFilter>(
	activeTool === 'grid' ? leftGrid : EMPTY_GRID_FILTER
);

const activePopupGridIds = $derived<readonly string[]>(
	activeTool === 'grid'
		? splitView && selectedPane === 'right'
			? rightGrid.include
			: leftGrid.include
		: []
);
const inspectedPaneIsLive = $derived(
	splitView && selectedPane === 'left' ? compareIsLive : mainIsLive
);

function cancelCircuitHydration() {
	if (hydrateAbortController) {
		hydrateAbortController.abort();
		hydrateAbortController = null;
	}
	hydratingCircuits = false;
}

function hydrateSelectedFeatures(
	map: maplibregl.Map | undefined,
	features: InspectedFeature[],
	isLive: boolean
): InspectedFeature[] {
	cancelCircuitHydration();
	if (!isLive || features.length === 0) return features;

	// Step 1: synchronous in-memory lookup from loaded power-point / power-line source tiles
	// (resolves deduplicated power-polygon clicks at z13+ in <1 ms with zero network latency).
	const synced = features.map((f) => {
		if (!needsCircuitHydration(f.props)) return f;
		const loaded = findLoadedCircuitMetadata(map, f.props);
		return loaded ? { ...f, props: mergeHydratedProps(f.props, loaded) } : f;
	});

	// Step 2: async z13 tile fetch for low-zoom clicks or off-screen polygon polylabels.
	const pendingIndices: number[] = [];
	for (let i = 0; i < synced.length; i++) {
		if (needsCircuitHydration(synced[i].props)) {
			pendingIndices.push(i);
		}
	}
	if (pendingIndices.length === 0) return synced;

	const controller = new AbortController();
	hydrateAbortController = controller;
	hydratingCircuits = true;
	const tilesUrl = toAbsoluteUrl(config.tilesUrl);

	void Promise.all(
		pendingIndices.map(async (idx) => {
			const feat = synced[idx];
			const hydrated = await hydrateFeatureFromTile(
				feat.props,
				feat.anchorLngLat ?? feat.lngLat,
				tilesUrl,
				controller.signal
			);
			return { idx, hydrated };
		})
	)
		.then((results) => {
			if (controller.signal.aborted || hydrateAbortController !== controller) return;
			hydrateAbortController = null;
			hydratingCircuits = false;
			let changed = false;
			const next = [...selectedFeatures];
			for (const { idx, hydrated } of results) {
				if (!hydrated || idx >= next.length) continue;
				const merged = mergeHydratedProps(next[idx].props, hydrated);
				if (merged !== next[idx].props) {
					next[idx] = { ...next[idx], props: merged };
					changed = true;
				}
			}
			if (changed) {
				selectedFeatures = next;
			}
		})
		.catch(() => {
			if (hydrateAbortController === controller) {
				hydrateAbortController = null;
				hydratingCircuits = false;
			}
		});

	return synced;
}

function wirePaneInspector(
	map: maplibregl.Map,
	isLivePane: () => boolean,
	hasDataOverlay: () => boolean,
	resolvePane: () => 'left' | 'right'
) {
	attachFeatureInspector(
		map,
		() => {
			const baseLayers = isLivePane() ? CLICKABLE_LAYER_IDS : HISTORY_CLICKABLE_LAYER_IDS;
			if (hasDataOverlay()) {
				return [...getDataViewerClickableLayerIds(datasets), ...baseLayers];
			}
			return baseLayers;
		},
		(features) => {
			circuitReturnStack = [];
			hoveredCircuitId = null;
			hoveredJunctionEdge = null;
			selectedPane = resolvePane();
			selectedFeatures = hydrateSelectedFeatures(map, features, isLivePane());
		}
	);
}

function enrichGridContext(
	props: Record<string, unknown>,
	gridId: string | undefined
): Record<string, unknown> {
	if (!gridId || props.grid_colliding_seeds) return props;
	const info = viewportGrids.find((g) => g.id === gridId);
	if (!info) return props;
	if (!props.grid_name && info.name) props.grid_name = info.name;
	if (info.collidingSeeds.length > 1) {
		props.grid_colliding_seeds = `;${info.collidingSeeds.join(';')};`;
	}
	if (info.seams.length > 0) {
		props.grid_seams = JSON.stringify(
			info.seams.map((s) => ({
				a: s.seedA,
				b: s.seedB,
				k: s.elementKind,
				r: s.reason,
				lat: s.lat,
				lon: s.lon,
				bbox: s.bbox,
				...(s.circuitId !== undefined ? { cid: s.circuitId } : {}),
				...(s.osmType ? { ot: s.osmType } : {}),
				...(s.osmId !== undefined ? { oid: s.osmId } : {}),
				...(s.label ? { l: s.label } : {})
			}))
		);
	}
	return props;
}

function handleViewCircuits(
	circuits: readonly CircuitSummary[],
	parentProps?: Record<string, unknown>
) {
	if (circuits.length === 0) return;
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	if (selectedFeatures.length > 0) {
		circuitReturnStack = [...circuitReturnStack, selectedFeatures];
	}
	const lngLat = selectedFeatures[0]?.lngLat ?? [0, 0];
	selectedFeatures = circuits.map((c) => ({
		props: enrichGridContext(summaryToCircuitProps(c, parentProps), c.g),
		lngLat
	}));
	const bbox = unionCircuitBboxes(
		circuits.map((c) => c.bbox).filter((b): b is CircuitBbox => b !== undefined)
	);
	if (bbox) {
		handleZoomToBbox(bbox);
	}
}

function findRenderedCircuitProps(
	circuitId: number,
	preferSubstation = false
): Record<string, unknown> | null {
	const map = mainPane.map;
	if (!map || !mainPane.styleLoaded || !map.getSource('power')) return null;
	const needle = `;${circuitId};`;
	const scan = (
		features: Array<{ properties?: Record<string, unknown> | null }>
	): Record<string, unknown> | null => {
		for (const feat of features) {
			const p = feat.properties as Record<string, unknown> | null | undefined;
			if (!p || typeof p.circuit_ids !== 'string' || !p.circuit_ids.includes(needle)) {
				continue;
			}
			const match = parseCircuitSummaries(p).find((c) => c.id === circuitId);
			if (match) {
				return enrichGridContext(summaryToCircuitProps(match, p), match.g);
			}
		}
		return null;
	};

	const subLayers = ['substation_point', 'substation_fill'];
	const lineLayers = POWER_LINE_LAYERS.map((l) => l.id);
	const orderedLayers = (
		preferSubstation ? [...subLayers, ...lineLayers] : [...lineLayers, ...subLayers]
	).filter((id) => map.getLayer(id));
	if (orderedLayers.length > 0) {
		const hit = scan(map.queryRenderedFeatures({ layers: orderedLayers }));
		if (hit) return hit;
	}
	const orderedSources = preferSubstation
		? (['power-point', 'power-polygon', 'power-line'] as const)
		: (['power-line', 'power-polygon', 'power-point'] as const);
	for (const sourceLayer of orderedSources) {
		const hit = scan(map.querySourceFeatures('power', { sourceLayer }));
		if (hit) return hit;
	}
	return null;
}

function findRenderedSubstationProps(
	osmType: string,
	osmId: number
): Record<string, unknown> | null {
	const map = mainPane.map;
	if (!map || !mainPane.styleLoaded || !map.getSource('power')) return null;
	let best: Record<string, unknown> | null = null;
	const scan = (features: Array<{ properties?: Record<string, unknown> | null }>) => {
		for (const feat of features) {
			const p = feat.properties as Record<string, unknown> | null | undefined;
			if (
				p?.kind !== 'substation' ||
				p.osm_type !== osmType ||
				Number(p.osm_id) !== osmId
			) {
				continue;
			}
			if (!best || Object.keys(p).length > Object.keys(best).length) {
				best = { ...p };
			}
		}
	};

	const layers = ['substation_point', 'substation_fill', 'substation_outline'].filter((id) =>
		map.getLayer(id)
	);
	if (layers.length > 0) {
		scan(map.queryRenderedFeatures({ layers }));
		if (best) return best;
	}
	for (const sourceLayer of ['power-point', 'power-polygon']) {
		scan(map.querySourceFeatures('power', { sourceLayer }));
	}
	return best;
}

function handleOpenSubstation(
	osmType: string,
	osmId: number,
	bbox?: CircuitBbox | null
) {
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	const lngLat: [number, number] = bbox
		? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]
		: (selectedFeatures[0]?.lngLat ?? [0, 0]);
	const found = findRenderedSubstationProps(osmType, osmId);
	if (found) {
		if (selectedFeatures.length > 0) {
			circuitReturnStack = [...circuitReturnStack, selectedFeatures];
		}
		selectedFeatures = hydrateSelectedFeatures(
			mainPane.map,
			[{ props: found, lngLat }],
			mainIsLive
		);
		const map = mainPane.map;
		if (map && bbox && !map.getBounds().contains(lngLat)) {
			handleZoomToBbox(bbox);
		}
		return;
	}
	const map = mainPane.map;
	if (!map || !bbox) return;
	handleZoomToBbox(bbox);
	map.once('idle', () => {
		const loaded = findRenderedSubstationProps(osmType, osmId);
		if (!loaded) return;
		if (selectedFeatures.length > 0) {
			circuitReturnStack = [...circuitReturnStack, selectedFeatures];
		}
		selectedFeatures = hydrateSelectedFeatures(
			mainPane.map,
			[{ props: loaded, lngLat }],
			mainIsLive
		);
	});
}

function handleLocateEdge(edge: CircuitEdge) {
	const map = mainPane.map;
	if (!map) return;
	const pts = edge.pts;
	if (pts && pts.length === 1) {
		map.flyTo({ center: pts[0], zoom: Math.max(map.getZoom(), 16.5), duration: 500 });
		return;
	}
	if (pts && pts.length > 1) {
		let minLon = Number.POSITIVE_INFINITY;
		let minLat = Number.POSITIVE_INFINITY;
		let maxLon = Number.NEGATIVE_INFINITY;
		let maxLat = Number.NEGATIVE_INFINITY;
		for (const [lon, lat] of pts) {
			if (lon < minLon) minLon = lon;
			if (lat < minLat) minLat = lat;
			if (lon > maxLon) maxLon = lon;
			if (lat > maxLat) maxLat = lat;
		}
		map.fitBounds(
			[
				[minLon, minLat],
				[maxLon, maxLat]
			],
			{ padding: 100, maxZoom: 17, duration: 500 }
		);
		return;
	}
	if (edge.bbox) {
		handleZoomToBbox(edge.bbox);
	}
}

function handleFocusConnection(edge: CircuitEdge) {
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	const lngLat: [number, number] = edge.pts?.[0]
		? edge.pts[0]
		: edge.bbox
			? [(edge.bbox[0] + edge.bbox[2]) / 2, (edge.bbox[1] + edge.bbox[3]) / 2]
			: (selectedFeatures[0]?.lngLat ?? [0, 0]);

	if (selectedFeatures.length > 0) {
		circuitReturnStack = [...circuitReturnStack, selectedFeatures];
	}
	const isBus = edge.k === 'synthetic_bus_fine' || edge.k === 'synthetic_bus_coarse';
	const mergeBusSubRef = (p: Record<string, unknown>): Record<string, unknown> => {
		if (isBus && edge.st && edge.sid !== undefined && !p.substation_osm_id) {
			return { ...p, substation_osm_type: edge.st, substation_osm_id: edge.sid };
		}
		return p;
	};
	const hydrated = findRenderedCircuitProps(edge.id, isBus);
	const props = mergeBusSubRef(hydrated ?? enrichGridContext(edgeToCircuitProps(edge), edge.g));
	selectedFeatures = [{ props, lngLat }];

	const map = mainPane.map;
	if (!map) return;

	if (edge.bbox) {
		handleZoomToBbox(edge.bbox);
	} else if (edge.pts?.[0]) {
		map.flyTo({ center: edge.pts[0], zoom: Math.max(map.getZoom(), 15), duration: 500 });
	}

	if (!hydrated) {
		const targetId = edge.id;
		const anchor = edge.pts?.[0] ?? lngLat;
		map.once('idle', () => {
			if (
				selectedFeatures.length !== 1 ||
				extractSolvedCircuitId(selectedFeatures[0].props) !== targetId
			) {
				return;
			}
			const loaded = findRenderedCircuitProps(targetId, isBus);
			if (loaded) {
				selectedFeatures = [
					{ props: mergeBusSubRef(loaded), lngLat: selectedFeatures[0].lngLat }
				];
				return;
			}
			// Long corridors fit below z13 where tiles omit circuit_rels; hydrate from z13 tile.
			void hydrateCircuitSummaryFromTile(
				targetId,
				anchor,
				toAbsoluteUrl(config.tilesUrl)
			).then((hit) => {
				if (
					!hit ||
					selectedFeatures.length !== 1 ||
					extractSolvedCircuitId(selectedFeatures[0].props) !== targetId
				) {
					return;
				}
				const hydratedProps = enrichGridContext(
					summaryToCircuitProps(
						hit.summary,
						hit.parentProps as unknown as Record<string, unknown>
					),
					hit.summary.g
				);
				selectedFeatures = [
					{ props: mergeBusSubRef(hydratedProps), lngLat: selectedFeatures[0].lngLat }
				];
			});
		});
	}
}

function handleOpenQaWarning(
	anom: CircuitAnomaly,
	parentLabel?: string,
	parentCircuitId?: number
) {
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	if (selectedFeatures.length > 0) {
		circuitReturnStack = [...circuitReturnStack, selectedFeatures];
	}
	const lngLat: [number, number] = anom.pt ?? selectedFeatures[0]?.lngLat ?? [0, 0];
	selectedFeatures = [
		{
			props: anomalyToFeatureProps(anom, parentLabel, parentCircuitId),
			lngLat
		}
	];
	const map = mainPane.map;
	if (map && anom.pt) {
		map.flyTo({ center: anom.pt, zoom: Math.max(map.getZoom(), 16.5), duration: 500 });
	}
}

function handleJumpToSeam(seam: GridSeamSummary) {
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	if (
		selectedFeatures.length > 0 &&
		!selectedFeatures.every((f) => f.props.kind === 'grid_seam')
	) {
		circuitReturnStack = [...circuitReturnStack, selectedFeatures];
	}
	selectedFeatures = [{ props: seamToFeatureProps(seam), lngLat: [seam.lon, seam.lat] }];
	const map = mainPane.map;
	if (!map) return;
	const [w, s, e, n] = seam.bbox;
	if (Math.abs(e - w) < 1e-4 && Math.abs(n - s) < 1e-4) {
		map.flyTo({ center: [seam.lon, seam.lat], zoom: Math.max(map.getZoom(), 15), duration: 600 });
	} else {
		map.fitBounds(
			[
				[w, s],
				[e, n]
			],
			{ padding: 90, maxZoom: 16, duration: 600 }
		);
	}
}

function handleBackFromCircuit() {
	cancelCircuitHydration();
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	if (circuitReturnStack.length === 0) {
		selectedFeatures = [];
		return;
	}
	const prev = circuitReturnStack[circuitReturnStack.length - 1];
	circuitReturnStack = circuitReturnStack.slice(0, -1);
	selectedFeatures = prev;
}

function handleClosePopup() {
	cancelCircuitHydration();
	hoveredCircuitId = null;
	hoveredJunctionEdge = null;
	circuitReturnStack = [];
	selectedFeatures = [];
}

function handleZoomToBbox(bbox: CircuitBbox | DatasetBbox) {
	const map = mainPane.map;
	if (!map) return;
	const span = Math.max(Math.abs(bbox[2] - bbox[0]), Math.abs(bbox[3] - bbox[1]));
	map.fitBounds(
		[
			[bbox[0], bbox[1]],
			[bbox[2], bbox[3]]
		],
		{ padding: 80, maxZoom: span < 0.01 ? 16.5 : 15, duration: 500 }
	);
}

async function handleDataFiles(files: FileList | File[]) {
	const list = Array.from(files);
	if (list.length === 0) return;
	dataDropError = null;

	const added: LoadedDataset[] = [];
	const errors: string[] = [];

	for (const file of list) {
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as unknown;
			const ds = parseDataViewerGeoJson(parsed, file.name, nextFallbackColorIdx++);
			added.push(ds);
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Invalid GeoJSON file';
			errors.push(`${file.name}: ${message}`);
		}
	}

	if (errors.length > 0) {
		dataDropError = errors.join(' · ');
	}

	if (added.length === 0) return;

	// Replace existing dataset with matching filename (for smooth local iteration), otherwise append
	const next = [...datasets];
	for (const ds of added) {
		const idx = next.findIndex((existing) => existing.fileName === ds.fileName);
		if (idx >= 0) {
			next[idx] = ds;
		} else {
			next.push(ds);
		}
	}
	datasets = next;

	// Adopt default color mode from first added dataset if current mode is unset or missing
	const nextModes = collectGlobalColorModes(next);
	if (!dataColorModeId || !nextModes.some((m) => m.id === dataColorModeId)) {
		dataColorModeId = added[0].defaultColorModeId;
	}

	activeTool = 'data';

	const bbox = unionDatasetBboxes(added.map((d) => d.bbox));
	if (bbox) {
		handleZoomToBbox(bbox);
	}
}

function handleToggleDataset(id: string) {
	datasets = datasets.map((d) => (d.id === id ? { ...d, visible: !d.visible } : d));
	selectedFeatures = selectedFeatures.filter((f) => f.props._dv_dataset_id !== id);
}

function handleRemoveDataset(id: string) {
	const remaining = datasets.filter((d) => d.id !== id);
	datasets = remaining;
	selectedFeatures = selectedFeatures.filter((f) => f.props._dv_dataset_id !== id);
	if (remaining.length === 0) {
		dataColorModeId = null;
		hiddenDataCategories = new Set();
		activeDataFilterIds = new Set();
		if (activeTool === 'data') {
			activeTool = 'none';
			splitView = false;
		}
	}
}

function handleToggleDataCategory(key: string) {
	const next = new Set(hiddenDataCategories);
	if (next.has(key)) {
		next.delete(key);
	} else {
		next.add(key);
	}
	hiddenDataCategories = next;
}

function handleToggleDataFilter(id: string) {
	const next = new Set(activeDataFilterIds);
	if (next.has(id)) {
		next.delete(id);
	} else {
		next.add(id);
	}
	activeDataFilterIds = next;
}

function handleColorModeChange(id: string) {
	dataColorModeId = id;
	hiddenDataCategories = new Set();
}

function isFileDrag(e: DragEvent): boolean {
	return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
}

function handleDragEnter(e: DragEvent) {
	if (!isFileDrag(e)) return;
	e.preventDefault();
	dragDepth += 1;
}

function handleDragOver(e: DragEvent) {
	if (!isFileDrag(e)) return;
	e.preventDefault();
	if (e.dataTransfer) {
		e.dataTransfer.dropEffect = 'copy';
	}
}

function handleDragLeave(e: DragEvent) {
	if (!isFileDrag(e)) return;
	e.preventDefault();
	dragDepth = Math.max(0, dragDepth - 1);
}

function handleDrop(e: DragEvent) {
	if (!isFileDrag(e)) return;
	e.preventDefault();
	dragDepth = 0;
	if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
		void handleDataFiles(e.dataTransfer.files);
	}
}

function handleWindowKeydown(e: KeyboardEvent) {
	if (e.key === 'Escape' && selectedFeatures.length > 0) {
		handleClosePopup();
	}
}

let viewportRefreshTimer: ReturnType<typeof setTimeout> | undefined;

function refreshViewportGrids() {
	if (activeTool !== 'grid' || !mainPane.map || !mainPane.styleLoaded) return;
	viewportGrids = collectViewportGrids(mainPane.map);
}

function scheduleViewportGridRefresh(delayMs = 100) {
	if (activeTool !== 'grid') return;
	if (viewportRefreshTimer !== undefined) {
		clearTimeout(viewportRefreshTimer);
	}
	viewportRefreshTimer = setTimeout(() => {
		viewportRefreshTimer = undefined;
		refreshViewportGrids();
	}, delayMs);
}

function ensureDistinctHistoryDates() {
	const sameDate =
		(leftTs === null && rightTs === null) ||
		(leftTs !== null && rightTs !== null && Math.abs(leftTs - rightTs) < 86_400 * 30);
	if (!sameDate) return;
	if (leftTs === null || leftTs > (HISTORY_MIN_TS + nowTs) / 2) {
		rightTs = leftTs;
		leftTs = defaultSplitLeftTs;
	} else {
		rightTs = null;
	}
}

function ensureDistinctGridFilters() {
	if (!gridFiltersEqual(leftGrid, rightGrid)) return;
	if (hasGridFilter(leftGrid)) {
		rightGrid = EMPTY_GRID_FILTER;
	} else if (viewportGrids.length > 0) {
		leftGrid = { include: [viewportGrids[0].id], exclude: [] };
		rightGrid = EMPTY_GRID_FILTER;
	}
}

function selectTool(tool: Exclude<MapTool, 'none'>) {
	if (activeTool === tool) {
		activeTool = 'none';
		splitView = false;
		return;
	}
	activeTool = tool;
	if (tool === 'grid') {
		refreshViewportGrids();
		if (splitView) ensureDistinctGridFilters();
	} else if (tool === 'history' && splitView) {
		ensureDistinctHistoryDates();
	}
}

function handleSplitToggle() {
	const nextSplit = !splitView;
	if (nextSplit) {
		if (activeTool === 'history') {
			ensureDistinctHistoryDates();
		} else if (activeTool === 'grid') {
			refreshViewportGrids();
			ensureDistinctGridFilters();
		}
	}
	splitView = nextSplit;
}

function closeActiveTool() {
	activeTool = 'none';
	splitView = false;
}

function handleIsolateGrid(id: string) {
	if (activeTool !== 'grid') {
		activeTool = 'grid';
		leftGrid = { include: [id], exclude: [] };
		if (splitView) {
			rightGrid = EMPTY_GRID_FILTER;
		}
		return;
	}

	if (splitView && selectedPane === 'right') {
		rightGrid = toggleIncludedGrid(rightGrid, id);
	} else {
		leftGrid = toggleIncludedGrid(leftGrid, id);
	}
}

onMount(() => {
	if (!container) return;
	ensureMapLibreWorker();

	const navEntry = performance.getEntriesByType('navigation')[0] as
		| PerformanceNavigationTiming
		| undefined;
	let reloadFresh = navEntry?.type === 'reload';
	let freshTimer: ReturnType<typeof setTimeout> | undefined;
	const clearReloadFresh = () => {
		reloadFresh = false;
		if (freshTimer !== undefined) {
			clearTimeout(freshTimer);
			freshTimer = undefined;
		}
	};

	const initial = resolveInitialView();
	mainPane.mountedBasemap = basemap;
	const map = new maplibregl.Map({
		container,
		style: getBasemapStyle(mainPane.mountedBasemap),
		center: initial.view.center,
		zoom: initial.view.zoom,
		bearing: initial.view.bearing ?? 0,
		pitch: initial.view.pitch ?? 0,
		maxPitch: 65,
		zoomLevelsToOverscale: 22,
		hash: false,
		attributionControl: false,
		transformRequest: (url, resourceType) => {
			if (reloadFresh && resourceType === 'Tile' && url.includes('/tiles/power/')) {
				return { url, cache: 'reload' };
			}
			return undefined;
		}
	});
	mainPane.map = map;

	const unbindNavigation = bindMapNavigation(
		map,
		initial,
		() => imagery,
		(next) => {
			imagery = next;
		}
	);

	const navControl = new maplibregl.NavigationControl({ visualizePitch: true });
	const navControlEl = navControl.onAdd(map);
	navControlContainer?.appendChild(navControlEl);
	map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

	const syncMainParallax = () => {
		if (!mainPane.styleLoaded) return;
		updatePowerParallax(map);
		updatePowerParallax(map, HISTORY_LAYER_PREFIX);
	};

	map.on('style.load', () => {
		mainPane.styleLoaded = true;
		const ts = mainTs;
		mainPane.handoff.reset(ts === null ? 'live' : 'history');
		attachMapOverlays(map, { visibility, isDarkBg }, ts, mainGridFilter);
		syncMainParallax();
		syncDataViewerOverlay(map, true, {
			active: activeTool === 'data' && !splitView,
			datasets,
			colorModeId: effectiveDataColorModeId,
			hiddenCategories: hiddenDataCategories,
			activeFilterIds: activeDataFilterIds,
			showLabels: showDataLabels,
			isDarkBg,
			highlight: dataViewerHighlight
		});
		mainPane.bumpStyleVersion();
		if (reloadFresh && freshTimer === undefined) {
			freshTimer = setTimeout(clearReloadFresh, 5_000);
			map.once('idle', clearReloadFresh);
		}
	});

	const onMoveEnd = () => scheduleViewportGridRefresh();
	const onZoom = () => {
		syncMainParallax();
		if (mainHasCoincidentJunctions && mainIsLive && focusedGraphOverlayState.active) {
			syncGraphOverlay(map, mainPane.styleLoaded, focusedGraphOverlayState);
		}
	};
	const onPitch = () => syncMainParallax();
	const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
		if (e.sourceId === 'power' && e.isSourceLoaded) {
			scheduleViewportGridRefresh();
		}
	};
	map.on('moveend', onMoveEnd);
	map.on('zoom', onZoom);
	map.on('pitch', onPitch);
	map.on('sourcedata', onSourceData);

	wirePaneInspector(
		map,
		() => mainIsLive,
		() => activeTool === 'data' && !splitView && datasets.length > 0,
		() => (splitView ? 'right' : 'left')
	);

	const detachGraphOverlay = attachGraphOverlayInteractions(map, {
		onSelectEdge: (edgeId) => {
			const edge = focusedGraphOverlayState.edges.find((e) => e.id === edgeId);
			if (edge) handleFocusConnection(edge);
		},
		onSelectAnomaly: (nodeId) => {
			const anom = focusedGraphOverlayState.anomalies.find((a) => a.nid === nodeId);
			if (!anom) return;
			const cur = selectedFeatures[0]?.props;
			const parentLabel =
				typeof cur?.name === 'string' && cur.name.trim() ? cur.name.trim() : undefined;
			const parentCid = cur ? (extractSolvedCircuitId(cur) ?? undefined) : undefined;
			handleOpenQaWarning(anom, parentLabel, parentCid);
		},
		onHoverCircuitId: (cid) => {
			hoveredCircuitId = cid;
		}
	});

	return () => {
		cancelCircuitHydration();
		clearReloadFresh();
		if (viewportRefreshTimer !== undefined) {
			clearTimeout(viewportRefreshTimer);
			viewportRefreshTimer = undefined;
		}
		detachGraphOverlay();
		map.off('moveend', onMoveEnd);
		map.off('zoom', onZoom);
		map.off('pitch', onPitch);
		map.off('sourcedata', onSourceData);
		navControl.onRemove();
		unbindNavigation();
		mainPane.teardown();
	};
});

// Mount / tear down the synced Left map when toggling Split View
$effect(() => {
	const main = mainPane.map;
	if (!splitView || !compareContainer || !main) {
		return;
	}

	const initialBasemap = untrack(() => basemap);
	comparePane.mountedBasemap = initialBasemap;
	comparePane.styleLoaded = false;
	const leftMap = new maplibregl.Map({
		container: compareContainer,
		style: getBasemapStyle(initialBasemap),
		center: main.getCenter(),
		zoom: main.getZoom(),
		bearing: main.getBearing(),
		pitch: main.getPitch(),
		maxPitch: 65,
		zoomLevelsToOverscale: 22,
		attributionControl: false
	});
	comparePane.map = leftMap;

	const syncCompareParallax = () => {
		if (!comparePane.styleLoaded) return;
		updatePowerParallax(leftMap);
		updatePowerParallax(leftMap, HISTORY_LAYER_PREFIX);
	};

	leftMap.addControl(new maplibregl.ScaleControl(), 'bottom-left');
	leftMap.on('style.load', () => {
		comparePane.styleLoaded = true;
		const ts = compareTs;
		comparePane.handoff.reset(ts === null ? 'live' : 'history');
		attachMapOverlays(leftMap, { visibility, isDarkBg }, ts, compareGridFilter);
		syncCompareParallax();
		syncDataViewerOverlay(leftMap, true, {
			active: activeTool === 'data' && splitView,
			datasets,
			colorModeId: effectiveDataColorModeId,
			hiddenCategories: hiddenDataCategories,
			activeFilterIds: activeDataFilterIds,
			showLabels: showDataLabels,
			isDarkBg,
			highlight: dataViewerHighlight
		});
		comparePane.bumpStyleVersion();
	});

	wirePaneInspector(
		leftMap,
		() => compareIsLive,
		() => activeTool === 'data' && splitView && datasets.length > 0,
		() => 'left'
	);

	let syncing = false;
	const syncCamera = (from: maplibregl.Map, to: maplibregl.Map) => {
		if (syncing) return;
		syncing = true;
		to.jumpTo({
			center: from.getCenter(),
			zoom: from.getZoom(),
			bearing: from.getBearing(),
			pitch: from.getPitch()
		});
		syncing = false;
	};
	const syncMainToLeft = () => syncCamera(main, leftMap);
	const syncLeftToMain = () => syncCamera(leftMap, main);

	leftMap.on('zoom', syncCompareParallax);
	leftMap.on('pitch', syncCompareParallax);

	main.on('move', syncMainToLeft);
	leftMap.on('move', syncLeftToMain);

	return () => {
		main.off('move', syncMainToLeft);
		leftMap.off('move', syncLeftToMain);
		leftMap.off('zoom', syncCompareParallax);
		leftMap.off('pitch', syncCompareParallax);
		comparePane.teardown();
	};
});

// Switch basemap style when theme or imagery changes
$effect(() => {
	const next = basemap;
	mainPane.switchBasemap(next);
	comparePane.switchBasemap(next);
});

// Sync Live vs History mode and layer visibility across both panes
$effect(() => {
	void mainPane.styleVersion;
	void comparePane.styleVersion;
	const cfg = { visibility: { ...visibility }, isDarkBg: untrack(() => isDarkBg) };
	mainPane.handoff.sync(
		mainPane.map,
		mainPane.styleLoaded,
		mainIsLive,
		untrack(() => mainTs) ?? nowTs,
		cfg,
		untrack(() => mainGridFilter),
		() => {
			if (activeTool === 'grid') refreshViewportGrids();
		}
	);
	comparePane.handoff.sync(
		comparePane.map,
		comparePane.styleLoaded,
		compareIsLive,
		untrack(() => compareTs) ?? nowTs,
		cfg,
		untrack(() => compareGridFilter)
	);
});

// Close circuit popup when leaving live tiles (circuits are live-only)
$effect(() => {
	if (!mainIsLive && !compareIsLive && activeCircuitIds.length > 0) {
		handleClosePopup();
	}
});

// Sync computed seam layer visibility across both panes
$effect(() => {
	mainPane.syncSeamVisibility(mainIsLive && visibility.lines && showComputed);
	comparePane.syncSeamVisibility(compareIsLive && visibility.lines && showComputed);
});

// Close Grid Filter tool and connectivity-only popups if Grid connectivity is turned off
$effect(() => {
	if (!showComputed) {
		if (activeTool === 'grid') {
			activeTool = 'none';
			splitView = false;
		}
		const isComputedOnlyFeature = (f: InspectedFeature) =>
			f.props.is_synthetic === true ||
			f.props.kind === 'substation_bus' ||
			f.props.kind === 'qa_warning' ||
			f.props.kind === 'grid_seam';
		if (selectedFeatures.some(isComputedOnlyFeature)) {
			const safeReturn = circuitReturnStack.find((stackEntry) =>
				stackEntry.every((f) => !isComputedOnlyFeature(f))
			);
			if (safeReturn) {
				circuitReturnStack = [];
				hoveredCircuitId = null;
				hoveredJunctionEdge = null;
				selectedFeatures = safeReturn;
			} else {
				handleClosePopup();
			}
		}
	}
});

// Sync grid, circuit, and QA incident way highlight paint across lines, substations, plants, and equipment
$effect(() => {
	const cids = mainIsLive ? highlightedCircuitIds : [];
	const wids = mainIsLive ? highlightedWayIds : [];
	mainPane.syncGridHighlight(mainGridFilter, isDarkBg, cids, wids);
});

$effect(() => {
	const cids = compareIsLive ? highlightedCircuitIds : [];
	const wids = compareIsLive ? highlightedWayIds : [];
	comparePane.syncGridHighlight(compareGridFilter, isDarkBg, cids, wids);
});

// Steady crisp hover highlight on the hovered section or circuit/link
$effect(() => {
	const cid = hoveredCircuitId;
	const dark = isDarkBg;
	mainPane.setCircuitHoverHighlight(mainIsLive ? cid : null, dark);
	comparePane.setCircuitHoverHighlight(compareIsLive ? cid : null, dark);
});

let mainHasCoincidentJunctions = false;

// Sync spatial graph overlay markers (clustered junctions, barriers, issues)
$effect(() => {
	void mainPane.styleVersion;
	const state = focusedGraphOverlayState;
	mainHasCoincidentJunctions = syncGraphOverlay(
		mainPane.map ?? null,
		mainPane.styleLoaded,
		mainIsLive ? state : { ...state, active: false }
	);
});

$effect(() => {
	void comparePane.styleVersion;
	const state = focusedGraphOverlayState;
	syncGraphOverlay(
		comparePane.map ?? null,
		comparePane.styleLoaded,
		compareIsLive ? state : { ...state, active: false }
	);
});

// Gently pulse the junction ring on the map while hovering a junction button
$effect(() => {
	const edge = hoveredJunctionEdge;
	const active = focusedGraphOverlayState.active;
	const liveMain = mainIsLive;
	const liveCompare = compareIsLive;
	void mainPane.styleVersion;
	void comparePane.styleVersion;

	if (edge === null || !active) return;

	let rafId = 0;
	const start = performance.now();
	const tick = (now: number) => {
		const phase = ((now - start) % 1200) / 1200;
		if (liveMain) setGraphJunctionPulsePhase(mainPane.map ?? null, mainPane.styleLoaded, phase);
		if (liveCompare) {
			setGraphJunctionPulsePhase(comparePane.map ?? null, comparePane.styleLoaded, phase);
		}
		rafId = requestAnimationFrame(tick);
	};
	rafId = requestAnimationFrame(tick);

	return () => {
		cancelAnimationFrame(rafId);
	};
});

// Refresh viewport grids immediately when opening Grid Filter, changing style, or toggling layers
$effect(() => {
	void mainPane.styleVersion;
	void visibility.lines;
	void visibility.substations;
	void visibility.plants;
	void visibility.equipment;
	if (activeTool !== 'grid') return;
	refreshViewportGrids();
});

// Coalesced historical time filter updates for each pane
$effect(() => {
	mainPane.syncTimeFilter(mainTs);
});

$effect(() => {
	comparePane.syncTimeFilter(compareTs);
});

// Clear inspected data viewer features when leaving the Data tool
$effect(() => {
	if (activeTool !== 'data' && selectedFeatures.some((f) => isDataViewerFeature(f.props))) {
		selectedFeatures = selectedFeatures.filter((f) => !isDataViewerFeature(f.props));
	}
});

// Sync Data Viewer overlay (full map when unsplit, left pane when split)
$effect(() => {
	void mainPane.styleVersion;
	syncDataViewerOverlay(mainPane.map, mainPane.styleLoaded, {
		active: activeTool === 'data' && !splitView,
		datasets,
		colorModeId: effectiveDataColorModeId,
		hiddenCategories: hiddenDataCategories,
		activeFilterIds: activeDataFilterIds,
		showLabels: showDataLabels,
		isDarkBg,
		highlight: dataViewerHighlight
	});
});

$effect(() => {
	void comparePane.styleVersion;
	syncDataViewerOverlay(comparePane.map, comparePane.styleLoaded, {
		active: activeTool === 'data' && splitView,
		datasets,
		colorModeId: effectiveDataColorModeId,
		hiddenCategories: hiddenDataCategories,
		activeFilterIds: activeDataFilterIds,
		showLabels: showDataLabels,
		isDarkBg,
		highlight: dataViewerHighlight
	});
});

function handleImageryChange(next: ImageryMode) {
	imagery = next;
	savePersistedBasemap(next);
	if (mainPane.map) {
		writeMapHash(currentMapView(mainPane.map), next);
	}
}

function toggleLayer(key: keyof LayerVisibility) {
	visibility[key] = !visibility[key];
}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<section
	bind:this={wrapperEl}
	aria-label="Power infrastructure map"
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
	class="relative h-full w-full overflow-hidden"
>
	<!-- Primary Map (full view when unsplit, right half when split) -->
	<div bind:this={container} class="h-full w-full"></div>

	<!-- Synced Left Map Overlay (wrapper keeps absolute positioning since .maplibregl-map forces position: relative) -->
	{#if splitView}
		<div
			class="absolute inset-0 z-5 h-full w-full"
			style="clip-path: inset(0 {100 - splitPercent}% 0 0)"
		>
			<div bind:this={compareContainer} class="h-full w-full"></div>
		</div>

		<SplitDivider
			{splitPercent}
			{activeTool}
			{leftTs}
			{rightTs}
			{leftGrid}
			{rightGrid}
			{dataOverlayLabel}
			getBounds={() => wrapperEl?.getBoundingClientRect()}
			onSplitPercentChange={(pct) => (splitPercent = pct)}
		/>
	{/if}

	<!-- Drag-and-drop overlay -->
	{#if dragDepth > 0}
		<div
			class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-neutral-950/40 p-6 backdrop-blur-[2px]"
		>
			<div
				class="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-amber-400 bg-white/95 px-8 py-6 text-center shadow-2xl dark:bg-neutral-950/95"
			>
				<Upload class="h-7 w-7 text-amber-500 dark:text-amber-400" aria-hidden="true" />
				<div class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
					Drop GeoJSON dataset to view
				</div>
				<div class="text-xs text-neutral-500 dark:text-neutral-400">
					Rendered locally in your browser — nothing is uploaded
				</div>
			</div>
		</div>
	{/if}

	{#if dataDropError}
		<div
			role="alert"
			class="pointer-events-auto absolute top-3 left-1/2 z-30 flex max-w-[min(92vw,32rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-rose-500/40 bg-white/95 px-3 py-2 text-xs text-rose-700 shadow-lg backdrop-blur-md dark:border-rose-400/35 dark:bg-neutral-950/95 dark:text-rose-300"
		>
			<span class="min-w-0 flex-1 truncate" title={dataDropError}>{dataDropError}</span>
			<button
				type="button"
				onclick={() => (dataDropError = null)}
				aria-label="Dismiss error"
				class="shrink-0 rounded p-0.5 hover:bg-rose-500/15"
			>
				<X class="h-3.5 w-3.5" />
			</button>
		</div>
	{/if}

	<!-- Floating Map Controls -->
	<div class="pointer-events-none absolute top-3 left-3 z-20 flex flex-col gap-2">
		<MapControls
			{imagery}
			{isDarkBg}
			{visibility}
			{showComputed}
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
			onShowComputedChange={(next) => {
				showComputed = next;
				savePersistedShowComputed(next);
			}}
		/>
		<div bind:this={navControlContainer} class="pointer-events-auto self-start"></div>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeatures.length > 0}
		<div
			class="pointer-events-none absolute right-3 z-20 {activeTool !== 'none'
				? 'top-3'
				: 'bottom-8'}"
		>
			<FeaturePopup
				features={selectedFeatures}
				onClose={handleClosePopup}
				{showComputed}
				{hydratingCircuits}
				activeGridIds={activePopupGridIds}
				onIsolateGrid={inspectedPaneIsLive ? handleIsolateGrid : undefined}
				onViewCircuits={inspectedPaneIsLive ? handleViewCircuits : undefined}
				onOpenSubstation={inspectedPaneIsLive ? handleOpenSubstation : undefined}
				onLocateConnection={inspectedPaneIsLive ? handleLocateEdge : undefined}
				onFocusConnection={inspectedPaneIsLive ? handleFocusConnection : undefined}
				onHoverJunctionEdge={inspectedPaneIsLive
					? (edge) => (hoveredJunctionEdge = edge)
					: undefined}
				onOpenQaWarning={inspectedPaneIsLive ? handleOpenQaWarning : undefined}
				onHoverCircuitId={inspectedPaneIsLive ? (cid) => (hoveredCircuitId = cid) : undefined}
				onJumpToSeam={inspectedPaneIsLive ? handleJumpToSeam : undefined}
				onBack={circuitReturnStack.length > 0 ? handleBackFromCircuit : undefined}
				onZoomToBbox={canZoomSelectedBbox ? handleZoomToBbox : undefined}
				onFocusFeature={(feature) => (selectedFeatures = [feature])}
			/>
		</div>
	{/if}

	<!-- Unified Bottom-Center Tools Dock -->
	<div
		class="pointer-events-auto absolute bottom-7 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-neutral-200/90 bg-white/90 text-xs text-neutral-800 shadow-lg backdrop-blur-md dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl {activeTool !==
		'none'
			? 'w-[min(94vw,40rem)]'
			: ''}"
	>
			{#if activeTool === 'history'}
				<div
					transition:slide={{ duration: 160 }}
					class="border-b border-neutral-200/75 px-3 py-2 sm:px-3.5 sm:py-2.5 dark:border-neutral-800/75"
				>
					<HistoryBar
						{splitView}
						{leftTs}
						{rightTs}
						maxTs={nowTs}
						onLeftTsChange={(ts) => (leftTs = ts)}
						onRightTsChange={(ts) => (rightTs = ts)}
					/>
				</div>
			{:else if activeTool === 'grid'}
				<div
					transition:slide={{ duration: 160 }}
					class="border-b border-neutral-200/75 px-3 py-2 sm:px-3.5 sm:py-2.5 dark:border-neutral-800/75"
				>
					<GridFilterBar
						{splitView}
						{leftGrid}
						{rightGrid}
						grids={viewportGrids}
						onLeftGridChange={(next) => (leftGrid = next)}
						onRightGridChange={(next) => (rightGrid = next)}
						onJumpToSeam={handleJumpToSeam}
					/>
				</div>
			{:else if activeTool === 'data' && datasets.length > 0}
				<div
					transition:slide={{ duration: 160 }}
					class="border-b border-neutral-200/75 px-3 py-2 sm:px-3.5 sm:py-2.5 dark:border-neutral-800/75"
				>
					<DataViewerBar
						{datasets}
						colorModes={globalColorModes}
						activeColorModeId={effectiveDataColorModeId}
						hiddenCategories={hiddenDataCategories}
						filters={globalDataFilters}
						activeFilterIds={activeDataFilterIds}
						showLabels={showDataLabels}
						onToggleDataset={handleToggleDataset}
						onFitDataset={(ds) => {
							if (ds.bbox) handleZoomToBbox(ds.bbox);
						}}
						onRemoveDataset={handleRemoveDataset}
						onAddFiles={(files) => {
							void handleDataFiles(files);
						}}
						onColorModeChange={handleColorModeChange}
						onToggleCategory={handleToggleDataCategory}
						onToggleFilter={handleToggleDataFilter}
						onToggleLabels={() => (showDataLabels = !showDataLabels)}
					/>
				</div>
			{/if}

			<div
				role="toolbar"
				aria-label="Map tools"
				class="flex items-center justify-between gap-2 {activeTool !== 'none'
					? 'px-2 py-1.5 sm:px-2.5'
					: 'p-1'}"
			>
				<div class="flex items-center gap-1">
					{#each toolTabs as tab (tab.id)}
						{const Icon = $derived(tab.icon)}
						{const isSelected = $derived(activeTool === tab.id)}
						<button
							type="button"
							onclick={() => selectTool(tab.id)}
							aria-pressed={isSelected}
							title={isSelected ? `Close ${tab.label} tool` : `Open ${tab.label} tool`}
							class="flex h-7 items-center gap-1.5 rounded-lg border px-2.5 font-medium whitespace-nowrap transition-colors {isSelected
								? 'border-amber-500/45 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/20'
								: 'border-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'}"
						>
							<Icon class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{tab.label}</span>
						</button>
					{/each}
				</div>

				{#if activeTool !== 'none'}
					<div class="flex items-center gap-1.5">
						<button
							type="button"
							onclick={handleSplitToggle}
							aria-pressed={splitView}
							aria-label={splitView ? 'Exit split view' : 'Split view'}
							title={splitView ? 'Exit split view' : 'Split view'}
							class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2 font-medium transition-colors {splitView
								? 'border-amber-500/50 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25'
								: 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'}"
						>
							<Columns2 class="h-3.5 w-3.5" />
							<span>Split</span>
						</button>
						<button
							type="button"
							onclick={closeActiveTool}
							aria-label="Close active tool"
							title="Close tool"
							class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
						>
							<X class="h-3.5 w-3.5" />
						</button>
					</div>
				{/if}
			</div>
	</div>

	<MapAttribution {imagery} zClass="z-20" />
</section>
