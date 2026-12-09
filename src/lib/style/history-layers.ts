import type {
	ExpressionSpecification,
	FilterSpecification,
	LayerSpecification,
	Map as MapLibreMap
} from 'maplibre-gl';
import { voltageColorExpression } from './palette.js';
import {
	generatorIconExpression,
	type LayerVisibility,
	plantIconExpression
} from './power-layers.js';

/** Archive lower bound: 2012-01-01T00:00:00Z */
export const HISTORY_MIN_TS = 1_325_376_000;

export const HISTORY_SOURCE_ID = 'power-history';

const HISTORY_LINE_WIDTH: ExpressionSpecification = [
	'interpolate',
	['exponential', 1.5],
	['zoom'],
	2,
	1.2,
	8,
	1.8,
	14,
	3.2
];

interface HistoryLayerBase {
	id: string;
	category: 'lines' | 'substations' | 'plants';
	baseFilter: ExpressionSpecification;
}

export const HISTORY_LAYER_BASES: ReadonlyArray<HistoryLayerBase> = [
	{
		id: 'history_line_cable',
		category: 'lines',
		baseFilter: ['==', ['get', 'kind'], 'cable']
	},
	{
		id: 'history_line',
		category: 'lines',
		baseFilter: ['==', ['get', 'kind'], 'line']
	},
	{
		id: 'history_line_construction',
		category: 'lines',
		baseFilter: ['==', ['get', 'construction'], true]
	},
	{
		id: 'history_substation_point',
		category: 'substations',
		baseFilter: ['==', ['get', 'kind'], 'substation']
	},
	{
		id: 'history_plant_icon',
		category: 'plants',
		baseFilter: ['==', ['get', 'kind'], 'plant']
	},
	{
		id: 'history_generator_icon',
		category: 'plants',
		baseFilter: ['==', ['get', 'kind'], 'generator']
	}
];

export function historyTimeFilter(
	timestamp: number,
	baseFilter: ExpressionSpecification
): FilterSpecification {
	return ['all', ['<=', ['get', 'vf'], timestamp], ['>', ['get', 'vt'], timestamp], baseFilter];
}

export interface HistoryLayerOptions {
	visibility: LayerVisibility;
	isDarkBg: boolean;
	timestamp: number;
	visible: boolean;
}

export function buildHistoryLayers({
	visibility,
	isDarkBg,
	timestamp,
	visible
}: HistoryLayerOptions): LayerSpecification[] {
	const vis = (enabled: boolean) => (visible && enabled ? 'visible' : 'none');
	const lineOpacity: ExpressionSpecification = [
		'case',
		['==', ['get', 'disused'], true],
		0.45,
		0.95
	];

	return [
		{
			id: 'history_line_cable',
			type: 'line',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-line',
			minzoom: 0,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[0].baseFilter),
			layout: {
				'line-join': 'round',
				'line-cap': 'round',
				visibility: vis(visibility.lines)
			},
			paint: {
				'line-color': voltageColorExpression('max_voltage', isDarkBg) as ExpressionSpecification,
				'line-width': HISTORY_LINE_WIDTH,
				'line-opacity': lineOpacity,
				'line-dasharray': [2, 2]
			}
		},
		{
			id: 'history_line',
			type: 'line',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-line',
			minzoom: 0,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[1].baseFilter),
			layout: {
				'line-join': 'round',
				'line-cap': 'round',
				visibility: vis(visibility.lines)
			},
			paint: {
				'line-color': voltageColorExpression('max_voltage', isDarkBg) as ExpressionSpecification,
				'line-width': HISTORY_LINE_WIDTH,
				'line-opacity': lineOpacity
			}
		},
		{
			id: 'history_line_construction',
			type: 'line',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-line',
			minzoom: 5,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[2].baseFilter),
			layout: { visibility: vis(visibility.lines) },
			paint: {
				'line-color': '#ffffff',
				'line-width': 2.5,
				'line-opacity': 0.8,
				'line-dasharray': [4, 4]
			}
		},
		{
			id: 'history_substation_point',
			type: 'circle',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-point',
			minzoom: 5,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[3].baseFilter),
			layout: { visibility: vis(visibility.substations) },
			paint: {
				'circle-color': voltageColorExpression('max_voltage', isDarkBg) as ExpressionSpecification,
				'circle-stroke-color': isDarkBg ? '#09090b' : '#ffffff',
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5.5]
			}
		},
		{
			id: 'history_plant_icon',
			type: 'symbol',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-point',
			minzoom: 5,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[4].baseFilter),
			layout: {
				visibility: vis(visibility.plants),
				'icon-image': plantIconExpression(),
				'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 0.95],
				'icon-allow-overlap': true
			}
		},
		{
			id: 'history_generator_icon',
			type: 'symbol',
			source: HISTORY_SOURCE_ID,
			'source-layer': 'power-point',
			minzoom: 10,
			filter: historyTimeFilter(timestamp, HISTORY_LAYER_BASES[5].baseFilter),
			layout: {
				visibility: vis(visibility.plants),
				'icon-image': generatorIconExpression(),
				'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.4, 14, 0.85],
				'icon-allow-overlap': false,
				'icon-padding': 3
			}
		}
	];
}

export function updateHistoryTimestamp(map: MapLibreMap, timestamp: number): void {
	for (const def of HISTORY_LAYER_BASES) {
		if (map.getLayer(def.id)) {
			map.setFilter(def.id, historyTimeFilter(timestamp, def.baseFilter));
		}
	}
}

export function updateHistoryVisibility(
	map: MapLibreMap,
	visibility: LayerVisibility,
	showHistory: boolean
): void {
	for (const def of HISTORY_LAYER_BASES) {
		if (!map.getLayer(def.id)) continue;
		const enabled = showHistory && visibility[def.category];
		map.setLayoutProperty(def.id, 'visibility', enabled ? 'visible' : 'none');
	}
}
