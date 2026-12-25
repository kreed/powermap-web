import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap } from 'maplibre-gl';
import {
	type LoadedDataset,
	type NormalizedColorMode,
	resolveDatasetColorMode
} from '#lib/data-viewer.js';

export interface DataViewerHighlightItem {
	datasetId: string;
	groupId: string;
}

export interface DataViewerSyncOptions {
	active: boolean;
	datasets: readonly LoadedDataset[];
	colorModeId: string | null;
	hiddenCategories: ReadonlySet<string>;
	activeFilterIds: ReadonlySet<string>;
	showLabels: boolean;
	isDarkBg: boolean;
	highlight: readonly DataViewerHighlightItem[];
}

const SDF_DIAMOND_ID = 'dv-sdf-diamond';
const SDF_SQUARE_ID = 'dv-sdf-square';

/**
 * Generates an analytic signed-distance-field RGBA image for MapLibre `{ sdf: true }` icons.
 * MapLibre encodes edge at alpha = 0.75 * 255 (cutoff = 0.25) with `radius` px falloff.
 */
function buildSdfImage(
	shape: 'diamond' | 'square',
	size = 40,
	halfExtent = 10,
	radius = 8
): { width: number; height: number; data: Uint8Array } {
	const data = new Uint8Array(size * size * 4);
	const center = (size - 1) / 2;

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const dx = Math.abs(x - center);
			const dy = Math.abs(y - center);
			let dist: number;
			if (shape === 'diamond') {
				dist = (dx + dy - halfExtent) / Math.SQRT2;
			} else {
				const qx = dx - halfExtent;
				const qy = dy - halfExtent;
				dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
			}
			const norm = Math.max(0, Math.min(1, 0.75 - dist / radius));
			const idx = (y * size + x) * 4;
			data[idx] = 255;
			data[idx + 1] = 255;
			data[idx + 2] = 255;
			data[idx + 3] = Math.round(norm * 255);
		}
	}

	return { width: size, height: size, data };
}

function ensureSdfIcons(map: MapLibreMap): void {
	if (!map.hasImage(SDF_DIAMOND_ID)) {
		map.addImage(SDF_DIAMOND_ID, buildSdfImage('diamond'), { pixelRatio: 2, sdf: true });
	}
	if (!map.hasImage(SDF_SQUARE_ID)) {
		map.addImage(SDF_SQUARE_ID, buildSdfImage('square'), { pixelRatio: 2, sdf: true });
	}
}

function datasetLayerIds(ds: LoadedDataset): string[] {
	const ids: string[] = [];
	if (ds.hasPolygons) {
		ids.push(
			`${ds.id}-territory-fill`,
			`${ds.id}-territory-outline`,
			`${ds.id}-territory-outline-dashed`,
			`${ds.id}-corridor-fill`,
			`${ds.id}-corridor-outline`
		);
	}
	if (ds.hasLines) {
		ids.push(`${ds.id}-line-casing`, `${ds.id}-line-solid`, `${ds.id}-line-dashed`);
	}
	if (ds.hasPoints) {
		ids.push(`${ds.id}-point-ring`, `${ds.id}-point-circle`, `${ds.id}-point-symbol`);
	}
	if (ds.hasPolygons) ids.push(`${ds.id}-label-polygon`);
	if (ds.hasLines) ids.push(`${ds.id}-label-line`);
	if (ds.hasPoints) ids.push(`${ds.id}-label-point`);
	return ids;
}

/**
 * Returns clickable data viewer layer IDs ordered top-down (points -> lines -> polygons).
 */
export function getDataViewerClickableLayerIds(datasets: readonly LoadedDataset[]): string[] {
	const points: string[] = [];
	const lines: string[] = [];
	const polygons: string[] = [];

	// Reverse so later-added (topmost) datasets hit first
	for (let i = datasets.length - 1; i >= 0; i--) {
		const ds = datasets[i];
		if (!ds.visible) continue;
		if (ds.hasPoints) {
			points.push(`${ds.id}-point-symbol`, `${ds.id}-point-circle`, `${ds.id}-point-ring`);
		}
		if (ds.hasLines) {
			lines.push(`${ds.id}-line-solid`, `${ds.id}-line-dashed`);
		}
		if (ds.hasPolygons) {
			polygons.push(`${ds.id}-corridor-fill`, `${ds.id}-territory-fill`);
		}
	}

	return [...points, ...lines, ...polygons];
}

function buildColorExpression(
	ds: LoadedDataset,
	mode: NormalizedColorMode | null
): ExpressionSpecification {
	if (!mode) {
		return ['coalesce', ['get', '_dv_color'], ds.defaultColor];
	}
	if (mode.type === 'direct') {
		if (mode.property === 'color') {
			return ['coalesce', ['get', '_dv_color'], mode.defaultColor];
		}
		return ['coalesce', ['get', mode.property], ['get', '_dv_color'], mode.defaultColor];
	}
	const entries = Object.entries(mode.palette);
	if (entries.length === 0) {
		return ['coalesce', ['get', '_dv_color'], mode.defaultColor];
	}
	const matchArgs: unknown[] = ['match', ['to-string', ['coalesce', ['get', mode.property], '']]];
	for (const [k, color] of entries) {
		matchArgs.push(k, color);
	}
	matchArgs.push(mode.defaultColor);
	return matchArgs as ExpressionSpecification;
}

function buildLabelExpression(mode: NormalizedColorMode | null): ExpressionSpecification {
	const base: ExpressionSpecification = ['coalesce', ['get', '_dv_label'], ['get', '_dv_name'], ''];
	if (!mode?.labelSuffixProperty) return base;
	const suffixProp = mode.labelSuffixProperty;
	return [
		'case',
		['all', ['has', suffixProp], ['!=', ['to-string', ['get', suffixProp]], '']],
		['concat', base, ' · ', ['to-string', ['get', suffixProp]]],
		base
	];
}

function buildDatasetBaseFilter(
	ds: LoadedDataset,
	mode: NormalizedColorMode | null,
	hiddenCategories: ReadonlySet<string>,
	activeFilterIds: ReadonlySet<string>
): FilterSpecification[] {
	const clauses: FilterSpecification[] = [];
	if (mode?.type === 'category' && hiddenCategories.size > 0) {
		const hidden = Array.from(hiddenCategories);
		clauses.push([
			'!',
			['in', ['to-string', ['coalesce', ['get', mode.property], '']], ['literal', hidden]]
		]);
	}
	for (const fl of ds.filters) {
		if (activeFilterIds.has(fl.id)) {
			clauses.push(['==', ['get', fl.property], fl.equals]);
		}
	}
	return clauses;
}

function combineFilters(...parts: FilterSpecification[]): FilterSpecification {
	if (parts.length === 1) return parts[0];
	return ['all', ...parts] as FilterSpecification;
}

function isHighlightedExpr(selectedGroupIds: readonly string[]): ExpressionSpecification {
	return ['in', ['get', '_dv_group'], ['literal', [...selectedGroupIds]]];
}

function lineWidthExpr(
	hasAnySelection: boolean,
	selectedGroupIds: readonly string[]
): ExpressionSpecification {
	if (!hasAnySelection) {
		return [
			'interpolate',
			['linear'],
			['zoom'],
			9,
			['match', ['get', '_dv_size'], 'lg', 2.6, 'sm', 1.0, 1.5],
			12,
			['match', ['get', '_dv_size'], 'lg', 4.0, 'sm', 1.6, 2.4],
			15,
			['match', ['get', '_dv_size'], 'lg', 5.4, 'sm', 2.5, 3.8]
		];
	}
	if (selectedGroupIds.length === 0) {
		return ['interpolate', ['linear'], ['zoom'], 9, 1.1, 12, 1.6, 15, 2.4];
	}
	const sel = isHighlightedExpr(selectedGroupIds);
	return [
		'interpolate',
		['linear'],
		['zoom'],
		9,
		['case', sel, 3.2, 1.1],
		12,
		['case', sel, 4.6, 1.6],
		15,
		['case', sel, 6.2, 2.4]
	];
}

function casingWidthExpr(
	hasAnySelection: boolean,
	selectedGroupIds: readonly string[]
): ExpressionSpecification {
	if (!hasAnySelection) {
		return [
			'interpolate',
			['linear'],
			['zoom'],
			9,
			['match', ['get', '_dv_size'], 'lg', 4.4, 'sm', 2.2, 3.0],
			12,
			['match', ['get', '_dv_size'], 'lg', 6.4, 'sm', 3.2, 4.4],
			15,
			['match', ['get', '_dv_size'], 'lg', 8.2, 'sm', 4.4, 6.2]
		];
	}
	if (selectedGroupIds.length === 0) {
		return ['interpolate', ['linear'], ['zoom'], 9, 2.0, 12, 2.8, 15, 4.0];
	}
	const sel = isHighlightedExpr(selectedGroupIds);
	return [
		'interpolate',
		['linear'],
		['zoom'],
		9,
		['case', sel, 5.8, 2.0],
		12,
		['case', sel, 8.2, 2.8],
		15,
		['case', sel, 10.4, 4.0]
	];
}

function sortKeyExpr(
	hasAnySelection: boolean,
	selectedGroupIds: readonly string[]
): ExpressionSpecification {
	const base: ExpressionSpecification = ['match', ['get', '_dv_size'], 'lg', 3, 'sm', 1, 2];
	if (!hasAnySelection || selectedGroupIds.length === 0) return base;
	return ['case', isHighlightedExpr(selectedGroupIds), 10, base];
}

function opacityForSelection(
	hasAnySelection: boolean,
	selectedGroupIds: readonly string[],
	normalOpacity: number,
	selectedOpacity: number,
	dimmedOpacity: number
): number | ExpressionSpecification {
	if (!hasAnySelection) return normalOpacity;
	if (selectedGroupIds.length === 0) return dimmedOpacity;
	return ['case', isHighlightedExpr(selectedGroupIds), selectedOpacity, dimmedOpacity];
}

function setOrAddLayer(
	map: MapLibreMap,
	spec: Parameters<MapLibreMap['addLayer']>[0],
	visibility: 'visible' | 'none',
	filter: FilterSpecification
): void {
	const id = spec.id;
	if (!map.getLayer(id)) {
		map.addLayer(spec);
		return;
	}
	map.setLayoutProperty(id, 'visibility', visibility);
	map.setFilter(id, filter);
	if ('layout' in spec && spec.layout) {
		for (const [k, v] of Object.entries(spec.layout)) {
			if (k === 'visibility') continue;
			map.setLayoutProperty(id, k as Parameters<MapLibreMap['setLayoutProperty']>[1], v);
		}
	}
	if ('paint' in spec && spec.paint) {
		for (const [k, v] of Object.entries(spec.paint)) {
			map.setPaintProperty(id, k as Parameters<MapLibreMap['setPaintProperty']>[1], v);
		}
	}
}

function removeStaleDataViewerResources(
	map: MapLibreMap,
	activeDatasetIds: ReadonlySet<string>
): void {
	const style = map.getStyle();
	if (!style) return;

	if (Array.isArray(style.layers)) {
		for (const layer of style.layers) {
			if (!layer.id.startsWith('dv-')) continue;
			const sourceId = 'source' in layer ? layer.source : undefined;
			if (typeof sourceId === 'string' && !activeDatasetIds.has(sourceId)) {
				if (map.getLayer(layer.id)) {
					map.removeLayer(layer.id);
				}
			}
		}
	}

	if (style.sources) {
		for (const sourceId of Object.keys(style.sources)) {
			if (sourceId.startsWith('dv-') && !activeDatasetIds.has(sourceId)) {
				if (map.getSource(sourceId)) {
					map.removeSource(sourceId);
				}
			}
		}
	}
}

export function syncDataViewerOverlay(
	map: MapLibreMap | undefined,
	styleLoaded: boolean,
	options: DataViewerSyncOptions
): void {
	if (!map || !styleLoaded) return;

	const {
		active,
		datasets,
		colorModeId,
		hiddenCategories,
		activeFilterIds,
		showLabels,
		isDarkBg,
		highlight
	} = options;

	const activeDatasetIds = new Set(datasets.map((d) => d.id));
	removeStaleDataViewerResources(map, activeDatasetIds);

	if (!active || datasets.length === 0) {
		for (const ds of datasets) {
			for (const layerId of datasetLayerIds(ds)) {
				if (map.getLayer(layerId)) {
					map.setLayoutProperty(layerId, 'visibility', 'none');
				}
			}
		}
		return;
	}

	const anyPoints = datasets.some((d) => d.hasPoints);
	if (anyPoints) {
		ensureSdfIcons(map);
	}

	const hasAnySelection = highlight.length > 0;
	const highlightByDataset = new Map<string, string[]>();
	for (const h of highlight) {
		const list = highlightByDataset.get(h.datasetId) ?? [];
		if (!list.includes(h.groupId)) list.push(h.groupId);
		highlightByDataset.set(h.datasetId, list);
	}

	const baseCasingColor = isDarkBg ? 'rgba(10, 10, 14, 0.85)' : 'rgba(255, 255, 255, 0.88)';
	const selCasingColor = isDarkBg ? 'rgba(255, 255, 255, 0.92)' : 'rgba(15, 23, 42, 0.88)';
	const pointStrokeColor = isDarkBg ? '#0f172a' : '#ffffff';
	const textColor = isDarkBg ? '#f8fafc' : '#0f172a';
	const textHalo = isDarkBg ? 'rgba(10, 10, 14, 0.92)' : 'rgba(255, 255, 255, 0.95)';

	// Register GeoJSON sources first
	for (const ds of datasets) {
		if (!map.getSource(ds.id)) {
			map.addSource(ds.id, { type: 'geojson', data: ds.geojson });
		}
	}

	// Pass 1: Geometry layers (territories -> corridors -> lines -> points)
	for (const ds of datasets) {
		const vis: 'visible' | 'none' = ds.visible ? 'visible' : 'none';
		const mode = resolveDatasetColorMode(ds, colorModeId);
		const colorExpr = buildColorExpression(ds, mode);
		const baseFilter = buildDatasetBaseFilter(ds, mode, hiddenCategories, activeFilterIds);
		const selGroups = highlightByDataset.get(ds.id) ?? [];

		const casingColorExpr: string | ExpressionSpecification =
			hasAnySelection && selGroups.length > 0
				? ['case', isHighlightedExpr(selGroups), selCasingColor, baseCasingColor]
				: baseCasingColor;

		const lineOpacity = opacityForSelection(hasAnySelection, selGroups, 0.94, 1.0, 0.14);
		const casingOpacity = opacityForSelection(hasAnySelection, selGroups, 0.9, 0.95, 0.1);
		const sortKey = sortKeyExpr(hasAnySelection, selGroups);

		if (ds.hasPolygons) {
			const isPoly: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
			const territoryFilter = combineFilters(
				isPoly,
				['==', ['get', '_dv_polygon_mode'], 'territory'],
				...baseFilter
			);
			const territorySolidFilter = combineFilters(territoryFilter, [
				'!=',
				['get', '_dv_dashed'],
				true
			]);
			const territoryDashedFilter = combineFilters(territoryFilter, [
				'==',
				['get', '_dv_dashed'],
				true
			]);
			const corridorFilter = combineFilters(
				isPoly,
				['==', ['get', '_dv_polygon_mode'], 'corridor'],
				...baseFilter
			);

			const territoryFillBase = isDarkBg ? 0.24 : 0.2;
			const territoryFillOpacity = opacityForSelection(
				hasAnySelection,
				selGroups,
				territoryFillBase,
				territoryFillBase + 0.22,
				0.04
			);
			const outlineColorExpr: ExpressionSpecification =
				hasAnySelection && selGroups.length > 0
					? ['case', isHighlightedExpr(selGroups), selCasingColor, colorExpr]
					: colorExpr;
			const outlineWidthExpr: ExpressionSpecification =
				hasAnySelection && selGroups.length > 0
					? [
							'interpolate',
							['linear'],
							['zoom'],
							9,
							['case', isHighlightedExpr(selGroups), 2.5, 0.9],
							13,
							['case', isHighlightedExpr(selGroups), 3.6, 1.4]
						]
					: ['interpolate', ['linear'], ['zoom'], 9, 1.1, 13, 2.0];
			const outlineOpacity = opacityForSelection(hasAnySelection, selGroups, 0.88, 1.0, 0.14);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-territory-fill`,
					type: 'fill',
					source: ds.id,
					filter: territoryFilter,
					layout: { visibility: vis },
					paint: {
						'fill-color': colorExpr,
						'fill-opacity': territoryFillOpacity
					}
				},
				vis,
				territoryFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-territory-outline`,
					type: 'line',
					source: ds.id,
					filter: territorySolidFilter,
					layout: { visibility: vis },
					paint: {
						'line-color': outlineColorExpr,
						'line-width': outlineWidthExpr,
						'line-opacity': outlineOpacity
					}
				},
				vis,
				territorySolidFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-territory-outline-dashed`,
					type: 'line',
					source: ds.id,
					filter: territoryDashedFilter,
					layout: { visibility: vis },
					paint: {
						'line-color': outlineColorExpr,
						'line-width': outlineWidthExpr,
						'line-dasharray': [4, 3],
						'line-opacity': outlineOpacity
					}
				},
				vis,
				territoryDashedFilter
			);

			const corridorFillOpacity = opacityForSelection(hasAnySelection, selGroups, 0.78, 0.92, 0.12);
			const corridorOutlineWidth: ExpressionSpecification =
				hasAnySelection && selGroups.length > 0
					? [
							'interpolate',
							['linear'],
							['zoom'],
							9,
							['case', isHighlightedExpr(selGroups), 2.4, 0.8],
							13,
							['case', isHighlightedExpr(selGroups), 2.8, 0.7]
						]
					: ['interpolate', ['linear'], ['zoom'], 9, 1.4, 12, 1.2, 15, 0.9];

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-corridor-fill`,
					type: 'fill',
					source: ds.id,
					filter: corridorFilter,
					layout: { visibility: vis },
					paint: {
						'fill-color': colorExpr,
						'fill-opacity': corridorFillOpacity
					}
				},
				vis,
				corridorFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-corridor-outline`,
					type: 'line',
					source: ds.id,
					filter: corridorFilter,
					layout: { visibility: vis },
					paint: {
						'line-color': outlineColorExpr,
						'line-width': corridorOutlineWidth,
						'line-opacity': lineOpacity
					}
				},
				vis,
				corridorFilter
			);
		}

		if (ds.hasLines) {
			const isLine: FilterSpecification = ['==', ['geometry-type'], 'LineString'];
			const lineFilter = combineFilters(isLine, ...baseFilter);
			const solidLineFilter = combineFilters(lineFilter, ['!=', ['get', '_dv_dashed'], true]);
			const dashedLineFilter = combineFilters(lineFilter, ['==', ['get', '_dv_dashed'], true]);
			const casingW = casingWidthExpr(hasAnySelection, selGroups);
			const lineW = lineWidthExpr(hasAnySelection, selGroups);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-line-casing`,
					type: 'line',
					source: ds.id,
					filter: lineFilter,
					layout: {
						'line-cap': 'round',
						'line-join': 'round',
						'line-sort-key': sortKey,
						visibility: vis
					},
					paint: {
						'line-color': casingColorExpr,
						'line-width': casingW,
						'line-opacity': casingOpacity
					}
				},
				vis,
				lineFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-line-solid`,
					type: 'line',
					source: ds.id,
					filter: solidLineFilter,
					layout: {
						'line-cap': 'round',
						'line-join': 'round',
						'line-sort-key': sortKey,
						visibility: vis
					},
					paint: {
						'line-color': colorExpr,
						'line-width': lineW,
						'line-opacity': lineOpacity
					}
				},
				vis,
				solidLineFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-line-dashed`,
					type: 'line',
					source: ds.id,
					filter: dashedLineFilter,
					layout: {
						'line-cap': 'butt',
						'line-join': 'round',
						'line-sort-key': sortKey,
						visibility: vis
					},
					paint: {
						'line-color': colorExpr,
						'line-width': lineW,
						'line-dasharray': [3.5, 2.5],
						'line-opacity': lineOpacity
					}
				},
				vis,
				dashedLineFilter
			);
		}

		if (ds.hasPoints) {
			const isPoint: FilterSpecification = ['==', ['geometry-type'], 'Point'];
			const pointFilter = combineFilters(isPoint, ...baseFilter);
			const ringFilter = combineFilters(pointFilter, ['==', ['get', '_dv_ring'], true]);
			const circleFilter = combineFilters(pointFilter, ['==', ['get', '_dv_shape'], 'circle']);
			const symbolFilter = combineFilters(pointFilter, ['!=', ['get', '_dv_shape'], 'circle']);

			const pointOpacity = opacityForSelection(hasAnySelection, selGroups, 0.96, 1.0, 0.22);
			const circleRadiusBase: ExpressionSpecification = [
				'interpolate',
				['linear'],
				['zoom'],
				8,
				['match', ['get', '_dv_size'], 'lg', 6.5, 'sm', 4.0, 5.0],
				12,
				['match', ['get', '_dv_size'], 'lg', 8.0, 'sm', 5.0, 6.2],
				15,
				['match', ['get', '_dv_size'], 'lg', 9.5, 'sm', 6.0, 7.5]
			];
			const circleRadius: ExpressionSpecification =
				hasAnySelection && selGroups.length > 0
					? ['case', isHighlightedExpr(selGroups), 10, circleRadiusBase]
					: circleRadiusBase;

			const ringRadius: ExpressionSpecification = [
				'interpolate',
				['linear'],
				['zoom'],
				8,
				9.5,
				12,
				11.5,
				15,
				13.5
			];

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-point-ring`,
					type: 'circle',
					source: ds.id,
					filter: ringFilter,
					layout: { visibility: vis },
					paint: {
						'circle-radius': ringRadius,
						'circle-color': 'rgba(0, 0, 0, 0)',
						'circle-stroke-width': 2.2,
						'circle-stroke-color': colorExpr,
						'circle-stroke-opacity': pointOpacity
					}
				},
				vis,
				ringFilter
			);

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-point-circle`,
					type: 'circle',
					source: ds.id,
					filter: circleFilter,
					layout: {
						'circle-sort-key': sortKey,
						visibility: vis
					},
					paint: {
						'circle-radius': circleRadius,
						'circle-color': colorExpr,
						'circle-opacity': pointOpacity,
						'circle-stroke-width':
							hasAnySelection && selGroups.length > 0
								? ['case', isHighlightedExpr(selGroups), 3, 2]
								: 2,
						'circle-stroke-color': pointStrokeColor,
						'circle-stroke-opacity': pointOpacity
					}
				},
				vis,
				circleFilter
			);

			const iconSizeBase: ExpressionSpecification = [
				'interpolate',
				['linear'],
				['zoom'],
				8,
				['match', ['get', '_dv_size'], 'lg', 1.15, 'sm', 0.78, 0.95],
				12,
				['match', ['get', '_dv_size'], 'lg', 1.4, 'sm', 0.95, 1.15],
				15,
				['match', ['get', '_dv_size'], 'lg', 1.6, 'sm', 1.1, 1.3]
			];
			const iconSize: ExpressionSpecification =
				hasAnySelection && selGroups.length > 0
					? ['case', isHighlightedExpr(selGroups), 1.65, iconSizeBase]
					: iconSizeBase;

			setOrAddLayer(
				map,
				{
					id: `${ds.id}-point-symbol`,
					type: 'symbol',
					source: ds.id,
					filter: symbolFilter,
					layout: {
						'icon-image': ['match', ['get', '_dv_shape'], 'square', SDF_SQUARE_ID, SDF_DIAMOND_ID],
						'icon-size': iconSize,
						'icon-allow-overlap': true,
						'icon-ignore-placement': true,
						'symbol-sort-key': sortKey,
						visibility: vis
					},
					paint: {
						'icon-color': colorExpr,
						'icon-halo-color': pointStrokeColor,
						'icon-halo-width': 2.2,
						'icon-opacity': pointOpacity
					}
				},
				vis,
				symbolFilter
			);
		}
	}

	// Pass 2: Label layers on top of all geometry
	for (const ds of datasets) {
		const labelVis: 'visible' | 'none' = ds.visible && showLabels ? 'visible' : 'none';
		const mode = resolveDatasetColorMode(ds, colorModeId);
		const labelExpr = buildLabelExpression(mode);
		const baseFilter = buildDatasetBaseFilter(ds, mode, hiddenCategories, activeFilterIds);
		const selGroups = highlightByDataset.get(ds.id) ?? [];
		const labelOpacity = opacityForSelection(hasAnySelection, selGroups, 1.0, 1.0, 0.14);

		if (ds.hasPolygons) {
			const polyLabelFilter = combineFilters(['==', ['geometry-type'], 'Polygon'], ...baseFilter);
			setOrAddLayer(
				map,
				{
					id: `${ds.id}-label-polygon`,
					type: 'symbol',
					source: ds.id,
					minzoom: ds.labelMinZoom,
					filter: polyLabelFilter,
					layout: {
						'text-field': labelExpr,
						'text-font': ['Noto Sans Bold'],
						'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9.5, 14, 12],
						'text-justify': 'center',
						visibility: labelVis
					},
					paint: {
						'text-color': textColor,
						'text-halo-color': textHalo,
						'text-halo-width': 1.8,
						'text-opacity': labelOpacity
					}
				},
				labelVis,
				polyLabelFilter
			);
		}

		if (ds.hasLines) {
			const lineLabelFilter = combineFilters(
				['==', ['geometry-type'], 'LineString'],
				...baseFilter
			);
			setOrAddLayer(
				map,
				{
					id: `${ds.id}-label-line`,
					type: 'symbol',
					source: ds.id,
					minzoom: ds.labelMinZoom,
					filter: lineLabelFilter,
					layout: {
						'symbol-placement': 'line',
						'symbol-spacing': hasAnySelection ? 220 : 320,
						'text-field': labelExpr,
						'text-font': ['Noto Sans Bold'],
						'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 15, 12],
						'text-max-angle': 30,
						visibility: labelVis
					},
					paint: {
						'text-color': textColor,
						'text-halo-color': textHalo,
						'text-halo-width': 1.8,
						'text-opacity': labelOpacity
					}
				},
				labelVis,
				lineLabelFilter
			);
		}

		if (ds.hasPoints) {
			const pointLabelFilter = combineFilters(['==', ['geometry-type'], 'Point'], ...baseFilter);
			setOrAddLayer(
				map,
				{
					id: `${ds.id}-label-point`,
					type: 'symbol',
					source: ds.id,
					minzoom: Math.min(ds.labelMinZoom, 9.5),
					filter: pointLabelFilter,
					layout: {
						'text-field': labelExpr,
						'text-font': ['Noto Sans Bold'],
						'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 10, 13, 12],
						'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
						'text-radial-offset': 0.95,
						'text-justify': 'auto',
						'text-max-width': 12,
						visibility: labelVis
					},
					paint: {
						'text-color': textColor,
						'text-halo-color': textHalo,
						'text-halo-width': 2,
						'text-opacity': labelOpacity
					}
				},
				labelVis,
				pointLabelFilter
			);
		}
	}
}
