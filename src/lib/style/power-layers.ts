import type {
	ExpressionSpecification,
	FilterSpecification,
	LayerSpecification,
	Map as MapLibreMap
} from 'maplibre-gl';
import {
	EQUIPMENT_KINDS,
	FUEL_ICONS,
	GENERATOR_POLYGON_COLORS,
	HVDC_MIN_VOLTS,
	MISSING_VOLTAGE_COLOR,
	voltageColorExpression,
	voltageColorFromExpr
} from './palette.js';

/** Archive lower bound: 2012-01-01T00:00:00Z */
export const HISTORY_MIN_TS = 1_325_376_000;

export const HISTORY_SOURCE_ID = 'power-history';
export const HISTORY_LAYER_PREFIX = 'history_';

export interface LayerVisibility {
	lines: boolean;
	substations: boolean;
	plants: boolean;
	equipment: boolean;
}

export interface LineLayerSpec {
	id: string;
	filter: FilterSpecification;
	voltageProperty?: string | string[];
	voltageExpr?: ExpressionSpecification;
	dasharray?: number[];
	width?: ExpressionSpecification | number;
	offset?: ExpressionSpecification | number;
	cap?: 'butt' | 'round' | 'square';
	sortKey?: ExpressionSpecification | number;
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

const PARALLEL_LINE_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	2,
	1.0,
	8,
	1.3,
	12,
	1.9,
	15,
	2.6
];

const PARALLEL_OFFSET_STOPS: ReadonlyArray<readonly [number, number]> = [
	[8, 0.9],
	[11, 1.5],
	[14, 2.2],
	[16, 2.8]
];

function parallelOffset(multiplier: number): ExpressionSpecification {
	const stops: unknown[] = [6, 0];
	for (const [zoom, unit] of PARALLEL_OFFSET_STOPS) {
		stops.push(zoom, Number((unit * multiplier).toFixed(2)));
	}
	return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

const CIRCUIT_COUNT: ExpressionSpecification = ['to-number', ['get', 'circuits'], 1];
const VOLTAGE_COUNT: ExpressionSpecification = ['coalesce', ['get', 'voltage_count'], 0];
const IS_DC: ExpressionSpecification = ['==', ['get', 'is_dc'], true];
const IS_BUSBAR: ExpressionSpecification = ['==', ['get', 'line_subtype'], 'busbar'];
const IS_BAY: ExpressionSpecification = ['==', ['get', 'line_subtype'], 'bay'];
const IS_UNDERGROUND_TIER: ExpressionSpecification = ['==', ['coalesce', ['get', 'z_tier'], 1], -1];
const IS_OVERHEAD_REGULAR: ExpressionSpecification = [
	'all',
	['==', ['get', 'kind'], 'line'],
	['!', IS_BUSBAR],
	['!', IS_BAY],
	['!', IS_UNDERGROUND_TIER]
];

const BUSBAR_LINE_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	8,
	1.5,
	12,
	2.6,
	14,
	5.0,
	16,
	6.8,
	18,
	8.2,
	19,
	9.0
];

const BAY_LINE_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	8,
	1.0,
	12,
	1.4,
	14,
	2.0,
	16,
	3.6,
	17,
	5.6,
	18,
	7.6,
	19,
	8.6
];

const SUBSTATION_CASING_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	8,
	['case', IS_BUSBAR, 2.5, 2.0],
	12,
	['case', IS_BUSBAR, 4.2, 2.8],
	14,
	['case', IS_BUSBAR, 7.2, 4.0],
	16,
	['case', IS_BUSBAR, 9.2, 5.6],
	17,
	['case', IS_BUSBAR, 10.0, 7.6],
	18,
	['case', IS_BUSBAR, 11.0, 9.6],
	19,
	['case', IS_BUSBAR, 11.8, 10.6]
];

const OVERHEAD_CASING_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	15.5,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.1, 4.8],
	17,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.3, 4.6],
	18,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.3, 4.4]
];

const TRACK_COUNT: ExpressionSpecification = ['min', 4, ['max', 1, VOLTAGE_COUNT, CIRCUIT_COUNT]];
const IS_TWO_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 2];
const IS_THREE_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 3];
const IS_FOUR_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 4];
const IS_THREE_OR_MORE: ExpressionSpecification = ['>=', TRACK_COUNT, 3];
const IS_MULTI_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 2];

function multiTrackOffset(multipliers: {
	four: number;
	three: number;
	two?: number;
	one?: number;
}): ExpressionSpecification {
	const stops: unknown[] = [6, 0];
	for (const [zoom, unit] of PARALLEL_OFFSET_STOPS) {
		const val = (m: number) => Number((unit * m).toFixed(2));
		const expr: unknown[] = ['case', IS_FOUR_TRACK, val(multipliers.four)];
		if (multipliers.two !== undefined) {
			expr.push(IS_THREE_TRACK, val(multipliers.three));
			if (multipliers.one !== undefined) {
				expr.push(IS_TWO_TRACK, val(multipliers.two), val(multipliers.one));
			} else {
				expr.push(val(multipliers.two));
			}
		} else {
			expr.push(val(multipliers.three));
		}
		stops.push(zoom, expr);
	}
	return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

const TRACK_1_WIDTH: ExpressionSpecification = [
	'interpolate',
	['linear'],
	['zoom'],
	2,
	['case', IS_MULTI_TRACK, 1.0, 1.2],
	8,
	['case', IS_MULTI_TRACK, 1.3, 1.8],
	12,
	['case', IS_MULTI_TRACK, 1.9, 2.5],
	14,
	['case', IS_MULTI_TRACK, 2.37, 3.5],
	15,
	['case', IS_MULTI_TRACK, 2.6, 3.5],
	17,
	['case', IS_MULTI_TRACK, 2.6, 2.8],
	18,
	['case', IS_MULTI_TRACK, 2.6, 2.6]
];

const TRACK_1_OFFSET = multiTrackOffset({ four: -3, three: -2, two: -1, one: 0 });
const TRACK_2_OFFSET = multiTrackOffset({ four: -1, three: 0, two: 1 });
const TRACK_3_OFFSET = multiTrackOffset({ four: 1, three: 2 });
const TRACK_4_OFFSET = parallelOffset(3);

function trackVoltageExpr(voltageProperty: string | string[]): ExpressionSpecification {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	return ['coalesce', ...props.map((p): ExpressionSpecification => ['get', p]), 0];
}

function voltageSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	// Boost HVDC (>= 40 kV) so HVDC links stay above lower-voltage AC lines.
	return ['case', ['all', IS_DC, ['>=', v, HVDC_MIN_VOLTS]], ['max', v, 500_000], v];
}

export function voltageSortKey(voltageProperty: string | string[]): ExpressionSpecification {
	return voltageSortKeyFromExpr(trackVoltageExpr(voltageProperty));
}

interface VoltageBandSpec {
	id: string;
	minzoom?: number;
	filter: (v: ExpressionSpecification) => ExpressionSpecification;
}

// Overhead lines and cables are banded by voltage group (distribution < subtransmission < transmission)
// and within each band stacked track 3 -> track 2 -> track 1 with line-sort-key = track voltage,
// so higher-voltage lines always render above lower-voltage single- or multi-circuit lines.
// Low-voltage/untagged DC lines (< 40 kV, e.g. railway traction & electrode lines) stay in the
// distribution band rather than being promoted to transmission/HVDC.
const VOLTAGE_BANDS: ReadonlyArray<VoltageBandSpec> = [
	{
		id: 'dist',
		minzoom: 8,
		filter: (v) => ['<', v, HVDC_MIN_VOLTS]
	},
	{
		id: 'subtx',
		minzoom: 5,
		filter: (v) => ['all', ['>=', v, HVDC_MIN_VOLTS], ['<', v, 200_000]]
	},
	{
		id: 'tx',
		filter: (v) => ['>=', v, 200_000]
	}
];

const TRACK_1_VOLTAGE = trackVoltageExpr(['voltage1', 'max_voltage']);
const TRACK_2_VOLTAGE: ExpressionSpecification = [
	'case',
	['>=', VOLTAGE_COUNT, TRACK_COUNT],
	trackVoltageExpr(['voltage2', 'voltage1', 'max_voltage']),
	TRACK_1_VOLTAGE
];
const TRACK_3_VOLTAGE: ExpressionSpecification = [
	'case',
	['>=', VOLTAGE_COUNT, TRACK_COUNT],
	trackVoltageExpr(['voltage3', 'voltage2', 'voltage1', 'max_voltage']),
	trackVoltageExpr(['voltage2', 'voltage1', 'max_voltage'])
];
const TRACK_4_VOLTAGE = trackVoltageExpr([
	'voltage4',
	'voltage3',
	'voltage2',
	'voltage1',
	'max_voltage'
]);

function lineLayerSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	// Respect explicit OSM `layer` when present within a band, falling back to voltage ordering.
	return ['+', ['*', ['coalesce', ['get', 'layer'], 0], 2_000_000], voltageSortKeyFromExpr(v)];
}

function buildCableLineLayers(): LineLayerSpec[] {
	const v = trackVoltageExpr('max_voltage');
	return VOLTAGE_BANDS.map((band) => ({
		id: `line_cable_${band.id}`,
		filter: [
			'all',
			[
				'any',
				['==', ['get', 'kind'], 'cable'],
				['all', ['==', ['get', 'kind'], 'line'], IS_UNDERGROUND_TIER]
			],
			band.filter(v)
		],
		voltageProperty: 'max_voltage',
		dasharray: [2, 2],
		width: DEFAULT_LINE_WIDTH,
		sortKey: lineLayerSortKeyFromExpr(v),
		...(band.id === 'dist'
			? { minzoom: 12 }
			: band.minzoom !== undefined
				? { minzoom: band.minzoom }
				: {})
	}));
}

function buildOverheadLineLayers(): LineLayerSpec[] {
	const layers: LineLayerSpec[] = [];

	for (const band of VOLTAGE_BANDS) {
		const multiMinzoom = Math.max(band.minzoom ?? 0, 8);
		layers.push(
			{
				id: `line_${band.id}_4`,
				filter: ['all', IS_OVERHEAD_REGULAR, IS_FOUR_TRACK, band.filter(TRACK_4_VOLTAGE)],
				voltageExpr: TRACK_4_VOLTAGE,
				width: PARALLEL_LINE_WIDTH,
				offset: TRACK_4_OFFSET,
				sortKey: lineLayerSortKeyFromExpr(TRACK_4_VOLTAGE),
				minzoom: multiMinzoom
			},
			{
				id: `line_${band.id}_3`,
				filter: ['all', IS_OVERHEAD_REGULAR, IS_THREE_OR_MORE, band.filter(TRACK_3_VOLTAGE)],
				voltageExpr: TRACK_3_VOLTAGE,
				width: PARALLEL_LINE_WIDTH,
				offset: TRACK_3_OFFSET,
				sortKey: lineLayerSortKeyFromExpr(TRACK_3_VOLTAGE),
				minzoom: multiMinzoom
			},
			{
				id: `line_${band.id}_2`,
				filter: ['all', IS_OVERHEAD_REGULAR, IS_MULTI_TRACK, band.filter(TRACK_2_VOLTAGE)],
				voltageExpr: TRACK_2_VOLTAGE,
				width: PARALLEL_LINE_WIDTH,
				offset: TRACK_2_OFFSET,
				sortKey: lineLayerSortKeyFromExpr(TRACK_2_VOLTAGE),
				minzoom: multiMinzoom
			},
			{
				id: `line_${band.id}_1`,
				filter: ['all', IS_OVERHEAD_REGULAR, band.filter(TRACK_1_VOLTAGE)],
				voltageExpr: TRACK_1_VOLTAGE,
				width: TRACK_1_WIDTH,
				offset: TRACK_1_OFFSET,
				sortKey: lineLayerSortKeyFromExpr(TRACK_1_VOLTAGE),
				...(band.minzoom !== undefined ? { minzoom: band.minzoom } : {})
			}
		);
	}
	return layers;
}

const OVERHEAD_KIND_FILTER: ExpressionSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['line', 'minor_line']]
];

const SUBSTATION_LINE_CASING_FILTER: FilterSpecification = [
	'all',
	OVERHEAD_KIND_FILTER,
	['in', ['get', 'line_subtype'], ['literal', ['busbar', 'bay']]]
];
const OVERHEAD_LINE_LAYER_IDS = [
	'line_minor',
	...buildOverheadLineLayers().map((l) => l.id)
] as const;

const PARALLAX_LINE_LAYER_IDS = [
	'line_portal_casing',
	'line_portal',
	'line_overhead_casing',
	...OVERHEAD_LINE_LAYER_IDS,
	'line_construction'
] as const;

const OVERHEAD_SHADOW_FILTER: FilterSpecification = [
	'any',
	IS_OVERHEAD_REGULAR,
	[
		'all',
		['==', ['get', 'kind'], 'minor_line'],
		['!', IS_BUSBAR],
		['!', IS_BAY],
		['!', IS_UNDERGROUND_TIER]
	]
];
const OVERHEAD_LINE_CASING_FILTER: FilterSpecification = [
	'any',
	['all', IS_OVERHEAD_REGULAR, ['!', IS_MULTI_TRACK]],
	[
		'all',
		['==', ['get', 'kind'], 'minor_line'],
		['!', IS_BUSBAR],
		['!', IS_BAY],
		['!', IS_UNDERGROUND_TIER]
	]
];
const BAY_LINE_FILTER: FilterSpecification = ['all', OVERHEAD_KIND_FILTER, IS_BAY];
const BUSBAR_LINE_FILTER: FilterSpecification = ['all', OVERHEAD_KIND_FILTER, IS_BUSBAR];

export const POWER_LINE_LAYERS: LineLayerSpec[] = [
	{
		id: 'line_minor_cable',
		filter: [
			'any',
			['==', ['get', 'kind'], 'minor_cable'],
			['all', ['==', ['get', 'kind'], 'minor_line'], IS_UNDERGROUND_TIER]
		],
		voltageProperty: 'max_voltage',
		dasharray: [2, 2],
		width: 1.5,
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 12
	},
	...buildCableLineLayers(),
	{
		id: 'line_bay',
		filter: BAY_LINE_FILTER,
		voltageProperty: 'max_voltage',
		width: BAY_LINE_WIDTH,
		cap: 'butt',
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 8
	},
	{
		id: 'line_busbar',
		filter: BUSBAR_LINE_FILTER,
		voltageProperty: 'max_voltage',
		width: BUSBAR_LINE_WIDTH,
		cap: 'butt',
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 8
	},
	{
		id: 'line_minor',
		filter: [
			'all',
			['==', ['get', 'kind'], 'minor_line'],
			['!', IS_BUSBAR],
			['!', IS_BAY],
			['!', IS_UNDERGROUND_TIER]
		],
		voltageProperty: 'max_voltage',
		width: 1.5,
		sortKey: lineLayerSortKeyFromExpr(trackVoltageExpr('max_voltage')),
		minzoom: 12
	},
	...buildOverheadLineLayers()
];

export interface GridFilter {
	include: readonly string[];
	exclude: readonly string[];
}

export const EMPTY_GRID_FILTER: GridFilter = { include: [], exclude: [] };

export function hasGridFilter(filter: GridFilter | null | undefined): boolean {
	return Boolean(filter && (filter.include.length > 0 || filter.exclude.length > 0));
}

function gridMatchAny(gridIds: readonly string[]): ExpressionSpecification {
	if (gridIds.length === 1) {
		const id = gridIds[0];
		return [
			'any',
			['==', ['get', 'grid_id'], id],
			['all', ['has', 'grid_ids'], ['in', `;${id};`, ['get', 'grid_ids']]]
		];
	}
	return [
		'any',
		['in', ['coalesce', ['get', 'grid_id'], ''], ['literal', [...gridIds]]],
		...gridIds.map(
			(id): ExpressionSpecification => [
				'all',
				['has', 'grid_ids'],
				['in', `;${id};`, ['get', 'grid_ids']]
			]
		)
	];
}

function gridFilterMatchExpression(
	gridFilter: GridFilter | null | undefined
): ExpressionSpecification | null {
	if (!gridFilter) return null;
	const hasInclude = gridFilter.include.length > 0;
	const hasExclude = gridFilter.exclude.length > 0;
	if (!hasInclude && !hasExclude) return null;
	if (hasInclude && !hasExclude) return gridMatchAny(gridFilter.include);
	if (!hasInclude && hasExclude) return ['!', gridMatchAny(gridFilter.exclude)];
	return ['all', gridMatchAny(gridFilter.include), ['!', gridMatchAny(gridFilter.exclude)]];
}

export function lineColorPaint(
	layer: Pick<LineLayerSpec, 'voltageProperty' | 'voltageExpr'>,
	gridFilter: GridFilter | null,
	isDarkBg = false
): ExpressionSpecification | string {
	const base = layer.voltageExpr
		? (voltageColorFromExpr(layer.voltageExpr, isDarkBg) as ExpressionSpecification)
		: layer.voltageProperty
			? (voltageColorExpression(layer.voltageProperty, isDarkBg) as ExpressionSpecification)
			: MISSING_VOLTAGE_COLOR;

	const match = gridFilterMatchExpression(gridFilter);
	if (!match) {
		return base;
	}

	return ['case', match, base, '#4b5563'] as ExpressionSpecification;
}

export function lineOpacityPaint(gridFilter: GridFilter | null): ExpressionSpecification | number {
	const base: ExpressionSpecification = ['case', ['==', ['get', 'disused'], true], 0.45, 0.95];
	const match = gridFilterMatchExpression(gridFilter);
	if (!match) {
		return base;
	}
	return ['case', match, base, 0.2] as ExpressionSpecification;
}

function bayOpacityPaint(
	gridFilter: GridFilter | null,
	isDarkBg: boolean
): ExpressionSpecification {
	const highZoomOpacity = isDarkBg ? 0.58 : 0.42;
	const active: ExpressionSpecification = [
		'case',
		['==', ['get', 'disused'], true],
		0.32,
		highZoomOpacity
	];
	const normal: ExpressionSpecification = ['case', ['==', ['get', 'disused'], true], 0.45, 0.95];
	const match = gridFilterMatchExpression(gridFilter);
	const lowStop: ExpressionSpecification = match
		? (['case', match, normal, 0.15] as ExpressionSpecification)
		: normal;
	const highStop: ExpressionSpecification = match
		? (['case', match, active, 0.15] as ExpressionSpecification)
		: active;
	return ['interpolate', ['linear'], ['zoom'], 15.5, lowStop, 17, highStop];
}

function overheadCasingOpacityPaint(gridFilter: GridFilter | null): ExpressionSpecification {
	const base: ExpressionSpecification = ['case', ['==', ['get', 'disused'], true], 0.45, 0.95];
	const match = gridFilterMatchExpression(gridFilter);
	const effective: ExpressionSpecification = match
		? (['case', match, base, 0.15] as ExpressionSpecification)
		: base;
	return ['interpolate', ['linear'], ['zoom'], 15.5, 0, 16.8, effective];
}

function gridOpacityPaint(
	base: ExpressionSpecification | number,
	gridFilter: GridFilter | null,
	dimmed = 0.15
): ExpressionSpecification | number {
	const match = gridFilterMatchExpression(gridFilter);
	if (!match) {
		return base;
	}
	return ['case', match, base, dimmed] as ExpressionSpecification;
}

const PLANT_OUTLINE_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'outline_disused'], true],
	0.4,
	1
];
const SUBSTATION_FILL_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.12,
	['==', ['get', 'construction'], true],
	0.16,
	0.22
];
const SWITCHGEAR_FILL_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.14,
	['==', ['get', 'construction'], true],
	0.2,
	0.32
];
const SUBSTATION_OUTLINE_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'outline_disused'], true],
	0.4,
	['==', ['get', 'outline_construction'], true],
	0.75,
	0.85
];
const STATUS_ICON_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.45,
	['==', ['get', 'construction'], true],
	0.7,
	1
];
const STATUS_TEXT_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.75,
	1
];

export function plantIconExpression(): ExpressionSpecification {
	const expr: unknown[] = ['match', ['coalesce', ['get', 'fuel'], '']];
	for (const fuel of FUEL_ICONS) {
		expr.push(fuel, `power:${fuel}`);
	}
	expr.push('oil', 'power:diesel');
	expr.push('power:unknown_fuel');
	return expr as ExpressionSpecification;
}

export function generatorIconExpression(): ExpressionSpecification {
	const expr: unknown[] = ['match', ['coalesce', ['get', 'fuel'], '']];
	for (const fuel of FUEL_ICONS) {
		expr.push(fuel, `power:${fuel}_gen`);
	}
	expr.push('oil', 'power:diesel_gen');
	expr.push('power:unknown_fuel_gen');
	return expr as ExpressionSpecification;
}

const COMPENSATOR_REACTOR_TYPES = ['shunt_reactor', 'series_reactor', 'reactor', 'petersen_coil'];

const COMPENSATOR_ACTIVE_TYPES = [
	'synchronous_condenser',
	'statcom',
	'static_var',
	'svc',
	'upfc',
	'unified_power_flow_controller',
	'sssc',
	'static_synchronous_series_compensator',
	'voltage_regulator',
	'mscdn'
];

export function equipmentIconExpression(): ExpressionSpecification {
	return [
		'case',
		['==', ['get', 'kind'], 'switch'],
		[
			'match',
			['coalesce', ['get', 'switch'], ''],
			'circuit_breaker',
			'power:circuit_breaker',
			'disconnector',
			'power:disconnector',
			'power:switch'
		],
		['==', ['get', 'kind'], 'compensator'],
		[
			'case',
			['in', ['coalesce', ['get', 'compensator'], ''], ['literal', COMPENSATOR_REACTOR_TYPES]],
			'power:compensator_reactor',
			['in', ['coalesce', ['get', 'compensator'], ''], ['literal', COMPENSATOR_ACTIVE_TYPES]],
			'power:compensator_active',
			'power:compensator_capacitor'
		],
		['concat', 'power:', ['get', 'kind']]
	];
}

export const CLICKABLE_LAYER_IDS = [
	'grid_seam_point',
	'grid_seam_line',
	'converter_symbol',
	'equipment_symbols_overhead',
	'equipment_symbols_tx_overhead',
	'support_symbols',
	'line_portal',
	'generator_label',
	'plant_label',
	'plant_label_minor',
	'substation_label',
	'substation_label_outline',
	'substation_point',
	'line_label',
	...[...POWER_LINE_LAYERS].reverse().map((l) => l.id),
	'equipment_symbols_ground',
	'generator_polygon',
	'switchgear_fill',
	'substation_fill',
	'plant_fill'
];

export function clickableLayerIds(idPrefix = ''): string[] {
	return idPrefix ? CLICKABLE_LAYER_IDS.map((id) => `${idPrefix}${id}`) : CLICKABLE_LAYER_IDS;
}

const PLANT_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'plant'];
const SUBSTATION_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'substation'];
const SWITCHGEAR_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'switchgear'];
const GENERATOR_POLYGON_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'generator'];
const SUBSTATION_OUTLINE_FILTER: FilterSpecification = [
	'==',
	['get', 'outline_kind'],
	'substation'
];
const SWITCHGEAR_OUTLINE_FILTER: FilterSpecification = [
	'==',
	['get', 'outline_kind'],
	'switchgear'
];
const PLANT_OUTLINE_FILTER: FilterSpecification = ['==', ['get', 'outline_kind'], 'plant'];
const LINE_CONSTRUCTION_FILTER: FilterSpecification = [
	'all',
	['==', ['get', 'construction'], true],
	['!=', ['get', 'kind'], 'portal']
];
const LINE_LABEL_FILTER: FilterSpecification = [
	'all',
	['!', ['in', ['coalesce', ['get', 'line_subtype'], ''], ['literal', ['bay', 'busbar']]]],
	['!=', ['get', 'kind'], 'portal']
];
const LINE_PORTAL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'portal'];
const PORTAL_POST_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'portal_post'];
const SUBSTATION_POINT_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'substation'];
const SUPPORT_SYMBOLS_FILTER: FilterSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['tower', 'pole']]
];
const EQUIPMENT_SYMBOLS_FILTER: FilterSpecification = [
	'in',
	['get', 'kind'],
	[
		'literal',
		EQUIPMENT_KINDS.map((e) => e.kind).filter((k) => !['converter', 'tower', 'pole'].includes(k))
	]
];
const EQUIPMENT_GROUND_FILTER: FilterSpecification = [
	'all',
	EQUIPMENT_SYMBOLS_FILTER as ExpressionSpecification,
	['<=', ['coalesce', ['get', 'max_tier'], 0], 0]
];
const EQUIPMENT_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	EQUIPMENT_SYMBOLS_FILTER as ExpressionSpecification,
	['!', ['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]]],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const EQUIPMENT_TX_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const JUNCTION_GROUND_FILTER: FilterSpecification = ['<=', ['coalesce', ['get', 'min_tier'], 0], 0];
const JUNCTION_RISER_FILTER: FilterSpecification = [
	'all',
	['<=', ['coalesce', ['get', 'min_tier'], 0], 0],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const JUNCTION_OVERHEAD_FILTER: FilterSpecification = [
	'>=',
	['coalesce', ['get', 'max_tier'], 0],
	1
];
const CONVERTER_SYMBOL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'converter'];
const EQUIPMENT_ROTATE: ExpressionSpecification = [
	'case',
	['!', ['has', 'angle']],
	0,
	['==', ['get', 'kind'], 'portal'],
	['get', 'angle'],
	['-', ['get', 'angle'], 90]
];
const EQUIPMENT_LABEL_FILTER: FilterSpecification = [
	'all',
	['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]],
	['any', ['has', 'rating'], ['has', 'voltage_pretty']]
];
const PLANT_LABEL_FILTER: FilterSpecification = [
	'all',
	['==', ['get', 'kind'], 'plant'],
	['has', 'capacity']
];
const PLANT_LABEL_MINOR_FILTER: FilterSpecification = [
	'all',
	['==', ['get', 'kind'], 'plant'],
	['!', ['has', 'capacity']]
];
const GENERATOR_LABEL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'generator'];

const LAYER_CATEGORIES: ReadonlyArray<{ id: string; category: keyof LayerVisibility }> = [
	{ id: 'plant_fill', category: 'plants' },
	{ id: 'substation_fill', category: 'substations' },
	{ id: 'switchgear_fill', category: 'substations' },
	{ id: 'generator_polygon', category: 'plants' },
	{ id: 'substation_outline', category: 'substations' },
	{ id: 'switchgear_outline', category: 'substations' },
	{ id: 'plant_outline', category: 'plants' },
	{ id: 'line_substation_casing', category: 'lines' },
	{ id: 'line_overhead_shadow', category: 'lines' },
	{ id: 'line_overhead_casing', category: 'lines' },
	...POWER_LINE_LAYERS.map((l) => ({ id: l.id, category: 'lines' as const })),
	{ id: 'line_junction_ground', category: 'lines' },
	{ id: 'line_junction_riser', category: 'lines' },
	{ id: 'line_junction_overhead', category: 'lines' },
	{ id: 'line_construction', category: 'lines' },
	{ id: 'line_portal_shadow', category: 'equipment' },
	{ id: 'portal_post_leg', category: 'equipment' },
	{ id: 'support_base', category: 'equipment' },
	{ id: 'support_mast', category: 'equipment' },
	{ id: 'equipment_dropper', category: 'equipment' },
	{ id: 'line_portal_casing', category: 'equipment' },
	{ id: 'line_portal', category: 'equipment' },
	{ id: 'portal_post', category: 'equipment' },
	{ id: 'portal_post_top', category: 'equipment' },
	{ id: 'substation_point', category: 'substations' },
	{ id: 'line_label', category: 'lines' },
	{ id: 'equipment_label', category: 'equipment' },
	{ id: 'support_symbols', category: 'equipment' },
	{ id: 'substation_label_outline', category: 'substations' },
	{ id: 'equipment_symbols_ground', category: 'equipment' },
	{ id: 'equipment_symbols_tx_overhead', category: 'equipment' },
	{ id: 'equipment_symbols_overhead', category: 'equipment' },
	{ id: 'converter_symbol', category: 'equipment' },
	{ id: 'generator_label', category: 'plants' },
	{ id: 'substation_label', category: 'substations' },
	{ id: 'plant_label_minor', category: 'plants' },
	{ id: 'plant_label', category: 'plants' }
];

export const SEAM_LAYER_IDS = ['grid_seam_line', 'grid_seam_point'] as const;
export const HOVER_LAYER_IDS = ['circuit_hover_line', 'circuit_hover_substation'] as const;

export const LAYER_BASE_FILTERS: ReadonlyArray<{ id: string; filter?: FilterSpecification }> = [
	{ id: 'plant_fill', filter: PLANT_FILL_FILTER },
	{ id: 'substation_fill', filter: SUBSTATION_FILL_FILTER },
	{ id: 'switchgear_fill', filter: SWITCHGEAR_FILL_FILTER },
	{ id: 'generator_polygon', filter: GENERATOR_POLYGON_FILTER },
	{ id: 'substation_outline', filter: SUBSTATION_OUTLINE_FILTER },
	{ id: 'switchgear_outline', filter: SWITCHGEAR_OUTLINE_FILTER },
	{ id: 'plant_outline', filter: PLANT_OUTLINE_FILTER },
	{ id: 'line_substation_casing', filter: SUBSTATION_LINE_CASING_FILTER },
	{ id: 'line_overhead_shadow', filter: OVERHEAD_SHADOW_FILTER },
	{ id: 'line_overhead_casing', filter: OVERHEAD_LINE_CASING_FILTER },
	...POWER_LINE_LAYERS.map((l) => ({ id: l.id, filter: l.filter })),
	{ id: 'line_junction_ground', filter: JUNCTION_GROUND_FILTER },
	{ id: 'line_junction_riser', filter: JUNCTION_RISER_FILTER },
	{ id: 'line_junction_overhead', filter: JUNCTION_OVERHEAD_FILTER },
	{ id: 'line_construction', filter: LINE_CONSTRUCTION_FILTER },
	{ id: 'line_portal_shadow', filter: LINE_PORTAL_FILTER },
	{ id: 'portal_post_leg', filter: PORTAL_POST_FILTER },
	{ id: 'support_base', filter: SUPPORT_SYMBOLS_FILTER },
	{ id: 'support_mast', filter: SUPPORT_SYMBOLS_FILTER },
	{ id: 'equipment_dropper', filter: EQUIPMENT_TX_OVERHEAD_FILTER },
	{ id: 'line_portal_casing', filter: LINE_PORTAL_FILTER },
	{ id: 'line_portal', filter: LINE_PORTAL_FILTER },
	{ id: 'portal_post', filter: PORTAL_POST_FILTER },
	{ id: 'portal_post_top', filter: PORTAL_POST_FILTER },
	{ id: 'substation_point', filter: SUBSTATION_POINT_FILTER },
	{ id: 'line_label', filter: LINE_LABEL_FILTER },
	{ id: 'equipment_label', filter: EQUIPMENT_LABEL_FILTER },
	{ id: 'support_symbols', filter: SUPPORT_SYMBOLS_FILTER },
	{ id: 'substation_label_outline', filter: SUBSTATION_FILL_FILTER },
	{ id: 'equipment_symbols_ground', filter: EQUIPMENT_GROUND_FILTER },
	{ id: 'equipment_symbols_tx_overhead', filter: EQUIPMENT_TX_OVERHEAD_FILTER },
	{ id: 'equipment_symbols_overhead', filter: EQUIPMENT_OVERHEAD_FILTER },
	{ id: 'converter_symbol', filter: CONVERTER_SYMBOL_FILTER },
	{ id: 'generator_label', filter: GENERATOR_LABEL_FILTER },
	{ id: 'substation_label', filter: SUBSTATION_POINT_FILTER },
	{ id: 'plant_label_minor', filter: PLANT_LABEL_MINOR_FILTER },
	{ id: 'plant_label', filter: PLANT_LABEL_FILTER }
];

function withTimeFilter(
	baseFilter: FilterSpecification | undefined,
	timeFilter: number | undefined
): FilterSpecification | undefined {
	if (timeFilter === undefined) return baseFilter;
	if (!baseFilter) {
		return ['all', ['<=', ['get', 'vf'], timeFilter], ['>', ['get', 'vt'], timeFilter]];
	}
	return [
		'all',
		['<=', ['get', 'vf'], timeFilter],
		['>', ['get', 'vt'], timeFilter],
		baseFilter as ExpressionSpecification
	];
}

export interface PowerLayerOptions {
	visibility: LayerVisibility;
	isDarkBg: boolean;
	gridFilter?: GridFilter | null;
	source?: string;
	idPrefix?: string;
	/** When set, wraps every layer's filter with `vf <= ts < vt`. */
	timeFilter?: number;
	/** Master toggle combined with `visibility` (defaults to true). */
	visible?: boolean;
	/** Include pitch-driven 3D parallax shadow/mast/dropper layers (defaults to true). */
	enableParallax?: boolean;
	/** Show computed grid overlap seam layers (defaults to false). */
	showSeams?: boolean;
}

export function buildPowerLayers({
	visibility,
	isDarkBg,
	gridFilter = null,
	source = 'power',
	idPrefix = '',
	timeFilter,
	visible = true,
	enableParallax = true,
	showSeams = false
}: PowerLayerOptions): LayerSpecification[] {
	const id = (base: string) => `${idPrefix}${base}`;
	const vis = (enabled: boolean): 'visible' | 'none' => (visible && enabled ? 'visible' : 'none');
	const filter = (base?: FilterSpecification) => withTimeFilter(base, timeFilter);
	const labelColor = isDarkBg ? '#f3f4f6' : '#374151';
	const disusedColor = isDarkBg ? '#9ca3af' : '#6b7280';
	const constructionColor = isDarkBg ? '#fcd34d' : '#b45309';
	const labelHalo = isDarkBg ? '#09090b' : '#ffffff';

	const substationColor = (
		voltageProperty: string,
		dcProperty: string | string[] = ['is_hvdc', 'is_dc'],
		disusedProperty = 'disused',
		constructionProperty = 'construction'
	): ExpressionSpecification => [
		'case',
		['==', ['get', disusedProperty], true],
		disusedColor,
		['==', ['get', constructionProperty], true],
		constructionColor,
		voltageColorExpression(voltageProperty, isDarkBg, dcProperty) as ExpressionSpecification
	];

	const layers: LayerSpecification[] = [
		{
			id: id('plant_fill'),
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 11,
			filter: filter(PLANT_FILL_FILTER),
			layout: { visibility: vis(visibility.plants) },
			paint: {
				'fill-color': '#000000',
				'fill-opacity': 0
			}
		},
		{
			id: id('substation_fill'),
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 11,
			filter: filter(SUBSTATION_FILL_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'fill-color': substationColor('max_voltage'),
				'fill-opacity': gridOpacityPaint(SUBSTATION_FILL_BASE_OPACITY, gridFilter, 0.05)
			}
		},
		{
			id: id('switchgear_fill'),
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 13,
			filter: filter(SWITCHGEAR_FILL_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'fill-color': substationColor('max_voltage'),
				'fill-opacity': SWITCHGEAR_FILL_BASE_OPACITY
			}
		},
		{
			id: id('generator_polygon'),
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 13,
			filter: filter(GENERATOR_POLYGON_FILTER),
			layout: { visibility: vis(visibility.plants) },
			paint: {
				'fill-color': GENERATOR_POLYGON_COLORS.fill,
				'fill-opacity': 0.25,
				'fill-outline-color': GENERATOR_POLYGON_COLORS.outline
			}
		},
		{
			id: id('substation_outline'),
			type: 'line',
			source,
			'source-layer': 'power-polygon-outline',
			minzoom: 11,
			filter: filter(SUBSTATION_OUTLINE_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'line-color': substationColor(
					'outline_max_voltage',
					['outline_is_hvdc', 'outline_is_dc'],
					'outline_disused',
					'outline_construction'
				),
				'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 15, 2.2],
				'line-opacity': gridOpacityPaint(SUBSTATION_OUTLINE_BASE_OPACITY, gridFilter, 0.15)
			}
		},
		{
			id: id('switchgear_outline'),
			type: 'line',
			source,
			'source-layer': 'power-polygon-outline',
			minzoom: 13,
			filter: filter(SWITCHGEAR_OUTLINE_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'line-color': substationColor(
					'outline_max_voltage',
					['outline_is_hvdc', 'outline_is_dc'],
					'outline_disused',
					'outline_construction'
				),
				'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.0, 16, 1.6],
				'line-opacity': SUBSTATION_OUTLINE_BASE_OPACITY
			}
		},
		{
			id: id('plant_outline'),
			type: 'line',
			source,
			'source-layer': 'power-polygon-outline',
			minzoom: 11,
			filter: filter(PLANT_OUTLINE_FILTER),
			layout: { visibility: vis(visibility.plants) },
			paint: {
				'line-color': isDarkBg ? '#a3a3a3' : '#525252',
				'line-width': 1.2,
				'line-opacity': gridOpacityPaint(PLANT_OUTLINE_BASE_OPACITY, gridFilter, 0.15)
			}
		}
	];

	const statusIconOpacity = gridOpacityPaint(STATUS_ICON_BASE_OPACITY, gridFilter, 0.15);
	const overheadLayerSet = new Set<string>(OVERHEAD_LINE_LAYER_IDS);
	const junctionRadius: ExpressionSpecification = [
		'interpolate',
		['linear'],
		['zoom'],
		15,
		['case', ['==', ['get', 'on_busbar'], true], 3.4, 2.5],
		16,
		['case', ['==', ['get', 'on_busbar'], true], 4.4, 3.1],
		17,
		['case', ['==', ['get', 'on_busbar'], true], 5.0, 3.5],
		18,
		['case', ['==', ['get', 'on_busbar'], true], 5.4, 3.9]
	];
	const junctionStrokeWidth: ExpressionSpecification = [
		'interpolate',
		['linear'],
		['zoom'],
		15,
		1.0,
		17,
		1.4,
		18,
		1.6
	];
	const equipmentSortKey: ExpressionSpecification = [
		'match',
		['get', 'kind'],
		'transformer',
		0,
		['compensator', 'switch'],
		1,
		2
	];
	const equipmentIconSize: ExpressionSpecification = [
		'interpolate',
		['linear'],
		['zoom'],
		13,
		0.45,
		15,
		0.68,
		17,
		1.05,
		19,
		1.35
	];

	const hoverColor = isDarkBg ? '#fde047' : '#f59e0b';
	if (timeFilter === undefined) {
		layers.push(
			{
				id: id('circuit_hover_substation'),
				type: 'line',
				source,
				'source-layer': 'power-polygon',
				minzoom: 8,
				filter: ['==', ['get', 'kind'], '__none__'],
				layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': hoverColor,
					'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 14, 5, 18, 7],
					'line-blur': 1.5,
					'line-opacity': 0.85
				}
			},
			{
				id: id('circuit_hover_line'),
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 0,
				filter: ['==', ['get', 'kind'], '__none__'],
				layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': hoverColor,
					'line-width': ['interpolate', ['linear'], ['zoom'], 4, 7, 12, 11, 16, 15, 18, 18],
					'line-blur': 2.5,
					'line-opacity': 0.65
				}
			}
		);
	}

	for (const layer of POWER_LINE_LAYERS) {
		if (layer.id === 'line_bay') {
			// Shared outline behind both busbars and bays so T-junctions merge seamlessly.
			layers.push({
				id: id('line_substation_casing'),
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 8,
				filter: filter(SUBSTATION_LINE_CASING_FILTER),
				layout: {
					'line-join': 'round',
					'line-cap': 'butt',
					'line-sort-key': voltageSortKey('max_voltage'),
					visibility: vis(visibility.lines)
				},
				paint: {
					'line-color': labelHalo,
					'line-width': SUBSTATION_CASING_WIDTH,
					'line-opacity': lineOpacityPaint(gridFilter)
				}
			});
		}
		if (layer.id === 'line_minor') {
			// Yard-level (tier 0) connection dots, bay switches/equipment, ground footings,
			// shadows, and vertical spanning connectors (portal legs, tower masts, transformer
			// risers, and voltage-colored mixed-tier drop-leads).
			layers.push(
				{
					id: id('line_junction_ground'),
					type: 'circle',
					source,
					'source-layer': 'power-junction',
					minzoom: 15,
					filter: filter(JUNCTION_GROUND_FILTER),
					layout: { visibility: vis(visibility.lines) },
					paint: {
						'circle-radius': junctionRadius,
						'circle-color': lineColorPaint(
							{ voltageProperty: 'max_voltage' },
							gridFilter,
							isDarkBg
						),
						'circle-opacity': lineOpacityPaint(gridFilter),
						'circle-stroke-color': labelHalo,
						'circle-stroke-width': junctionStrokeWidth,
						'circle-stroke-opacity': lineOpacityPaint(gridFilter)
					}
				},
				{
					id: id('equipment_symbols_ground'),
					type: 'symbol',
					source,
					'source-layer': 'power-point',
					minzoom: 13,
					filter: filter(EQUIPMENT_GROUND_FILTER),
					layout: {
						visibility: vis(visibility.equipment),
						'symbol-sort-key': equipmentSortKey,
						'icon-image': equipmentIconExpression(),
						'icon-size': equipmentIconSize,
						'icon-rotation-alignment': 'map',
						'icon-rotate': EQUIPMENT_ROTATE,
						'icon-allow-overlap': true,
						'icon-padding': 2
					},
					paint: {
						'icon-opacity': statusIconOpacity
					}
				},
				// Ground-level portal footings (always visible; vertical legs/masts/drop-leads
				// and ground shadows are added when `enableParallax` is enabled).
				{
					id: id('portal_post'),
					type: 'circle',
					source,
					'source-layer': 'power-point',
					minzoom: 14,
					filter: filter(PORTAL_POST_FILTER),
					layout: { visibility: vis(visibility.equipment) },
					paint: {
						'circle-color': '#3f3f46',
						'circle-stroke-color': 'rgba(244, 244, 245, 0.85)',
						'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, 0.9, 18, 1.2],
						'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.0, 18, 3.0],
						'circle-opacity': statusIconOpacity,
						'circle-stroke-opacity': statusIconOpacity
					}
				},
				...(enableParallax
					? ([
							{
								id: id('support_base'),
								type: 'circle',
								source,
								'source-layer': 'power-point',
								minzoom: 14.5,
								filter: filter(SUPPORT_SYMBOLS_FILTER),
								layout: { visibility: vis(visibility.equipment) },
								paint: {
									'circle-color': '#3f3f46',
									'circle-stroke-color': 'rgba(244, 244, 245, 0.8)',
									'circle-stroke-width': 1.0,
									'circle-radius': ['match', ['get', 'kind'], 'tower', 3.2, 2.2],
									'circle-opacity': 0,
									'circle-stroke-opacity': 0
								}
							},
							{
								id: id('line_portal_shadow'),
								type: 'line',
								source,
								'source-layer': 'power-line',
								minzoom: 14.5,
								filter: filter(LINE_PORTAL_FILTER),
								layout: {
									'line-cap': 'round',
									visibility: vis(visibility.equipment)
								},
								paint: {
									'line-color': isDarkBg ? '#000000' : '#18181b',
									'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.0, 18, 3.0],
									'line-blur': 1.5,
									'line-opacity': 0
								}
							},
							// Faint ground shadow of overhead lines (fades in dynamically when tilted in 3D).
							{
								id: id('line_overhead_shadow'),
								type: 'line',
								source,
								'source-layer': 'power-line',
								minzoom: 14.5,
								filter: filter(OVERHEAD_SHADOW_FILTER),
								layout: {
									'line-join': 'round',
									'line-cap': 'round',
									visibility: vis(visibility.lines)
								},
								paint: {
									'line-color': isDarkBg ? '#000000' : '#18181b',
									'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.0, 18, 3.2],
									'line-blur': 1.5,
									'line-opacity': 0
								}
							},
							// Vertical columns connecting ground footings up to lifted portal crossbars,
							// tower/pole heads, overhead-connected transformers, and mixed-tier drop-leads.
							{
								id: id('portal_post_leg'),
								type: 'symbol',
								source,
								'source-layer': 'power-point',
								minzoom: 14.5,
								filter: filter(PORTAL_POST_FILTER),
								layout: {
									visibility: vis(visibility.equipment),
									'icon-image': 'power:parallax_leg',
									'icon-anchor': 'bottom',
									'icon-rotation-alignment': 'viewport',
									'icon-pitch-alignment': 'map',
									'icon-allow-overlap': true,
									'icon-ignore-placement': true,
									'icon-size': 0.01
								},
								paint: {
									'icon-opacity': 0
								}
							},
							{
								id: id('support_mast'),
								type: 'symbol',
								source,
								'source-layer': 'power-point',
								minzoom: 14.5,
								filter: filter(SUPPORT_SYMBOLS_FILTER),
								layout: {
									visibility: vis(visibility.equipment),
									'icon-image': [
										'match',
										['get', 'kind'],
										'tower',
										'power:parallax_tower_leg',
										'power:parallax_leg'
									],
									'icon-anchor': 'bottom',
									'icon-rotation-alignment': 'viewport',
									'icon-pitch-alignment': 'map',
									'icon-allow-overlap': true,
									'icon-ignore-placement': true,
									'icon-size': 0.01
								},
								paint: {
									'icon-opacity': 0
								}
							},
							{
								id: id('equipment_dropper'),
								type: 'symbol',
								source,
								'source-layer': 'power-point',
								minzoom: 14.5,
								filter: filter(EQUIPMENT_TX_OVERHEAD_FILTER),
								layout: {
									visibility: vis(visibility.equipment),
									'icon-image': 'power:parallax_dropper',
									'icon-anchor': 'bottom',
									'icon-rotation-alignment': 'viewport',
									'icon-pitch-alignment': 'map',
									'icon-allow-overlap': true,
									'icon-ignore-placement': true,
									'icon-size': 0.01
								},
								paint: {
									'icon-color': lineColorPaint(
										{ voltageProperty: 'max_voltage' },
										gridFilter,
										isDarkBg
									),
									'icon-halo-color': labelHalo,
									'icon-halo-width': 1.0,
									'icon-opacity': 0
								}
							},
							{
								id: id('line_junction_riser'),
								type: 'symbol',
								source,
								'source-layer': 'power-junction',
								minzoom: 15,
								filter: filter(JUNCTION_RISER_FILTER),
								layout: {
									visibility: vis(visibility.lines),
									'icon-image': 'power:parallax_dropper',
									'icon-anchor': 'bottom',
									'icon-rotation-alignment': 'viewport',
									'icon-pitch-alignment': 'map',
									'icon-allow-overlap': true,
									'icon-ignore-placement': true,
									'icon-size': 0.01
								},
								paint: {
									'icon-color': lineColorPaint(
										{ voltageProperty: 'max_voltage' },
										gridFilter,
										isDarkBg
									),
									'icon-halo-color': labelHalo,
									'icon-halo-width': 1.0,
									'icon-opacity': 0
								}
							}
						] as LayerSpecification[])
					: []),
				// Elevated portal gantry crossbar & top caps (lift in lockstep with overhead lines).
				{
					id: id('line_portal_casing'),
					type: 'line',
					source,
					'source-layer': 'power-line',
					minzoom: 14,
					filter: filter(LINE_PORTAL_FILTER),
					layout: {
						'line-cap': 'round',
						visibility: vis(visibility.equipment)
					},
					paint: {
						'line-color': 'rgba(244, 244, 245, 0.85)',
						'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3.4, 18, 5.0],
						'line-opacity': statusIconOpacity,
						...(enableParallax
							? {
									'line-translate': [0, 0] as [number, number],
									'line-translate-anchor': 'viewport' as const
								}
							: {})
					}
				},
				{
					id: id('line_portal'),
					type: 'line',
					source,
					'source-layer': 'power-line',
					minzoom: 14,
					filter: filter(LINE_PORTAL_FILTER),
					layout: {
						'line-cap': 'round',
						visibility: vis(visibility.equipment)
					},
					paint: {
						'line-color': '#3f3f46',
						'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.6, 18, 2.4],
						'line-opacity': statusIconOpacity,
						...(enableParallax
							? {
									'line-translate': [0, 0] as [number, number],
									'line-translate-anchor': 'viewport' as const
								}
							: {})
					}
				},
				...(enableParallax
					? ([
							{
								id: id('portal_post_top'),
								type: 'circle',
								source,
								'source-layer': 'power-point',
								minzoom: 14.5,
								filter: filter(PORTAL_POST_FILTER),
								layout: { visibility: vis(visibility.equipment) },
								paint: {
									'circle-color': '#3f3f46',
									'circle-stroke-color': 'rgba(244, 244, 245, 0.85)',
									'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, 0.9, 18, 1.2],
									'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.0, 18, 3.0],
									'circle-opacity': 0,
									'circle-stroke-opacity': 0,
									'circle-translate': [0, 0],
									'circle-translate-anchor': 'viewport'
								}
							}
						] as LayerSpecification[])
					: []),
				// Overpass halo behind single-track overhead lines so they visually pass over busbars,
				// switches, and junctions, and sit cleanly inside wider soft bay ribbons when collinear.
				{
					id: id('line_overhead_casing'),
					type: 'line',
					source,
					'source-layer': 'power-line',
					minzoom: 15.5,
					filter: filter(OVERHEAD_LINE_CASING_FILTER),
					layout: {
						'line-join': 'round',
						'line-cap': 'butt',
						'line-sort-key': voltageSortKey('max_voltage'),
						visibility: vis(visibility.lines)
					},
					paint: {
						'line-color': labelHalo,
						'line-width': OVERHEAD_CASING_WIDTH,
						'line-opacity': overheadCasingOpacityPaint(gridFilter),
						'line-translate': [0, 0],
						'line-translate-anchor': 'viewport'
					}
				}
			);
		}
		const isOverhead = overheadLayerSet.has(layer.id);
		layers.push({
			id: id(layer.id),
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: layer.minzoom ?? 0,
			filter: filter(layer.filter),
			layout: {
				'line-join': 'round',
				'line-cap': layer.cap ?? 'round',
				...(layer.sortKey !== undefined ? { 'line-sort-key': layer.sortKey } : {}),
				visibility: vis(visibility.lines)
			},
			paint: {
				'line-color': lineColorPaint(layer, gridFilter, isDarkBg),
				'line-width': layer.width ?? 2,
				'line-opacity':
					layer.id === 'line_bay'
						? bayOpacityPaint(gridFilter, isDarkBg)
						: lineOpacityPaint(gridFilter),
				...(layer.offset !== undefined ? { 'line-offset': layer.offset } : {}),
				...(layer.dasharray ? { 'line-dasharray': layer.dasharray } : {}),
				...(isOverhead
					? {
							'line-translate': [0, 0] as [number, number],
							'line-translate-anchor': 'viewport' as const
						}
					: {})
			}
		});
	}

	const lineLabelFilter = filter(LINE_LABEL_FILTER);
	const generationSortKey: ExpressionSpecification = [
		'case',
		['==', ['get', 'disused'], true],
		2,
		['==', ['get', 'construction'], true],
		1,
		0
	];
	const statusTextColor: ExpressionSpecification = [
		'case',
		['==', ['get', 'disused'], true],
		disusedColor,
		['==', ['get', 'construction'], true],
		constructionColor,
		labelColor
	];
	const statusTextOpacity = gridOpacityPaint(STATUS_TEXT_BASE_OPACITY, gridFilter, 0.15);
	const statusNameField: ExpressionSpecification = [
		'case',
		['all', ['==', ['get', 'disused'], true], ['has', 'name']],
		['concat', ['get', 'name'], ' (disused)'],
		['all', ['==', ['get', 'construction'], true], ['has', 'name']],
		['concat', ['get', 'name'], ' (under construction)'],
		['coalesce', ['get', 'name'], '']
	];

	// Symbol layer order (bottom -> top) controls MapLibre collision priority in reverse:
	// layers added later are placed first and win space over earlier symbol layers.
	// Order: line/equipment/perimeter labels < supports < converters < generators < centroid substations < minor plants < major plants.
	layers.push(
		{
			id: id('line_construction'),
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: 6,
			filter: filter(LINE_CONSTRUCTION_FILTER),
			layout: { visibility: vis(visibility.lines) },
			paint: {
				'line-color': '#ffffff',
				'line-width': 2.5,
				'line-opacity': gridOpacityPaint(0.8, gridFilter, 0.15),
				'line-dasharray': [4, 4],
				'line-translate': [0, 0],
				'line-translate-anchor': 'viewport'
			}
		},
		// Overhead-tier (tier >= 1) connection dots and overhead-connected equipment (line-mounted
		// switches, transformers/compensators fed by overhead lines) sit above overhead lines and
		// lift in lockstep when tilted.
		{
			id: id('line_junction_overhead'),
			type: 'circle',
			source,
			'source-layer': 'power-junction',
			minzoom: 15,
			filter: filter(JUNCTION_OVERHEAD_FILTER),
			layout: { visibility: vis(visibility.lines) },
			paint: {
				'circle-radius': junctionRadius,
				'circle-color': lineColorPaint({ voltageProperty: 'max_voltage' }, gridFilter, isDarkBg),
				'circle-opacity': lineOpacityPaint(gridFilter),
				'circle-stroke-color': labelHalo,
				'circle-stroke-width': junctionStrokeWidth,
				'circle-stroke-opacity': lineOpacityPaint(gridFilter),
				'circle-translate': [0, 0],
				'circle-translate-anchor': 'viewport'
			}
		},
		// Transformers & compensators with direct overhead line terminations stay grounded on
		// their pad in 3D (connected by vertical bushing drop-leads) while drawing cleanly above
		// terminating overhead lines in top-down view.
		{
			id: id('equipment_symbols_tx_overhead'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(EQUIPMENT_TX_OVERHEAD_FILTER),
			layout: {
				visibility: vis(visibility.equipment),
				'symbol-sort-key': equipmentSortKey,
				'icon-image': equipmentIconExpression(),
				'icon-size': equipmentIconSize,
				'icon-rotation-alignment': 'map',
				'icon-rotate': EQUIPMENT_ROTATE,
				'icon-allow-overlap': true,
				'icon-padding': 2
			},
			paint: {
				'icon-opacity': statusIconOpacity
			}
		},
		{
			id: id('equipment_symbols_overhead'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(EQUIPMENT_OVERHEAD_FILTER),
			layout: {
				visibility: vis(visibility.equipment),
				'symbol-sort-key': equipmentSortKey,
				'icon-image': equipmentIconExpression(),
				'icon-size': equipmentIconSize,
				'icon-rotation-alignment': 'map',
				'icon-pitch-alignment': 'map',
				'icon-rotate': EQUIPMENT_ROTATE,
				'icon-allow-overlap': true,
				'icon-padding': 2
			},
			paint: {
				'icon-opacity': statusIconOpacity,
				'icon-translate': [0, 0],
				'icon-translate-anchor': 'viewport'
			}
		},
		{
			id: id('substation_point'),
			type: 'circle',
			source,
			'source-layer': 'power-point',
			minzoom: 5,
			maxzoom: 14,
			filter: filter(SUBSTATION_POINT_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'circle-color': substationColor('max_voltage'),
				'circle-stroke-color': isDarkBg ? '#09090b' : '#ffffff',
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 6],
				'circle-opacity': statusIconOpacity,
				'circle-stroke-opacity': statusIconOpacity
			}
		},
		{
			id: id('line_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-line',
			minzoom: 10,
			...(lineLabelFilter ? { filter: lineLabelFilter } : {}),
			layout: {
				visibility: vis(visibility.lines),
				'symbol-placement': 'line',
				'symbol-spacing': 160,
				'symbol-sort-key': ['-', 0, voltageSortKey('max_voltage')],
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
				'text-opacity': gridOpacityPaint(1, gridFilter, 0.15),
				'text-color': labelColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5,
				'text-translate': [0, 0],
				'text-translate-anchor': 'viewport'
			}
		},
		{
			id: id('equipment_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 16,
			filter: filter(EQUIPMENT_LABEL_FILTER),
			layout: {
				visibility: vis(visibility.equipment),
				'text-field': [
					'case',
					['all', ['has', 'voltage_pretty'], ['has', 'rating']],
					['concat', ['get', 'voltage_pretty'], '\n', ['get', 'rating']],
					['coalesce', ['get', 'rating'], ['get', 'voltage_pretty'], '']
				],
				'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10, 19, 12],
				'text-variable-anchor': ['top', 'bottom', 'right', 'left'],
				'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 16, 1.8, 19, 2.0],
				'text-allow-overlap': false,
				'text-padding': 2
			},
			paint: {
				'text-color': statusTextColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5,
				'text-opacity': statusTextOpacity
			}
		},
		{
			id: id('support_symbols'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(SUPPORT_SYMBOLS_FILTER),
			layout: {
				visibility: vis(visibility.equipment),
				'symbol-sort-key': ['match', ['get', 'kind'], 'tower', 0, 1],
				'icon-image': equipmentIconExpression(),
				'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 15, 0.72, 17, 1.0, 19, 1.25],
				'icon-rotation-alignment': 'map',
				'icon-pitch-alignment': 'map',
				'icon-rotate': ['coalesce', ['get', 'angle'], 0],
				'icon-allow-overlap': ['step', ['zoom'], false, 16, true],
				'icon-padding': 1
			},
			paint: {
				'icon-opacity': statusIconOpacity,
				'icon-translate': [0, 0],
				'icon-translate-anchor': 'viewport'
			}
		},
		{
			id: id('substation_label_outline'),
			type: 'symbol',
			source,
			'source-layer': 'power-polygon',
			minzoom: 16,
			filter: filter(SUBSTATION_FILL_FILTER),
			layout: {
				visibility: vis(visibility.substations),
				'symbol-placement': 'line',
				'symbol-spacing': 280,
				'text-max-angle': 45,
				'text-size': 12,
				'text-offset': [0, -1.0],
				'text-field': [
					'case',
					['has', 'name'],
					statusNameField,
					['coalesce', ['get', 'voltage_pretty'], '']
				]
			},
			paint: {
				'text-opacity': statusTextOpacity,
				'text-color': statusTextColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: id('converter_symbol'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(CONVERTER_SYMBOL_FILTER),
			layout: {
				visibility: vis(visibility.equipment),
				'icon-image': 'power:converter',
				'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.45, 15, 0.68, 17, 1.05, 19, 1.35],
				'icon-rotation-alignment': 'viewport',
				'icon-allow-overlap': true,
				'icon-padding': 2
			},
			paint: {
				'icon-opacity': statusIconOpacity
			}
		},
		{
			id: id('generator_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 10,
			filter: filter(GENERATOR_LABEL_FILTER),
			layout: {
				visibility: vis(visibility.plants),
				'symbol-sort-key': generationSortKey,
				'icon-image': generatorIconExpression(),
				'icon-size': [
					'interpolate',
					['linear'],
					['zoom'],
					10,
					['case', ['==', ['get', 'disused'], true], 0.25, 0.3],
					15,
					['case', ['==', ['get', 'disused'], true], 0.8, 0.9]
				],
				'icon-allow-overlap': false,
				'icon-padding': 4,
				'text-offset': [0, 1.8],
				'text-size': 11,
				'text-field': ['step', ['zoom'], '', 15, statusNameField]
			},
			paint: {
				'icon-opacity': statusIconOpacity,
				'text-opacity': statusTextOpacity,
				'text-color': statusTextColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: id('substation_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 10,
			maxzoom: 16,
			filter: filter(SUBSTATION_POINT_FILTER),
			layout: {
				visibility: vis(visibility.substations),
				'symbol-sort-key': ['-', 0, voltageSortKey('max_voltage')],
				'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 14],
				'text-offset': [0, 1.4],
				'text-anchor': 'top',
				'text-max-width': 8,
				'text-field': [
					'case',
					['all', ['has', 'name'], ['has', 'voltage_pretty']],
					['concat', statusNameField, '\n', ['get', 'voltage_pretty']],
					['has', 'name'],
					statusNameField,
					['coalesce', ['get', 'voltage_pretty'], '']
				]
			},
			paint: {
				'text-opacity': statusTextOpacity,
				'text-color': statusTextColor,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: id('plant_label_minor'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 12,
			filter: filter(PLANT_LABEL_MINOR_FILTER),
			layout: {
				visibility: vis(visibility.plants),
				'symbol-sort-key': generationSortKey,
				'icon-image': plantIconExpression(),
				'icon-size': [
					'interpolate',
					['linear'],
					['zoom'],
					12,
					['case', ['==', ['get', 'disused'], true], 0.75, 0.85],
					14,
					['case', ['==', ['get', 'disused'], true], 0.9, 1]
				],
				'icon-allow-overlap': false,
				'icon-padding': 2,
				'text-anchor': 'left',
				'text-offset': [1.1, 0],
				'text-justify': 'left',
				'text-max-width': 8,
				'text-optional': true,
				'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 14, 13],
				'text-field': statusNameField
			},
			paint: {
				'icon-opacity': statusIconOpacity,
				'text-color': statusTextColor,
				'text-opacity': statusTextOpacity,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		},
		{
			id: id('plant_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 6,
			filter: filter(PLANT_LABEL_FILTER),
			layout: {
				visibility: vis(visibility.plants),
				'symbol-sort-key': generationSortKey,
				'icon-image': [
					'step',
					['zoom'],
					['case', ['==', ['get', 'disused'], true], '', plantIconExpression()],
					10,
					plantIconExpression()
				],
				'icon-size': [
					'interpolate',
					['linear'],
					['zoom'],
					6,
					0.55,
					10,
					['case', ['==', ['get', 'disused'], true], 0.7, 0.775],
					14,
					['case', ['==', ['get', 'disused'], true], 0.9, 1]
				],
				'icon-allow-overlap': true,
				'text-anchor': 'left',
				'text-offset': [1.1, 0],
				'text-justify': 'left',
				'text-max-width': 8,
				'text-optional': true,
				'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13],
				'text-field': [
					'step',
					['zoom'],
					'',
					9,
					[
						'case',
						['==', ['get', 'disused'], true],
						'',
						['all', ['==', ['get', 'construction'], true], ['has', 'name']],
						['concat', ['get', 'name'], ' (under construction)'],
						['all', ['has', 'name'], ['has', 'capacity_pretty']],
						['concat', ['get', 'name'], ' ', ['get', 'capacity_pretty']],
						['coalesce', ['get', 'name'], '']
					],
					10,
					[
						'case',
						['all', ['==', ['get', 'disused'], true], ['has', 'name']],
						['concat', ['get', 'name'], ' (disused)'],
						['all', ['==', ['get', 'construction'], true], ['has', 'name']],
						['concat', ['get', 'name'], ' (under construction)'],
						['all', ['has', 'name'], ['has', 'capacity_pretty']],
						['concat', ['get', 'name'], ' ', ['get', 'capacity_pretty']],
						['coalesce', ['get', 'name'], '']
					]
				]
			},
			paint: {
				'icon-opacity': statusIconOpacity,
				'text-color': statusTextColor,
				'text-opacity': statusTextOpacity,
				'text-halo-color': labelHalo,
				'text-halo-width': 1.5
			}
		}
	);

	if (timeFilter === undefined) {
		const seamColor = isDarkBg ? '#fb7185' : '#e11d48';
		const seamStroke = isDarkBg ? '#09090b' : '#ffffff';
		const seamOpacity = seamGridOpacityPaint(gridFilter);
		const seamVis = vis(showSeams && visibility.lines);
		layers.push(
			{
				id: id('grid_seam_line'),
				type: 'line',
				source,
				'source-layer': 'power-seam',
				minzoom: 0,
				filter: ['==', ['geometry-type'], 'LineString'],
				layout: {
					visibility: seamVis,
					'line-cap': 'round',
					'line-join': 'round'
				},
				paint: {
					'line-color': seamColor,
					'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 14, 6.5],
					'line-dasharray': [2, 1.2],
					'line-opacity': seamOpacity
				}
			},
			{
				id: id('grid_seam_point'),
				type: 'circle',
				source,
				'source-layer': 'power-seam',
				minzoom: 0,
				filter: ['==', ['geometry-type'], 'Point'],
				layout: { visibility: seamVis },
				paint: {
					'circle-color': seamColor,
					'circle-stroke-color': seamStroke,
					'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 1.5, 12, 2.5],
					'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 4.5, 12, 7.5],
					'circle-opacity': seamOpacity,
					'circle-stroke-opacity': seamOpacity
				}
			}
		);
	}

	return layers;
}

export function updatePowerLayerVisibility(
	map: MapLibreMap,
	visibility: LayerVisibility,
	options?: { idPrefix?: string; visible?: boolean }
): void {
	const prefix = options?.idPrefix ?? '';
	const master = options?.visible ?? true;
	for (const { id, category } of LAYER_CATEGORIES) {
		const layerId = `${prefix}${id}`;
		if (!map.getLayer(layerId)) continue;
		map.setLayoutProperty(
			layerId,
			'visibility',
			master && visibility[category] ? 'visible' : 'none'
		);
	}
}

export function updatePowerSeamVisibility(map: MapLibreMap, visible: boolean): void {
	const value: 'visible' | 'none' = visible ? 'visible' : 'none';
	for (const layerId of SEAM_LAYER_IDS) {
		if (map.getLayer(layerId)) {
			map.setLayoutProperty(layerId, 'visibility', value);
		}
	}
}

export function setPowerCircuitHoverHighlight(
	map: MapLibreMap,
	circuitId: number | null,
	isDarkBg: boolean
): void {
	const hoverColor = isDarkBg ? '#fde047' : '#f59e0b';
	const idMatch: ExpressionSpecification | null =
		circuitId !== null
			? ['all', ['has', 'circuit_ids'], ['in', `;${circuitId};`, ['get', 'circuit_ids']]]
			: null;

	for (const layerId of HOVER_LAYER_IDS) {
		if (!map.getLayer(layerId)) continue;
		if (!idMatch) {
			map.setLayoutProperty(layerId, 'visibility', 'none');
			continue;
		}
		map.setFilter(layerId, idMatch);
		map.setPaintProperty(layerId, 'line-color', hoverColor);
		map.setLayoutProperty(layerId, 'visibility', 'visible');
	}
}

function seamGridOpacityPaint(gridFilter: GridFilter | null): ExpressionSpecification | number {
	if (!gridFilter || !hasGridFilter(gridFilter)) return 0.95;
	const parts: ExpressionSpecification[] = [];
	if (gridFilter.include.length > 0) {
		const inc: ExpressionSpecification = ['literal', [...gridFilter.include]];
		parts.push(['any', ['in', ['get', 'seed_a'], inc], ['in', ['get', 'seed_b'], inc]]);
	}
	if (gridFilter.exclude.length > 0) {
		const exc: ExpressionSpecification = ['literal', [...gridFilter.exclude]];
		parts.push(['!', ['all', ['in', ['get', 'seed_a'], exc], ['in', ['get', 'seed_b'], exc]]]);
	}
	const cond: ExpressionSpecification = parts.length === 1 ? parts[0] : ['all', ...parts];
	return ['case', cond, 0.95, 0.2];
}

function circuitMatchExpression(circuitIds: readonly number[]): ExpressionSpecification | null {
	if (circuitIds.length === 0) return null;
	if (circuitIds.length === 1) {
		return ['all', ['has', 'circuit_ids'], ['in', `;${circuitIds[0]};`, ['get', 'circuit_ids']]];
	}
	return [
		'any',
		...circuitIds.map(
			(id): ExpressionSpecification => [
				'all',
				['has', 'circuit_ids'],
				['in', `;${id};`, ['get', 'circuit_ids']]
			]
		)
	];
}

function setLayerPaintIfPresent(
	map: MapLibreMap,
	layerId: string,
	prop:
		| 'line-opacity'
		| 'fill-opacity'
		| 'circle-opacity'
		| 'circle-stroke-opacity'
		| 'icon-opacity'
		| 'text-opacity',
	value: ExpressionSpecification | number
): void {
	if (map.getLayer(layerId)) {
		map.setPaintProperty(layerId, prop, value);
	}
}

function wayMatchExpression(wayIds: readonly number[]): ExpressionSpecification | null {
	if (wayIds.length === 0) return null;
	return ['in', ['get', 'osm_id'], ['literal', [...wayIds]]];
}

export function updatePowerGridHighlight(
	map: MapLibreMap,
	gridFilter: GridFilter | null,
	isDarkBg: boolean,
	circuitIds: readonly number[] = [],
	highlightWayIds: readonly number[] = []
): void {
	const lineMatch =
		highlightWayIds.length > 0
			? wayMatchExpression(highlightWayIds)
			: circuitMatchExpression(circuitIds);
	if (lineMatch !== null) {
		const match = lineMatch;
		const subMatch: ExpressionSpecification | null =
			highlightWayIds.length > 0 ? null : circuitMatchExpression(circuitIds);
		const baseLineOpacity: ExpressionSpecification = [
			'case',
			['==', ['get', 'disused'], true],
			0.45,
			0.95
		];
		const matchedLineOpacity: ExpressionSpecification = ['case', match, baseLineOpacity, 0.15];
		const matchOpacity = (
			base: ExpressionSpecification | number,
			dimmed = 0.15
		): ExpressionSpecification => ['case', match, base, dimmed] as ExpressionSpecification;

		const matchedBayOpacity: ExpressionSpecification = [
			'interpolate',
			['linear'],
			['zoom'],
			15.5,
			matchedLineOpacity,
			17,
			[
				'case',
				match,
				['case', ['==', ['get', 'disused'], true], 0.32, isDarkBg ? 0.58 : 0.42],
				0.15
			]
		];
		const matchedOverheadCasingOpacity: ExpressionSpecification = [
			'interpolate',
			['linear'],
			['zoom'],
			15.5,
			0,
			16.8,
			matchedLineOpacity
		];
		setLayerPaintIfPresent(map, 'line_substation_casing', 'line-opacity', matchedLineOpacity);
		setLayerPaintIfPresent(
			map,
			'line_overhead_casing',
			'line-opacity',
			matchedOverheadCasingOpacity
		);
		for (const layer of POWER_LINE_LAYERS) {
			if (!map.getLayer(layer.id)) continue;
			const baseColor = lineColorPaint(layer, null, isDarkBg);
			map.setPaintProperty(layer.id, 'line-color', ['case', match, baseColor, '#4b5563']);
			map.setPaintProperty(
				layer.id,
				'line-opacity',
				layer.id === 'line_bay' ? matchedBayOpacity : matchedLineOpacity
			);
		}
		const baseJunctionColor = lineColorPaint({ voltageProperty: 'max_voltage' }, null, isDarkBg);
		const matchedJunctionColor: ExpressionSpecification = [
			'case',
			match,
			baseJunctionColor,
			'#4b5563'
		];
		for (const jId of ['line_junction_ground', 'line_junction_overhead'] as const) {
			if (map.getLayer(jId)) {
				map.setPaintProperty(jId, 'circle-color', matchedJunctionColor);
				map.setPaintProperty(jId, 'circle-opacity', matchedLineOpacity);
				map.setPaintProperty(jId, 'circle-stroke-opacity', matchedLineOpacity);
			}
		}
		for (const rId of ['line_junction_riser', 'equipment_dropper'] as const) {
			if (map.getLayer(rId)) {
				map.setPaintProperty(rId, 'icon-color', matchedJunctionColor);
			}
		}

		setLayerPaintIfPresent(map, 'line_construction', 'line-opacity', matchOpacity(0.8));
		setLayerPaintIfPresent(map, 'line_label', 'text-opacity', matchOpacity(1, 0.12));
		const subMatchOpacity = (
			base: ExpressionSpecification | number,
			dimmed = 0.15
		): ExpressionSpecification | number =>
			subMatch ? (['case', subMatch, base, dimmed] as ExpressionSpecification) : dimmed;
		setLayerPaintIfPresent(
			map,
			'substation_fill',
			'fill-opacity',
			subMatchOpacity(SUBSTATION_FILL_BASE_OPACITY, 0.05)
		);
		setLayerPaintIfPresent(
			map,
			'substation_outline',
			'line-opacity',
			subMatchOpacity(SUBSTATION_OUTLINE_BASE_OPACITY)
		);
		setLayerPaintIfPresent(
			map,
			'substation_point',
			'circle-opacity',
			subMatchOpacity(STATUS_ICON_BASE_OPACITY)
		);
		setLayerPaintIfPresent(
			map,
			'substation_point',
			'circle-stroke-opacity',
			subMatchOpacity(STATUS_ICON_BASE_OPACITY)
		);
		setLayerPaintIfPresent(
			map,
			'substation_label',
			'text-opacity',
			subMatchOpacity(STATUS_TEXT_BASE_OPACITY)
		);
		setLayerPaintIfPresent(
			map,
			'substation_label_outline',
			'text-opacity',
			subMatchOpacity(STATUS_TEXT_BASE_OPACITY)
		);

		const dim = 0.15;
		const dimFill = 0.05;
		setLayerPaintIfPresent(map, 'switchgear_fill', 'fill-opacity', dimFill);
		setLayerPaintIfPresent(map, 'switchgear_outline', 'line-opacity', dim);
		setLayerPaintIfPresent(map, 'generator_polygon', 'fill-opacity', dimFill);
		setLayerPaintIfPresent(map, 'plant_outline', 'line-opacity', dim);
		setLayerPaintIfPresent(map, 'line_portal_casing', 'line-opacity', dim);
		setLayerPaintIfPresent(map, 'line_portal', 'line-opacity', dim);
		setLayerPaintIfPresent(map, 'portal_post', 'circle-opacity', dim);
		setLayerPaintIfPresent(map, 'portal_post', 'circle-stroke-opacity', dim);
		setLayerPaintIfPresent(map, 'equipment_label', 'text-opacity', dim);
		setLayerPaintIfPresent(map, 'support_symbols', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'equipment_symbols_ground', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'equipment_symbols_tx_overhead', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'equipment_symbols_overhead', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'converter_symbol', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'plant_label', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'plant_label', 'text-opacity', dim);
		setLayerPaintIfPresent(map, 'plant_label_minor', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'plant_label_minor', 'text-opacity', dim);
		setLayerPaintIfPresent(map, 'generator_label', 'icon-opacity', dim);
		setLayerPaintIfPresent(map, 'generator_label', 'text-opacity', dim);
		const seamMatch: ExpressionSpecification = [
			'case',
			['in', ['get', 'circuit_id'], ['literal', [...circuitIds]]],
			0.95,
			0.2
		];
		setLayerPaintIfPresent(map, 'grid_seam_line', 'line-opacity', seamMatch);
		setLayerPaintIfPresent(map, 'grid_seam_point', 'circle-opacity', seamMatch);
		setLayerPaintIfPresent(map, 'grid_seam_point', 'circle-stroke-opacity', seamMatch);
		return;
	}

	const lineOpacity = lineOpacityPaint(gridFilter);
	const bayOpacity = bayOpacityPaint(gridFilter, isDarkBg);
	setLayerPaintIfPresent(map, 'line_substation_casing', 'line-opacity', lineOpacity);
	setLayerPaintIfPresent(
		map,
		'line_overhead_casing',
		'line-opacity',
		overheadCasingOpacityPaint(gridFilter)
	);
	for (const layer of POWER_LINE_LAYERS) {
		if (!map.getLayer(layer.id)) continue;
		map.setPaintProperty(layer.id, 'line-color', lineColorPaint(layer, gridFilter, isDarkBg));
		map.setPaintProperty(
			layer.id,
			'line-opacity',
			layer.id === 'line_bay' ? bayOpacity : lineOpacity
		);
	}
	const junctionColor = lineColorPaint({ voltageProperty: 'max_voltage' }, gridFilter, isDarkBg);
	for (const jId of ['line_junction_ground', 'line_junction_overhead'] as const) {
		if (map.getLayer(jId)) {
			map.setPaintProperty(jId, 'circle-color', junctionColor);
			map.setPaintProperty(jId, 'circle-opacity', lineOpacity);
			map.setPaintProperty(jId, 'circle-stroke-opacity', lineOpacity);
		}
	}
	for (const rId of ['line_junction_riser', 'equipment_dropper'] as const) {
		if (map.getLayer(rId)) {
			map.setPaintProperty(rId, 'icon-color', junctionColor);
		}
	}

	const setOpacity = (
		layerId: string,
		prop:
			| 'line-opacity'
			| 'fill-opacity'
			| 'circle-opacity'
			| 'circle-stroke-opacity'
			| 'icon-opacity'
			| 'text-opacity',
		base: ExpressionSpecification | number,
		dimmed = 0.15
	) => {
		setLayerPaintIfPresent(map, layerId, prop, gridOpacityPaint(base, gridFilter, dimmed));
	};

	setOpacity('line_construction', 'line-opacity', 0.8);
	setOpacity('line_label', 'text-opacity', 1);
	setOpacity('substation_fill', 'fill-opacity', SUBSTATION_FILL_BASE_OPACITY, 0.05);
	setOpacity('substation_outline', 'line-opacity', SUBSTATION_OUTLINE_BASE_OPACITY);
	setOpacity('substation_point', 'circle-opacity', STATUS_ICON_BASE_OPACITY);
	setOpacity('substation_point', 'circle-stroke-opacity', STATUS_ICON_BASE_OPACITY);
	setOpacity('substation_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY);
	setOpacity('substation_label_outline', 'text-opacity', STATUS_TEXT_BASE_OPACITY);
	setOpacity('plant_outline', 'line-opacity', PLANT_OUTLINE_BASE_OPACITY);
	setOpacity('plant_label', 'icon-opacity', STATUS_ICON_BASE_OPACITY);
	setOpacity('plant_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY);
	setOpacity('plant_label_minor', 'icon-opacity', STATUS_ICON_BASE_OPACITY);
	setOpacity('plant_label_minor', 'text-opacity', STATUS_TEXT_BASE_OPACITY);
	setOpacity('generator_label', 'icon-opacity', STATUS_ICON_BASE_OPACITY);
	setOpacity('generator_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY);

	const iconOp = gridOpacityPaint(STATUS_ICON_BASE_OPACITY, gridFilter, 0.15);
	const textOp = gridOpacityPaint(STATUS_TEXT_BASE_OPACITY, gridFilter, 0.15);
	setLayerPaintIfPresent(map, 'switchgear_fill', 'fill-opacity', SWITCHGEAR_FILL_BASE_OPACITY);
	setLayerPaintIfPresent(
		map,
		'switchgear_outline',
		'line-opacity',
		SUBSTATION_OUTLINE_BASE_OPACITY
	);
	setLayerPaintIfPresent(map, 'generator_polygon', 'fill-opacity', 0.25);
	setLayerPaintIfPresent(map, 'line_portal_casing', 'line-opacity', iconOp);
	setLayerPaintIfPresent(map, 'line_portal', 'line-opacity', iconOp);
	setLayerPaintIfPresent(map, 'portal_post', 'circle-opacity', iconOp);
	setLayerPaintIfPresent(map, 'portal_post', 'circle-stroke-opacity', iconOp);
	setLayerPaintIfPresent(map, 'equipment_label', 'text-opacity', textOp);
	setLayerPaintIfPresent(map, 'support_symbols', 'icon-opacity', iconOp);
	setLayerPaintIfPresent(map, 'equipment_symbols_ground', 'icon-opacity', iconOp);
	setLayerPaintIfPresent(map, 'equipment_symbols_tx_overhead', 'icon-opacity', iconOp);
	setLayerPaintIfPresent(map, 'equipment_symbols_overhead', 'icon-opacity', iconOp);
	setLayerPaintIfPresent(map, 'converter_symbol', 'icon-opacity', iconOp);
	const seamOp = seamGridOpacityPaint(gridFilter);
	setLayerPaintIfPresent(map, 'grid_seam_line', 'line-opacity', seamOp);
	setLayerPaintIfPresent(map, 'grid_seam_point', 'circle-opacity', seamOp);
	setLayerPaintIfPresent(map, 'grid_seam_point', 'circle-stroke-opacity', seamOp);
}

export function updatePowerTimeFilter(
	map: MapLibreMap,
	timestamp: number,
	idPrefix = HISTORY_LAYER_PREFIX
): void {
	for (const { id, filter } of LAYER_BASE_FILTERS) {
		const layerId = `${idPrefix}${id}`;
		if (map.getLayer(layerId)) {
			map.setFilter(layerId, withTimeFilter(filter, timestamp));
		}
	}
}

const OVERHEAD_PARALLAX_HEIGHT_M = 8;
const PARALLAX_LEG_BASE_PX = 36;

interface ParallaxAppliedState {
	sentinel: unknown;
	groundTranslateY: number;
	shadowOpacity: number;
	spanOpacity: number;
	legSize: number;
}

const parallaxStateByMap = new WeakMap<MapLibreMap, Map<string, ParallaxAppliedState>>();

/**
 * Applies pitch-driven 3D elevation parallax to overhead power lines, portal crossbars, and
 * tower/pole heads — while stretching vertical portal legs and tower/pole masts from their
 * ground footings up to the lifted overhead plane. At pitch = 0 (or zoom <= 14.5) this is
 * an exact no-op once the neutral state is active, avoiding redundant style/layout mutations
 * on every zoom animation frame.
 */
export function updatePowerParallax(map: MapLibreMap, idPrefix = ''): void {
	// Skip entirely when this overlay prefix is not attached to the current style.
	const sentinel = map.getLayer(`${idPrefix}line_overhead_shadow`);
	if (!sentinel) return;

	const pitchDeg = map.getPitch();
	const zoom = map.getZoom();
	const zoomFactor = Math.max(0, Math.min(1, (zoom - 14.5) / 1.5));

	let groundTranslateY = 0;
	let shadowOpacity = 0;
	let spanOpacity = 0;

	if (pitchDeg > 0.1 && zoomFactor > 0) {
		const pitchRad = (pitchDeg * Math.PI) / 180;
		const latRad = (map.getCenter().lat * Math.PI) / 180;
		const metersPerPx = (156543.03392 * Math.max(0.1, Math.cos(latRad))) / 2 ** zoom;
		const rawLift = (OVERHEAD_PARALLAX_HEIGHT_M / metersPerPx) * Math.tan(pitchRad) * zoomFactor;
		// Cap lift within MapLibre's vector tile buffer so lines never clip across tile seams.
		groundTranslateY = -Math.round(Math.min(36, rawLift) * 4) / 4;
		shadowOpacity = Math.round(Math.min(0.28, (pitchDeg / 35) * 0.28) * zoomFactor * 200) / 200;
		spanOpacity =
			Math.round(Math.min(1, Math.max(0, (pitchDeg - 2) / 12)) * zoomFactor * 200) / 200;
	}

	const liftPx = Math.abs(groundTranslateY);
	const legSize = liftPx > 0.5 ? Math.round((liftPx / PARALLAX_LEG_BASE_PX) * 50) / 50 : 0.01;

	let byPrefix = parallaxStateByMap.get(map);
	if (!byPrefix) {
		byPrefix = new Map();
		parallaxStateByMap.set(map, byPrefix);
	}
	const prev = byPrefix.get(idPrefix);
	// All parallax layers initialize to the neutral (pitch = 0) defaults in buildPowerLayers().
	if (
		prev &&
		prev.sentinel === sentinel &&
		prev.groundTranslateY === groundTranslateY &&
		prev.shadowOpacity === shadowOpacity &&
		prev.spanOpacity === spanOpacity &&
		prev.legSize === legSize
	) {
		return;
	}
	if (
		(!prev || prev.sentinel !== sentinel) &&
		groundTranslateY === 0 &&
		shadowOpacity === 0 &&
		spanOpacity === 0 &&
		legSize === 0.01
	) {
		byPrefix.set(idPrefix, {
			sentinel,
			groundTranslateY,
			shadowOpacity,
			spanOpacity,
			legSize
		});
		return;
	}

	const prevValid = prev && prev.sentinel === sentinel ? prev : null;
	const translateChanged = !prevValid || prevValid.groundTranslateY !== groundTranslateY;
	const spanChanged = !prevValid || prevValid.spanOpacity !== spanOpacity;
	const legSizeChanged = !prevValid || prevValid.legSize !== legSize;
	const shadowChanged = !prevValid || prevValid.shadowOpacity !== shadowOpacity;

	byPrefix.set(idPrefix, {
		sentinel,
		groundTranslateY,
		shadowOpacity,
		spanOpacity,
		legSize
	});

	if (translateChanged) {
		const translate: [number, number] = [0, groundTranslateY];
		for (const baseId of PARALLAX_LINE_LAYER_IDS) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setPaintProperty(layerId, 'line-translate', translate);
			}
		}

		const labelId = `${idPrefix}line_label`;
		if (map.getLayer(labelId)) {
			map.setPaintProperty(labelId, 'text-translate', translate);
		}

		for (const baseId of ['support_symbols', 'equipment_symbols_overhead'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setPaintProperty(layerId, 'icon-translate', translate);
			}
		}

		const overheadJunctionId = `${idPrefix}line_junction_overhead`;
		if (map.getLayer(overheadJunctionId)) {
			map.setPaintProperty(overheadJunctionId, 'circle-translate', translate);
		}

		const portalTopId = `${idPrefix}portal_post_top`;
		if (map.getLayer(portalTopId)) {
			map.setPaintProperty(portalTopId, 'circle-translate', translate);
		}
	}

	if (spanChanged) {
		const portalTopId = `${idPrefix}portal_post_top`;
		if (map.getLayer(portalTopId)) {
			map.setPaintProperty(portalTopId, 'circle-opacity', spanOpacity);
			map.setPaintProperty(portalTopId, 'circle-stroke-opacity', spanOpacity);
		}

		const supportBaseId = `${idPrefix}support_base`;
		if (map.getLayer(supportBaseId)) {
			map.setPaintProperty(supportBaseId, 'circle-opacity', spanOpacity * 0.85);
			map.setPaintProperty(supportBaseId, 'circle-stroke-opacity', spanOpacity * 0.85);
		}
	}

	// Vertical legs/masts/drop-leads span from ground (0) to lifted overhead plane (-liftPx).
	if (legSizeChanged || spanChanged) {
		for (const baseId of [
			'portal_post_leg',
			'support_mast',
			'equipment_dropper',
			'line_junction_riser'
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				if (legSizeChanged) {
					map.setLayoutProperty(layerId, 'icon-size', legSize);
				}
				if (spanChanged) {
					map.setPaintProperty(layerId, 'icon-opacity', spanOpacity);
				}
			}
		}
	}

	if (shadowChanged) {
		for (const baseId of ['line_overhead_shadow', 'line_portal_shadow'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setPaintProperty(layerId, 'line-opacity', shadowOpacity);
			}
		}
	}
}
