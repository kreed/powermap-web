<script lang="ts">
import type * as maplibregl from 'maplibre-gl';
import 'svelte-maplibre-gl/vite';
import {
	CircleLayer,
	FillLayer,
	LineLayer,
	MapLibre,
	NavigationControl,
	Projection,
	ScaleControl,
	SymbolLayer,
	VectorTileSource
} from 'svelte-maplibre-gl';
import { config } from '$lib/config.js';
import { type BasemapId, getBasemapStyle } from '$lib/style/basemaps.js';
import { voltageColorExpression } from '$lib/style/palette.js';
import {
	CLICKABLE_LAYER_IDS,
	generatorIconExpression,
	type LayerVisibility,
	lineColorPaint,
	lineOpacityPaint,
	POWER_LINE_LAYERS,
	plantIconExpression
} from '$lib/style/power-layers.js';
import FeaturePopup, { type InspectedFeature } from './FeaturePopup.svelte';
import MapControls from './MapControls.svelte';

let basemap = $state<BasemapId>('dark');
let visibility = $state<LayerVisibility>({
	lines: true,
	substations: true,
	plants: true,
	equipment: true
});
let highlightGridId = $state<string | null>(null);
let selectedFeature = $state<InspectedFeature | null>(null);
let mapInstance = $state<maplibregl.Map | undefined>(undefined);

const mapStyle = $derived(getBasemapStyle(basemap));
const isDarkBg = $derived(basemap === 'dark' || basemap === 'satellite');
const labelColor = $derived(isDarkBg ? '#f3f4f6' : '#374151');
const labelHalo = $derived(isDarkBg ? '#09090b' : '#ffffff');

const absoluteTileUrl = $derived.by(() => {
	if (config.tilesUrl.startsWith('http://') || config.tilesUrl.startsWith('https://')) {
		return config.tilesUrl;
	}
	if (typeof window !== 'undefined') {
		return `${window.location.origin}${config.tilesUrl}`;
	}
	return config.tilesUrl;
});

function registerSprite(map: maplibregl.Map) {
	if (typeof window === 'undefined') return;
	const spriteUrl = `${window.location.origin}/sprites/power`;
	// MapLibre v5 named sprite registration (prefix: "power:<icon>")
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

$effect(() => {
	const map = mapInstance;
	if (!map) return;

	const onStyleLoad = () => registerSprite(map);
	const onClick = (e: maplibregl.MapMouseEvent) => {
		const presentLayers = CLICKABLE_LAYER_IDS.filter((id) => map.getLayer(id));
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			selectedFeature = null;
			return;
		}

		const f = features[0];
		selectedFeature = {
			props: (f.properties ?? {}) as Record<string, unknown>,
			lngLat: [e.lngLat.lng, e.lngLat.lat]
		};
	};

	if (map.isStyleLoaded()) {
		registerSprite(map);
	}
	map.on('style.load', onStyleLoad);
	map.on('click', onClick);

	return () => {
		map.off('style.load', onStyleLoad);
		map.off('click', onClick);
	};
});

function toggleLayer(key: keyof LayerVisibility) {
	visibility[key] = !visibility[key];
}
</script>

<div class="relative h-full w-full">
	<MapLibre
		style={mapStyle}
		center={config.defaultCenter}
		zoom={config.defaultZoom}
		hash={true}
		class="h-full w-full"
		bind:map={mapInstance}
	>
		<Projection type="globe" />
		<NavigationControl position="top-right" />
		<ScaleControl position="bottom-left" />

		<VectorTileSource id="power" tiles={[absoluteTileUrl]} minzoom={0} maxzoom={14}>
			<!-- Polygon fills & outlines -->
			<FillLayer
				id="generator_polygon"
				sourceLayer="power-polygon"
				minzoom={13}
				filter={['==', ['get', 'kind'], 'generator']}
				layout={{ visibility: visibility.plants ? 'visible' : 'none' }}
				paint={{
					'fill-color': '#818cf8',
					'fill-opacity': 0.25,
					'fill-outline-color': '#6366f1'
				}}
			/>
			<LineLayer
				id="power_area_outline"
				sourceLayer="power-polygon"
				minzoom={11}
				filter={['in', ['get', 'kind'], ['literal', ['substation', 'plant']]]}
				layout={{
					visibility: visibility.substations || visibility.plants ? 'visible' : 'none'
				}}
				paint={{
					'line-color': isDarkBg ? '#a3a3a3' : '#525252',
					'line-width': 1.2
				}}
			/>

			<!-- Power lines (single & multi-voltage dashed overlays) -->
			{#each POWER_LINE_LAYERS as layer (layer.id)}
				<LineLayer
					id={layer.id}
					sourceLayer="power-line"
					minzoom={layer.minzoom ?? 0}
					filter={layer.filter}
					layout={{
						'line-join': 'round',
						'line-cap': 'round',
						visibility: visibility.lines ? 'visible' : 'none'
					}}
					paint={{
						'line-color': lineColorPaint(layer.voltageProperty, highlightGridId),
						'line-width': layer.width ?? 2,
						'line-opacity': lineOpacityPaint(highlightGridId),
						...(layer.dasharray ? { 'line-dasharray': layer.dasharray } : {})
					}}
				/>
			{/each}

			<!-- Construction line casing -->
			<LineLayer
				id="line_construction"
				sourceLayer="power-line"
				minzoom={6}
				filter={['==', ['get', 'construction'], true]}
				layout={{ visibility: visibility.lines ? 'visible' : 'none' }}
				paint={{
					'line-color': '#ffffff',
					'line-width': 2.5,
					'line-opacity': 0.8,
					'line-dasharray': [4, 4]
				}}
			/>

			<!-- Substation circles (z5-13) -->
			<CircleLayer
				id="substation_point"
				sourceLayer="power-point"
				minzoom={5}
				maxzoom={14}
				filter={['==', ['get', 'kind'], 'substation']}
				layout={{ visibility: visibility.substations ? 'visible' : 'none' }}
				paint={{
					'circle-color': voltageColorExpression('max_voltage') as maplibregl.ExpressionSpecification,
					'circle-stroke-color': isDarkBg ? '#09090b' : '#ffffff',
					'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
					'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 6]
				}}
			/>

			<!-- High-zoom towers / poles / switches / transformers -->
			<SymbolLayer
				id="equipment_symbols"
				sourceLayer="power-point"
				minzoom={13}
				filter={[
					'in',
					['get', 'kind'],
					['literal', ['tower', 'pole', 'portal', 'switch', 'transformer', 'compensator', 'converter']]
				]}
				layout={{
					visibility: visibility.equipment ? 'visible' : 'none',
					'icon-image': ['concat', 'power:', ['get', 'kind']],
					'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 16, 1],
					'icon-allow-overlap': true
				}}
			/>

			<!-- Power line voltage labels -->
			<SymbolLayer
				id="line_label"
				sourceLayer="power-line"
				minzoom={10}
				layout={{
					visibility: visibility.lines ? 'visible' : 'none',
					'symbol-placement': 'line',
					'symbol-spacing': 160,
					'text-max-angle': 30,
					'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 14],
					'text-field': [
						'case',
						['all', ['has', 'voltage_pretty'], ['has', 'cables']],
						['concat', ['get', 'voltage_pretty'], ' (', ['get', 'cables'], ')'],
						['coalesce', ['get', 'voltage_pretty'], '']
					]
				}}
				paint={{
					'text-color': labelColor,
					'text-halo-color': labelHalo,
					'text-halo-width': 1.5
				}}
			/>

			<!-- Substation labels -->
			<SymbolLayer
				id="substation_label"
				sourceLayer="power-point"
				minzoom={10}
				filter={['==', ['get', 'kind'], 'substation']}
				layout={{
					visibility: visibility.substations ? 'visible' : 'none',
					'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 14],
					'text-offset': [0, 1.4],
					'text-anchor': 'top',
					'text-max-width': 8,
					'text-field': [
						'case',
						['all', ['has', 'name'], ['has', 'voltage_pretty']],
						['concat', ['get', 'name'], '\n', ['get', 'voltage_pretty']],
						['coalesce', ['get', 'name'], ['get', 'voltage_pretty'], '']
					]
				}}
				paint={{
					'text-color': labelColor,
					'text-halo-color': labelHalo,
					'text-halo-width': 1.5
				}}
			/>

			<!-- Power plant icons + labels -->
			<SymbolLayer
				id="plant_label"
				sourceLayer="power-point"
				minzoom={6}
				filter={['==', ['get', 'kind'], 'plant']}
				layout={{
					visibility: visibility.plants ? 'visible' : 'none',
					'icon-image': plantIconExpression(),
					'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.55, 14, 1],
					'icon-allow-overlap': true,
					'text-anchor': 'left',
					'text-offset': [1.1, 0],
					'text-justify': 'left',
					'text-max-width': 8,
					'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13],
					'text-field': [
						'step',
						['zoom'],
						'',
						9,
						[
							'case',
							['all', ['has', 'name'], ['has', 'capacity_pretty']],
							['concat', ['get', 'name'], ' ', ['get', 'capacity_pretty']],
							['coalesce', ['get', 'name'], '']
						]
					]
				}}
				paint={{
					'text-color': labelColor,
					'text-halo-color': labelHalo,
					'text-halo-width': 1.5
				}}
			/>

			<!-- Generator icons + labels -->
			<SymbolLayer
				id="generator_label"
				sourceLayer="power-point"
				minzoom={10}
				filter={['==', ['get', 'kind'], 'generator']}
				layout={{
					visibility: visibility.plants ? 'visible' : 'none',
					'icon-image': generatorIconExpression(),
					'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 15, 0.9],
					'icon-allow-overlap': true,
					'text-offset': [0, 1.8],
					'text-size': 11,
					'text-field': ['step', ['zoom'], '', 15, ['coalesce', ['get', 'name'], '']]
				}}
				paint={{
					'text-color': labelColor,
					'text-halo-color': labelHalo,
					'text-halo-width': 1.5
				}}
			/>
		</VectorTileSource>
	</MapLibre>

	<!-- Floating Map Controls -->
	<div class="pointer-events-none absolute top-3 left-3 z-10 flex flex-col gap-2">
		<MapControls
			{basemap}
			{visibility}
			{highlightGridId}
			onBasemapChange={(b) => (basemap = b)}
			onVisibilityChange={toggleLayer}
			onClearGridHighlight={() => (highlightGridId = null)}
		/>
	</div>

	<!-- Feature Inspector -->
	{#if selectedFeature}
		<div class="pointer-events-none absolute right-3 bottom-8 z-10">
			<FeaturePopup
				feature={selectedFeature}
				onClose={() => (selectedFeature = null)}
				onIsolateGrid={(id) => (highlightGridId = id)}
			/>
		</div>
	{/if}
</div>
