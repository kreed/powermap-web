import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl';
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
