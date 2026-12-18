<script module lang="ts">
export type MapTool = 'none' | 'history' | 'grid';
</script>

<script lang="ts">
import { Columns2, Filter, GripVertical, History, X } from '@lucide/svelte';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mode } from 'mode-watcher';
import { onMount, untrack } from 'svelte';
import { slide } from 'svelte/transition';
import { config } from '#lib/config.js';
import {
	collectViewportGrids,
	EMPTY_GRID_FILTER,
	type GridFilter,
	gridFiltersEqual,
	hasGridFilter,
	type ViewportGrid
} from '#lib/grids.js';
import {
	resolveInitialBasemap,
	resolveInitialView,
	savePersistedBasemap,
	writeMapHash
} from '#lib/location.js';
import {
	bindMapNavigation,
	currentMapView,
	ensureMapLibreWorker,
	isDarkBasemap,
	registerPowerSprite,
	resolveBasemap,
	toAbsoluteUrl,
	waitForSourceLoaded
} from '#lib/map.js';
import { type BasemapId, getBasemapStyle, type ImageryMode } from '#lib/style/basemaps.js';
import {
	buildPowerLayers,
	CLICKABLE_LAYER_IDS,
	clickableLayerIds,
	HISTORY_LAYER_PREFIX,
	HISTORY_MIN_TS,
	HISTORY_SOURCE_ID,
	type LayerVisibility,
	updatePowerGridHighlight,
	updatePowerLayerVisibility,
	updatePowerTimeFilter
} from '#lib/style/power-layers.js';
import FeaturePopup, {
	attachFeatureInspector,
	type InspectedFeature
} from './FeaturePopup.svelte';
import GridFilterBar from './GridFilterBar.svelte';
import HistoryBar from './HistoryBar.svelte';
import MapAttribution from './MapAttribution.svelte';
import MapControls from './MapControls.svelte';

interface Props {
	initialTool?: MapTool;
}

let { initialTool = 'none' }: Props = $props();

const nowTs = Math.floor(Date.now() / 1000);
const defaultSplitLeftTs = Math.floor(Date.UTC(2015, 0, 1) / 1000);

let activeTool = $state<MapTool>(untrack(() => initialTool));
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

let visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let selectedFeatures = $state<InspectedFeature[]>([]);
let selectedPane = $state<'left' | 'right'>('left');

let wrapperEl: HTMLDivElement | undefined;
let container: HTMLDivElement | undefined;
let compareContainer = $state<HTMLDivElement | undefined>(undefined);
let mapInstance: maplibregl.Map | undefined;
let compareMapInstance: maplibregl.Map | undefined;
let mainStyleLoaded = false;
let compareStyleLoaded = false;
let mainStyleVersion = $state(0);
let compareStyleVersion = $state(0);
let mountedBasemap: BasemapId | undefined;
let mountedCompareBasemap: BasemapId | undefined;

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

const HISTORY_CLICKABLE_LAYER_IDS = clickableLayerIds(HISTORY_LAYER_PREFIX);

function ensureLiveOverlay(map: maplibregl.Map, showLive: boolean, gridFilter: GridFilter) {
	if (!map.getSource('power')) {
		map.addSource('power', {
			type: 'vector',
			tiles: [toAbsoluteUrl(config.tilesUrl)],
			minzoom: 0,
			maxzoom: 14
		});
	}
	for (const layer of buildPowerLayers({
		visibility,
		isDarkBg,
		gridFilter,
		visible: showLive
	})) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
	}
}

function attachHistoryOverlay(map: maplibregl.Map, ts: number, visible: boolean) {
	if (!map.getSource(HISTORY_SOURCE_ID)) {
		map.addSource(HISTORY_SOURCE_ID, {
			type: 'vector',
			tiles: [toAbsoluteUrl(config.historyUrl)],
			minzoom: 0,
			maxzoom: 14
		});
	}
	const layers = buildPowerLayers({
		visibility,
		isDarkBg,
		gridFilter: null,
		source: HISTORY_SOURCE_ID,
		idPrefix: HISTORY_LAYER_PREFIX,
		timeFilter: ts,
		visible
	});
	for (const layer of layers) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
	}
}

function attachMapOverlays(map: maplibregl.Map, ts: number | null, gridFilter: GridFilter) {
	map.setProjection({ type: 'globe' });
	registerPowerSprite(map);
	if (ts === null) {
		ensureLiveOverlay(map, true, gridFilter);
	} else {
		attachHistoryOverlay(map, ts, true);
	}
}

function wirePaneInspector(
	map: maplibregl.Map,
	isLivePane: () => boolean,
	resolvePane: () => 'left' | 'right'
) {
	attachFeatureInspector(
		map,
		() => (isLivePane() ? CLICKABLE_LAYER_IDS : HISTORY_CLICKABLE_LAYER_IDS),
		(features) => {
			selectedPane = resolvePane();
			selectedFeatures = features;
		}
	);
}

const MODE_HANDOFF_TIMEOUT_MS = 2_000;

/**
 * Coordinates flicker-free switching between the historical vector tile source and the live
 * tile source: keeps the outgoing overlay visible until the incoming source finishes
 * loading viewport tiles, eliminating the blank flash when entering/leaving History or Today.
 */
function createModeHandoff() {
	let activeMode: 'live' | 'history' | null = null;
	let cleanup: (() => void) | undefined;

	const cancel = () => {
		cleanup?.();
		cleanup = undefined;
	};

	const reset = (initialMode: 'live' | 'history') => {
		cancel();
		activeMode = initialMode;
	};

	const sync = (
		map: maplibregl.Map | undefined,
		styleLoaded: boolean,
		isLive: boolean,
		fallbackTs: number,
		vis: LayerVisibility,
		gridFilter: GridFilter,
		onIncomingLoaded?: () => void
	) => {
		if (!map || !styleLoaded) return;

		const nextMode: 'live' | 'history' = isLive ? 'live' : 'history';
		const modeChanged = activeMode !== null && activeMode !== nextMode;
		activeMode = nextMode;

		if (isLive) {
			if (!map.getSource('power')) {
				ensureLiveOverlay(map, true, gridFilter);
			}
			updatePowerLayerVisibility(map, vis, { visible: true });
		} else {
			if (!map.getSource(HISTORY_SOURCE_ID)) {
				attachHistoryOverlay(map, fallbackTs, true);
			} else if (modeChanged) {
				updatePowerTimeFilter(map, fallbackTs);
			}
			updatePowerLayerVisibility(map, vis, {
				idPrefix: HISTORY_LAYER_PREFIX,
				visible: true
			});
		}

		const outgoingSourceId = isLive ? HISTORY_SOURCE_ID : 'power';
		const incomingSourceId = isLive ? 'power' : HISTORY_SOURCE_ID;
		const hideOutgoing = () => {
			if (!map.getSource(outgoingSourceId)) return;
			if (isLive) {
				updatePowerLayerVisibility(map, vis, {
					idPrefix: HISTORY_LAYER_PREFIX,
					visible: false
				});
			} else {
				updatePowerLayerVisibility(map, vis, { visible: false });
			}
		};

		if (!map.getSource(outgoingSourceId)) {
			cancel();
			return;
		}
		if (!modeChanged && !cleanup) {
			hideOutgoing();
			return;
		}
		if (!modeChanged && cleanup) {
			// Reflect layer category toggles immediately on the outgoing overlay while waiting.
			if (isLive) {
				updatePowerLayerVisibility(map, vis, {
					idPrefix: HISTORY_LAYER_PREFIX,
					visible: true
				});
			} else {
				updatePowerLayerVisibility(map, vis, { visible: true });
			}
			return;
		}

		cancel();
		if (!map.getSource(incomingSourceId)) {
			hideOutgoing();
			return;
		}

		cleanup = waitForSourceLoaded(map, incomingSourceId, MODE_HANDOFF_TIMEOUT_MS, () => {
			cleanup = undefined;
			if (activeMode === nextMode) {
				hideOutgoing();
				onIncomingLoaded?.();
			}
		});
	};

	return { sync, reset, cancel };
}

const mainModeHandoff = createModeHandoff();
const compareModeHandoff = createModeHandoff();

function formatBadgeDate(ts: number): string {
	return new Date(ts * 1000).toLocaleDateString('en-US', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

let viewportRefreshTimer: ReturnType<typeof setTimeout> | undefined;

function refreshViewportGrids() {
	if (activeTool !== 'grid' || !mapInstance || !mainStyleLoaded) return;
	viewportGrids = collectViewportGrids(mapInstance);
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

function toggleIncludedGrid(filter: GridFilter, id: string): GridFilter {
	if (filter.include.includes(id)) {
		return { include: filter.include.filter((g) => g !== id), exclude: filter.exclude };
	}
	return {
		include: [...filter.include, id],
		exclude: filter.exclude.filter((g) => g !== id)
	};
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
	mountedBasemap = basemap;
	const map = new maplibregl.Map({
		container,
		style: getBasemapStyle(mountedBasemap),
		center: initial.view.center,
		zoom: initial.view.zoom,
		bearing: initial.view.bearing ?? 0,
		pitch: initial.view.pitch ?? 0,
		hash: false,
		attributionControl: false,
		transformRequest: (url, resourceType) => {
			if (reloadFresh && resourceType === 'Tile' && url.includes('/tiles/power/')) {
				return { url, cache: 'reload' };
			}
			return undefined;
		}
	});
	mapInstance = map;

	const unbindNavigation = bindMapNavigation(
		map,
		initial,
		() => imagery,
		(next) => {
			imagery = next;
		}
	);

	map.addControl(new maplibregl.NavigationControl(), 'top-right');
	map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

	map.on('style.load', () => {
		mainStyleLoaded = true;
		const ts = mainTs;
		mainModeHandoff.reset(ts === null ? 'live' : 'history');
		attachMapOverlays(map, ts, mainGridFilter);
		mainStyleVersion += 1;
		if (reloadFresh && freshTimer === undefined) {
			freshTimer = setTimeout(clearReloadFresh, 5_000);
			map.once('idle', clearReloadFresh);
		}
	});

	const onViewportUpdate = () => scheduleViewportGridRefresh();
	map.on('moveend', onViewportUpdate);
	map.on('idle', onViewportUpdate);

	wirePaneInspector(
		map,
		() => mainIsLive,
		() => (splitView ? 'right' : 'left')
	);

	return () => {
		clearReloadFresh();
		if (viewportRefreshTimer !== undefined) {
			clearTimeout(viewportRefreshTimer);
			viewportRefreshTimer = undefined;
		}
		mainModeHandoff.cancel();
		mainFilterScheduler.cancel();
		map.off('moveend', onViewportUpdate);
		map.off('idle', onViewportUpdate);
		unbindNavigation();
		map.remove();
		mapInstance = undefined;
		mainStyleLoaded = false;
	};
});

// Mount / tear down the synced Left map when toggling Split View
$effect(() => {
	if (!splitView || !compareContainer || !mapInstance) {
		return;
	}

	const main = mapInstance;
	const initialBasemap = untrack(() => basemap);
	mountedCompareBasemap = initialBasemap;
	compareStyleLoaded = false;
	const leftMap = new maplibregl.Map({
		container: compareContainer,
		style: getBasemapStyle(initialBasemap),
		center: main.getCenter(),
		zoom: main.getZoom(),
		bearing: main.getBearing(),
		pitch: main.getPitch(),
		attributionControl: false
	});
	compareMapInstance = leftMap;

	leftMap.addControl(new maplibregl.ScaleControl(), 'bottom-left');
	leftMap.on('style.load', () => {
		compareStyleLoaded = true;
		const ts = compareTs;
		compareModeHandoff.reset(ts === null ? 'live' : 'history');
		attachMapOverlays(leftMap, ts, compareGridFilter);
		compareStyleVersion += 1;
	});

	wirePaneInspector(
		leftMap,
		() => compareIsLive,
		() => 'left'
	);

	let syncing = false;
	const syncMainToLeft = () => {
		if (syncing) return;
		syncing = true;
		leftMap.jumpTo({
			center: main.getCenter(),
			zoom: main.getZoom(),
			bearing: main.getBearing(),
			pitch: main.getPitch()
		});
		syncing = false;
	};
	const syncLeftToMain = () => {
		if (syncing) return;
		syncing = true;
		main.jumpTo({
			center: leftMap.getCenter(),
			zoom: leftMap.getZoom(),
			bearing: leftMap.getBearing(),
			pitch: leftMap.getPitch()
		});
		syncing = false;
	};

	main.on('move', syncMainToLeft);
	leftMap.on('move', syncLeftToMain);

	return () => {
		compareModeHandoff.cancel();
		compareFilterScheduler.cancel();
		main.off('move', syncMainToLeft);
		leftMap.off('move', syncLeftToMain);
		leftMap.remove();
		compareMapInstance = undefined;
		compareStyleLoaded = false;
		mountedCompareBasemap = undefined;
	};
});

// Switch basemap style when theme or imagery changes
$effect(() => {
	const next = basemap;
	if (mapInstance && next !== mountedBasemap) {
		mountedBasemap = next;
		mainStyleLoaded = false;
		mapInstance.setStyle(getBasemapStyle(next));
	}
	if (compareMapInstance && next !== mountedCompareBasemap) {
		mountedCompareBasemap = next;
		compareStyleLoaded = false;
		compareMapInstance.setStyle(getBasemapStyle(next));
	}
});

// Sync Live vs History mode and layer visibility across both panes
$effect(() => {
	void mainStyleVersion;
	void compareStyleVersion;
	const vis = { ...visibility };
	mainModeHandoff.sync(
		mapInstance,
		mainStyleLoaded,
		mainIsLive,
		untrack(() => mainTs) ?? nowTs,
		vis,
		untrack(() => mainGridFilter),
		() => {
			if (activeTool === 'grid') refreshViewportGrids();
		}
	);
	compareModeHandoff.sync(
		compareMapInstance,
		compareStyleLoaded,
		compareIsLive,
		untrack(() => compareTs) ?? nowTs,
		vis,
		untrack(() => compareGridFilter)
	);
});

// Sync grid highlight paint in-place across lines, substations, plants, and generators
$effect(() => {
	void mainStyleVersion;
	const filter = mainGridFilter;
	const dark = isDarkBg;
	if (!mapInstance || !mainStyleLoaded || !mapInstance.getSource('power')) return;
	updatePowerGridHighlight(mapInstance, filter, dark);
});

$effect(() => {
	void compareStyleVersion;
	const filter = compareGridFilter;
	const dark = isDarkBg;
	if (!compareMapInstance || !compareStyleLoaded || !compareMapInstance.getSource('power')) return;
	updatePowerGridHighlight(compareMapInstance, filter, dark);
});

// Refresh viewport grids immediately when opening Grid Filter, changing style, or toggling layers
$effect(() => {
	void mainStyleVersion;
	void visibility.lines;
	void visibility.substations;
	void visibility.plants;
	void visibility.equipment;
	if (activeTool !== 'grid') return;
	refreshViewportGrids();
});

const MIN_FILTER_INTERVAL_MS = 33;
const FILTER_BACKPRESSURE_TIMEOUT_MS = 1_000;

/**
 * Coalesces rapid timestamp updates (60fps playback / slider scrubbing) with true
 * worker backpressure: waits until MapLibre's worker pool finishes reloading the
 * visible history tiles (`isSourceLoaded`) before dispatching the next timestamp.
 */
function createFilterScheduler(getMap: () => maplibregl.Map | undefined) {
	let inFlight = false;
	let lastAppliedMs = 0;
	let queuedTs: number | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cleanupWait: (() => void) | undefined;

	const flush = () => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
		if (inFlight || queuedTs === null) return;

		const map = getMap();
		if (!map?.getSource(HISTORY_SOURCE_ID)) {
			queuedTs = null;
			return;
		}

		const waitMs = MIN_FILTER_INTERVAL_MS - (performance.now() - lastAppliedMs);
		if (waitMs > 0) {
			timer = setTimeout(flush, waitMs);
			return;
		}

		const ts = queuedTs;
		queuedTs = null;
		inFlight = true;
		lastAppliedMs = performance.now();
		updatePowerTimeFilter(map, ts);

		cleanupWait = waitForSourceLoaded(
			map,
			HISTORY_SOURCE_ID,
			FILTER_BACKPRESSURE_TIMEOUT_MS,
			() => {
				cleanupWait = undefined;
				inFlight = false;
				if (queuedTs !== null) {
					flush();
				}
			}
		);
	};

	return {
		schedule(ts: number) {
			queuedTs = ts;
			flush();
		},
		cancel() {
			queuedTs = null;
			inFlight = false;
			cleanupWait?.();
			cleanupWait = undefined;
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
		}
	};
}

const mainFilterScheduler = createFilterScheduler(() => mapInstance);
const compareFilterScheduler = createFilterScheduler(() => compareMapInstance);

// Coalesced historical time filter update for primary map
$effect(() => {
	void mainStyleVersion;
	const ts = mainTs;
	if (ts === null) {
		mainFilterScheduler.cancel();
		return;
	}
	if (!mapInstance?.getSource(HISTORY_SOURCE_ID)) return;
	mainFilterScheduler.schedule(ts);
});

// Coalesced historical time filter update for left split map
$effect(() => {
	void compareStyleVersion;
	const ts = compareTs;
	if (ts === null) {
		compareFilterScheduler.cancel();
		return;
	}
	if (!compareMapInstance?.getSource(HISTORY_SOURCE_ID)) return;
	compareFilterScheduler.schedule(ts);
});

function handleImageryChange(next: ImageryMode) {
	imagery = next;
	savePersistedBasemap(next);
	if (mapInstance) {
		writeMapHash(currentMapView(mapInstance), next);
	}
}

function toggleLayer(key: keyof LayerVisibility) {
	visibility[key] = !visibility[key];
}

let draggingSplit = $state(false);

function updateSplitFromPointer(clientX: number) {
	if (!wrapperEl) return;
	const rect = wrapperEl.getBoundingClientRect();
	const pct = ((clientX - rect.left) / rect.width) * 100;
	splitPercent = Math.max(5, Math.min(95, pct));
}

function onDividerPointerDown(e: PointerEvent) {
	draggingSplit = true;
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	updateSplitFromPointer(e.clientX);
}

function onDividerPointerMove(e: PointerEvent) {
	if (!draggingSplit) return;
	updateSplitFromPointer(e.clientX);
}

function onDividerPointerUp() {
	draggingSplit = false;
}
</script>

{#snippet gridDividerBadge(filter: GridFilter)}
	{@const entries = [
		...filter.include.map((id) => ({ id, mode: 'include' as const })),
		...filter.exclude.map((id) => ({ id, mode: 'exclude' as const }))
	]}
	{#if entries.length === 0}
		<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
			<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
			All grids
		</span>
	{:else}
		<span class="inline-flex max-w-44 items-center gap-1.5 overflow-hidden">
			{#each entries.slice(0, 2) as entry (entry.id)}
				<span
					class="inline-flex max-w-32 items-center gap-0.5 truncate {entry.mode === 'include'
						? 'text-amber-700 dark:text-amber-300'
						: 'text-rose-700 dark:text-rose-300'}"
				>
					<span>{entry.mode === 'include' ? '+' : '−'}</span>
					<span class="truncate">{entry.id}</span>
				</span>
			{/each}
			{#if entries.length > 2}
				<span class="shrink-0 text-neutral-500 dark:text-neutral-400">+{entries.length - 2}</span>
			{/if}
		</span>
	{/if}
{/snippet}

<div bind:this={wrapperEl} class="relative h-full w-full overflow-hidden">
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

		<!-- Draggable vertical split divider -->
		<div
			role="slider"
			tabindex="0"
			aria-label="Split view position"
			aria-valuemin={5}
			aria-valuemax={95}
			aria-valuenow={Math.round(splitPercent)}
			onpointerdown={onDividerPointerDown}
			onpointermove={onDividerPointerMove}
			onpointerup={onDividerPointerUp}
			onpointercancel={onDividerPointerUp}
			onkeydown={(e) => {
				if (e.key === 'ArrowLeft') splitPercent = Math.max(5, splitPercent - 2);
				if (e.key === 'ArrowRight') splitPercent = Math.min(95, splitPercent + 2);
			}}
			style="left: {splitPercent}%"
			class="absolute top-0 bottom-0 z-10 w-6 -translate-x-1/2 cursor-ew-resize touch-none select-none"
		>
			<div class="mx-auto h-full w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(0,0,0,0.6)]"></div>
			<div
				class="absolute top-1/2 left-1/2 flex h-9 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-300 bg-white/95 text-neutral-700 shadow-md dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-200"
			>
				<GripVertical class="h-4 w-4" />
			</div>
			<div
				class="pointer-events-none absolute top-3 right-5 whitespace-nowrap rounded-md border border-neutral-200/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/90"
			>
				{#if activeTool === 'history'}
					{#if leftTs === null}
						<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
							<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
							Today
						</span>
					{:else}
						<span class="text-neutral-900 dark:text-neutral-100">{formatBadgeDate(leftTs)}</span>
					{/if}
				{:else if activeTool === 'grid'}
					{@render gridDividerBadge(leftGrid)}
				{/if}
			</div>
			<div
				class="pointer-events-none absolute top-3 left-5 whitespace-nowrap rounded-md border border-neutral-200/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/90"
			>
				{#if activeTool === 'history'}
					{#if rightTs === null}
						<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
							<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
							Today
						</span>
					{:else}
						<span class="text-neutral-900 dark:text-neutral-100">{formatBadgeDate(rightTs)}</span>
					{/if}
				{:else if activeTool === 'grid'}
					{@render gridDividerBadge(rightGrid)}
				{/if}
			</div>
		</div>
	{/if}

	<!-- Floating Map Controls -->
	<div class="pointer-events-none absolute top-3 left-3 z-20 flex flex-col gap-2">
		<MapControls
			{imagery}
			{isDarkBg}
			{visibility}
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
		/>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeatures.length > 0}
		<div
			class="pointer-events-none absolute right-3 z-20 {activeTool !== 'none'
				? 'top-28'
				: 'bottom-8'}"
		>
			<FeaturePopup
				features={selectedFeatures}
				onClose={() => (selectedFeatures = [])}
				activeGridIds={activePopupGridIds}
				onIsolateGrid={inspectedPaneIsLive ? handleIsolateGrid : undefined}
			/>
		</div>
	{/if}

	<!-- Unified Bottom-Center Tools Dock -->
	<div class="pointer-events-none absolute bottom-7 left-1/2 z-20 -translate-x-1/2">
		<div
			class="pointer-events-auto rounded-xl border border-neutral-200/90 bg-white/90 text-xs text-neutral-800 shadow-lg backdrop-blur-md dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl {activeTool !==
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
					<button
						type="button"
						onclick={() => selectTool('history')}
						aria-pressed={activeTool === 'history'}
						title={activeTool === 'history' ? 'Close History tool' : 'Open History tool'}
						class="flex h-7 items-center gap-1.5 rounded-lg border px-2.5 font-medium whitespace-nowrap transition-colors {activeTool ===
						'history'
							? 'border-amber-500/45 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/20'
							: 'border-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'}"
					>
						<History class="h-3.5 w-3.5" aria-hidden="true" />
						<span>History</span>
					</button>
					<button
						type="button"
						onclick={() => selectTool('grid')}
						aria-pressed={activeTool === 'grid'}
						title={activeTool === 'grid' ? 'Close Grid Filter tool' : 'Open Grid Filter tool'}
						class="flex h-7 items-center gap-1.5 rounded-lg border px-2.5 font-medium whitespace-nowrap transition-colors {activeTool ===
						'grid'
							? 'border-amber-500/45 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/20'
							: 'border-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'}"
					>
						<Filter class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Grid Filter</span>
					</button>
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
	</div>

	<MapAttribution {imagery} zClass="z-20" />
</div>
