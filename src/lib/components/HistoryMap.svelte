<script lang="ts">
import { GripVertical } from '@lucide/svelte';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { mode } from 'mode-watcher';
import { onMount, untrack } from 'svelte';
import { config } from '$lib/config.js';
import {
	fetchGeoIpView,
	type MapView,
	parseHash,
	resolveInitialBasemap,
	resolveInitialView,
	savePersistedBasemap,
	savePersistedView,
	writeMapHash
} from '$lib/location.js';
import { type BasemapId, getBasemapStyle, type ImageryMode } from '$lib/style/basemaps.js';
import {
	buildPowerLayers,
	CLICKABLE_LAYER_IDS,
	clickableLayerIds,
	HISTORY_LAYER_PREFIX,
	HISTORY_MIN_TS,
	HISTORY_SOURCE_ID,
	type LayerVisibility,
	updatePowerLayerVisibility,
	updatePowerTimeFilter
} from '$lib/style/power-layers.js';
import FeaturePopup, { type InspectedFeature } from './FeaturePopup.svelte';
import HistoryBar from './HistoryBar.svelte';
import MapControls from './MapControls.svelte';

let workerInitialized = false;
function ensureMapLibreWorker() {
	if (typeof window === 'undefined' || workerInitialized) return;
	maplibregl.setWorkerUrl(workerUrl);
	// MapLibre defaults to 1 worker on non-Safari browsers, serializing tile re-bucketing on 1 core.
	const cores = navigator.hardwareConcurrency || 4;
	const maxWorkers = window.innerWidth < 640 ? 3 : 6;
	maplibregl.setWorkerCount(Math.min(Math.max(cores - 2, 2), maxWorkers));
	workerInitialized = true;
}

const nowTs = Math.floor(Date.now() / 1000);
const defaultSplitLeftTs = Math.floor(Date.UTC(2015, 0, 1) / 1000);

let imagery = $state<ImageryMode>(resolveInitialBasemap());
let splitView = $state(false);
let leftTs = $state<number | null>(HISTORY_MIN_TS);
let rightTs = $state<number | null>(null); // null = Live tiles
let splitPercent = $state(50);

let visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let selectedFeatures = $state<InspectedFeature[]>([]);

let wrapperEl: HTMLDivElement | undefined;
let container: HTMLDivElement | undefined;
let compareContainer = $state<HTMLDivElement | undefined>(undefined);
let mapInstance: maplibregl.Map | undefined;
let compareMapInstance: maplibregl.Map | undefined;
let mainStyleLoaded = false;
let compareStyleLoaded = false;
let mountedBasemap: BasemapId | undefined;
let mountedCompareBasemap: BasemapId | undefined;

const basemap = $derived<BasemapId>(
	imagery === 'imagery'
		? 'imagery'
		: imagery === 'off'
			? mode.current === 'light'
				? 'none-light'
				: 'none-dark'
			: mode.current === 'light'
				? 'light'
				: 'dark'
);
const isDarkBg = $derived(
	basemap === 'dark' || basemap === 'imagery' || basemap === 'none-dark'
);

// Primary (base) map shows leftTs when unsplit, or rightTs (right half) when split
const mainTs = $derived<number | null>(splitView ? rightTs : leftTs);
const mainIsLive = $derived(mainTs === null);
const leftIsLive = $derived(leftTs === null);

function toAbsoluteUrl(path: string): string {
	if (path.startsWith('http://') || path.startsWith('https://')) {
		return path;
	}
	if (typeof window !== 'undefined') {
		return `${window.location.origin}${path}`;
	}
	return path;
}

function registerPowerSprite(map: maplibregl.Map) {
	const spriteUrl = `${window.location.origin}/sprites/power`;
	const mapWithSprite = map as maplibregl.Map & {
		addSprite?: (id: string, url: string) => void;
	};
	if (typeof mapWithSprite.addSprite === 'function') {
		try {
			mapWithSprite.addSprite('power', spriteUrl);
		} catch {
			// Sprite already registered on this style
		}
	}
}

function ensureLiveOverlay(map: maplibregl.Map, showLive: boolean) {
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
		highlightGridId: null,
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
		highlightGridId: null,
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

const HISTORY_CLICKABLE_LAYER_IDS = clickableLayerIds(HISTORY_LAYER_PREFIX);

function attachFeatureInspector(map: maplibregl.Map, isLivePane: () => boolean) {
	const activeLayers = () => {
		const ids = isLivePane() ? CLICKABLE_LAYER_IDS : HISTORY_CLICKABLE_LAYER_IDS;
		return ids.filter((id) => map.getLayer(id));
	};

	map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) {
			map.getCanvas().style.cursor = '';
			return;
		}
		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		map.getCanvas().style.cursor = features.length ? 'pointer' : '';
	});

	map.on('mouseout', () => {
		map.getCanvas().style.cursor = '';
	});

	map.on('click', (e: maplibregl.MapMouseEvent) => {
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			selectedFeatures = [];
			return;
		}

		const byKey = new Map<string, InspectedFeature>();
		for (const f of features) {
			const props = (f.properties ?? {}) as Record<string, unknown>;
			const key = props.osm_id
				? `${props.osm_type ?? 'W'}:${props.osm_id}`
				: `${f.layer.id}:${props.kind ?? ''}:${props.name ?? ''}`;
			const existing = byKey.get(key);
			if (!existing || Object.keys(props).length > Object.keys(existing.props).length) {
				byKey.set(key, {
					props,
					lngLat: [e.lngLat.lng, e.lngLat.lat]
				});
			}
		}
		selectedFeatures = Array.from(byKey.values());
	});
}

function attachMapOverlays(map: maplibregl.Map, ts: number | null) {
	map.setProjection({ type: 'globe' });
	registerPowerSprite(map);
	if (ts === null) {
		ensureLiveOverlay(map, true);
	}
	attachHistoryOverlay(map, ts ?? nowTs, ts !== null);
}

const MODE_HANDOFF_TIMEOUT_MS = 2_000;

/**
 * Coordinates flicker-free switching between the historical vector tile source and the live
 * tile source: keeps the outgoing overlay visible until the incoming source finishes
 * loading viewport tiles, eliminating the blank flash when entering/leaving Today.
 */
function createModeHandoff() {
	let activeMode: 'live' | 'history' | null = null;
	let cleanup: (() => void) | undefined;

	const cancel = () => {
		cleanup?.();
		cleanup = undefined;
	};

	const reset = (mode: 'live' | 'history') => {
		cancel();
		activeMode = mode;
	};

	const sync = (
		map: maplibregl.Map | undefined,
		styleLoaded: boolean,
		isLive: boolean,
		fallbackTs: number,
		vis: LayerVisibility
	) => {
		if (!map || !styleLoaded) return;

		const nextMode: 'live' | 'history' = isLive ? 'live' : 'history';
		const modeChanged = activeMode !== null && activeMode !== nextMode;
		activeMode = nextMode;

		if (isLive) {
			if (!map.getSource('power')) {
				ensureLiveOverlay(map, true);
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

		let finished = false;
		const finish = () => {
			if (finished) return;
			finished = true;
			cancel();
			if (activeMode === nextMode) {
				hideOutgoing();
			}
		};

		const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
			if (e.sourceId === incomingSourceId && map.isSourceLoaded(incomingSourceId)) {
				finish();
			}
		};
		const onIdle = () => {
			if (map.isSourceLoaded(incomingSourceId)) {
				finish();
			}
		};
		const onFirstRender = () => {
			if (map.isSourceLoaded(incomingSourceId)) {
				finish();
			} else {
				map.on('sourcedata', onSourceData);
				map.once('idle', onIdle);
			}
		};
		const safety = setTimeout(finish, MODE_HANDOFF_TIMEOUT_MS);
		map.once('render', onFirstRender);

		cleanup = () => {
			clearTimeout(safety);
			map.off('render', onFirstRender);
			map.off('sourcedata', onSourceData);
			map.off('idle', onIdle);
		};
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

function currentMapView(map: maplibregl.Map): MapView {
	const c = map.getCenter();
	return {
		center: [c.lng, c.lat],
		zoom: map.getZoom(),
		bearing: map.getBearing(),
		pitch: map.getPitch()
	};
}

function handleSplitViewChange(nextSplit: boolean) {
	if (nextSplit && !splitView) {
		const sameDate =
			(leftTs === null && rightTs === null) ||
			(leftTs !== null && rightTs !== null && Math.abs(leftTs - rightTs) < 86_400 * 30);
		if (sameDate) {
			if (leftTs === null || leftTs > (HISTORY_MIN_TS + nowTs) / 2) {
				rightTs = leftTs;
				leftTs = defaultSplitLeftTs;
			} else {
				rightTs = null;
			}
		}
	}
	splitView = nextSplit;
}

onMount(() => {
	if (!container) return;
	ensureMapLibreWorker();

	const initial = resolveInitialView();
	let geoIpApplied = !initial.needsGeoIp;
	let userInteracted = false;

	mountedBasemap = basemap;
	const map = new maplibregl.Map({
		container,
		style: getBasemapStyle(mountedBasemap),
		center: initial.view.center,
		zoom: initial.view.zoom,
		bearing: initial.view.bearing ?? 0,
		pitch: initial.view.pitch ?? 0,
		hash: false,
		attributionControl: false
	});
	mapInstance = map;

	if (geoIpApplied) {
		writeMapHash(initial.view, imagery);
	}

	const onHashChange = () => {
		const { view, basemap: fromHash } = parseHash(window.location.hash);
		if (fromHash && fromHash !== imagery) {
			imagery = fromHash;
			savePersistedBasemap(fromHash);
		}
		if (view) {
			map.jumpTo({
				center: view.center,
				zoom: view.zoom,
				bearing: view.bearing ?? 0,
				pitch: view.pitch ?? 0
			});
		}
	};
	window.addEventListener('hashchange', onHashChange);

	map.addControl(new maplibregl.NavigationControl(), 'top-right');
	map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

	map.on('style.load', () => {
		mainStyleLoaded = true;
		mainModeHandoff.reset(mainTs === null ? 'live' : 'history');
		attachMapOverlays(map, mainTs);
	});

	attachFeatureInspector(map, () => mainIsLive);

	map.on('movestart', (e: maplibregl.MapLibreEvent & { originalEvent?: Event }) => {
		if (e.originalEvent) {
			userInteracted = true;
		}
	});

	map.on('moveend', () => {
		if (!geoIpApplied && !userInteracted) return;
		const view = currentMapView(map);
		writeMapHash(view, imagery);
		savePersistedView(view);
	});

	if (!geoIpApplied) {
		void fetchGeoIpView().then((geo) => {
			geoIpApplied = true;
			if (geo && !userInteracted) {
				map.jumpTo({ center: geo.center, zoom: geo.zoom });
			}
		});
	}

	return () => {
		mainModeHandoff.cancel();
		mainFilterScheduler.cancel();
		window.removeEventListener('hashchange', onHashChange);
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
		compareModeHandoff.reset(leftTs === null ? 'live' : 'history');
		attachMapOverlays(leftMap, leftTs);
	});

	attachFeatureInspector(leftMap, () => leftIsLive);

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

// Sync Live vs History mode and layer visibility (only runs on mode/toggle changes)
$effect(() => {
	const vis = { ...visibility };
	mainModeHandoff.sync(
		mapInstance,
		mainStyleLoaded,
		mainIsLive,
		untrack(() => mainTs) ?? nowTs,
		vis
	);
	compareModeHandoff.sync(
		compareMapInstance,
		compareStyleLoaded,
		leftIsLive,
		untrack(() => leftTs) ?? nowTs,
		vis
	);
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

		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			cleanupWait?.();
			cleanupWait = undefined;
			inFlight = false;
			if (queuedTs !== null) {
				flush();
			}
		};
		const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
			if (e.sourceId === HISTORY_SOURCE_ID && map.isSourceLoaded(HISTORY_SOURCE_ID)) {
				finish();
			}
		};
		const onIdle = () => {
			if (map.isSourceLoaded(HISTORY_SOURCE_ID)) {
				finish();
			}
		};
		const onFirstRender = () => {
			if (map.isSourceLoaded(HISTORY_SOURCE_ID)) {
				finish();
			} else {
				map.on('sourcedata', onSourceData);
				map.once('idle', onIdle);
			}
		};
		const safety = setTimeout(finish, FILTER_BACKPRESSURE_TIMEOUT_MS);
		map.once('render', onFirstRender);
		cleanupWait = () => {
			clearTimeout(safety);
			map.off('render', onFirstRender);
			map.off('sourcedata', onSourceData);
			map.off('idle', onIdle);
		};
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

// Coalesced filter update for primary map
$effect(() => {
	const ts = mainTs;
	if (ts === null) {
		mainFilterScheduler.cancel();
		return;
	}
	if (!mapInstance?.getSource(HISTORY_SOURCE_ID)) return;
	mainFilterScheduler.schedule(ts);
});

// Coalesced filter update for left split map
$effect(() => {
	const ts = leftTs;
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
				{#if leftTs === null}
					<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
						<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
						Today
					</span>
				{:else}
					<span class="text-neutral-900 dark:text-neutral-100">{formatBadgeDate(leftTs)}</span>
				{/if}
			</div>
			<div
				class="pointer-events-none absolute top-3 left-5 whitespace-nowrap rounded-md border border-neutral-200/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/90"
			>
				{#if rightTs === null}
					<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
						<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
						Today
					</span>
				{:else}
					<span class="text-neutral-900 dark:text-neutral-100">{formatBadgeDate(rightTs)}</span>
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
			highlightGridId={null}
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
			onClearGridHighlight={() => {}}
		/>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeatures.length > 0}
		<div class="pointer-events-none absolute top-28 right-3 z-20">
			<FeaturePopup
				features={selectedFeatures}
				onClose={() => (selectedFeatures = [])}
				onIsolateGrid={() => {}}
			/>
		</div>
	{/if}

	<!-- Time-lapse & Split View Playback Bar -->
	<div class="pointer-events-none absolute bottom-7 left-1/2 z-20 -translate-x-1/2">
		<HistoryBar
			{splitView}
			{leftTs}
			{rightTs}
			maxTs={nowTs}
			onSplitViewChange={handleSplitViewChange}
			onLeftTsChange={(ts) => (leftTs = ts)}
			onRightTsChange={(ts) => (rightTs = ts)}
		/>
	</div>

	<!-- OSM.org-style non-collapsible bottom-right attribution -->
	<div
		class="absolute right-0 bottom-0 z-20 border-t border-l border-neutral-300/80 bg-white/85 px-2 py-0.5 text-[11px] leading-tight text-neutral-700 backdrop-blur-xs dark:border-neutral-800 dark:bg-neutral-950/85 dark:text-neutral-300"
	>
		<a
			href="https://www.openstreetmap.org/copyright"
			target="_blank"
			rel="noopener noreferrer"
			class="hover:underline">© OpenStreetMap contributors</a
		>
		{#if imagery === 'imagery'}
			·
			<a
				href="https://goto.arcgisonline.com/maps/World_Imagery"
				target="_blank"
				rel="noopener noreferrer"
				class="hover:underline">© Esri</a
			>
		{:else if imagery === 'streets'}
			·
			<a
				href="https://openfreemap.org/"
				target="_blank"
				rel="noopener noreferrer"
				class="hover:underline">OpenFreeMap</a
			>
			·
			<a
				href="https://openmaptiles.org/"
				target="_blank"
				rel="noopener noreferrer"
				class="hover:underline">© OpenMapTiles</a
			>
		{/if}
	</div>
</div>
