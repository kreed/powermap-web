#!/usr/bin/env node
// Generates static/josm-power-overlay.json from src/lib/style/palette.ts.
// Uses conservative Mapbox Style v8 syntax supported by JOSM's built-in MVT renderer
// (single binary comparator filters, flat paint values, {token} text substitution).
//
// JOSM quirks handled here:
// - Layers.java ignores `source-layer` and assigns each layer its own `::id` MapCSS subpart
//   stored in an unordered HashMap, so overlapping filters stack unpredictably.
// - Single-ring MVT polygons become closed VectorWays that match `way` selectors.
// - Therefore: lines filter on `voltage1` at z8+ (not present on polygons; `max_voltage` is
//   only used at z0-z7 before polygons exist), substation fills/points filter on mutually
//   exclusive `substation_voltage` (-1 HVDC, 0 untagged/<20kV, exact volts >=20kV), and
//   polygon outlines read open-linestring boundaries from `power-polygon-outline` using
//   disjoint `outline_kind` / `outline_voltage` properties (avoiding tile-boundary cut lines).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	HVDC_COLOR,
	MISSING_VOLTAGE_COLOR,
	SOLAR_POLYGON_COLORS,
	VOLTAGE_TIERS
} from '../src/lib/style/palette.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const staticDir = resolve(__dirname, '../static');
const outPath = resolve(staticDir, 'josm-power-overlay.json');

const tilesUrl = process.env.PUBLIC_JOSM_TILES_URL || 'https://ohmsm.org/tiles/power/{z}/{x}/{y}';

const substationVoltageEntries: Array<{ suffix: string; value: number; color: string }> = [
	{ suffix: '0', value: 0, color: MISSING_VOLTAGE_COLOR },
	...VOLTAGE_TIERS.flatMap((tier) =>
		tier.voltages.map((volts) => ({
			suffix: String(volts),
			value: volts,
			color: tier.color
		}))
	),
	{ suffix: 'hvdc', value: -1, color: HVDC_COLOR }
];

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
			'fill-opacity': 0.14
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
			'fill-opacity': 0.25
		}
	},
	// Mutually exclusive substation fills via `substation_voltage` (never stacks fallback
	// fills and never fills closed power-line loops)
	...substationVoltageEntries.map(({ suffix, value, color }) => ({
		id: `power_substation_fill_${suffix}`,
		type: 'fill',
		source: 'power',
		'source-layer': 'power-polygon',
		minzoom: 11,
		filter: ['==', 'substation_voltage', value],
		paint: {
			'fill-color': color,
			'fill-opacity': 0.22
		}
	})),

	// 2. Open-linestring polygon outlines (no artificial tile-boundary closing edges)
	{
		id: 'power_plant_outline',
		type: 'line',
		source: 'power',
		'source-layer': 'power-polygon-outline',
		minzoom: 11,
		filter: ['==', 'outline_kind', 'plant'],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': '#a3a3a3',
			'line-width': 1.2,
			'line-opacity': 1
		}
	},
	...substationVoltageEntries.map(({ suffix, value, color }) => ({
		id: `power_substation_outline_${suffix}`,
		type: 'line',
		source: 'power',
		'source-layer': 'power-polygon-outline',
		minzoom: 11,
		filter: ['==', 'outline_voltage', value],
		layout: { 'line-cap': 'butt' },
		paint: {
			'line-color': color,
			'line-width': 1.8,
			'line-opacity': 1
		}
	})),

	// 3. Base lines (missing/low voltage)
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

	// 4. Exact-voltage line layers
	// - z0-z7 (maxzoom: 8): power-line lowzoom only has `max_voltage` and no polygons exist yet.
	// - z8+: filter on `voltage1` (= max_voltage on power-line, absent on power-polygon) so
	//   line rules never stroke substation polygons.
	...VOLTAGE_TIERS.filter((tier) => tier.josmMinZoom < 8).flatMap((tier) =>
		tier.voltages.map((volts) => ({
			id: `power_line_low_${volts}`,
			type: 'line',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: tier.josmMinZoom,
			maxzoom: 8,
			filter: ['==', 'max_voltage', volts],
			layout: { 'line-cap': 'round' },
			paint: {
				'line-color': tier.color,
				'line-width': tier.josmWidth,
				'line-opacity': 1
			}
		}))
	),
	...VOLTAGE_TIERS.flatMap((tier) =>
		tier.voltages.map((volts) => ({
			id: `power_line_${volts}`,
			type: 'line',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: Math.max(8, tier.josmMinZoom),
			filter: ['==', 'voltage1', volts],
			layout: { 'line-cap': 'round' },
			paint: {
				'line-color': tier.color,
				'line-width': tier.josmWidth,
				'line-opacity': 1
			}
		}))
	),

	// 5. HVDC, underground/cable, construction, disused, busbar/bay overlays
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

	// 6. Substation points (z5-z11; polygons take over at z11+)
	...substationVoltageEntries.map(({ suffix, value, color }) => ({
		id: `power_substation_pt_${suffix}`,
		type: 'circle',
		source: 'power',
		'source-layer': 'power-point',
		minzoom: 5,
		maxzoom: 12,
		filter: ['==', 'substation_voltage', value],
		paint: {
			'circle-color': color,
			'circle-opacity': 0.9,
			'circle-radius': 4,
			'circle-stroke-color': '#ffffff',
			'circle-stroke-width': 1
		}
	})),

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
	name: 'ohmsm_power_overlay',
	id: 'ohmsm_power_overlay',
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
console.log(`Generated ${outPath} (${layers.length} layers, tiles=${tilesUrl})`);
