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
	MAP_THEME_COLORS,
	MISSING_VOLTAGE_COLOR,
	voltageColorExpression,
	voltageColorFromExpr
} from './palette.js';

/** Archive lower bound: 2012-01-01T00:00:00Z */
export const HISTORY_MIN_TS = 1_325_376_000;
export const HISTORY_SOURCE_ID = 'power-history';
export const HISTORY_LAYER_PREFIX = 'history_';
export const EARTH_CIRCUMFERENCE_M_PER_PX = 156543.03392;

export interface LayerVisibility {
	lines: boolean;
	substations: boolean;
	plants: boolean;
	equipment: boolean;
}

interface LineLayerSpec {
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

function zoomLinear(...stops: unknown[]): ExpressionSpecification {
	return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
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
const PARALLEL_LINE_WIDTH = zoomLinear(2, 1.0, 8, 1.3, 12, 1.9, 15, 2.6);

const PARALLEL_OFFSET_STOPS: ReadonlyArray<readonly [number, number]> = [
	[8, 0.9],
	[11, 1.5],
	[14, 2.2],
	[16, 2.8]
];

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
const IS_MINOR_OVERHEAD: ExpressionSpecification = [
	'all',
	['==', ['get', 'kind'], 'minor_line'],
	['!', IS_BUSBAR],
	['!', IS_BAY],
	['!', IS_UNDERGROUND_TIER]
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
const OVERHEAD_CASING_WIDTH = zoomLinear(
	15.5,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.1, 4.8],
	17,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.3, 4.6],
	18,
	['case', ['==', ['get', 'kind'], 'minor_line'], 3.3, 4.4]
);

const TRACK_COUNT: ExpressionSpecification = ['min', 4, ['max', 1, VOLTAGE_COUNT, CIRCUIT_COUNT]];
const IS_TWO_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 2];
const IS_THREE_TRACK: ExpressionSpecification = ['==', TRACK_COUNT, 3];
const IS_FOUR_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 4];
const IS_THREE_OR_MORE: ExpressionSpecification = ['>=', TRACK_COUNT, 3];
const IS_MULTI_TRACK: ExpressionSpecification = ['>=', TRACK_COUNT, 2];

function multiTrackOffset(multipliers: {
	four: number;
	three?: number;
	two?: number;
	one?: number;
}): ExpressionSpecification {
	const stops: unknown[] = [6, 0];
	for (const [zoom, unit] of PARALLEL_OFFSET_STOPS) {
		const val = (m: number) => Number((unit * m).toFixed(2));
		if (multipliers.three === undefined) {
			stops.push(zoom, val(multipliers.four));
			continue;
		}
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
	return zoomLinear(...stops);
}

const TRACK_1_WIDTH = zoomLinear(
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
);

function trackVoltageExpr(voltageProperty: string | string[]): ExpressionSpecification {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	return ['coalesce', ...props.map((p): ExpressionSpecification => ['get', p]), 0];
}

function voltageSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	// Boost HVDC (>= 40 kV) so HVDC links stay above lower-voltage AC lines.
	return ['case', ['all', IS_DC, ['>=', v, HVDC_MIN_VOLTS]], ['max', v, 500_000], v];
}

function voltageSortKey(voltageProperty: string | string[]): ExpressionSpecification {
	return voltageSortKeyFromExpr(trackVoltageExpr(voltageProperty));
}

function lineLayerSortKeyFromExpr(v: ExpressionSpecification): ExpressionSpecification {
	// Respect explicit OSM `layer` when present within a band, falling back to voltage ordering.
	return ['+', ['*', ['coalesce', ['get', 'layer'], 0], 2_000_000], voltageSortKeyFromExpr(v)];
}

// Overhead lines and cables are banded by voltage group (distribution < subtransmission < transmission)
// and within each band stacked track 4 -> track 3 -> track 2 -> track 1 with line-sort-key = track voltage,
// so higher-voltage lines always render above lower-voltage single- or multi-circuit lines.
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

const OVERHEAD_TRACKS: ReadonlyArray<{
	track: number;
	cond?: ExpressionSpecification;
	voltage: ExpressionSpecification;
	width: ExpressionSpecification;
	offset: ExpressionSpecification;
	multiMinzoom: boolean;
}> = [
	{
		track: 4,
		cond: IS_FOUR_TRACK,
		voltage: TRACK_4_VOLTAGE,
		width: PARALLEL_LINE_WIDTH,
		offset: multiTrackOffset({ four: 3 }),
		multiMinzoom: true
	},
	{
		track: 3,
		cond: IS_THREE_OR_MORE,
		voltage: TRACK_3_VOLTAGE,
		width: PARALLEL_LINE_WIDTH,
		offset: multiTrackOffset({ four: 1, three: 2 }),
		multiMinzoom: true
	},
	{
		track: 2,
		cond: IS_MULTI_TRACK,
		voltage: TRACK_2_VOLTAGE,
		width: PARALLEL_LINE_WIDTH,
		offset: multiTrackOffset({ four: -1, three: 0, two: 1 }),
		multiMinzoom: true
	},
	{
		track: 1,
		voltage: TRACK_1_VOLTAGE,
		width: TRACK_1_WIDTH,
		offset: multiTrackOffset({ four: -3, three: -2, two: -1, one: 0 }),
		multiMinzoom: false
	}
];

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
const OVERHEAD_SHADOW_FILTER: FilterSpecification = ['any', IS_OVERHEAD_REGULAR, IS_MINOR_OVERHEAD];
const OVERHEAD_LINE_CASING_FILTER: FilterSpecification = [
	'any',
	['all', IS_OVERHEAD_REGULAR, ['!', IS_MULTI_TRACK]],
	IS_MINOR_OVERHEAD
];

const MAX_VOLTAGE_EXPR = trackVoltageExpr('max_voltage');

const CABLE_LINE_LAYERS: LineLayerSpec[] = [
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
	...VOLTAGE_BANDS.map(
		(band): LineLayerSpec => ({
			id: `line_cable_${band.id}`,
			filter: [
				'all',
				[
					'any',
					['==', ['get', 'kind'], 'cable'],
					['all', ['==', ['get', 'kind'], 'line'], IS_UNDERGROUND_TIER]
				],
				band.filter(MAX_VOLTAGE_EXPR)
			],
			voltageProperty: 'max_voltage',
			dasharray: [2, 2],
			width: DEFAULT_LINE_WIDTH,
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
				width: t.width,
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

const PARALLAX_LINE_LAYER_IDS = [
	'line_portal_casing',
	'line_portal',
	'line_overhead_casing',
	...OVERHEAD_LINE_LAYERS.map((l) => l.id),
	'line_construction'
] as const;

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

const DIMMED_OPACITY = 0.15;
const DIMMED_FILL_OPACITY = 0.05;
const BASE_LINE_OPACITY: ExpressionSpecification = [
	'case',
	['==', ['get', 'disused'], true],
	0.45,
	0.95
];

function matchedOpacity(
	base: ExpressionSpecification | number,
	match: ExpressionSpecification | null,
	dimmed = DIMMED_OPACITY
): ExpressionSpecification | number {
	return match ? (['case', match, base, dimmed] as ExpressionSpecification) : base;
}

function lineColorPaint(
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

function equipmentDropperColorPaint(
	match: ExpressionSpecification | null,
	isDarkBg: boolean
): ExpressionSpecification {
	const base = voltageColorExpression(['max_voltage', 'line_max_voltage'], isDarkBg, [
		'is_dc',
		'line_is_dc'
	]) as ExpressionSpecification;
	return match ? (['case', match, base, '#4b5563'] as ExpressionSpecification) : base;
}

function lineOpacityPaint(match: ExpressionSpecification | null): ExpressionSpecification | number {
	return matchedOpacity(BASE_LINE_OPACITY, match, DIMMED_OPACITY);
}

function bayOpacityPaint(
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

function overheadCasingOpacityPaint(
	match: ExpressionSpecification | null
): ExpressionSpecification {
	return zoomLinear(15.5, 0, 16.8, matchedOpacity(BASE_LINE_OPACITY, match));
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

const BASE_CLICKABLE_LAYER_IDS = [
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

export const CLICKABLE_LAYER_IDS = [
	'grid_seam_point',
	'grid_seam_line',
	...BASE_CLICKABLE_LAYER_IDS
];

export function clickableLayerIds(idPrefix = '', includeSeams = !idPrefix): string[] {
	const base = includeSeams ? CLICKABLE_LAYER_IDS : BASE_CLICKABLE_LAYER_IDS;
	return idPrefix ? base.map((id) => `${idPrefix}${id}`) : [...base];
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
const SUPPORT_SYMBOLS_FILTER: FilterSpecification = [
	'in',
	['get', 'kind'],
	['literal', ['tower', 'pole']]
];
// Poles/towers tagged `has_riser = true` render a voltage-colored vertical jumper via
// `line_junction_riser`, replacing their gray support mast and footing.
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

// Single source of truth for visibility toggling and historical time-filter rewrites.
const LAYER_META: ReadonlyArray<{
	id: string;
	category: keyof LayerVisibility;
	filter: FilterSpecification;
}> = [
	{ id: 'plant_fill', category: 'plants', filter: PLANT_FILL_FILTER },
	{ id: 'substation_fill', category: 'substations', filter: SUBSTATION_FILL_FILTER },
	{ id: 'switchgear_fill', category: 'substations', filter: SWITCHGEAR_FILL_FILTER },
	{ id: 'generator_polygon', category: 'plants', filter: GENERATOR_POLYGON_FILTER },
	{ id: 'substation_outline', category: 'substations', filter: SUBSTATION_OUTLINE_FILTER },
	{ id: 'switchgear_outline', category: 'substations', filter: SWITCHGEAR_OUTLINE_FILTER },
	{ id: 'plant_outline', category: 'plants', filter: PLANT_OUTLINE_FILTER },
	{ id: 'line_substation_casing', category: 'lines', filter: SUBSTATION_LINE_CASING_FILTER },
	{ id: 'line_overhead_shadow', category: 'lines', filter: OVERHEAD_SHADOW_FILTER },
	{ id: 'line_overhead_casing', category: 'lines', filter: OVERHEAD_LINE_CASING_FILTER },
	...POWER_LINE_LAYERS.map((l) => ({ id: l.id, category: 'lines' as const, filter: l.filter })),
	{ id: 'line_junction_ground', category: 'lines', filter: JUNCTION_GROUND_FILTER },
	{ id: 'line_junction_riser', category: 'lines', filter: JUNCTION_RISER_FILTER },
	{ id: 'line_junction_overhead', category: 'lines', filter: JUNCTION_OVERHEAD_FILTER },
	{ id: 'line_construction', category: 'lines', filter: LINE_CONSTRUCTION_FILTER },
	{ id: 'line_portal_shadow', category: 'equipment', filter: LINE_PORTAL_FILTER },
	{ id: 'portal_node_base', category: 'equipment', filter: PORTAL_NODE_OVERHEAD_FILTER },
	{ id: 'portal_post_leg', category: 'equipment', filter: PORTAL_POST_FILTER },
	{ id: 'portal_node_leg_a', category: 'equipment', filter: PORTAL_NODE_OVERHEAD_FILTER },
	{ id: 'portal_node_leg_b', category: 'equipment', filter: PORTAL_NODE_OVERHEAD_FILTER },
	{ id: 'support_base', category: 'equipment', filter: SUPPORT_MAST_FILTER },
	{ id: 'support_mast', category: 'equipment', filter: SUPPORT_MAST_FILTER },
	{ id: 'equipment_dropper', category: 'equipment', filter: EQUIPMENT_TX_OVERHEAD_FILTER },
	{ id: 'line_portal_casing', category: 'equipment', filter: LINE_PORTAL_FILTER },
	{ id: 'line_portal', category: 'equipment', filter: LINE_PORTAL_FILTER },
	{ id: 'portal_post', category: 'equipment', filter: PORTAL_POST_FILTER },
	{ id: 'portal_post_top', category: 'equipment', filter: PORTAL_POST_FILTER },
	{ id: 'substation_point', category: 'substations', filter: SUBSTATION_FILL_FILTER },
	{ id: 'line_label', category: 'lines', filter: LINE_LABEL_FILTER },
	{ id: 'equipment_label', category: 'equipment', filter: EQUIPMENT_LABEL_FILTER },
	{ id: 'support_symbols', category: 'equipment', filter: SUPPORT_SYMBOLS_FILTER },
	{ id: 'substation_label_outline', category: 'substations', filter: SUBSTATION_FILL_FILTER },
	{ id: 'equipment_symbols_ground', category: 'equipment', filter: EQUIPMENT_GROUND_FILTER },
	{
		id: 'equipment_symbols_tx_overhead',
		category: 'equipment',
		filter: EQUIPMENT_TX_OVERHEAD_FILTER
	},
	{ id: 'equipment_symbols_overhead', category: 'equipment', filter: EQUIPMENT_OVERHEAD_FILTER },
	{ id: 'converter_symbol', category: 'equipment', filter: CONVERTER_SYMBOL_FILTER },
	{ id: 'generator_label', category: 'plants', filter: GENERATOR_POLYGON_FILTER },
	{ id: 'substation_label', category: 'substations', filter: SUBSTATION_FILL_FILTER },
	{ id: 'plant_label_minor', category: 'plants', filter: PLANT_LABEL_MINOR_FILTER },
	{ id: 'plant_label', category: 'plants', filter: PLANT_LABEL_FILTER }
];

const SEAM_LAYER_IDS = ['grid_seam_line', 'grid_seam_point'] as const;
const HOVER_LAYER_IDS = ['circuit_hover_line', 'circuit_hover_substation'] as const;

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
	/** Include interactive-only hover and grid-seam layers (defaults to true). */
	interactive?: boolean;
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
	interactive = true,
	showSeams = false
}: PowerLayerOptions): LayerSpecification[] {
	const id = (base: string) => `${idPrefix}${base}`;
	const vis = (enabled: boolean): 'visible' | 'none' => (visible && enabled ? 'visible' : 'none');
	const filter = (base?: FilterSpecification) => withTimeFilter(base, timeFilter);
	const theme = isDarkBg ? MAP_THEME_COLORS.dark : MAP_THEME_COLORS.light;
	const gridMatch = gridFilterMatchExpression(gridFilter);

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

	const toLineLayer = (layer: LineLayerSpec, isOverhead = false): LayerSpecification => ({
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
			'line-color': lineColorPaint(layer, gridMatch, isDarkBg),
			'line-width': layer.width ?? 2,
			'line-opacity':
				layer.id === 'line_bay' ? bayOpacityPaint(gridMatch, isDarkBg) : defaultLineOpacity,
			...(layer.offset !== undefined ? { 'line-offset': layer.offset } : {}),
			...(layer.dasharray ? { 'line-dasharray': layer.dasharray } : {}),
			...(isOverhead ? lineTranslate : {})
		}
	});

	const parallaxSpanLayer = (opts: {
		baseId: string;
		sourceLayer: string;
		minzoom: number;
		baseFilter: FilterSpecification;
		category: keyof LayerVisibility;
		iconImage: string | ExpressionSpecification;
		tintColor?: ExpressionSpecification | string;
		iconOffset?: [number, number];
	}): LayerSpecification => ({
		id: id(opts.baseId),
		type: 'symbol',
		source,
		'source-layer': opts.sourceLayer,
		minzoom: opts.minzoom,
		filter: filter(opts.baseFilter),
		layout: {
			visibility: vis(visibility[opts.category]),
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
	});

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
	const outlineSubstationColor = substationColor(
		'outline_max_voltage',
		['outline_is_hvdc', 'outline_is_dc'],
		'outline_disused',
		'outline_construction'
	);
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
		['all', ['has', 'name'], ['has', 'capacity_pretty']],
		['concat', ['get', 'name'], ' ', ['get', 'capacity_pretty']],
		['coalesce', ['get', 'name'], '']
	];

	const plantIconExpr = fuelIconExpression();
	const hoverColor = isDarkBg ? '#fde047' : '#f59e0b';
	const includeInteractive = interactive && timeFilter === undefined;
	const lineLabelFilter = filter(LINE_LABEL_FILTER);

	const layers: LayerSpecification[] = [
		{
			id: id('plant_fill'),
			type: 'fill',
			source,
			'source-layer': 'power-polygon',
			minzoom: 11,
			filter: filter(PLANT_FILL_FILTER),
			layout: { visibility: vis(visibility.plants) },
			paint: { 'fill-color': '#000000', 'fill-opacity': 0 }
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
				'fill-opacity': matchedOpacity(SUBSTATION_FILL_BASE_OPACITY, gridMatch, DIMMED_FILL_OPACITY)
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
				'line-color': outlineSubstationColor,
				'line-width': zoomLinear(11, 1.2, 15, 2.2),
				'line-opacity': matchedOpacity(SUBSTATION_OUTLINE_BASE_OPACITY, gridMatch)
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
				'line-color': outlineSubstationColor,
				'line-width': zoomLinear(13, 1.0, 16, 1.6),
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
				'line-color': theme.plantOutline,
				'line-width': 1.2,
				'line-opacity': matchedOpacity(PLANT_OUTLINE_BASE_OPACITY, gridMatch)
			}
		},
		...(includeInteractive
			? ([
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
				] as LayerSpecification[])
			: []),
		...CABLE_LINE_LAYERS.map((l) => toLineLayer(l)),
		// Shared outline behind both busbars and bays so T-junctions merge seamlessly.
		{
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
				'line-color': theme.halo,
				'line-width': SUBSTATION_CASING_WIDTH,
				'line-opacity': defaultLineOpacity
			}
		},
		...SUBSTATION_LINE_LAYERS.map((l) => toLineLayer(l)),
		// Yard-level (tier 0) connection dots, bay switches/equipment, ground footings,
		// shadows, and vertical spanning connectors.
		{
			id: id('line_junction_ground'),
			type: 'circle',
			source,
			'source-layer': 'power-junction',
			minzoom: 15,
			filter: filter(JUNCTION_GROUND_FILTER),
			layout: { visibility: vis(visibility.lines) },
			paint: junctionPaint(false)
		},
		{
			id: id('equipment_symbols_ground'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(EQUIPMENT_GROUND_FILTER),
			layout: { ...equipmentBaseLayout },
			paint: { 'icon-opacity': statusIconOpacity }
		},
		{
			id: id('portal_post'),
			type: 'circle',
			source,
			'source-layer': 'power-point',
			minzoom: 14,
			filter: filter(PORTAL_POST_FILTER),
			layout: { visibility: vis(visibility.equipment) },
			paint: portalPostPaint(statusIconOpacity)
		},
		...(enableParallax
			? ([
					{
						id: id('portal_node_base'),
						type: 'symbol',
						source,
						'source-layer': 'power-point',
						minzoom: 14.5,
						filter: filter(PORTAL_NODE_OVERHEAD_FILTER),
						layout: {
							visibility: vis(visibility.equipment),
							'icon-image': 'power:parallax_portal_base',
							'icon-size': equipmentIconSize,
							'icon-rotation-alignment': 'map',
							'icon-pitch-alignment': 'map',
							'icon-rotate': EQUIPMENT_ROTATE,
							'icon-allow-overlap': true,
							'icon-ignore-placement': true
						},
						paint: { 'icon-opacity': 0 }
					},
					{
						id: id('support_base'),
						type: 'circle',
						source,
						'source-layer': 'power-point',
						minzoom: 14.5,
						filter: filter(SUPPORT_MAST_FILTER),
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
						layout: { 'line-cap': 'round', visibility: vis(visibility.equipment) },
						paint: {
							'line-color': isDarkBg ? '#000000' : '#18181b',
							'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.0, 18, 3.0],
							'line-blur': 1.5,
							'line-opacity': 0
						}
					},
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
					parallaxSpanLayer({
						baseId: 'portal_post_leg',
						sourceLayer: 'power-point',
						minzoom: 14.5,
						baseFilter: PORTAL_POST_FILTER,
						category: 'equipment',
						iconImage: 'power:parallax_leg'
					}),
					...(['portal_node_leg_a', 'portal_node_leg_b'] as const).map((baseId) =>
						parallaxSpanLayer({
							baseId,
							sourceLayer: 'power-point',
							minzoom: 14.5,
							baseFilter: PORTAL_NODE_OVERHEAD_FILTER,
							category: 'equipment',
							iconImage: 'power:parallax_leg',
							iconOffset: [0, 0]
						})
					),
					parallaxSpanLayer({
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
					parallaxSpanLayer({
						baseId: 'equipment_dropper',
						sourceLayer: 'power-point',
						minzoom: 14.5,
						baseFilter: EQUIPMENT_TX_OVERHEAD_FILTER,
						category: 'equipment',
						iconImage: 'power:parallax_dropper',
						tintColor: equipmentDropperColorPaint(gridMatch, isDarkBg)
					}),
					parallaxSpanLayer({
						baseId: 'line_junction_riser',
						sourceLayer: 'power-junction',
						minzoom: 14.5,
						baseFilter: JUNCTION_RISER_FILTER,
						category: 'lines',
						iconImage: 'power:parallax_dropper',
						tintColor: junctionColor
					})
				] as LayerSpecification[])
			: []),
		{
			id: id('line_portal_casing'),
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: 14,
			filter: filter(LINE_PORTAL_FILTER),
			layout: { 'line-cap': 'round', visibility: vis(visibility.equipment) },
			paint: {
				'line-color': 'rgba(244, 244, 245, 0.85)',
				'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3.4, 18, 5.0],
				'line-opacity': statusIconOpacity,
				...lineTranslate
			}
		},
		{
			id: id('line_portal'),
			type: 'line',
			source,
			'source-layer': 'power-line',
			minzoom: 14,
			filter: filter(LINE_PORTAL_FILTER),
			layout: { 'line-cap': 'round', visibility: vis(visibility.equipment) },
			paint: {
				'line-color': '#3f3f46',
				'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.6, 18, 2.4],
				'line-opacity': statusIconOpacity,
				...lineTranslate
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
						paint: portalPostPaint(0, true)
					}
				] as LayerSpecification[])
			: []),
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
				'line-color': theme.halo,
				'line-width': OVERHEAD_CASING_WIDTH,
				'line-opacity': overheadCasingOpacityPaint(gridMatch),
				...lineTranslate
			}
		},
		...OVERHEAD_LINE_LAYERS.map((l) => toLineLayer(l, true)),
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
				'line-opacity': matchedOpacity(0.8, gridMatch),
				'line-dasharray': [4, 4],
				...lineTranslate
			}
		},
		{
			id: id('line_junction_overhead'),
			type: 'circle',
			source,
			'source-layer': 'power-junction',
			minzoom: 15,
			filter: filter(JUNCTION_OVERHEAD_FILTER),
			layout: { visibility: vis(visibility.lines) },
			paint: junctionPaint(true)
		},
		{
			id: id('equipment_symbols_tx_overhead'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(EQUIPMENT_TX_OVERHEAD_FILTER),
			layout: { ...equipmentBaseLayout },
			paint: { 'icon-opacity': statusIconOpacity }
		},
		{
			id: id('equipment_symbols_overhead'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 13,
			filter: filter(EQUIPMENT_OVERHEAD_FILTER),
			layout: { ...equipmentBaseLayout, 'icon-pitch-alignment': 'map' },
			paint: { 'icon-opacity': statusIconOpacity, ...iconTranslate }
		},
		{
			id: id('substation_point'),
			type: 'circle',
			source,
			'source-layer': 'power-point',
			minzoom: 5,
			maxzoom: 14,
			filter: filter(SUBSTATION_FILL_FILTER),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'circle-color': substationColor('max_voltage'),
				'circle-stroke-color': theme.halo,
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 6],
				'circle-opacity': statusIconOpacity,
				'circle-stroke-opacity': statusIconOpacity
			}
		},
		// Symbol layer order (bottom -> top) controls MapLibre collision priority in reverse:
		// line/equipment/perimeter labels < supports < converters < generators < centroid substations < minor plants < major plants.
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
				'text-opacity': matchedOpacity(1, gridMatch),
				'text-color': theme.label,
				'text-halo-color': theme.halo,
				'text-halo-width': 1.5,
				...textTranslate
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
			paint: statusTextPaint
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
				'icon-image': EQUIPMENT_ICON_EXPR,
				'icon-size': zoomLinear(13, 0.5, 15, 0.72, 17, 1.0, 19, 1.25),
				'icon-rotation-alignment': 'map',
				'icon-pitch-alignment': 'map',
				'icon-rotate': ['coalesce', ['get', 'angle'], 0],
				'icon-allow-overlap': ['step', ['zoom'], false, 16, true],
				'icon-padding': 1
			},
			paint: { 'icon-opacity': statusIconOpacity, ...iconTranslate }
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
			paint: statusTextPaint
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
				'icon-size': zoomLinear(13, 0.45, 15, 0.68, 17, 1.05, 19, 1.35),
				'icon-rotation-alignment': 'viewport',
				'icon-allow-overlap': true,
				'icon-padding': 2
			},
			paint: { 'icon-opacity': statusIconOpacity }
		},
		{
			id: id('generator_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 10,
			filter: filter(GENERATOR_POLYGON_FILTER),
			layout: {
				visibility: vis(visibility.plants),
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
		},
		{
			id: id('substation_label'),
			type: 'symbol',
			source,
			'source-layer': 'power-point',
			minzoom: 10,
			maxzoom: 16,
			filter: filter(SUBSTATION_FILL_FILTER),
			layout: {
				visibility: vis(visibility.substations),
				'symbol-sort-key': ['-', 0, voltageSortKey('max_voltage')],
				'text-size': zoomLinear(10, 10, 16, 14),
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
			paint: statusTextPaint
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
		}
	];

	if (includeInteractive) {
		const seamColor = isDarkBg ? '#fb7185' : '#e11d48';
		const seamOpacity = seamOpacityPaint(gridFilter, []);
		const seamVis = vis(showSeams && visibility.lines);
		layers.push(
			{
				id: id('grid_seam_line'),
				type: 'line',
				source,
				'source-layer': 'power-seam',
				minzoom: 0,
				filter: ['==', ['geometry-type'], 'LineString'],
				layout: { visibility: seamVis, 'line-cap': 'round', 'line-join': 'round' },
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
					'circle-stroke-color': theme.halo,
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
	for (const { id, category } of LAYER_META) {
		const layerId = `${prefix}${id}`;
		if (map.getLayer(layerId)) {
			map.setLayoutProperty(
				layerId,
				'visibility',
				master && visibility[category] ? 'visible' : 'none'
			);
		}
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

function seamOpacityPaint(
	gridFilter: GridFilter | null,
	circuitIds: readonly number[]
): ExpressionSpecification | number {
	if (circuitIds.length > 0) {
		return ['case', ['in', ['get', 'circuit_id'], ['literal', [...circuitIds]]], 0.95, 0.2];
	}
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

type OpacityProp =
	| 'line-opacity'
	| 'fill-opacity'
	| 'circle-opacity'
	| 'circle-stroke-opacity'
	| 'icon-opacity'
	| 'text-opacity';

// 'match': apply match expr in both circuit & grid modes.
// 'grid': apply match expr in grid mode; flat-dim in circuit mode (features lack circuit_ids).
// 'circuit-dim': keep base opacity in grid mode; flat-dim in circuit mode.
const HIGHLIGHT_OPACITY_RULES: ReadonlyArray<
	readonly [
		id: string,
		props: OpacityProp | readonly OpacityProp[],
		base: ExpressionSpecification | number,
		mode: 'match' | 'grid' | 'circuit-dim',
		dimmed?: number
	]
> = [
	['line_construction', 'line-opacity', 0.8, 'match'],
	['line_label', 'text-opacity', 1, 'match'],
	['substation_fill', 'fill-opacity', SUBSTATION_FILL_BASE_OPACITY, 'match', DIMMED_FILL_OPACITY],
	['substation_outline', 'line-opacity', SUBSTATION_OUTLINE_BASE_OPACITY, 'match'],
	[
		'substation_point',
		['circle-opacity', 'circle-stroke-opacity'],
		STATUS_ICON_BASE_OPACITY,
		'match'
	],
	['substation_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'match'],
	['substation_label_outline', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'match'],
	['plant_outline', 'line-opacity', PLANT_OUTLINE_BASE_OPACITY, 'grid'],
	['plant_label', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['plant_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'grid'],
	['plant_label_minor', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['plant_label_minor', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'grid'],
	['generator_label', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['generator_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'grid'],
	['line_portal_casing', 'line-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['line_portal', 'line-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['portal_post', ['circle-opacity', 'circle-stroke-opacity'], STATUS_ICON_BASE_OPACITY, 'grid'],
	['equipment_label', 'text-opacity', STATUS_TEXT_BASE_OPACITY, 'grid'],
	['support_symbols', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['equipment_symbols_ground', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['equipment_symbols_tx_overhead', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['equipment_symbols_overhead', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	['converter_symbol', 'icon-opacity', STATUS_ICON_BASE_OPACITY, 'grid'],
	[
		'switchgear_fill',
		'fill-opacity',
		SWITCHGEAR_FILL_BASE_OPACITY,
		'circuit-dim',
		DIMMED_FILL_OPACITY
	],
	['switchgear_outline', 'line-opacity', SUBSTATION_OUTLINE_BASE_OPACITY, 'circuit-dim'],
	['generator_polygon', 'fill-opacity', 0.25, 'circuit-dim', DIMMED_FILL_OPACITY]
];

export function updatePowerGridHighlight(
	map: MapLibreMap,
	gridFilter: GridFilter | null,
	isDarkBg: boolean,
	circuitIds: readonly number[] = []
): void {
	const circuitMatch = circuitMatchExpression(circuitIds);
	const isCircuitMode = circuitMatch !== null;
	const match = circuitMatch ?? gridFilterMatchExpression(gridFilter);

	const lineOpacity = lineOpacityPaint(match);
	const bayOpacity = bayOpacityPaint(match, isDarkBg);
	if (map.getLayer('line_substation_casing')) {
		map.setPaintProperty('line_substation_casing', 'line-opacity', lineOpacity);
	}
	if (map.getLayer('line_overhead_casing')) {
		map.setPaintProperty('line_overhead_casing', 'line-opacity', overheadCasingOpacityPaint(match));
	}
	for (const layer of POWER_LINE_LAYERS) {
		if (!map.getLayer(layer.id)) continue;
		map.setPaintProperty(layer.id, 'line-color', lineColorPaint(layer, match, isDarkBg));
		map.setPaintProperty(
			layer.id,
			'line-opacity',
			layer.id === 'line_bay' ? bayOpacity : lineOpacity
		);
	}

	const junctionColor = lineColorPaint({ voltageProperty: 'max_voltage' }, match, isDarkBg);
	for (const jId of ['line_junction_ground', 'line_junction_overhead'] as const) {
		if (map.getLayer(jId)) {
			map.setPaintProperty(jId, 'circle-color', junctionColor);
			map.setPaintProperty(jId, 'circle-opacity', lineOpacity);
			map.setPaintProperty(jId, 'circle-stroke-opacity', lineOpacity);
		}
	}
	if (map.getLayer('line_junction_riser')) {
		map.setPaintProperty('line_junction_riser', 'icon-color', junctionColor);
	}
	if (map.getLayer('equipment_dropper')) {
		map.setPaintProperty(
			'equipment_dropper',
			'icon-color',
			equipmentDropperColorPaint(match, isDarkBg)
		);
	}

	for (const [layerId, propSpec, base, mode, dimmed = DIMMED_OPACITY] of HIGHLIGHT_OPACITY_RULES) {
		if (!map.getLayer(layerId)) continue;
		const value =
			isCircuitMode && mode !== 'match'
				? dimmed
				: mode === 'circuit-dim'
					? base
					: matchedOpacity(base, match, dimmed);
		for (const prop of Array.isArray(propSpec) ? propSpec : [propSpec]) {
			map.setPaintProperty(layerId, prop, value);
		}
	}

	const seamOp = seamOpacityPaint(gridFilter, circuitIds);
	if (map.getLayer('grid_seam_line')) {
		map.setPaintProperty('grid_seam_line', 'line-opacity', seamOp);
	}
	if (map.getLayer('grid_seam_point')) {
		map.setPaintProperty('grid_seam_point', 'circle-opacity', seamOp);
		map.setPaintProperty('grid_seam_point', 'circle-stroke-opacity', seamOp);
	}
}

export function updatePowerTimeFilter(
	map: MapLibreMap,
	timestamp: number,
	idPrefix = HISTORY_LAYER_PREFIX
): void {
	for (const { id, filter } of LAYER_META) {
		const layerId = `${idPrefix}${id}`;
		if (map.getLayer(layerId)) {
			map.setFilter(layerId, withTimeFilter(filter, timestamp));
		}
	}
}

const OVERHEAD_PARALLAX_HEIGHT_M = 8;
const PARALLAX_LEG_BASE_PX = 36;
const PORTAL_NODE_HALF_SPAN_PX = 6;
const EQUIPMENT_ICON_SIZE_STOPS: ReadonlyArray<readonly [number, number]> = [
	[13, 0.45],
	[15, 0.68],
	[17, 1.05],
	[19, 1.35]
];

function evaluateLinearStops(stops: ReadonlyArray<readonly [number, number]>, x: number): number {
	if (x <= stops[0][0]) return stops[0][1];
	for (let i = 1; i < stops.length; i++) {
		const [x0, y0] = stops[i - 1];
		const [x1, y1] = stops[i];
		if (x <= x1) {
			return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
		}
	}
	return stops[stops.length - 1][1];
}

function portalNodeLegOffsetExpression(
	radiusPx: number,
	bearingDeg: number,
	sign: -1 | 1
): ExpressionSpecification {
	const bearingNorm = ((bearingDeg % 180) + 180) % 180;
	// Map `angle - bearing` into [0, 180): the two portal ends are symmetric (±r), so
	// wrapping mod 180 swaps legs A and B invisibly while keeping 15° chord error <= 0.06 px.
	const phiExpr: ExpressionSpecification = [
		'%',
		['+', ['coalesce', ['get', 'angle'], 0], 360 - bearingNorm],
		180
	];
	const stops: unknown[] = [];
	for (let deg = 0; deg <= 180; deg += 15) {
		const rad = (deg * Math.PI) / 180;
		const ox = Math.round(sign * radiusPx * Math.cos(rad) * 100) / 100;
		const oy = Math.round(sign * radiusPx * Math.sin(rad) * 100) / 100;
		stops.push(deg, ['literal', [ox, oy]]);
	}
	return ['interpolate', ['linear'], phiExpr, ...stops] as ExpressionSpecification;
}

interface ParallaxAppliedState {
	sentinel: unknown;
	groundTranslateY: number;
	shadowOpacity: number;
	spanOpacity: number;
	legSize: number;
	portalLegRadius: number;
	bearingDeg: number;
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
		const metersPerPx =
			(EARTH_CIRCUMFERENCE_M_PER_PX * Math.max(0.1, Math.cos(latRad))) / 2 ** zoom;
		const rawLift = (OVERHEAD_PARALLAX_HEIGHT_M / metersPerPx) * Math.tan(pitchRad) * zoomFactor;
		// Cap lift within MapLibre's vector tile buffer so lines never clip across tile seams.
		groundTranslateY = -Math.round(Math.min(36, rawLift) * 4) / 4;
		shadowOpacity = Math.round(Math.min(0.28, (pitchDeg / 35) * 0.28) * zoomFactor * 200) / 200;
		spanOpacity =
			Math.round(Math.min(1, Math.max(0, (pitchDeg - 2) / 12)) * zoomFactor * 200) / 200;
	}

	const liftPx = Math.abs(groundTranslateY);
	const legSize = liftPx > 0.5 ? Math.round((liftPx / PARALLAX_LEG_BASE_PX) * 50) / 50 : 0.01;
	const equipSize = evaluateLinearStops(EQUIPMENT_ICON_SIZE_STOPS, zoom);
	// Track node-portal leg offset only while spans are visible so 2D rotation/zoom stays a no-op.
	const portalLegRadius =
		spanOpacity > 0 && legSize > 0.01
			? Math.round(((PORTAL_NODE_HALF_SPAN_PX * equipSize) / legSize) * 100) / 100
			: 0;
	const bearingDeg =
		spanOpacity > 0 ? Math.round((((map.getBearing() % 180) + 180) % 180) * 2) / 2 : 0;

	let byPrefix = parallaxStateByMap.get(map);
	if (!byPrefix) {
		byPrefix = new Map();
		parallaxStateByMap.set(map, byPrefix);
	}
	const prev = byPrefix.get(idPrefix);
	const next: ParallaxAppliedState = {
		sentinel,
		groundTranslateY,
		shadowOpacity,
		spanOpacity,
		legSize,
		portalLegRadius,
		bearingDeg
	};

	// All parallax layers initialize to the neutral (pitch = 0) defaults in buildPowerLayers().
	if (
		prev &&
		prev.sentinel === sentinel &&
		prev.groundTranslateY === groundTranslateY &&
		prev.shadowOpacity === shadowOpacity &&
		prev.spanOpacity === spanOpacity &&
		prev.legSize === legSize &&
		prev.portalLegRadius === portalLegRadius &&
		prev.bearingDeg === bearingDeg
	) {
		return;
	}
	if (
		(!prev || prev.sentinel !== sentinel) &&
		groundTranslateY === 0 &&
		shadowOpacity === 0 &&
		spanOpacity === 0 &&
		legSize === 0.01 &&
		portalLegRadius === 0 &&
		bearingDeg === 0
	) {
		byPrefix.set(idPrefix, next);
		return;
	}

	const prevValid = prev && prev.sentinel === sentinel ? prev : null;
	const translateChanged = !prevValid || prevValid.groundTranslateY !== groundTranslateY;
	const spanChanged = !prevValid || prevValid.spanOpacity !== spanOpacity;
	const legSizeChanged = !prevValid || prevValid.legSize !== legSize;
	const shadowChanged = !prevValid || prevValid.shadowOpacity !== shadowOpacity;
	const portalOffsetChanged =
		!prevValid ||
		prevValid.portalLegRadius !== portalLegRadius ||
		prevValid.bearingDeg !== bearingDeg;
	byPrefix.set(idPrefix, next);

	if (translateChanged) {
		const translate: [number, number] = [0, groundTranslateY];
		for (const baseId of PARALLAX_LINE_LAYER_IDS) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'line-translate', translate);
		}
		const labelId = `${idPrefix}line_label`;
		if (map.getLayer(labelId)) map.setPaintProperty(labelId, 'text-translate', translate);
		for (const baseId of ['support_symbols', 'equipment_symbols_overhead'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'icon-translate', translate);
		}
		for (const baseId of ['line_junction_overhead', 'portal_post_top'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'circle-translate', translate);
		}
	}

	if (spanChanged) {
		for (const [baseId, factor] of [
			['portal_post_top', 1],
			['support_base', 0.85]
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setPaintProperty(layerId, 'circle-opacity', spanOpacity * factor);
				map.setPaintProperty(layerId, 'circle-stroke-opacity', spanOpacity * factor);
			}
		}
		const portalNodeBaseId = `${idPrefix}portal_node_base`;
		if (map.getLayer(portalNodeBaseId)) {
			map.setPaintProperty(portalNodeBaseId, 'icon-opacity', spanOpacity);
		}
	}

	// Vertical legs/masts/drop-leads span from ground (0) to lifted overhead plane (-liftPx).
	if (legSizeChanged || spanChanged) {
		for (const baseId of [
			'portal_post_leg',
			'portal_node_leg_a',
			'portal_node_leg_b',
			'support_mast',
			'equipment_dropper',
			'line_junction_riser'
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (!map.getLayer(layerId)) continue;
			if (legSizeChanged) map.setLayoutProperty(layerId, 'icon-size', legSize);
			if (spanChanged) map.setPaintProperty(layerId, 'icon-opacity', spanOpacity);
		}
	}

	if (portalOffsetChanged && portalLegRadius > 0) {
		for (const [baseId, sign] of [
			['portal_node_leg_a', -1],
			['portal_node_leg_b', 1]
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setLayoutProperty(
					layerId,
					'icon-offset',
					portalNodeLegOffsetExpression(portalLegRadius, bearingDeg, sign)
				);
			}
		}
	}

	if (shadowChanged) {
		for (const baseId of ['line_overhead_shadow', 'line_portal_shadow'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'line-opacity', shadowOpacity);
		}
	}
}
