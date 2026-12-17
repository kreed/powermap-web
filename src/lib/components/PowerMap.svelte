<script lang="ts">
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mode } from 'mode-watcher';
import { onMount } from 'svelte';
import { config } from '#lib/config.js';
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
	toAbsoluteUrl
} from '#lib/map.js';
import { type BasemapId, getBasemapStyle, type ImageryMode } from '#lib/style/basemaps.js';
import {
	buildPowerLayers,
	CLICKABLE_LAYER_IDS,
	type LayerVisibility,
	updatePowerGridHighlight,
	updatePowerLayerVisibility
} from '#lib/style/power-layers.js';
import FeaturePopup, {
	attachFeatureInspector,
	type InspectedFeature
} from './FeaturePopup.svelte';
import MapAttribution from './MapAttribution.svelte';
import MapControls from './MapControls.svelte';

let imagery = $state<ImageryMode>(resolveInitialBasemap());
let visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let highlightGridId = $state<string | null>(null);
let invertGridHighlight = $state(false);
let selectedFeatures = $state<InspectedFeature[]>([]);

let container: HTMLDivElement | undefined;
let mapInstance: maplibregl.Map | undefined;
let mountedBasemap: BasemapId | undefined;

const basemap = $derived<BasemapId>(resolveBasemap(imagery, mode.current));
const isDarkBg = $derived(isDarkBasemap(basemap));

function attachPowerOverlay(map: maplibregl.Map) {
	map.setProjection({ type: 'globe' });
	registerPowerSprite(map);

	if (!map.getSource('power')) {
		map.addSource('power', {
			type: 'vector',
			tiles: [toAbsoluteUrl(config.tilesUrl)],
			minzoom: 0,
			maxzoom: 14
		});
	}

	const layers = buildPowerLayers({
		visibility,
		isDarkBg,
		highlightGridId,
		invertGridHighlight
	});
	for (const layer of layers) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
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
		attachPowerOverlay(map);
		if (reloadFresh && freshTimer === undefined) {
			freshTimer = setTimeout(clearReloadFresh, 5_000);
			map.once('idle', clearReloadFresh);
		}
	});

	attachFeatureInspector(
		map,
		() => CLICKABLE_LAYER_IDS,
		(features) => {
			selectedFeatures = features;
		}
	);

	return () => {
		clearReloadFresh();
		unbindNavigation();
		map.remove();
		mapInstance = undefined;
	};
});

// Switch basemap style when theme or imagery changes
$effect(() => {
	const next = basemap;
	if (!mapInstance || next === mountedBasemap) return;
	mountedBasemap = next;
	mapInstance.setStyle(getBasemapStyle(next));
});

// Sync layer visibility toggles in-place
$effect(() => {
	const map = mapInstance;
	const vis = { ...visibility };
	if (!map?.getSource('power')) return;
	updatePowerLayerVisibility(map, vis);
});

// Sync grid highlight paint in-place across lines, substations, plants, and generators
$effect(() => {
	const map = mapInstance;
	const gridId = highlightGridId;
	const inverted = invertGridHighlight;
	if (!map?.getSource('power')) return;
	updatePowerGridHighlight(map, gridId, isDarkBg, inverted);
});

function handleIsolateGrid(id: string) {
	highlightGridId = highlightGridId === id ? null : id;
	invertGridHighlight = false;
}

function handleClearGridHighlight() {
	highlightGridId = null;
	invertGridHighlight = false;
}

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
</script>

<div class="relative h-full w-full">
	<div bind:this={container} class="h-full w-full"></div>

	<!-- Floating Map Controls -->
	<div class="pointer-events-none absolute top-3 left-3 z-10 flex flex-col gap-2">
		<MapControls
			{imagery}
			{isDarkBg}
			{visibility}
			{highlightGridId}
			{invertGridHighlight}
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
			onToggleInvertGridHighlight={() => (invertGridHighlight = !invertGridHighlight)}
			onClearGridHighlight={handleClearGridHighlight}
		/>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeatures.length > 0}
		<div class="pointer-events-none absolute right-3 bottom-8 z-10">
			<FeaturePopup
				features={selectedFeatures}
				onClose={() => (selectedFeatures = [])}
				activeGridId={highlightGridId}
				onIsolateGrid={handleIsolateGrid}
			/>
		</div>
	{/if}

	<MapAttribution {imagery} />
</div>
