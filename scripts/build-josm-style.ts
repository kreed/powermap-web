#!/usr/bin/env node
// Generates static/josm-power-overlay.json from src/lib/style/palette.ts.
// Uses conservative Mapbox Style v8 syntax supported by JOSM's built-in MVT renderer.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	HVDC_COLOR,
	MISSING_VOLTAGE_COLOR,
	SUBSTATION_FILL_COLORS,
	VOLTAGE_TIERS
} from '../src/lib/style/palette.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(__dirname, '../static/josm-power-overlay.json');

const tilesUrl =
	process.env.PUBLIC_JOSM_TILES_URL || 'https://power.kreed.org/tiles/power/{z}/{x}/{y}';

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
			'fill-opacity': 0.18,
			'fill-outline-color': '#d4b483'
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
			'fill-color': '#726ba9',
			'fill-opacity': 0.22,
			'fill-outline-color': '#a49ce0'
		}
	},
	...Object.entries(SUBSTATION_FILL_COLORS).map(([subtype, colors]) => ({
		id: `power_substation_fill_${subtype}`,
		type: 'fill',
		source: 'power',
		'source-layer': 'power-polygon',
		minzoom: subtype === 'minor_distribution' ? 14 : 12,
		filter: ['==', 'substation', subtype],
		paint: {
			'fill-color': colors.fill,
			'fill-opacity': 0.22,
			'fill-outline-color': colors.outline
		}
	})),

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
		id: 'power_line_base',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 8,
		filter: ['==', 'kind', 'line'],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': MISSING_VOLTAGE_COLOR, 'line-width': 2, 'line-opacity': 0.9 }
	},

	// 3. Voltage-tiered lines (ascending order so higher voltages paint on top)
	...VOLTAGE_TIERS.map((tier) => ({
		id: `power_line_${tier.minVolts}`,
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: tier.josmMinZoom,
		filter: ['>=', 'max_voltage', tier.minVolts],
		layout: { 'line-cap': 'round' },
		paint: {
			'line-color': tier.color,
			'line-width': tier.josmWidth,
			'line-opacity': 0.95
		}
	})),

	// 4. HVDC, underground/cable, construction, disused, busbar/bay overlays
	{
		id: 'power_line_hvdc',
		type: 'line',
		source: 'power',
		'source-layer': 'power-line',
		minzoom: 0,
		filter: ['==', 'is_dc', true],
		layout: { 'line-cap': 'round' },
		paint: { 'line-color': HVDC_COLOR, 'line-width': 4.5, 'line-opacity': 0.95 }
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

	// 5. Substations, towers, poles
	{
		id: 'power_substation_pt',
		type: 'circle',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 6,
		filter: ['==', 'kind', 'substation'],
		paint: {
			'circle-color': '#ef4444',
			'circle-opacity': 0.9,
			'circle-radius': 4,
			'circle-stroke-color': '#ffffff',
			'circle-stroke-width': 1
		}
	},
	{
		id: 'power_tower_pt',
		type: 'circle',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 13,
		filter: ['==', 'kind', 'tower'],
		paint: {
			'circle-color': '#ffffff',
			'circle-opacity': 0.9,
			'circle-radius': 3,
			'circle-stroke-color': '#111111',
			'circle-stroke-width': 1.2
		}
	},
	{
		id: 'power_pole_pt',
		type: 'circle',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 14,
		filter: ['==', 'kind', 'pole'],
		paint: {
			'circle-color': '#dddddd',
			'circle-opacity': 0.85,
			'circle-radius': 2,
			'circle-stroke-color': '#111111',
			'circle-stroke-width': 1
		}
	},

	// 6. Labels
	{
		id: 'power_substation_label',
		type: 'symbol',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 11,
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
		minzoom: 10,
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
	name: 'Powermap OSM Power Overlay',
	id: 'powermap_josm_overlay',
	sources: {
		power: {
			type: 'vector',
			tiles: [tilesUrl],
			minzoom: 0,
			maxzoom: 14,
			attribution: '© OpenStreetMap contributors, power.kreed.org'
		}
	},
	layers
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(style, null, 2)}\n`, 'utf8');
console.log(`Generated ${outPath} (${layers.length} layers, tiles=${tilesUrl})`);
