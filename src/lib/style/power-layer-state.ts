import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';
import {
	applyTimeFilter,
	bayOpacityPaint,
	DIMMED_FILL_OPACITY,
	DIMMED_OPACITY,
	equipmentDropperColorPaint,
	type GridFilter,
	gridFilterMatchExpression,
	HISTORY_LAYER_PREFIX,
	type LayerVisibility,
	lineColorPaint,
	lineOpacityPaint,
	matchedOpacity,
	OVERHEAD_CASING_IDS,
	overheadCasingOpacityPaint,
	PLANT_OUTLINE_BASE_OPACITY,
	POWER_LAYER_META,
	POWER_LINE_LAYERS,
	STATUS_ICON_BASE_OPACITY,
	STATUS_TEXT_BASE_OPACITY,
	SUBSTATION_FILL_BASE_OPACITY,
	SUBSTATION_OUTLINE_BASE_OPACITY,
	SWITCHGEAR_FILL_BASE_OPACITY
} from './power-layers.js';

const HOVER_LAYER_IDS = ['circuit_hover_line', 'circuit_hover_substation'] as const;

export function updatePowerLayerVisibility(
	map: MapLibreMap,
	visibility: LayerVisibility,
	options?: { idPrefix?: string; visible?: boolean }
): void {
	const prefix = options?.idPrefix ?? '';
	const master = options?.visible ?? true;
	for (const { id, category } of POWER_LAYER_META) {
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
	const overheadCasingOpacity = overheadCasingOpacityPaint(match);
	for (const casingId of OVERHEAD_CASING_IDS) {
		if (map.getLayer(casingId)) {
			map.setPaintProperty(casingId, 'line-opacity', overheadCasingOpacity);
		}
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
}

export function updatePowerTimeFilter(
	map: MapLibreMap,
	timestamp: number,
	idPrefix = HISTORY_LAYER_PREFIX
): void {
	for (const { id, filter } of POWER_LAYER_META) {
		const layerId = `${idPrefix}${id}`;
		if (map.getLayer(layerId)) {
			map.setFilter(layerId, applyTimeFilter(filter, timestamp));
		}
	}
}
