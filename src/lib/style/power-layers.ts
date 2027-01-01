import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';
import {
	capacityLabelExpression,
	EQUIPMENT_KINDS,
	FUEL_ICONS,
	GENERATOR_POLYGON_COLORS,
	HVDC_MIN_VOLTS,
	MAP_THEME_COLORS,
	MISSING_VOLTAGE_COLOR,
	voltageColorExpression,
	voltageColorFromExpr,
	voltageLabelExpression,
	zoomLinear
} from './palette.js';

/** Archive lower bound: 2012-01-01T00:00:00Z */
export const HISTORY_MIN_TS = 1_325_376_000;
export const HISTORY_SOURCE_ID = 'power-history';
export const HISTORY_LAYER_PREFIX = 'history_';
export const EARTH_CIRCUMFERENCE_M_PER_PX = 156543.03392;
export const EQUIPMENT_ICON_SIZE_STOPS: ReadonlyArray<readonly [number, number]> = [
	[13, 0.45],
	[15, 0.68],
	[17, 1.05],
	[19, 1.35]
];

export interface LayerVisibility {
	lines: boolean;
	substations: boolean;
	plants: boolean;
	equipment: boolean;
}

export interface GridFilter {
	include: readonly string[];
	exclude: readonly string[];
}

export const EMPTY_GRID_FILTER: GridFilter = { include: [], exclude: [] };

export function hasGridFilter(filter: GridFilter | null | undefined): boolean {
	return Boolean(filter && (filter.include.length > 0 || filter.exclude.length > 0));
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

export function applyTimeFilter(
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

const OVERHEAD_LINE_WIDTH = zoomLinear(2, 1.2, 8, 1.8, 12, 2.2, 14, 2.6);

// Tracks 2-4 have minzoom 8, so parallel tracks stay centered (offset 0) through z8 and fan
// out smoothly above z8 without drifting off-center at z6-z7.
const PARALLEL_OFFSET_STOPS: ReadonlyArray<readonly [number, number]> = [
	[9.5, 1.2],
	[11.5, 1.7],
	[14, 2.3],
	[16, 2.8]
];

function trackVoltageExpr(voltageProperty: string | string[]): ExpressionSpecification {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	return ['coalesce', ...props.map((p): ExpressionSpecification => ['get', p]), 0];
}

const CIRCUIT_COUNT: ExpressionSpecification = ['to-number', ['get', 'circuits'], 1];
const VOLTAGE_COUNT: ExpressionSpecification = [
	'case',
	['has', 'voltage4'],
	4,
	['has', 'voltage3'],
	3,
	['has', 'voltage2'],
	2,
	['has', 'max_voltage'],
	1,
	0
];
const MAX_VOLTAGE_EXPR = trackVoltageExpr('max_voltage');
const IS_DC: ExpressionSpecification = ['==', ['get', 'is_dc'], true];
const IS_BUSBAR: ExpressionSpecification = ['==', ['get', 'line_subtype'], 'busbar'];
const IS_BAY: ExpressionSpecification = ['==', ['get', 'line_subtype'], 'bay'];
const IS_UNDERGROUND_TIER: ExpressionSpecification = ['==', ['coalesce', ['get', 'z_tier'], 1], -1];
const OVERHEAD_KIND_FILTER: ExpressionSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['line', 'minor_line']]
];
const CABLE_KIND_FILTER: ExpressionSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['cable', 'minor_cable']]
];
// Computed minor/distribution classification independent of raw OSM line/minor_line tagging:
// excludes substation busbars/bays, uses <40 kV when voltage is known, and falls back to raw
// minor_line/minor_cable (for non-DC ways) when voltage is untagged.
const IS_MINOR_LINE: ExpressionSpecification = [
	'all',
	['!', IS_BUSBAR],
	['!', IS_BAY],
	[
		'case',
		['>', MAX_VOLTAGE_EXPR, 0],
		['<', MAX_VOLTAGE_EXPR, HVDC_MIN_VOLTS],
		['all', ['!', IS_DC], ['in', ['get', 'kind'], ['literal', ['minor_line', 'minor_cable']]]]
	]
];
const IS_OVERHEAD_REGULAR: ExpressionSpecification = [
	'all',
	OVERHEAD_KIND_FILTER,
	['!', IS_MINOR_LINE],
	['!', IS_BUSBAR],
	['!', IS_BAY],
	['!', IS_UNDERGROUND_TIER]
];
const IS_MINOR_OVERHEAD: ExpressionSpecification = [
	'all',
	OVERHEAD_KIND_FILTER,
	IS_MINOR_LINE,
	['!', IS_UNDERGROUND_TIER]
];
const IS_CABLE_OR_UG_LINE: ExpressionSpecification = [
	'any',
	CABLE_KIND_FILTER,
	['all', OVERHEAD_KIND_FILTER, IS_UNDERGROUND_TIER]
];

const BUSBAR_LINE_WIDTH = zoomLinear(8, 1.5, 12, 2.6, 14, 5.0, 16, 6.8, 18, 8.2, 19, 9.0);
const BAY_LINE_WIDTH = zoomLinear(8, 1.0, 12, 1.4, 14, 2.0, 16, 3.6, 17, 5.6, 18, 7.6, 19, 8.6);
const SUBSTATION_CASING_WIDTH = zoomLinear(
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
);
const PARALLEL_OVERHEAD_CASING_WIDTH = 4.4;
const OVERHEAD_CASING_WIDTH = zoomLinear(
	15.5,
	['case', IS_MINOR_LINE, 3.1, PARALLEL_OVERHEAD_CASING_WIDTH],
	17,
	['case', IS_MINOR_LINE, 3.3, PARALLEL_OVERHEAD_CASING_WIDTH]
);

const TRACK_COUNT: ExpressionSpecification = ['min', 4, ['max', 1, VOLTAGE_COUNT, CIRCUIT_COUNT]];
const IS_TWO_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 2];
const IS_THREE_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 3];
const IS_FOUR_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 4];
const IS_THREE_OR_MORE: ExpressionSpecification = ['>=', TRACK_COUNT, 3];
const IS_MULTI_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 2];

function multiTrackOffset(
	multipliers: {
		four: number;
		three?: number;
		two?: number;
		one?: number;
	},
	zeroIf?: ExpressionSpecification
): ExpressionSpecification {
	const stops: unknown[] = [8, 0];
	for (const [zoom, unit] of PARALLEL_OFFSET_STOPS) {
		const val = (m: number) => Number((unit * m).toFixed(2));
		if (multipliers.three === undefined) {
			stops.push(zoom, zeroIf ? ['case', zeroIf, 0, val(multipliers.four)] : val(multipliers.four));
			continue;
		}
		const expr: unknown[] = zeroIf
			? ['case', zeroIf, 0, IS_FOUR_TRACK, val(multipliers.four)]
			: ['case', IS_FOUR_TRACK, val(multipliers.four)];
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
	return zoomLinear(...stops);
}

function voltageSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	return ['case', ['all', IS_DC, ['>=', v, HVDC_MIN_VOLTS]], ['max', v, 500_000], v];
}

function voltageSortKey(voltageProperty: string | string[]): ExpressionSpecification {
	return voltageSortKeyFromExpr(trackVoltageExpr(voltageProperty));
}

function lineLayerSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	return ['+', ['*', ['coalesce', ['get', 'layer'], 0], 2_000_000], voltageSortKeyFromExpr(v)];
}

const VOLTAGE_BANDS: ReadonlyArray<{
	id: string;
	minzoom?: number;
	filter: (v: ExpressionSpecification) => ExpressionSpecification;
}> = [
	{ id: 'dist', minzoom: 8, filter: (v) => ['<', v, HVDC_MIN_VOLTS] },
	{
		id: 'subtx',
		minzoom: 5,
		filter: (v) => ['all', ['>=', v, HVDC_MIN_VOLTS], ['<', v, 200_000]]
	},
	{ id: 'tx', filter: (v) => ['>=', v, 200_000] }
];

const TRACK_1_VOLTAGE = trackVoltageExpr('max_voltage');
const TRACK_2_VOLTAGE: ExpressionSpecification = [
	'case',
	['>=', VOLTAGE_COUNT, TRACK_COUNT],
	trackVoltageExpr(['voltage2', 'max_voltage']),
	TRACK_1_VOLTAGE
];
const TRACK_3_VOLTAGE: ExpressionSpecification = [
	'case',
	['>=', VOLTAGE_COUNT, TRACK_COUNT],
	trackVoltageExpr(['voltage3', 'voltage2', 'max_voltage']),
	trackVoltageExpr(['voltage2', 'max_voltage'])
];
const TRACK_4_VOLTAGE = trackVoltageExpr(['voltage4', 'voltage3', 'voltage2', 'max_voltage']);

const OVERHEAD_TRACKS: ReadonlyArray<{
	track: number;
	cond?: ExpressionSpecification;
	voltage: ExpressionSpecification;
	offset: ExpressionSpecification;
	casingId: string;
	casingFilter: FilterSpecification;
	casingWidth: ExpressionSpecification | number;
	casingOffset: ExpressionSpecification;
	multiMinzoom: boolean;
}> = [
	{
		track: 4,
		cond: IS_FOUR_TRACK,
		voltage: TRACK_4_VOLTAGE,
		offset: multiTrackOffset({ four: 3 }),
		casingId: 'line_overhead_casing_4',
		casingFilter: ['all', IS_OVERHEAD_REGULAR, IS_FOUR_TRACK],
		casingWidth: PARALLEL_OVERHEAD_CASING_WIDTH,
		casingOffset: multiTrackOffset({ four: 3 }),
		multiMinzoom: true
	},
	{
		track: 3,
		cond: IS_THREE_OR_MORE,
		voltage: TRACK_3_VOLTAGE,
		offset: multiTrackOffset({ four: 1, three: 2 }),
		casingId: 'line_overhead_casing_3',
		casingFilter: ['all', IS_OVERHEAD_REGULAR, IS_THREE_OR_MORE],
		casingWidth: PARALLEL_OVERHEAD_CASING_WIDTH,
		casingOffset: multiTrackOffset({ four: 1, three: 2 }),
		multiMinzoom: true
	},
	{
		track: 2,
		cond: IS_MULTI_TRACK,
		voltage: TRACK_2_VOLTAGE,
		offset: multiTrackOffset({ four: -1, three: 0, two: 1 }),
		casingId: 'line_overhead_casing_2',
		casingFilter: ['all', IS_OVERHEAD_REGULAR, IS_MULTI_TRACK],
		casingWidth: PARALLEL_OVERHEAD_CASING_WIDTH,
		casingOffset: multiTrackOffset({ four: -1, three: 0, two: 1 }),
		multiMinzoom: true
	},
	{
		track: 1,
		voltage: TRACK_1_VOLTAGE,
		offset: multiTrackOffset({ four: -3, three: -2, two: -1, one: 0 }),
		casingId: 'line_overhead_casing',
		casingFilter: ['any', IS_OVERHEAD_REGULAR, IS_MINOR_OVERHEAD],
		casingWidth: OVERHEAD_CASING_WIDTH,
		casingOffset: multiTrackOffset({ four: -3, three: -2, two: -1, one: 0 }, IS_MINOR_OVERHEAD),
		multiMinzoom: false
	}
];

const SUBSTATION_LINE_CASING_FILTER: FilterSpecification = [
	'all',
	OVERHEAD_KIND_FILTER,
	['in', ['get', 'line_subtype'], ['literal', ['busbar', 'bay']]]
];
const OVERHEAD_SHADOW_FILTER: FilterSpecification = ['any', IS_OVERHEAD_REGULAR, IS_MINOR_OVERHEAD];
export const OVERHEAD_CASING_IDS = OVERHEAD_TRACKS.map((t) => t.casingId);

const CABLE_LINE_LAYERS: LineLayerSpec[] = [
	{
		id: 'line_minor_cable',
		filter: ['all', IS_CABLE_OR_UG_LINE, IS_MINOR_LINE],
		voltageProperty: 'max_voltage',
		dasharray: [2, 2],
		width: 1.5,
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 12
	},
	...VOLTAGE_BANDS.map(
		(band): LineLayerSpec => ({
			id: `line_cable_${band.id}`,
			filter: ['all', IS_CABLE_OR_UG_LINE, ['!', IS_MINOR_LINE], band.filter(MAX_VOLTAGE_EXPR)],
			voltageProperty: 'max_voltage',
			dasharray: [2, 2],
			width: OVERHEAD_LINE_WIDTH,
			sortKey: lineLayerSortKeyFromExpr(MAX_VOLTAGE_EXPR),
			...(band.id === 'dist'
				? { minzoom: 12 }
				: band.minzoom !== undefined
					? { minzoom: band.minzoom }
					: {})
		})
	)
];

const SUBSTATION_LINE_LAYERS: LineLayerSpec[] = [
	{
		id: 'line_bay',
		filter: ['all', OVERHEAD_KIND_FILTER, IS_BAY],
		voltageProperty: 'max_voltage',
		width: BAY_LINE_WIDTH,
		cap: 'butt',
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 8
	},
	{
		id: 'line_busbar',
		filter: ['all', OVERHEAD_KIND_FILTER, IS_BUSBAR],
		voltageProperty: 'max_voltage',
		width: BUSBAR_LINE_WIDTH,
		cap: 'butt',
		sortKey: voltageSortKey('max_voltage'),
		minzoom: 8
	}
];

const OVERHEAD_LINE_LAYERS: LineLayerSpec[] = [
	{
		id: 'line_minor',
		filter: IS_MINOR_OVERHEAD,
		voltageProperty: 'max_voltage',
		width: 1.5,
		sortKey: lineLayerSortKeyFromExpr(MAX_VOLTAGE_EXPR),
		minzoom: 12
	},
	...VOLTAGE_BANDS.flatMap((band) =>
		OVERHEAD_TRACKS.map(
			(t): LineLayerSpec => ({
				id: `line_${band.id}_${t.track}`,
				filter: t.cond
					? ['all', IS_OVERHEAD_REGULAR, t.cond, band.filter(t.voltage)]
					: ['all', IS_OVERHEAD_REGULAR, band.filter(t.voltage)],
				voltageExpr: t.voltage,
				width: OVERHEAD_LINE_WIDTH,
				offset: t.offset,
				sortKey: lineLayerSortKeyFromExpr(t.voltage),
				...(t.multiMinzoom
					? { minzoom: Math.max(band.minzoom ?? 0, 8) }
					: band.minzoom !== undefined
						? { minzoom: band.minzoom }
						: {})
			})
		)
	)
];

export const POWER_LINE_LAYERS: LineLayerSpec[] = [
	...CABLE_LINE_LAYERS,
	...SUBSTATION_LINE_LAYERS,
	...OVERHEAD_LINE_LAYERS
];

export const OVERHEAD_LINE_IDS = OVERHEAD_LINE_LAYERS.map((l) => l.id);

const PLANT_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'plant'];
const SUBSTATION_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'substation'];
const SWITCHGEAR_FILL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'switchgear'];
const GENERATOR_POLYGON_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'generator'];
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
const SUPPORT_SYMBOLS_FILTER: FilterSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['tower', 'pole']]
];
const SUPPORT_MAST_FILTER: FilterSpecification = [
	'all',
	SUPPORT_SYMBOLS_FILTER as ExpressionSpecification,
	['!=', ['get', 'has_riser'], true]
];
const PORTAL_NODE_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	['==', ['get', 'kind'], 'portal'],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const EQUIPMENT_SYMBOLS_FILTER: ExpressionSpecification = [
	'in',
	['get', 'kind'],
	[
		'literal',
		EQUIPMENT_KINDS.map((e) => e.kind).filter((k) => !['converter', 'tower', 'pole'].includes(k))
	]
];
const EQUIPMENT_GROUND_FILTER: FilterSpecification = [
	'all',
	EQUIPMENT_SYMBOLS_FILTER,
	['<=', ['coalesce', ['get', 'max_tier'], 0], 0]
];
const EQUIPMENT_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	EQUIPMENT_SYMBOLS_FILTER,
	['!', ['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]]],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const EQUIPMENT_TX_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const NOT_RISER_ONLY: ExpressionSpecification = ['!=', ['get', 'riser_only'], true];
const JUNCTION_GROUND_FILTER: FilterSpecification = [
	'all',
	NOT_RISER_ONLY,
	['<=', ['coalesce', ['get', 'min_tier'], 0], 0]
];
const JUNCTION_RISER_FILTER: FilterSpecification = [
	'all',
	['<=', ['coalesce', ['get', 'min_tier'], 0], 0],
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const JUNCTION_OVERHEAD_FILTER: FilterSpecification = [
	'all',
	NOT_RISER_ONLY,
	['>=', ['coalesce', ['get', 'max_tier'], 0], 1]
];
const CONVERTER_SYMBOL_FILTER: FilterSpecification = ['==', ['get', 'kind'], 'converter'];
const EQUIPMENT_LABEL_FILTER: FilterSpecification = [
	'all',
	['in', ['get', 'kind'], ['literal', ['transformer', 'compensator']]],
	['any', ['has', 'rating'], ['has', 'max_voltage']]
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

export const DIMMED_OPACITY = 0.15;
export const DIMMED_FILL_OPACITY = 0.05;
const BASE_LINE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.45,
	0.95
];
export const PLANT_OUTLINE_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.4,
	1
];
export const SUBSTATION_FILL_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.12,
	['==', ['get', 'construction'], true],
	0.16,
	0.22
];
export const SWITCHGEAR_FILL_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.14,
	['==', ['get', 'construction'], true],
	0.2,
	0.32
];
export const SUBSTATION_OUTLINE_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.4,
	['==', ['get', 'construction'], true],
	0.75,
	0.85
];
export const STATUS_ICON_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.45,
	['==', ['get', 'construction'], true],
	0.7,
	1
];
export const STATUS_TEXT_BASE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.75,
	1
];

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

export function gridFilterMatchExpression(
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

export function matchedOpacity(
	base: ExpressionSpecification | number,
	match: ExpressionSpecification | null,
	dimmed = DIMMED_OPACITY
): ExpressionSpecification | number {
	return match ? (['case', match, base, dimmed] as ExpressionSpecification) : base;
}

export function lineColorPaint(
	layer: Pick<LineLayerSpec, 'voltageProperty' | 'voltageExpr'>,
	match: ExpressionSpecification | null,
	isDarkBg = false
): ExpressionSpecification | string {
	const base = layer.voltageExpr
		? (voltageColorFromExpr(layer.voltageExpr, isDarkBg) as ExpressionSpecification)
		: layer.voltageProperty
			? (voltageColorExpression(layer.voltageProperty, isDarkBg) as ExpressionSpecification)
			: MISSING_VOLTAGE_COLOR;
	return match ? (['case', match, base, '#4b5563'] as ExpressionSpecification) : base;
}

export function equipmentDropperColorPaint(
	match: ExpressionSpecification | null,
	isDarkBg: boolean
): ExpressionSpecification {
	const base = voltageColorExpression(['max_voltage', 'line_max_voltage'], isDarkBg, [
		'is_dc',
		'line_is_dc'
	]) as ExpressionSpecification;
	return match ? (['case', match, base, '#4b5563'] as ExpressionSpecification) : base;
}

export function lineOpacityPaint(
	match: ExpressionSpecification | null
): ExpressionSpecification | number {
	return matchedOpacity(BASE_LINE_OPACITY, match, DIMMED_OPACITY);
}

export function bayOpacityPaint(
	match: ExpressionSpecification | null,
	isDarkBg: boolean
): ExpressionSpecification {
	const highActive: ExpressionSpecification = [
		'case',
		['==', ['get', 'disused'], true],
		0.32,
		isDarkBg ? 0.58 : 0.42
	];
	return zoomLinear(
		15.5,
		matchedOpacity(BASE_LINE_OPACITY, match),
		17,
		matchedOpacity(highActive, match)
	);
}

export function overheadCasingOpacityPaint(
	match: ExpressionSpecification | null
): ExpressionSpecification {
	return zoomLinear(15.5, 0, 16.8, matchedOpacity(BASE_LINE_OPACITY, match));
}

function fuelIconExpression(suffix = ''): ExpressionSpecification {
	const expr: unknown[] = ['match', ['coalesce', ['get', 'fuel'], '']];
	for (const fuel of FUEL_ICONS) {
		expr.push(fuel, `power:${fuel}${suffix}`);
	}
	expr.push('oil', `power:diesel${suffix}`, `power:unknown_fuel${suffix}`);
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

const EQUIPMENT_ICON_EXPR: ExpressionSpecification = [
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

const EQUIPMENT_ROTATE: ExpressionSpecification = [
	'case',
	['!', ['has', 'angle']],
	0,
	['==', ['get', 'kind'], 'portal'],
	['get', 'angle'],
	['-', ['get', 'angle'], 90]
];

export const CLICKABLE_LAYER_IDS = [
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
	return idPrefix ? CLICKABLE_LAYER_IDS.map((id) => `${idPrefix}${id}`) : [...CLICKABLE_LAYER_IDS];
}

export interface PowerLayerMeta {
	id: string;
	category: keyof LayerVisibility;
	filter: FilterSpecification | undefined;
}

interface PowerLayerEntry {
	meta?: PowerLayerMeta;
	spec: LayerSpecification;
}

interface PowerLayerOptions {
	visibility: LayerVisibility;
	isDarkBg: boolean;
	gridFilter?: GridFilter | null;
	source?: string;
	idPrefix?: string;
	/** When set, wraps every layer's filter with `vf <= ts < vt`. */
	timeFilter?: number;
	/** Master toggle combined with `visibility` (defaults to true). */
	visible?: boolean;
	/** Include pitch-driven 3D parallax shadow/mast/dropper layers and translate props (defaults to true). */
	enableParallax?: boolean;
	/** Include interactive-only hover layers (defaults to true). */
	interactive?: boolean;
}

const VOLTAGE_LABEL_EXPR = voltageLabelExpression();
const CAPACITY_LABEL_EXPR = capacityLabelExpression();

function buildPowerLayerEntries({
	visibility,
	isDarkBg,
	gridFilter = null,
	source = 'power',
	idPrefix = '',
	timeFilter,
	visible = true,
	enableParallax = true,
	interactive = true
}: PowerLayerOptions): PowerLayerEntry[] {
	const id = (base: string) => `${idPrefix}${base}`;
	const vis = (enabled: boolean): 'visible' | 'none' => (visible && enabled ? 'visible' : 'none');
	const filter = (base?: FilterSpecification) => applyTimeFilter(base, timeFilter);
	const theme = isDarkBg ? MAP_THEME_COLORS.dark : MAP_THEME_COLORS.light;
	const gridMatch = gridFilterMatchExpression(gridFilter);

	const reg = (
		baseId: string,
		category: keyof LayerVisibility,
		baseFilter: FilterSpecification | undefined,
		buildSpec: (common: {
			id: string;
			filterProp: { filter: FilterSpecification } | Record<string, never>;
			vis: 'visible' | 'none';
		}) => LayerSpecification
	): PowerLayerEntry => {
		const f = filter(baseFilter);
		return {
			meta: { id: baseId, category, filter: baseFilter },
			spec: buildSpec({
				id: id(baseId),
				filterProp: f ? { filter: f } : {},
				vis: vis(visibility[category])
			})
		};
	};

	const lineTranslate = enableParallax
		? { 'line-translate': [0, 0] as [number, number], 'line-translate-anchor': 'viewport' as const }
		: {};
	const circleTranslate = enableParallax
		? {
				'circle-translate': [0, 0] as [number, number],
				'circle-translate-anchor': 'viewport' as const
			}
		: {};
	const iconTranslate = enableParallax
		? { 'icon-translate': [0, 0] as [number, number], 'icon-translate-anchor': 'viewport' as const }
		: {};
	const textTranslate = enableParallax
		? { 'text-translate': [0, 0] as [number, number], 'text-translate-anchor': 'viewport' as const }
		: {};

	const substationColor = (
		voltageProperty: string,
		dcProperty: string | string[] = ['is_hvdc', 'is_dc'],
		disusedProperty = 'disused',
		constructionProperty = 'construction'
	): ExpressionSpecification => [
		'case',
		['==', ['get', disusedProperty], true],
		theme.disused,
		['==', ['get', constructionProperty], true],
		theme.construction,
		voltageColorExpression(voltageProperty, isDarkBg, dcProperty) as ExpressionSpecification
	];

	const statusIconOpacity = matchedOpacity(STATUS_ICON_BASE_OPACITY, gridMatch);
	const statusTextOpacity = matchedOpacity(STATUS_TEXT_BASE_OPACITY, gridMatch);
	const junctionColor = lineColorPaint({ voltageProperty: 'max_voltage' }, gridMatch, isDarkBg);
	const defaultLineOpacity = lineOpacityPaint(gridMatch);

	const toLineEntry = (layer: LineLayerSpec, isOverhead = false): PowerLayerEntry =>
		reg(layer.id, 'lines', layer.filter, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: layer.minzoom ?? 0,
			...filterProp,
			layout: {
				'line-join': 'round',
				'line-cap': layer.cap ?? 'round',
				...(layer.sortKey !== undefined ? { 'line-sort-key': layer.sortKey } : {}),
				visibility: lvis
			},
			paint: {
				'line-color': lineColorPaint(layer, gridMatch, isDarkBg),
				'line-width': layer.width ?? 2,
				'line-opacity':
					layer.id === 'line_bay' ? bayOpacityPaint(gridMatch, isDarkBg) : defaultLineOpacity,
				...(layer.offset !== undefined ? { 'line-offset': layer.offset } : {}),
				...(layer.dasharray ? { 'line-dasharray': layer.dasharray } : {}),
				...(isOverhead ? lineTranslate : {})
			}
		}));

	const spanEntry = (opts: {
		baseId: string;
		sourceLayer: string;
		minzoom: number;
		baseFilter?: FilterSpecification;
		category: keyof LayerVisibility;
		iconImage: string | ExpressionSpecification;
		tintColor?: ExpressionSpecification | string;
		iconOffset?: [number, number];
	}): PowerLayerEntry =>
		reg(opts.baseId, opts.category, opts.baseFilter, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'symbol',
			source,
			'source-layer': opts.sourceLayer,
			minzoom: opts.minzoom,
			...filterProp,
			layout: {
				visibility: lvis,
				'icon-image': opts.iconImage,
				'icon-anchor': 'bottom',
				'icon-rotation-alignment': 'viewport',
				'icon-pitch-alignment': 'map',
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
				'icon-size': 0.01,
				...(opts.iconOffset ? { 'icon-offset': opts.iconOffset } : {})
			},
			paint: opts.tintColor
				? {
						'icon-color': opts.tintColor,
						'icon-halo-color': theme.halo,
						'icon-halo-width': 1.0,
						'icon-opacity': 0
					}
				: { 'icon-opacity': 0 }
		}));

	const junctionRadius = zoomLinear(
		15,
		['case', ['==', ['get', 'on_busbar'], true], 3.4, 2.5],
		16,
		['case', ['==', ['get', 'on_busbar'], true], 4.4, 3.1],
		17,
		['case', ['==', ['get', 'on_busbar'], true], 5.0, 3.5],
		18,
		['case', ['==', ['get', 'on_busbar'], true], 5.4, 3.9]
	);
	const junctionStrokeWidth = zoomLinear(15, 1.0, 17, 1.4, 18, 1.6);
	const junctionPaint = (overhead: boolean) => ({
		'circle-radius': junctionRadius,
		'circle-color': junctionColor,
		'circle-opacity': defaultLineOpacity,
		'circle-stroke-color': theme.halo,
		'circle-stroke-width': junctionStrokeWidth,
		'circle-stroke-opacity': defaultLineOpacity,
		...(overhead ? circleTranslate : {})
	});

	const equipmentIconSize = zoomLinear(...EQUIPMENT_ICON_SIZE_STOPS.flat());
	const equipmentBaseLayout = {
		visibility: vis(visibility.equipment),
		'symbol-sort-key': [
			'match',
			['get', 'kind'],
			'transformer',
			0,
			['compensator', 'switch'],
			1,
			2
		] as ExpressionSpecification,
		'icon-image': EQUIPMENT_ICON_EXPR,
		'icon-size': equipmentIconSize,
		'icon-rotation-alignment': 'map' as const,
		'icon-rotate': EQUIPMENT_ROTATE,
		'icon-allow-overlap': true,
		'icon-padding': 2
	};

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
		theme.disused,
		['==', ['get', 'construction'], true],
		theme.construction,
		theme.label
	];
	const statusTextPaint = {
		'text-color': statusTextColor,
		'text-opacity': statusTextOpacity,
		'text-halo-color': theme.halo,
		'text-halo-width': 1.5
	};
	const statusIconTextPaint = { 'icon-opacity': statusIconOpacity, ...statusTextPaint };
	const outlineSubstationColor = substationColor('max_voltage');
	const portalPostPaint = (opacity: ExpressionSpecification | number, lifted = false) => ({
		'circle-color': '#3f3f46',
		'circle-stroke-color': 'rgba(244, 244, 245, 0.85)',
		'circle-stroke-width': zoomLinear(14, 0.9, 18, 1.2),
		'circle-radius': zoomLinear(14, 2.0, 18, 3.0),
		'circle-opacity': opacity,
		'circle-stroke-opacity': opacity,
		...(lifted ? circleTranslate : {})
	});
	const statusNameField: ExpressionSpecification = [
		'case',
		['all', ['==', ['get', 'disused'], true], ['has', 'name']],
		['concat', ['get', 'name'], ' (disused)'],
		['all', ['==', ['get', 'construction'], true], ['has', 'name']],
		['concat', ['get', 'name'], ' (under construction)'],
		['coalesce', ['get', 'name'], '']
	];
	const plantCapacityField = (includeDisused: boolean): ExpressionSpecification => [
		'case',
		includeDisused
			? ['all', ['==', ['get', 'disused'], true], ['has', 'name']]
			: ['==', ['get', 'disused'], true],
		includeDisused ? ['concat', ['get', 'name'], ' (disused)'] : '',
		['all', ['==', ['get', 'construction'], true], ['has', 'name']],
		['concat', ['get', 'name'], ' (under construction)'],
		['all', ['has', 'name'], ['has', 'capacity']],
		['concat', ['get', 'name'], ' ', CAPACITY_LABEL_EXPR],
		['coalesce', ['get', 'name'], '']
	];

	const plantIconExpr = fuelIconExpression();
	const hoverColor = isDarkBg ? '#fde047' : '#f59e0b';
	const includeInteractive = interactive && timeFilter === undefined;

	return [
		reg('plant_fill', 'plants', PLANT_FILL_FILTER, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 11,
			...filterProp,
			layout: { visibility: lvis },
			paint: { 'fill-color': '#000000', 'fill-opacity': 0 }
		})),
		reg(
			'substation_fill',
			'substations',
			SUBSTATION_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'fill',
				source,
				'source-layer': 'power-polygon',
				minzoom: 11,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'fill-color': substationColor('max_voltage'),
					'fill-opacity': matchedOpacity(
						SUBSTATION_FILL_BASE_OPACITY,
						gridMatch,
						DIMMED_FILL_OPACITY
					)
				}
			})
		),
		reg(
			'switchgear_fill',
			'substations',
			SWITCHGEAR_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'fill',
				source,
				'source-layer': 'power-polygon',
				minzoom: 13,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'fill-color': substationColor('max_voltage'),
					'fill-opacity': SWITCHGEAR_FILL_BASE_OPACITY
				}
			})
		),
		reg(
			'generator_polygon',
			'plants',
			GENERATOR_POLYGON_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'fill',
				source,
				'source-layer': 'power-polygon',
				minzoom: 13,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'fill-color': GENERATOR_POLYGON_COLORS.fill,
					'fill-opacity': 0.25,
					'fill-outline-color': GENERATOR_POLYGON_COLORS.outline
				}
			})
		),
		reg(
			'substation_outline',
			'substations',
			SUBSTATION_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-polygon-outline',
				minzoom: 11,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'line-color': outlineSubstationColor,
					'line-width': zoomLinear(11, 1.2, 15, 2.2),
					'line-opacity': matchedOpacity(SUBSTATION_OUTLINE_BASE_OPACITY, gridMatch)
				}
			})
		),
		reg(
			'switchgear_outline',
			'substations',
			SWITCHGEAR_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-polygon-outline',
				minzoom: 13,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'line-color': outlineSubstationColor,
					'line-width': zoomLinear(13, 1.0, 16, 1.6),
					'line-opacity': SUBSTATION_OUTLINE_BASE_OPACITY
				}
			})
		),
		reg('plant_outline', 'plants', PLANT_FILL_FILTER, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'line',
			source,
			'source-layer': 'power-polygon-outline',
			minzoom: 11,
			...filterProp,
			layout: { visibility: lvis },
			paint: {
				'line-color': theme.plantOutline,
				'line-width': 1.2,
				'line-opacity': matchedOpacity(PLANT_OUTLINE_BASE_OPACITY, gridMatch)
			}
		})),
		...(includeInteractive
			? ([
					{
						spec: {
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
						}
					},
					{
						spec: {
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
					}
				] satisfies PowerLayerEntry[])
			: []),
		...CABLE_LINE_LAYERS.map((l) => toLineEntry(l)),
		reg(
			'line_substation_casing',
			'lines',
			SUBSTATION_LINE_CASING_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 8,
				...filterProp,
				layout: {
					'line-join': 'round',
					'line-cap': 'butt',
					'line-sort-key': voltageSortKey('max_voltage'),
					visibility: lvis
				},
				paint: {
					'line-color': theme.halo,
					'line-width': SUBSTATION_CASING_WIDTH,
					'line-opacity': defaultLineOpacity
				}
			})
		),
		...SUBSTATION_LINE_LAYERS.map((l) => toLineEntry(l)),
		reg(
			'line_junction_ground',
			'lines',
			JUNCTION_GROUND_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'circle',
				source,
				'source-layer': 'power-junction',
				minzoom: 15,
				...filterProp,
				layout: { visibility: lvis },
				paint: junctionPaint(false)
			})
		),
		reg(
			'equipment_symbols_ground',
			'equipment',
			EQUIPMENT_GROUND_FILTER,
			({ id: lid, filterProp }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 13,
				...filterProp,
				layout: { ...equipmentBaseLayout },
				paint: { 'icon-opacity': statusIconOpacity }
			})
		),
		reg('portal_post', 'equipment', undefined, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'circle',
			source,
			'source-layer': 'power-portal',
			minzoom: 14,
			...filterProp,
			layout: { visibility: lvis },
			paint: portalPostPaint(statusIconOpacity)
		})),
		...(enableParallax
			? ([
					reg(
						'portal_node_base',
						'equipment',
						PORTAL_NODE_OVERHEAD_FILTER,
						({ id: lid, filterProp, vis: lvis }) => ({
							id: lid,
							type: 'symbol',
							source,
							'source-layer': 'power-point',
							minzoom: 14.5,
							...filterProp,
							layout: {
								visibility: lvis,
								'icon-image': 'power:parallax_portal_base',
								'icon-size': equipmentIconSize,
								'icon-rotation-alignment': 'map',
								'icon-pitch-alignment': 'map',
								'icon-rotate': EQUIPMENT_ROTATE,
								'icon-allow-overlap': true,
								'icon-ignore-placement': true
							},
							paint: { 'icon-opacity': 0 }
						})
					),
					reg(
						'support_base',
						'equipment',
						SUPPORT_MAST_FILTER,
						({ id: lid, filterProp, vis: lvis }) => ({
							id: lid,
							type: 'circle',
							source,
							'source-layer': 'power-point',
							minzoom: 14.5,
							...filterProp,
							layout: { visibility: lvis },
							paint: {
								'circle-color': '#3f3f46',
								'circle-stroke-color': 'rgba(244, 244, 245, 0.8)',
								'circle-stroke-width': 1.0,
								'circle-radius': ['match', ['get', 'kind'], 'tower', 3.2, 2.2],
								'circle-opacity': 0,
								'circle-stroke-opacity': 0
							}
						})
					),
					reg(
						'line_portal_shadow',
						'equipment',
						LINE_PORTAL_FILTER,
						({ id: lid, filterProp, vis: lvis }) => ({
							id: lid,
							type: 'line',
							source,
							'source-layer': 'power-line',
							minzoom: 14.5,
							...filterProp,
							layout: { 'line-cap': 'round', visibility: lvis },
							paint: {
								'line-color': isDarkBg ? '#000000' : '#18181b',
								'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.0, 18, 3.0],
								'line-blur': 1.5,
								'line-opacity': 0
							}
						})
					),
					reg(
						'line_overhead_shadow',
						'lines',
						OVERHEAD_SHADOW_FILTER,
						({ id: lid, filterProp, vis: lvis }) => ({
							id: lid,
							type: 'line',
							source,
							'source-layer': 'power-line',
							minzoom: 14.5,
							...filterProp,
							layout: {
								'line-join': 'round',
								'line-cap': 'round',
								visibility: lvis
							},
							paint: {
								'line-color': isDarkBg ? '#000000' : '#18181b',
								'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.0, 18, 3.2],
								'line-blur': 1.5,
								'line-opacity': 0
							}
						})
					),
					spanEntry({
						baseId: 'portal_post_leg',
						sourceLayer: 'power-portal',
						minzoom: 14.5,
						category: 'equipment',
						iconImage: 'power:parallax_leg'
					}),
					...(['portal_node_leg_a', 'portal_node_leg_b'] as const).map((baseId) =>
						spanEntry({
							baseId,
							sourceLayer: 'power-point',
							minzoom: 14.5,
							baseFilter: PORTAL_NODE_OVERHEAD_FILTER,
							category: 'equipment',
							iconImage: 'power:parallax_leg',
							iconOffset: [0, 0]
						})
					),
					spanEntry({
						baseId: 'support_mast',
						sourceLayer: 'power-point',
						minzoom: 14.5,
						baseFilter: SUPPORT_MAST_FILTER,
						category: 'equipment',
						iconImage: [
							'match',
							['get', 'kind'],
							'tower',
							'power:parallax_tower_leg',
							'power:parallax_leg'
						]
					}),
					spanEntry({
						baseId: 'equipment_dropper',
						sourceLayer: 'power-point',
						minzoom: 14.5,
						baseFilter: EQUIPMENT_TX_OVERHEAD_FILTER,
						category: 'equipment',
						iconImage: 'power:parallax_dropper',
						tintColor: equipmentDropperColorPaint(gridMatch, isDarkBg)
					}),
					spanEntry({
						baseId: 'line_junction_riser',
						sourceLayer: 'power-junction',
						minzoom: 14.5,
						baseFilter: JUNCTION_RISER_FILTER,
						category: 'lines',
						iconImage: 'power:parallax_dropper',
						tintColor: junctionColor
					})
				] satisfies PowerLayerEntry[])
			: []),
		reg(
			'line_portal_casing',
			'equipment',
			LINE_PORTAL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 14,
				...filterProp,
				layout: { 'line-cap': 'round', visibility: lvis },
				paint: {
					'line-color': 'rgba(244, 244, 245, 0.85)',
					'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3.4, 18, 5.0],
					'line-opacity': statusIconOpacity,
					...lineTranslate
				}
			})
		),
		reg('line_portal', 'equipment', LINE_PORTAL_FILTER, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: 14,
			...filterProp,
			layout: { 'line-cap': 'round', visibility: lvis },
			paint: {
				'line-color': '#3f3f46',
				'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.6, 18, 2.4],
				'line-opacity': statusIconOpacity,
				...lineTranslate
			}
		})),
		...(enableParallax
			? ([
					reg('portal_post_top', 'equipment', undefined, ({ id: lid, filterProp, vis: lvis }) => ({
						id: lid,
						type: 'circle',
						source,
						'source-layer': 'power-portal',
						minzoom: 14.5,
						...filterProp,
						layout: { visibility: lvis },
						paint: portalPostPaint(0, true)
					}))
				] satisfies PowerLayerEntry[])
			: []),
		...OVERHEAD_TRACKS.map((t) =>
			reg(t.casingId, 'lines', t.casingFilter, ({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 15.5,
				...filterProp,
				layout: {
					'line-join': 'round',
					'line-cap': 'butt',
					'line-sort-key': lineLayerSortKeyFromExpr(t.voltage),
					visibility: lvis
				},
				paint: {
					'line-color': theme.halo,
					'line-width': t.casingWidth,
					'line-offset': t.casingOffset,
					'line-opacity': overheadCasingOpacityPaint(gridMatch),
					...lineTranslate
				}
			}))
		),
		...OVERHEAD_LINE_LAYERS.map((l) => toLineEntry(l, true)),
		reg(
			'line_construction',
			'lines',
			LINE_CONSTRUCTION_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'line',
				source,
				'source-layer': 'power-line',
				minzoom: 6,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'line-color': '#ffffff',
					'line-width': 2.5,
					'line-opacity': matchedOpacity(0.8, gridMatch),
					'line-dasharray': [4, 4],
					...lineTranslate
				}
			})
		),
		reg(
			'line_junction_overhead',
			'lines',
			JUNCTION_OVERHEAD_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'circle',
				source,
				'source-layer': 'power-junction',
				minzoom: 15,
				...filterProp,
				layout: { visibility: lvis },
				paint: junctionPaint(true)
			})
		),
		reg(
			'equipment_symbols_tx_overhead',
			'equipment',
			EQUIPMENT_TX_OVERHEAD_FILTER,
			({ id: lid, filterProp }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 13,
				...filterProp,
				layout: { ...equipmentBaseLayout },
				paint: { 'icon-opacity': statusIconOpacity }
			})
		),
		reg(
			'equipment_symbols_overhead',
			'equipment',
			EQUIPMENT_OVERHEAD_FILTER,
			({ id: lid, filterProp }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 13,
				...filterProp,
				layout: { ...equipmentBaseLayout, 'icon-pitch-alignment': 'map' },
				paint: { 'icon-opacity': statusIconOpacity, ...iconTranslate }
			})
		),
		reg(
			'substation_point',
			'substations',
			SUBSTATION_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'circle',
				source,
				'source-layer': 'power-point',
				minzoom: 5,
				maxzoom: 14,
				...filterProp,
				layout: { visibility: lvis },
				paint: {
					'circle-color': substationColor('max_voltage'),
					'circle-stroke-color': theme.halo,
					'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
					'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 6],
					'circle-opacity': statusIconOpacity,
					'circle-stroke-opacity': statusIconOpacity
				}
			})
		),
		reg('line_label', 'lines', LINE_LABEL_FILTER, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'symbol',
			source,
			'source-layer': 'power-line',
			minzoom: 10,
			...filterProp,
			layout: {
				visibility: lvis,
				'symbol-placement': 'line',
				'symbol-spacing': 160,
				'symbol-sort-key': ['-', 0, voltageSortKey('max_voltage')],
				'text-max-angle': 30,
				'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 14],
				'text-field': [
					'case',
					['all', ['has', 'max_voltage'], ['has', 'cables']],
					['concat', VOLTAGE_LABEL_EXPR, ' (', ['get', 'cables'], ')'],
					VOLTAGE_LABEL_EXPR
				]
			},
			paint: {
				'text-opacity': matchedOpacity(1, gridMatch),
				'text-color': theme.label,
				'text-halo-color': theme.halo,
				'text-halo-width': 1.5,
				...textTranslate
			}
		})),
		reg(
			'equipment_label',
			'equipment',
			EQUIPMENT_LABEL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 16,
				...filterProp,
				layout: {
					visibility: lvis,
					'text-field': [
						'case',
						['all', ['has', 'max_voltage'], ['has', 'rating']],
						['concat', VOLTAGE_LABEL_EXPR, '\n', ['get', 'rating']],
						['has', 'rating'],
						['get', 'rating'],
						VOLTAGE_LABEL_EXPR
					],
					'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10, 19, 12],
					'text-variable-anchor': ['top', 'bottom', 'right', 'left'],
					'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 16, 1.8, 19, 2.0],
					'text-allow-overlap': false,
					'text-padding': 2
				},
				paint: statusTextPaint
			})
		),
		reg(
			'support_symbols',
			'equipment',
			SUPPORT_SYMBOLS_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 13,
				...filterProp,
				layout: {
					visibility: lvis,
					'symbol-sort-key': ['match', ['get', 'kind'], 'tower', 0, 1],
					'icon-image': EQUIPMENT_ICON_EXPR,
					'icon-size': zoomLinear(13, 0.5, 15, 0.72, 17, 1.0, 19, 1.25),
					'icon-rotation-alignment': 'map',
					'icon-pitch-alignment': 'map',
					'icon-rotate': ['coalesce', ['get', 'angle'], 0],
					'icon-allow-overlap': ['step', ['zoom'], false, 16, true],
					'icon-padding': 1
				},
				paint: { 'icon-opacity': statusIconOpacity, ...iconTranslate }
			})
		),
		reg(
			'substation_label_outline',
			'substations',
			SUBSTATION_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-polygon',
				minzoom: 16,
				...filterProp,
				layout: {
					visibility: lvis,
					'symbol-placement': 'line',
					'symbol-spacing': 280,
					'text-max-angle': 45,
					'text-size': 12,
					'text-offset': [0, -1.0],
					'text-field': ['case', ['has', 'name'], statusNameField, VOLTAGE_LABEL_EXPR]
				},
				paint: statusTextPaint
			})
		),
		reg(
			'converter_symbol',
			'equipment',
			CONVERTER_SYMBOL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 13,
				...filterProp,
				layout: {
					visibility: lvis,
					'icon-image': 'power:converter',
					'icon-size': zoomLinear(13, 0.45, 15, 0.68, 17, 1.05, 19, 1.35),
					'icon-rotation-alignment': 'viewport',
					'icon-allow-overlap': true,
					'icon-padding': 2
				},
				paint: { 'icon-opacity': statusIconOpacity }
			})
		),
		reg(
			'generator_label',
			'plants',
			GENERATOR_POLYGON_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 10,
				...filterProp,
				layout: {
					visibility: lvis,
					'symbol-sort-key': generationSortKey,
					'icon-image': fuelIconExpression('_gen'),
					'icon-size': zoomLinear(10, ['case', ['==', ['get', 'disused'], true], 0.25, 0.3], 15, [
						'case',
						['==', ['get', 'disused'], true],
						0.8,
						0.9
					]),
					'icon-allow-overlap': false,
					'icon-padding': 4,
					'text-offset': [0, 1.8],
					'text-size': 11,
					'text-field': ['step', ['zoom'], '', 15, statusNameField]
				},
				paint: statusIconTextPaint
			})
		),
		reg(
			'substation_label',
			'substations',
			SUBSTATION_FILL_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 10,
				maxzoom: 16,
				...filterProp,
				layout: {
					visibility: lvis,
					'symbol-sort-key': ['-', 0, voltageSortKey('max_voltage')],
					'text-size': zoomLinear(10, 10, 16, 14),
					'text-offset': [0, 1.4],
					'text-anchor': 'top',
					'text-max-width': 8,
					'text-field': [
						'case',
						['all', ['has', 'name'], ['has', 'max_voltage']],
						['concat', statusNameField, '\n', VOLTAGE_LABEL_EXPR],
						['has', 'name'],
						statusNameField,
						VOLTAGE_LABEL_EXPR
					]
				},
				paint: statusTextPaint
			})
		),
		reg(
			'plant_label_minor',
			'plants',
			PLANT_LABEL_MINOR_FILTER,
			({ id: lid, filterProp, vis: lvis }) => ({
				id: lid,
				type: 'symbol',
				source,
				'source-layer': 'power-point',
				minzoom: 12,
				...filterProp,
				layout: {
					visibility: lvis,
					'symbol-sort-key': generationSortKey,
					'icon-image': plantIconExpr,
					'icon-size': zoomLinear(12, ['case', ['==', ['get', 'disused'], true], 0.75, 0.85], 14, [
						'case',
						['==', ['get', 'disused'], true],
						0.9,
						1
					]),
					'icon-allow-overlap': false,
					'icon-padding': 2,
					'text-anchor': 'left',
					'text-offset': [1.1, 0],
					'text-justify': 'left',
					'text-max-width': 8,
					'text-optional': true,
					'text-size': zoomLinear(12, 11, 14, 13),
					'text-field': statusNameField
				},
				paint: statusIconTextPaint
			})
		),
		reg('plant_label', 'plants', PLANT_LABEL_FILTER, ({ id: lid, filterProp, vis: lvis }) => ({
			id: lid,
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 6,
			...filterProp,
			layout: {
				visibility: lvis,
				'symbol-sort-key': generationSortKey,
				'icon-image': [
					'step',
					['zoom'],
					['case', ['==', ['get', 'disused'], true], '', plantIconExpr],
					10,
					plantIconExpr
				],
				'icon-size': zoomLinear(
					6,
					0.55,
					10,
					['case', ['==', ['get', 'disused'], true], 0.7, 0.775],
					14,
					['case', ['==', ['get', 'disused'], true], 0.9, 1]
				),
				'icon-allow-overlap': true,
				'text-anchor': 'left',
				'text-offset': [1.1, 0],
				'text-justify': 'left',
				'text-max-width': 8,
				'text-optional': true,
				'text-size': zoomLinear(8, 10, 14, 13),
				'text-field': [
					'step',
					['zoom'],
					'',
					9,
					plantCapacityField(false),
					10,
					plantCapacityField(true)
				]
			},
			paint: statusIconTextPaint
		}))
	];
}

export const POWER_LAYER_META: readonly PowerLayerMeta[] = buildPowerLayerEntries({
	visibility: { lines: true, substations: true, plants: true, equipment: true },
	isDarkBg: true,
	interactive: false,
	enableParallax: true
}).flatMap((entry) => (entry.meta ? [entry.meta] : []));

export function buildPowerLayers(opts: PowerLayerOptions): LayerSpecification[] {
	return buildPowerLayerEntries(opts).map((entry) => entry.spec);
}
