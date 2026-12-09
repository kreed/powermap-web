<script lang="ts">
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { mode } from 'mode-watcher';
import { onMount } from 'svelte';
import { config } from '$lib/config.js';
import { fetchGeoIpView, resolveInitialView, savePersistedView } from '$lib/location.js';
import { type BasemapId, getBasemapStyle } from '$lib/style/basemaps.js';
import {
	buildPowerLayers,
	CLICKABLE_LAYER_IDS,
	type LayerVisibility,
	lineColorPaint,
	lineOpacityPaint,
	POWER_LINE_LAYERS
} from '$lib/style/power-layers.js';
import FeaturePopup, { type InspectedFeature } from './FeaturePopup.svelte';
import MapControls, { type ImageryMode } from './MapControls.svelte';

if (typeof window !== 'undefined') {
	maplibregl.setWorkerUrl(workerUrl);
}

let imagery = $state<ImageryMode>('map');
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
	imagery === 'satellite'
		? 'satellite'
		: imagery === 'off'
			? mode.current === 'light'
				? 'none-light'
				: 'none-dark'
			: mode.current === 'light'
				? 'light'
				: 'dark'
);
const isDarkBg = $derived(
	basemap === 'dark' || basemap === 'satellite' || basemap === 'none-dark'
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

onMount(() => {
	if (!container) return;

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
		hash: true,
		attributionControl: false
	});
	mapInstance = map;

	map.addControl(new maplibregl.NavigationControl(), 'top-right');
	map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

	map.on('style.load', () => attachPowerOverlay(map));

	map.on('movestart', (e: maplibregl.MapLibreEvent & { originalEvent?: Event }) => {
		if (e.originalEvent) {
			userInteracted = true;
		}
	});

	map.on('moveend', () => {
		if (!geoIpApplied && !userInteracted) return;
		const c = map.getCenter();
		savePersistedView({ center: [c.lng, c.lat], zoom: map.getZoom() });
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
	const { lines, substations, plants, equipment } = visibility;
	if (!map?.isStyleLoaded()) return;

	const setVis = (id: string, visible: boolean) => {
		if (map.getLayer(id)) {
			map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
		}
	};

	for (const layer of POWER_LINE_LAYERS) {
		setVis(layer.id, lines);
	}
	setVis('line_construction', lines);
	setVis('line_label', lines);
	setVis('substation_fill', substations);
	setVis('substation_outline', substations);
	setVis('substation_point', substations);
	setVis('substation_label', substations);
	setVis('plant_fill', plants);
	setVis('plant_outline', plants);
	setVis('plant_label', plants);
	setVis('plant_label_minor', plants);
	setVis('generator_label', plants);
	setVis('generator_polygon', plants);
	setVis('equipment_symbols', equipment);
});

// Sync grid highlight paint in-place
$effect(() => {
	const map = mapInstance;
	const gridId = highlightGridId;
	if (!map?.isStyleLoaded()) return;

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
			onImageryChange={(m) => (imagery = m)}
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
		{#if imagery === 'satellite'}
			·
			<a
				href="https://goto.arcgisonline.com/maps/World_Imagery"
				target="_blank"
				rel="noopener noreferrer"
				class="hover:underline">© Esri</a
			>
		{:else if imagery === 'map'}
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
