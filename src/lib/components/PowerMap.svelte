<script lang="ts">
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { mode } from 'mode-watcher';
import { onMount } from 'svelte';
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
	type LayerVisibility,
	lineColorPaint,
	lineOpacityPaint,
	POWER_LINE_LAYERS,
	updatePowerLayerVisibility
} from '$lib/style/power-layers.js';
import FeaturePopup, { type InspectedFeature } from './FeaturePopup.svelte';
import MapControls from './MapControls.svelte';

if (typeof window !== 'undefined') {
	maplibregl.setWorkerUrl(workerUrl);
	const cores = navigator.hardwareConcurrency || 4;
	maplibregl.setWorkerCount(Math.min(Math.max(cores - 2, 2), 6));
}

let imagery = $state<ImageryMode>(resolveInitialBasemap());
let visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let highlightGridId = $state<string | null>(null);
let selectedFeatures = $state<InspectedFeature[]>([]);

let container: HTMLDivElement | undefined;
let mapInstance: maplibregl.Map | undefined;
let mountedBasemap: BasemapId | undefined;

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

function getAbsoluteTileUrl(): string {
	if (config.tilesUrl.startsWith('http://') || config.tilesUrl.startsWith('https://')) {
		return config.tilesUrl;
	}
	if (typeof window !== 'undefined') {
		return `${window.location.origin}${config.tilesUrl}`;
	}
	return config.tilesUrl;
}

function attachPowerOverlay(map: maplibregl.Map) {
	map.setProjection({ type: 'globe' });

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

	if (!map.getSource('power')) {
		map.addSource('power', {
			type: 'vector',
			tiles: [getAbsoluteTileUrl()],
			minzoom: 0,
			maxzoom: 14
		});
	}

	const layers = buildPowerLayers({
		visibility,
		isDarkBg,
		highlightGridId
	});
	for (const layer of layers) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
	}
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

const POWER_TILE_ZOOM_RE = /\/tiles\/power\/(\d+)\/\d+\/\d+(?:\.pbf)?(?:\?|$)/;

onMount(() => {
	if (!container) return;

	const navEntry = performance.getEntriesByType('navigation')[0] as
		| PerformanceNavigationTiming
		| undefined;
	let reloadFreshTs: number | null = navEntry?.type === 'reload' ? Date.now() : null;
	let freshTimer: ReturnType<typeof setTimeout> | undefined;
	const clearReloadFresh = () => {
		reloadFreshTs = null;
		if (freshTimer !== undefined) {
			clearTimeout(freshTimer);
			freshTimer = undefined;
		}
	};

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
		attributionControl: false,
		transformRequest: (url, resourceType) => {
			if (reloadFreshTs !== null && resourceType === 'Tile') {
				const match = POWER_TILE_ZOOM_RE.exec(url);
				if (match && Number(match[1]) >= 6) {
					const sep = url.includes('?') ? '&' : '?';
					return { url: `${url}${sep}fresh=${reloadFreshTs}` };
				}
			}
			return undefined;
		}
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
		attachPowerOverlay(map);
		if (reloadFreshTs !== null && freshTimer === undefined) {
			freshTimer = setTimeout(clearReloadFresh, 5_000);
			map.once('idle', clearReloadFresh);
		}
	});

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

	map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
		const presentLayers = CLICKABLE_LAYER_IDS.filter((id) => map.getLayer(id));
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
		const presentLayers = CLICKABLE_LAYER_IDS.filter((id) => map.getLayer(id));
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			selectedFeatures = [];
			return;
		}

		// Deduplicate overlapping layer hits for the same OSM object (e.g. parallel line tracks
		// or substation point + polygon), keeping the representation with richer properties.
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

	if (!geoIpApplied) {
		void fetchGeoIpView().then((geo) => {
			geoIpApplied = true;
			if (geo && !userInteracted) {
				map.jumpTo({ center: geo.center, zoom: geo.zoom });
			}
		});
	}

	return () => {
		clearReloadFresh();
		window.removeEventListener('hashchange', onHashChange);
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

// Sync grid highlight paint in-place
$effect(() => {
	const map = mapInstance;
	const gridId = highlightGridId;
	if (!map?.getSource('power')) return;

	const opacity = lineOpacityPaint(gridId);
	for (const layer of POWER_LINE_LAYERS) {
		if (!map.getLayer(layer.id)) continue;
		map.setPaintProperty(
			layer.id,
			'line-color',
			lineColorPaint(layer.voltageProperty, gridId, isDarkBg)
		);
		map.setPaintProperty(layer.id, 'line-opacity', opacity);
	}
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
			onImageryChange={handleImageryChange}
			onVisibilityChange={toggleLayer}
			onClearGridHighlight={() => (highlightGridId = null)}
		/>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeatures.length > 0}
		<div class="pointer-events-none absolute right-3 bottom-8 z-10">
			<FeaturePopup
				features={selectedFeatures}
				onClose={() => (selectedFeatures = [])}
				onIsolateGrid={(id) => (highlightGridId = id)}
			/>
		</div>
	{/if}

	<!-- OSM.org-style non-collapsible bottom-right attribution -->
	<div
		class="absolute right-0 bottom-0 z-10 border-t border-l border-neutral-300/80 bg-white/85 px-2 py-0.5 text-[11px] leading-tight text-neutral-700 backdrop-blur-xs dark:border-neutral-800 dark:bg-neutral-950/85 dark:text-neutral-300"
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
