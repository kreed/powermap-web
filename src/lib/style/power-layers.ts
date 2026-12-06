import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';
import { FUEL_ICONS, MISSING_VOLTAGE_COLOR, voltageColorExpression } from './palette.js';

export interface LayerVisibility {
	lines: boolean;
	substations: boolean;
	plants: boolean;
	equipment: boolean;
}

export interface LineLayerSpec {
	id: string;
	filter: FilterSpecification;
	voltageProperty?: string;
	dasharray?: number[];
	width?: ExpressionSpecification | number;
	minzoom?: number;
}

const DEFAULT_LINE_WIDTH: ExpressionSpecification = [
	'interpolate',
	['exponential', 1.5],
	['zoom'],
	2,
	1.2,
	8,
	1.8,
	14,
	3.5
];

export const POWER_LINE_LAYERS: LineLayerSpec[] = [
	{
		id: 'line_minor',
		filter: ['==', ['get', 'kind'], 'minor_line'],
		voltageProperty: 'max_voltage',
		width: 1.5,
		minzoom: 12
	},
	{
		id: 'line_minor_cable',
		filter: ['==', ['get', 'kind'], 'minor_cable'],
		voltageProperty: 'max_voltage',
		dasharray: [2, 2],
		width: 1.5,
		minzoom: 12
	},
	{
		id: 'line_cable',
		filter: ['==', ['get', 'kind'], 'cable'],
		voltageProperty: 'max_voltage',
		dasharray: [2, 2],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_0v',
		filter: [
			'all',
			['==', ['get', 'kind'], 'line'],
			['==', ['coalesce', ['get', 'voltage_count'], 0], 0]
		],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_1v',
		filter: [
			'all',
			['==', ['get', 'kind'], 'line'],
			['==', ['coalesce', ['get', 'voltage_count'], 1], 1]
		],
		voltageProperty: 'max_voltage',
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_2v1',
		filter: ['all', ['==', ['get', 'kind'], 'line'], ['==', ['get', 'voltage_count'], 2]],
		voltageProperty: 'voltage1',
		dasharray: [2, 2],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_2v2',
		filter: ['all', ['==', ['get', 'kind'], 'line'], ['==', ['get', 'voltage_count'], 2]],
		voltageProperty: 'voltage2',
		dasharray: [0, 2, 2],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_3v1',
		filter: ['all', ['==', ['get', 'kind'], 'line'], ['>=', ['get', 'voltage_count'], 3]],
		voltageProperty: 'voltage1',
		dasharray: [2, 4],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_3v2',
		filter: ['all', ['==', ['get', 'kind'], 'line'], ['>=', ['get', 'voltage_count'], 3]],
		voltageProperty: 'voltage2',
		dasharray: [0, 2, 2, 2],
		width: DEFAULT_LINE_WIDTH
	},
	{
		id: 'line_3v3',
		filter: ['all', ['==', ['get', 'kind'], 'line'], ['>=', ['get', 'voltage_count'], 3]],
		voltageProperty: 'voltage3',
		dasharray: [0, 4, 2],
		width: DEFAULT_LINE_WIDTH
	}
];

export function lineColorPaint(
	voltageProperty: string | undefined,
	highlightGridId: string | null
): ExpressionSpecification | string {
	const base = voltageProperty
		? (voltageColorExpression(voltageProperty) as ExpressionSpecification)
		: MISSING_VOLTAGE_COLOR;

	if (!highlightGridId) {
		return base;
	}

	return [
		'case',
		['==', ['get', 'grid_id'], highlightGridId],
		base,
		'#4b5563'
	] as ExpressionSpecification;
}

export function lineOpacityPaint(highlightGridId: string | null): ExpressionSpecification | number {
	if (!highlightGridId) {
		return ['case', ['==', ['get', 'disused'], true], 0.45, 0.95] as ExpressionSpecification;
	}
	return [
		'case',
		['==', ['get', 'grid_id'], highlightGridId],
		0.95,
		0.2
	] as ExpressionSpecification;
}

export function plantIconExpression(): ExpressionSpecification {
	const expr: unknown[] = ['match', ['coalesce', ['get', 'fuel'], '']];
	for (const fuel of FUEL_ICONS) {
		expr.push(fuel, `power:${fuel}`);
	}
	expr.push('power:unknown_fuel');
	return expr as ExpressionSpecification;
}

export function generatorIconExpression(): ExpressionSpecification {
	const expr: unknown[] = ['match', ['coalesce', ['get', 'fuel'], '']];
	for (const fuel of FUEL_ICONS) {
		expr.push(fuel, `power:${fuel}_gen`);
	}
	expr.push('power:unknown_fuel');
	return expr as ExpressionSpecification;
}

export const CLICKABLE_LAYER_IDS = [
	'line_1v',
	'line_2v1',
	'line_3v1',
	'line_0v',
	'line_cable',
	'line_minor',
	'line_minor_cable',
	'line_label',
	'substation_point',
	'substation_label',
	'plant_label',
	'generator_label',
	'equipment_symbols'
];

export interface PowerLayerOptions {
	visibility: LayerVisibility;
	isDarkBg: boolean;
	highlightGridId: string | null;
}

export function buildPowerLayers({
	visibility,
	isDarkBg,
	highlightGridId
}: PowerLayerOptions): LayerSpecification[] {
	const labelColor = isDarkBg ? '#f3f4f6' : '#374151';
	const labelHalo = isDarkBg ? '#09090b' : '#ffffff';

	const layers: LayerSpecification[] = [
		{
			id: 'generator_polygon',
			type: 'fill',
			source: 'power',
			'source-layer': 'power-polygon',
			minzoom: 13,
			filter: ['==', ['get', 'kind'], 'generator'],
			layout: { visibility: visibility.plants ? 'visible' : 'none' },
			paint: {
				'fill-color': '#818cf8',
				'fill-opacity': 0.25,
				'fill-outline-color': '#6366f1'
			}
		},
		{
			id: 'power_area_outline',
			type: 'line',
			source: 'power',
			'source-layer': 'power-polygon',
			minzoom: 11,
			filter: ['in', ['get', 'kind'], ['literal', ['substation', 'plant']]],
			layout: {
				visibility: visibility.substations || visibility.plants ? 'visible' : 'none'
			},
			paint: {
				'line-color': isDarkBg ? '#a3a3a3' : '#525252',
				'line-width': 1.2
			}
		}
	];

	for (const layer of POWER_LINE_LAYERS) {
		layers.push({
			id: layer.id,
			type: 'line',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: layer.minzoom ?? 0,
			filter: layer.filter,
			layout: {
				'line-join': 'round',
				'line-cap': 'round',
				visibility: visibility.lines ? 'visible' : 'none'
			},
			paint: {
				'line-color': lineColorPaint(layer.voltageProperty, highlightGridId),
				'line-width': layer.width ?? 2,
				'line-opacity': lineOpacityPaint(highlightGridId),
				...(layer.dasharray ? { 'line-dasharray': layer.dasharray } : {})
			}
		});
	}

	layers.push(
		{
			id: 'line_construction',
			type: 'line',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: 6,
			filter: ['==', ['get', 'construction'], true],
			layout: { visibility: visibility.lines ? 'visible' : 'none' },
			paint: {
				'line-color': '#ffffff',
				'line-width': 2.5,
				'line-opacity': 0.8,
				'line-dasharray': [4, 4]
			}
		},
		{
			id: 'substation_point',
			type: 'circle',
			source: 'power',
			'source-layer': 'power-point',
			minzoom: 5,
			maxzoom: 14,
			filter: ['==', ['get', 'kind'], 'substation'],
			layout: { visibility: visibility.substations ? 'visible' : 'none' },
			paint: {
				'circle-color': voltageColorExpression('max_voltage') as ExpressionSpecification,
				'circle-stroke-color': isDarkBg ? '#09090b' : '#ffffff',
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 6]
			}
		},
		{
			id: 'equipment_symbols',
			type: 'symbol',
			source: 'power',
			'source-layer': 'power-point',
			minzoom: 13,
			filter: [
				'in',
				['get', 'kind'],
				[
					'literal',
					['tower', 'pole', 'portal', 'switch', 'transformer', 'compensator', 'converter']
				]
			],
			layout: {
				visibility: visibility.equipment ? 'visible' : 'none',
				'icon-image': ['concat', 'power:', ['get', 'kind']],
				'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 16, 1],
				'icon-allow-overlap': true
			}
		},
		{
			id: 'line_label',
			type: 'symbol',
			source: 'power',
			'source-layer': 'power-line',
			minzoom: 10,
			layout: {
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
			},
			paint: {
				'text-color': labelColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: 'substation_label',
			type: 'symbol',
			source: 'power',
			'source-layer': 'power-point',
			minzoom: 10,
			filter: ['==', ['get', 'kind'], 'substation'],
			layout: {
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
			},
			paint: {
				'text-color': labelColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: 'plant_label',
			type: 'symbol',
			source: 'power',
			'source-layer': 'power-point',
			minzoom: 6,
			filter: ['==', ['get', 'kind'], 'plant'],
			layout: {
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
			},
			paint: {
				'text-color': labelColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: 'generator_label',
			type: 'symbol',
			source: 'power',
			'source-layer': 'power-point',
			minzoom: 10,
			filter: ['==', ['get', 'kind'], 'generator'],
			layout: {
				visibility: visibility.plants ? 'visible' : 'none',
				'icon-image': generatorIconExpression(),
				'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 15, 0.9],
				'icon-allow-overlap': true,
				'text-offset': [0, 1.8],
				'text-size': 11,
				'text-field': ['step', ['zoom'], '', 15, ['coalesce', ['get', 'name'], '']]
			},
			paint: {
				'text-color': labelColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		}
	);

	return layers;
}
