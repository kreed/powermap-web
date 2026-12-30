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
import { DataViewerController } from '#lib/controllers/data-viewer.svelte.js';
import { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { MapPaneController } from '#lib/controllers/map-pane.svelte.js';
import {
	activeGridEntries,
	collectViewportGrids,
	EMPTY_GRID_FILTER,
	type GridFilter,
	gridFiltersEqual,
	hasGridFilter,
	toggleIncludedGrid,
	type ViewportGrid
} from '#lib/grids.js';
import {
	loadPersistedShowConnectivity,
	resolveInitialBasemap,
	resolveInitialView,
	savePersistedBasemap,
	savePersistedShowConnectivity,
	writeMapHash
} from '#lib/location.js';
import {
	bindMapNavigation,
	currentMapView,
	ensureMapLibreWorker,
	formatMonthYear,
	isDarkBasemap,
	resolveBasemap
} from '#lib/map.js';
import { HISTORY_CLICKABLE_LAYER_IDS } from '#lib/map-overlays.js';
import type { BasemapId, ImageryMode } from '#lib/style/basemaps.js';
import { getDataViewerClickableLayerIds } from '#lib/style/data-viewer-layers.js';
import {
	CLICKABLE_LAYER_IDS,
	HISTORY_MIN_TS,
	type LayerVisibility
} from '#lib/style/power-layers.js';
import DataViewerBar from './DataViewerBar.svelte';
import FeaturePopup from './FeaturePopup.svelte';
import GridFilterBar from './GridFilterBar.svelte';
import HistoryBar from './HistoryBar.svelte';
import MapAttribution from './MapAttribution.svelte';
import MapControls from './MapControls.svelte';
import SplitDivider, { type SplitBadge } from './SplitDivider.svelte';

interface Props {
	initialTool?: MapTool;
}

let { initialTool = 'none' }: Props = $props();

const nowTs = Math.floor(Date.now() / 1000);
const defaultSplitLeftTs = Math.floor(Date.UTC(2015, 0, 1) / 1000);

let activeTool = $state<MapTool>(untrack(() => initialTool));
let showConnectivity = $state(
	untrack(() => initialTool === 'grid' || loadPersistedShowConnectivity())
);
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

const visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});

let wrapperEl: HTMLElement | undefined;
let container: HTMLDivElement | undefined;
let compareContainer = $state<HTMLDivElement | undefined>(undefined);
let navControlContainer: HTMLDivElement | undefined;

const mainPane = new MapPaneController();
const comparePane = new MapPaneController();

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

const inspector = new InspectorController({
	getPane: (side) =>
		splitView && side === 'left'
			? { map: comparePane.map, styleLoaded: comparePane.styleLoaded, isLive: compareIsLive }
			: { map: mainPane.map, styleLoaded: mainPane.styleLoaded, isLive: mainIsLive },
	getViewportGrids: () => viewportGrids
});

const dataViewer = new DataViewerController({
	onActivated: () => {
		activeTool = 'data';
	},
	onEmptied: () => {
		if (activeTool === 'data') {
			activeTool = 'none';
			splitView = false;
		}
	},
	onZoomToBbox: (bbox) => inspector.zoomToBbox(bbox),
	onDatasetPruned: (id) => inspector.pruneDataViewer(id)
});

const toolTabs = $derived.by(() => {
	const tabs: Array<{ id: Exclude<MapTool, 'none'>; label: string; icon: typeof History }> = [
		{ id: 'history', label: 'History', icon: History }
	];
	if (showConnectivity) {
		tabs.push({ id: 'grid', label: 'Grid Filter', icon: Filter });
	}
	if (dataViewer.datasets.length > 0) {
		tabs.push({
			id: 'data',
			label: dataViewer.datasets.length > 1 ? `Data (${dataViewer.datasets.length})` : 'Data',
			icon: Database
		});
	}
	return tabs;
});

const activePopupGridIds = $derived<readonly string[]>(
	activeTool === 'grid'
		? splitView && inspector.selectedPane === 'right'
			? rightGrid.include
			: leftGrid.include
		: []
);
const inspectedPaneIsLive = $derived(
	splitView && inspector.selectedPane === 'left' ? compareIsLive : mainIsLive
);

const focusedGraphOverlayState = $derived(inspector.graphOverlayState(showConnectivity, isDarkBg));

function buildSplitBadge(side: 'left' | 'right'): SplitBadge | null {
	if (activeTool === 'history') {
		const ts = side === 'left' ? leftTs : rightTs;
		return ts === null
			? { kind: 'label', text: 'Today', tone: 'emerald', dot: true }
			: { kind: 'label', text: formatMonthYear(ts) };
	}
	if (activeTool === 'grid') {
		const entries = activeGridEntries(side === 'left' ? leftGrid : rightGrid);
		return entries.length === 0
			? { kind: 'label', text: 'All grids', tone: 'emerald', dot: true }
			: { kind: 'grids', entries };
	}
	if (activeTool === 'data') {
		return side === 'left'
			? { kind: 'label', text: dataViewer.overlayLabel, tone: 'amber', dot: true }
			: { kind: 'label', text: 'Base map', tone: 'emerald', dot: true };
	}
	return null;
}

const leftSplitBadge = $derived(splitView ? buildSplitBadge('left') : null);
const rightSplitBadge = $derived(splitView ? buildSplitBadge('right') : null);

function clickableLayersFor(isLive: boolean, hasData: boolean): readonly string[] {
	const baseLayers = isLive ? CLICKABLE_LAYER_IDS : HISTORY_CLICKABLE_LAYER_IDS;
	return hasData ? [...getDataViewerClickableLayerIds(dataViewer.datasets), ...baseLayers] : baseLayers;
}

function handleGraphEdgeSelect(paneSide: 'left' | 'right', edgeId: number) {
	const edge = focusedGraphOverlayState.edges.find((e) => e.id === edgeId);
	if (!edge) return;
	inspector.selectedPane = paneSide;
	inspector.focusConnection(edge);
}

function handleWindowKeydown(e: KeyboardEvent) {
	if (e.defaultPrevented) return;
	if (e.key === 'Escape' && inspector.selected.length > 0) {
		inspector.close();
	}
}

let viewportRefreshTimer: ReturnType<typeof setTimeout> | undefined;

function refreshViewportGrids() {
	if (activeTool !== 'grid' || !mainPane.map || !mainPane.styleLoaded) return;
	viewportGrids = collectViewportGrids(mainPane.map);
}

function scheduleViewportGridRefresh(delayMs = 100) {
	if (activeTool !== 'grid') return;
	if (viewportRefreshTimer !== undefined) clearTimeout(viewportRefreshTimer);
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
		if (activeTool === 'history') ensureDistinctHistoryDates();
		else if (activeTool === 'grid') {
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
		if (splitView) rightGrid = EMPTY_GRID_FILTER;
		return;
	}
	if (splitView && inspector.selectedPane === 'right') {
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
	const teardownMain = mainPane.mount({
		container,
		basemap,
		mapOptions: {
			center: initial.view.center,
			zoom: initial.view.zoom,
			bearing: initial.view.bearing ?? 0,
			pitch: initial.view.pitch ?? 0,
			maxPitch: 65,
			zoomLevelsToOverscale: 22,
			maxTileCacheZoomLevels: 10,
			hash: false,
			transformRequest: (url, resourceType) =>
				reloadFresh && resourceType === 'Tile' && url.includes('/tiles/power/')
					? { url, cache: 'reload' }
					: undefined
		},
		getInitialState: () => ({ ts: mainTs, visibility, isDarkBg, gridFilter: mainGridFilter }),
		getClickableLayers: () =>
			clickableLayersFor(mainIsLive, activeTool === 'data' && !splitView && dataViewer.datasets.length > 0),
		onSelectFeatures: (features) => inspector.selectFromMap(splitView ? 'right' : 'left', features),
		getGraphOverlay: () =>
			mainIsLive ? focusedGraphOverlayState : { ...focusedGraphOverlayState, active: false },
		onSelectGraphEdge: (edgeId) => handleGraphEdgeSelect(splitView ? 'right' : 'left', edgeId),
		onHoverGraphCircuit: (cid) => inspector.hoverCircuit(cid),
		onStyleLoad: (map) => {
			if (reloadFresh && freshTimer === undefined) {
				freshTimer = setTimeout(clearReloadFresh, 5_000);
				map.once('idle', clearReloadFresh);
			}
		}
	});

	const map = mainPane.map;
	if (!map) return;

	const unbindNavigation = bindMapNavigation(
		map,
		initial,
		() => imagery,
		(next) => {
			imagery = next;
		}
	);

	const navControl = new maplibregl.NavigationControl({ visualizePitch: true });
	navControlContainer?.appendChild(navControl.onAdd(map));

	const onMoveEnd = () => scheduleViewportGridRefresh();
	const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
		if (e.sourceId === 'power' && e.isSourceLoaded) scheduleViewportGridRefresh();
	};
	map.on('moveend', onMoveEnd);
	map.on('sourcedata', onSourceData);

	return () => {
		inspector.destroy();
		clearReloadFresh();
		if (viewportRefreshTimer !== undefined) {
			clearTimeout(viewportRefreshTimer);
			viewportRefreshTimer = undefined;
		}
		map.off('moveend', onMoveEnd);
		map.off('sourcedata', onSourceData);
		navControl.onRemove();
		unbindNavigation();
		teardownMain();
	};
});

// Mount / tear down the synced Left map when toggling Split View
$effect(() => {
	const main = mainPane.map;
	if (!splitView || !compareContainer || !main) return;

	const teardownCompare = comparePane.mount({
		container: compareContainer,
		basemap: untrack(() => basemap),
		mapOptions: {
			center: main.getCenter(),
			zoom: main.getZoom(),
			bearing: main.getBearing(),
			pitch: main.getPitch(),
			maxPitch: 65,
			zoomLevelsToOverscale: 22
		},
		getInitialState: () => ({ ts: compareTs, visibility, isDarkBg, gridFilter: compareGridFilter }),
		getClickableLayers: () =>
			clickableLayersFor(compareIsLive, activeTool === 'data' && splitView && dataViewer.datasets.length > 0),
		onSelectFeatures: (features) => inspector.selectFromMap('left', features),
		getGraphOverlay: () =>
			compareIsLive ? focusedGraphOverlayState : { ...focusedGraphOverlayState, active: false },
		onSelectGraphEdge: (edgeId) => handleGraphEdgeSelect('left', edgeId),
		onHoverGraphCircuit: (cid) => inspector.hoverCircuit(cid)
	});

	const leftMap = comparePane.map;
	if (!leftMap) return teardownCompare;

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

	main.on('move', syncMainToLeft);
	leftMap.on('move', syncLeftToMain);

	return () => {
		main.off('move', syncMainToLeft);
		leftMap.off('move', syncLeftToMain);
		teardownCompare();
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
	const cfg = { visibility: { ...visibility }, isDarkBg: untrack(() => isDarkBg) };
	mainPane.syncMode(
		mainIsLive,
		untrack(() => mainTs) ?? nowTs,
		cfg,
		untrack(() => mainGridFilter),
		() => {
			if (activeTool === 'grid') refreshViewportGrids();
		}
	);
	comparePane.syncMode(
		compareIsLive,
		untrack(() => compareTs) ?? nowTs,
		cfg,
		untrack(() => compareGridFilter)
	);
});

// Close circuit popup when leaving live tiles (circuits are live-only)
$effect(() => {
	if (!mainIsLive && !compareIsLive && inspector.activeCircuitIds.length > 0) {
		inspector.close();
	}
});

// Sync seam layer visibility across both panes
$effect(() => {
	mainPane.syncSeamVisibility(mainIsLive && visibility.lines && showConnectivity);
	comparePane.syncSeamVisibility(compareIsLive && visibility.lines && showConnectivity);
});

// Close Grid Filter tool and connectivity-only popups if Grid connectivity is turned off
$effect(() => {
	if (!showConnectivity) {
		if (activeTool === 'grid') {
			activeTool = 'none';
			splitView = false;
		}
		inspector.pruneConnectivityOnly();
	}
});

// Sync grid and circuit highlight paint across lines, substations, plants, and equipment
$effect(() => {
	const cids = inspector.highlightedCircuitIds;
	mainPane.syncGridHighlight(mainGridFilter, isDarkBg, mainIsLive ? cids : []);
	comparePane.syncGridHighlight(compareGridFilter, isDarkBg, compareIsLive ? cids : []);
});

// Steady crisp hover highlight on the hovered path or circuit
$effect(() => {
	const cid = inspector.hoveredCircuitId;
	mainPane.setCircuitHoverHighlight(mainIsLive ? cid : null, isDarkBg);
	comparePane.setCircuitHoverHighlight(compareIsLive ? cid : null, isDarkBg);
});

// Sync spatial graph overlay markers (clustered junctions, barriers)
$effect(() => {
	const state = focusedGraphOverlayState;
	mainPane.syncGraphOverlay(mainIsLive ? state : { ...state, active: false });
	comparePane.syncGraphOverlay(compareIsLive ? state : { ...state, active: false });
});

// Update graph overlay hover styling via paint expressions
$effect(() => {
	const cid = inspector.hoveredCircuitId;
	const jid = inspector.hoveredJunctionEdge?.id ?? null;
	mainPane.updateGraphHover(mainIsLive ? cid : null, mainIsLive ? jid : null);
	comparePane.updateGraphHover(compareIsLive ? cid : null, compareIsLive ? jid : null);
});

// Gently pulse the junction ring on the map while hovering a junction button
$effect(() => {
	const edge = inspector.hoveredJunctionEdge;
	const active = focusedGraphOverlayState.active;
	const liveMain = mainIsLive && mainPane.styleLoaded;
	const liveCompare = compareIsLive && comparePane.styleLoaded;
	if (edge === null || !active || (!liveMain && !liveCompare)) return;

	let rafId = 0;
	const start = performance.now();
	const tick = (now: number) => {
		const phase = ((now - start) % 1200) / 1200;
		if (liveMain) mainPane.setPulsePhase(phase);
		if (liveCompare) comparePane.setPulsePhase(phase);
		rafId = requestAnimationFrame(tick);
	};
	rafId = requestAnimationFrame(tick);
	return () => cancelAnimationFrame(rafId);
});

// Refresh viewport grids immediately when opening Grid Filter, changing style, or toggling layers
$effect(() => {
	void mainPane.styleLoaded;
	void visibility.lines;
	void visibility.substations;
	void visibility.plants;
	void visibility.equipment;
	if (activeTool === 'grid') refreshViewportGrids();
});

// Coalesced historical time filter updates for each pane
$effect(() => {
	mainPane.syncTimeFilter(mainTs);
	comparePane.syncTimeFilter(compareTs);
});

// Clear inspected data viewer features when leaving the Data tool
$effect(() => {
	if (activeTool !== 'data') inspector.pruneDataViewer();
});

// Sync Data Viewer overlay (full map when unsplit, left pane when split)
$effect(() => {
	const hl = inspector.dataViewerHighlight;
	mainPane.syncDataViewer(dataViewer.overlayOptions(activeTool === 'data' && !splitView, isDarkBg, hl));
	comparePane.syncDataViewer(dataViewer.overlayOptions(activeTool === 'data' && splitView, isDarkBg, hl));
});

function handleImageryChange(next: ImageryMode) {
	imagery = next;
	savePersistedBasemap(next);
	if (mainPane.map) writeMapHash(currentMapView(mainPane.map), next);
}

function toggleLayer(key: keyof LayerVisibility) {
	visibility[key] = !visibility[key];
}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<section
	bind:this={wrapperEl}
	aria-label="Power infrastructure map"
	ondragenter={dataViewer.handleDragEnter}
	ondragover={dataViewer.handleDragOver}
	ondragleave={dataViewer.handleDragLeave}
	ondrop={dataViewer.handleDrop}
	class="relative h-full w-full overflow-hidden"
>
	<!-- Primary Map (full view when unsplit, right half when split) -->
	<div bind:this={container} class="h-full w-full"></div>

	<!-- Synced Left Map Overlay -->
	{#if splitView}
		<div
			class="absolute inset-0 z-5 h-full w-full"
			style="clip-path: inset(0 {100 - splitPercent}% 0 0)"
		>
			<div bind:this={compareContainer} class="h-full w-full"></div>
		</div>

		<SplitDivider
			{splitPercent}
			leftBadge={leftSplitBadge}
			rightBadge={rightSplitBadge}
			getBounds={() => wrapperEl?.getBoundingClientRect()}
			onSplitPercentChange={(pct) => (splitPercent = pct)}
		/>
	{/if}

	<!-- Drag-and-drop overlay -->
	{#if dataViewer.dragDepth > 0}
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

	{#if dataViewer.dropError}
		<div
			role="alert"
			class="pointer-events-auto absolute top-3 left-1/2 z-30 flex max-w-[min(92vw,32rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-rose-500/40 bg-white/95 px-3 py-2 text-xs text-rose-700 shadow-lg backdrop-blur-md dark:border-rose-400/35 dark:bg-neutral-950/95 dark:text-rose-300"
		>
			<span class="min-w-0 flex-1 truncate" title={dataViewer.dropError}>{dataViewer.dropError}</span>
			<button
				type="button"
				onclick={() => dataViewer.dismissError()}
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
			{showConnectivity}
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
			onShowConnectivityChange={(next) => {
				showConnectivity = next;
				savePersistedShowConnectivity(next);
			}}
		/>
		<div bind:this={navControlContainer} class="pointer-events-auto self-start"></div>
	</div>

	<!-- Feature Inspector -->
	{#if inspector.selected.length > 0}
		<div
			class="pointer-events-none absolute right-3 z-20 {activeTool !== 'none'
				? 'top-3'
				: 'bottom-8'}"
		>
			<FeaturePopup
				{inspector}
				{showConnectivity}
				interactive={inspectedPaneIsLive}
				activeGridIds={activePopupGridIds}
				onIsolateGrid={handleIsolateGrid}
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
					onJumpToSeam={(seam, side) => inspector.jumpToSeam(seam, side)}
				/>
			</div>
		{:else if activeTool === 'data' && dataViewer.datasets.length > 0}
			<div
				transition:slide={{ duration: 160 }}
				class="border-b border-neutral-200/75 px-3 py-2 sm:px-3.5 sm:py-2.5 dark:border-neutral-800/75"
			>
				<DataViewerBar viewer={dataViewer} />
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
