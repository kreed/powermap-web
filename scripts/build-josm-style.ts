#!/usr/bin/env node
// Generates static/josm-power-overlay.json from src/lib/style/palette.ts.
// Uses conservative Mapbox Style v8 syntax supported by JOSM's built-in MVT renderer
// (single binary comparator filters, flat paint values, {token} icon/text substitution).

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	EQUIPMENT_KINDS,
	HVDC_COLOR,
	MISSING_VOLTAGE_COLOR,
	SOLAR_POLYGON_COLORS,
	VOLTAGE_TIERS
} from '../src/lib/style/palette.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const staticDir = resolve(__dirname, '../static');
const outPath = resolve(staticDir, 'josm-power-overlay.json');

// JOSM's MapboxVectorStyle always prefers `@2x` sprites and ignores `pixelRatio: 2` (and
// `icon-size`), rendering @2x icons at 2x size. Exposing a 1x-only sprite path without `@2x`
// siblings lets JOSM fall back to crisp 1x icons matching the web map size.
const spritesDir = resolve(staticDir, 'sprites');
copyFileSync(resolve(spritesDir, 'power.json'), resolve(spritesDir, 'power-1x.json'));
copyFileSync(resolve(spritesDir, 'power.png'), resolve(spritesDir, 'power-1x.png'));

const tilesUrl = process.env.PUBLIC_JOSM_TILES_URL || 'https://ohmsm.org/tiles/power/{z}/{x}/{y}';
const spriteUrl = process.env.PUBLIC_JOSM_SPRITE_URL || 'https://ohmsm.org/sprites/power-1x';

const layers: Record<string, unknown>[] = [
	// 1. Area fills
	{
		id: 'power_plant_fill',
		type: 'fill',
		source: 'power',
		'source-layer': 'power-polygon',
		minzoom: 11,
		filter: ['==', 'kind', 'plant'],
		paint: {
			'fill-color': '#9e7b4f',
			'fill-opacity': 0.14,
			'fill-outline-color': '#a3a3a3'
		}
	},
	{
		id: 'power_solar_fill',
		type: 'fill',
		source: 'power',
		'source-layer': 'power-polygon',
		minzoom: 13,
		filter: ['==', 'kind', 'generator'],
		paint: {
			'fill-color': SOLAR_POLYGON_COLORS.fill,
			'fill-opacity': 0.25,
			'fill-outline-color': SOLAR_POLYGON_COLORS.outline
		}
	},
	// Substation polygons (single layer: JOSM ignores source-layer and stacks ::id sublayers,
	// so voltage-tiered fills would fill closed power-line loops and muddy translucent fills)
	{
		id: 'power_substation_fill',
		type: 'fill',
		source: 'power',
		'source-layer': 'power-polygon',
		minzoom: 11,
		filter: ['==', 'kind', 'substation'],
		paint: {
			'fill-color': '#ef4444',
			'fill-opacity': 0.22,
			'fill-outline-color': '#f87171'
		}
	},

	// 2. Base lines (missing/low voltage)
	{
		id: 'power_minor_line',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 12,
		filter: ['==', 'kind', 'minor_line'],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': MISSING_VOLTAGE_COLOR, 'line-width': 1.5, 'line-opacity': 0.9 }
	},
	{
		id: 'power_minor_cable',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 12,
		filter: ['==', 'kind', 'minor_cable'],
		layout: { 'line-cap': 'round' },
		paint: {
			'line-color': MISSING_VOLTAGE_COLOR,
			'line-width': 1.5,
			'line-opacity': 0.9,
			'line-dasharray': [2, 2]
		}
	},
	{
		id: 'power_cable_base',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 8,
		filter: ['==', 'kind', 'cable'],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': MISSING_VOLTAGE_COLOR, 'line-width': 1.5, 'line-opacity': 0.55 }
	},
	{
		id: 'power_line_base',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 8,
		filter: ['==', 'kind', 'line'],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': MISSING_VOLTAGE_COLOR, 'line-width': 1.5, 'line-opacity': 0.55 }
	},

	// 3. Exact-voltage line layers (mutually exclusive so JOSM's unordered MapCSS sublayer
	// HashMap never stacks lower voltage tiers on top of higher ones)
	...VOLTAGE_TIERS.flatMap((tier) =>
		tier.voltages.map((volts) => ({
			id: `power_line_${volts}`,
			type: 'line',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: tier.josmMinZoom,
			filter: ['==', 'max_voltage', volts],
			layout: { 'line-cap': 'round' },
			paint: {
				'line-color': tier.color,
				'line-width': tier.josmWidth,
				'line-opacity': 1
			}
		}))
	),

	// 4. HVDC, underground/cable, construction, disused, busbar/bay overlays
	{
		id: 'power_line_hvdc',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 0,
		filter: ['==', 'is_dc', true],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': HVDC_COLOR, 'line-width': 4.5, 'line-opacity': 1 }
	},
	{
		id: 'power_line_underground',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 8,
		filter: ['==', 'location', 'underground'],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': '#1a1a1a',
			'line-width': 2.5,
			'line-opacity': 0.85,
			'line-dasharray': [2, 4]
		}
	},
	{
		id: 'power_line_cable_dash',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 8,
		filter: ['==', 'kind', 'cable'],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': '#1a1a1a',
			'line-width': 2.5,
			'line-opacity': 0.85,
			'line-dasharray': [2, 4]
		}
	},
	{
		id: 'power_line_minor_cable_dash',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 12,
		filter: ['==', 'kind', 'minor_cable'],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': '#1a1a1a',
			'line-width': 1.5,
			'line-opacity': 0.85,
			'line-dasharray': [2, 4]
		}
	},
	{
		id: 'power_line_construction',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 6,
		filter: ['==', 'construction', true],
		layout: { 'line-cap': 'round' },
		paint: {
			'line-color': '#ffffff',
			'line-width': 3,
			'line-opacity': 0.85,
			'line-dasharray': [4, 4]
		}
	},
	{
		id: 'power_line_disused',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 10,
		filter: ['==', 'disused', true],
		layout: { 'line-cap': 'round' },
		paint: {
			'line-color': '#999999',
			'line-width': 2.5,
			'line-opacity': 0.75,
			'line-dasharray': [3, 3]
		}
	},
	{
		id: 'power_line_busbar_halo',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 14,
		filter: ['==', 'line_subtype', 'busbar'],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.45 }
	},
	{
		id: 'power_line_bay_halo',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 14,
		filter: ['==', 'line_subtype', 'bay'],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': '#ffffff',
			'line-width': 6.5,
			'line-opacity': 0.35,
			'line-dasharray': [2, 2]
		}
	},

	// 5. Substation points (z5-z12; polygons take over at z11+)
	{
		id: 'power_substation_pt',
		type: 'circle',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 5,
		maxzoom: 12,
		filter: ['==', 'kind', 'substation'],
		paint: {
			'circle-color': '#ef4444',
			'circle-opacity': 0.9,
			'circle-radius': 4,
			'circle-stroke-color': '#ffffff',
			'circle-stroke-width': 1
		}
	},

	// 6. Sprite icons (equipment, plants, generators)
	// Note: JOSM's Layers.java requires a `paint` object or it discards the symbol layer entirely.
	...EQUIPMENT_KINDS.map(({ kind, minzoom }) => ({
		id: `power_equipment_${kind}`,
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom,
		filter: ['==', 'kind', kind],
		layout: { 'icon-image': '{kind}' },
		paint: { 'icon-opacity': 1 }
	})),
	{
		id: 'power_plant_icon',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 6,
		filter: ['==', 'kind', 'plant'],
		layout: { 'icon-image': '{fuel}' },
		paint: { 'icon-opacity': 1 }
	},
	{
		id: 'power_generator_icon',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 12,
		filter: ['==', 'kind', 'generator'],
		layout: { 'icon-image': '{fuel}_gen' },
		paint: { 'icon-opacity': 1 }
	},

	// 7. Labels
	{
		id: 'power_substation_label',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 10,
		filter: ['==', 'kind', 'substation'],
		layout: { 'text-field': '{name}', 'text-size': 11 },
		paint: {
			'text-color': '#ffffff',
			'text-halo-color': '#000000',
			'text-halo-width': 3,
			'text-opacity': 0.95
		}
	},
	{
		id: 'power_plant_label',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 9,
		filter: ['==', 'kind', 'plant'],
		layout: { 'text-field': '{name}', 'text-size': 11 },
		paint: {
			'text-color': '#ffe8b6',
			'text-halo-color': '#000000',
			'text-halo-width': 3,
			'text-opacity': 0.95
		}
	},
	{
		id: 'power_tower_ref_label',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 15,
		filter: ['==', 'kind', 'tower'],
		layout: { 'text-field': '{ref}', 'text-size': 10 },
		paint: {
			'text-color': '#ffffff',
			'text-halo-color': '#000000',
			'text-halo-width': 3,
			'text-opacity': 0.9
		}
	}
];

const style = {
	version: 8,
	// JOSM saves unpacked sprite PNGs under `images/<name>/` but Layers.java looks them up under
	// `<id>/`, so `name` and `id` MUST match for sprite icons to resolve.
	name: 'ohmsm_power_overlay',
	id: 'ohmsm_power_overlay',
	sprite: spriteUrl,
	sources: {
		power: {
			type: 'vector',
			tiles: [tilesUrl],
			minzoom: 0,
			maxzoom: 14,
			attribution: '© OpenStreetMap contributors, ohmsm.org'
		}
	},
	layers
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(style, null, 2)}\n`, 'utf8');
console.log(
	`Generated ${outPath} (${layers.length} layers, tiles=${tilesUrl}, sprite=${spriteUrl})`
);
