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
	return parts.length === 1 ? parts[0] : (['all', ...parts] as FilterSpecification);
}

function isHighlightedExpr(selectedGroupIds: readonly string[]): ExpressionSpecification {
	return ['in', ['get', '_dv_group'], ['literal', [...selectedGroupIds]]];
}

function zoomLinear(...stops: unknown[]): ExpressionSpecification {
	return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

function sizeWidthExpr(
	hasAnySelection: boolean,
	selectedGroupIds: readonly string[],
	normalStops: readonly [number, number, number, number][],
	selStops: readonly [number, number, number][]
): ExpressionSpecification {
	if (!hasAnySelection) {
		return zoomLinear(
			...normalStops.flatMap(([z, lg, sm, md]) => [
				z,
				['match', ['get', '_dv_size'], 'lg', lg, 'sm', sm, md]
			])
		);
	}
	if (selectedGroupIds.length === 0) {
		return zoomLinear(...selStops.flatMap(([z, , lo]) => [z, lo]));
	}
	const sel = isHighlightedExpr(selectedGroupIds);
	return zoomLinear(...selStops.flatMap(([z, hi, lo]) => [z, ['case', sel, hi, lo]]));
}

const LINE_NORMAL_STOPS: readonly [number, number, number, number][] = [
	[9, 2.6, 1.0, 1.5],
	[12, 4.0, 1.6, 2.4],
	[15, 5.4, 2.5, 3.8]
];
const LINE_SEL_STOPS: readonly [number, number, number][] = [
	[9, 3.2, 1.1],
	[12, 4.6, 1.6],
	[15, 6.2, 2.4]
];
const CASING_NORMAL_STOPS: readonly [number, number, number, number][] = [
	[9, 4.4, 2.2, 3.0],
	[12, 6.4, 3.2, 4.4],
	[15, 8.2, 4.4, 6.2]
];
const CASING_SEL_STOPS: readonly [number, number, number][] = [
	[9, 5.8, 2.0],
	[12, 8.2, 2.8],
	[15, 10.4, 4.0]
];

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

const RING_RADIUS_EXPR = zoomLinear(8, 9.5, 12, 11.5, 15, 13.5);
const CIRCLE_RADIUS_BASE = zoomLinear(
	8,
	['match', ['get', '_dv_size'], 'lg', 6.5, 'sm', 4.0, 5.0],
	12,
	['match', ['get', '_dv_size'], 'lg', 8.0, 'sm', 5.0, 6.2],
	15,
	['match', ['get', '_dv_size'], 'lg', 9.5, 'sm', 6.0, 7.5]
);
const ICON_SIZE_BASE = zoomLinear(
	8,
	['match', ['get', '_dv_size'], 'lg', 1.15, 'sm', 0.78, 0.95],
	12,
	['match', ['get', '_dv_size'], 'lg', 1.4, 'sm', 0.95, 1.15],
	15,
	['match', ['get', '_dv_size'], 'lg', 1.6, 'sm', 1.1, 1.3]
);

interface UpsertLayerSpec {
	id: string;
	type: 'fill' | 'line' | 'circle' | 'symbol';
	source: string;
	minzoom?: number;
	filter: FilterSpecification;
	/** Applied once on `addLayer`; never re-set on updates (avoids layout re-bucketing). */
	staticLayout?: Record<string, unknown>;
	/** Applied on both creation and updates. */
	layout: Record<string, unknown>;
	/** Applied once on `addLayer`. */
	staticPaint?: Record<string, unknown>;
	/** Applied on both creation and updates. */
	paint: Record<string, unknown>;
}

function upsertLayer(map: MapLibreMap, spec: UpsertLayerSpec): void {
	const { id, type, source, minzoom, filter, staticLayout, layout, staticPaint, paint } = spec;
	if (!map.getLayer(id)) {
		map.addLayer({
			id,
			type,
			source,
			...(minzoom !== undefined ? { minzoom } : {}),
			filter,
			layout: { ...staticLayout, ...layout },
			paint: { ...staticPaint, ...paint }
		} as Parameters<MapLibreMap['addLayer']>[0]);
		return;
	}
	map.setFilter(id, filter);
	for (const [k, v] of Object.entries(layout)) {
		map.setLayoutProperty(
			id,
			k as Parameters<MapLibreMap['setLayoutProperty']>[1],
			v as Parameters<MapLibreMap['setLayoutProperty']>[2]
		);
	}
	for (const [k, v] of Object.entries(paint)) {
		map.setPaintProperty(
			id,
			k as Parameters<MapLibreMap['setPaintProperty']>[1],
			v as Parameters<MapLibreMap['setPaintProperty']>[2]
		);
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
			if (
				typeof sourceId === 'string' &&
				!activeDatasetIds.has(sourceId) &&
				map.getLayer(layer.id)
			) {
				map.removeLayer(layer.id);
			}
		}
	}

	if (style.sources) {
		for (const sourceId of Object.keys(style.sources)) {
			if (
				sourceId.startsWith('dv-') &&
				!activeDatasetIds.has(sourceId) &&
				map.getSource(sourceId)
			) {
				map.removeSource(sourceId);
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

	if (datasets.some((d) => d.hasPoints)) {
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

	// Register GeoJSON sources and compute shared per-dataset expressions once
	const resolved = datasets.map((ds) => {
		if (!map.getSource(ds.id)) {
			map.addSource(ds.id, { type: 'geojson', data: ds.geojson });
		}
		const mode = resolveDatasetColorMode(ds, colorModeId);
		return {
			ds,
			mode,
			colorExpr: buildColorExpression(ds, mode),
			baseFilter: buildDatasetBaseFilter(ds, mode, hiddenCategories, activeFilterIds),
			selGroups: highlightByDataset.get(ds.id) ?? []
		};
	});

	// Pass 1: Geometry layers (territories -> corridors -> lines -> points)
	for (const { ds, colorExpr, baseFilter, selGroups } of resolved) {
		const vis: 'visible' | 'none' = ds.visible ? 'visible' : 'none';
		const hasSel = hasAnySelection && selGroups.length > 0;
		const casingColorExpr: string | ExpressionSpecification = hasSel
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
			const outlineColorExpr: ExpressionSpecification = hasSel
				? ['case', isHighlightedExpr(selGroups), selCasingColor, colorExpr]
				: colorExpr;
			const outlineWidthExpr: ExpressionSpecification = hasSel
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

			upsertLayer(map, {
				id: `${ds.id}-territory-fill`,
				type: 'fill',
				source: ds.id,
				filter: territoryFilter,
				layout: { visibility: vis },
				paint: { 'fill-color': colorExpr, 'fill-opacity': territoryFillOpacity }
			});

			upsertLayer(map, {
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
			});

			upsertLayer(map, {
				id: `${ds.id}-territory-outline-dashed`,
				type: 'line',
				source: ds.id,
				filter: territoryDashedFilter,
				layout: { visibility: vis },
				staticPaint: { 'line-dasharray': [4, 3] },
				paint: {
					'line-color': outlineColorExpr,
					'line-width': outlineWidthExpr,
					'line-opacity': outlineOpacity
				}
			});

			const corridorFillOpacity = opacityForSelection(hasAnySelection, selGroups, 0.78, 0.92, 0.12);
			const corridorOutlineWidth: ExpressionSpecification = hasSel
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

			upsertLayer(map, {
				id: `${ds.id}-corridor-fill`,
				type: 'fill',
				source: ds.id,
				filter: corridorFilter,
				layout: { visibility: vis },
				paint: { 'fill-color': colorExpr, 'fill-opacity': corridorFillOpacity }
			});

			upsertLayer(map, {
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
			});
		}

		if (ds.hasLines) {
			const lineFilter = combineFilters(['==', ['geometry-type'], 'LineString'], ...baseFilter);
			const solidLineFilter = combineFilters(lineFilter, ['!=', ['get', '_dv_dashed'], true]);
			const dashedLineFilter = combineFilters(lineFilter, ['==', ['get', '_dv_dashed'], true]);
			const casingW = sizeWidthExpr(
				hasAnySelection,
				selGroups,
				CASING_NORMAL_STOPS,
				CASING_SEL_STOPS
			);
			const lineW = sizeWidthExpr(hasAnySelection, selGroups, LINE_NORMAL_STOPS, LINE_SEL_STOPS);

			upsertLayer(map, {
				id: `${ds.id}-line-casing`,
				type: 'line',
				source: ds.id,
				filter: lineFilter,
				staticLayout: { 'line-cap': 'round', 'line-join': 'round' },
				layout: { 'line-sort-key': sortKey, visibility: vis },
				paint: {
					'line-color': casingColorExpr,
					'line-width': casingW,
					'line-opacity': casingOpacity
				}
			});

			upsertLayer(map, {
				id: `${ds.id}-line-solid`,
				type: 'line',
				source: ds.id,
				filter: solidLineFilter,
				staticLayout: { 'line-cap': 'round', 'line-join': 'round' },
				layout: { 'line-sort-key': sortKey, visibility: vis },
				paint: { 'line-color': colorExpr, 'line-width': lineW, 'line-opacity': lineOpacity }
			});

			upsertLayer(map, {
				id: `${ds.id}-line-dashed`,
				type: 'line',
				source: ds.id,
				filter: dashedLineFilter,
				staticLayout: { 'line-cap': 'butt', 'line-join': 'round' },
				layout: { 'line-sort-key': sortKey, visibility: vis },
				staticPaint: { 'line-dasharray': [3.5, 2.5] },
				paint: { 'line-color': colorExpr, 'line-width': lineW, 'line-opacity': lineOpacity }
			});
		}

		if (ds.hasPoints) {
			const pointFilter = combineFilters(['==', ['geometry-type'], 'Point'], ...baseFilter);
			const ringFilter = combineFilters(pointFilter, ['==', ['get', '_dv_ring'], true]);
			const circleFilter = combineFilters(pointFilter, ['==', ['get', '_dv_shape'], 'circle']);
			const symbolFilter = combineFilters(pointFilter, ['!=', ['get', '_dv_shape'], 'circle']);

			const pointOpacity = opacityForSelection(hasAnySelection, selGroups, 0.96, 1.0, 0.22);
			const circleRadius: ExpressionSpecification = hasSel
				? ['case', isHighlightedExpr(selGroups), 10, CIRCLE_RADIUS_BASE]
				: CIRCLE_RADIUS_BASE;
			const iconSize: ExpressionSpecification = hasSel
				? ['case', isHighlightedExpr(selGroups), 1.65, ICON_SIZE_BASE]
				: ICON_SIZE_BASE;

			upsertLayer(map, {
				id: `${ds.id}-point-ring`,
				type: 'circle',
				source: ds.id,
				filter: ringFilter,
				layout: { visibility: vis },
				staticPaint: {
					'circle-radius': RING_RADIUS_EXPR,
					'circle-color': 'rgba(0, 0, 0, 0)',
					'circle-stroke-width': 2.2
				},
				paint: {
					'circle-stroke-color': colorExpr,
					'circle-stroke-opacity': pointOpacity
				}
			});

			upsertLayer(map, {
				id: `${ds.id}-point-circle`,
				type: 'circle',
				source: ds.id,
				filter: circleFilter,
				layout: { 'circle-sort-key': sortKey, visibility: vis },
				paint: {
					'circle-radius': circleRadius,
					'circle-color': colorExpr,
					'circle-opacity': pointOpacity,
					'circle-stroke-width': hasSel ? ['case', isHighlightedExpr(selGroups), 3, 2] : 2,
					'circle-stroke-color': pointStrokeColor,
					'circle-stroke-opacity': pointOpacity
				}
			});

			upsertLayer(map, {
				id: `${ds.id}-point-symbol`,
				type: 'symbol',
				source: ds.id,
				filter: symbolFilter,
				staticLayout: {
					'icon-image': ['match', ['get', '_dv_shape'], 'square', SDF_SQUARE_ID, SDF_DIAMOND_ID],
					'icon-allow-overlap': true,
					'icon-ignore-placement': true
				},
				layout: { 'icon-size': iconSize, 'symbol-sort-key': sortKey, visibility: vis },
				staticPaint: { 'icon-halo-width': 2.2 },
				paint: {
					'icon-color': colorExpr,
					'icon-halo-color': pointStrokeColor,
					'icon-opacity': pointOpacity
				}
			});
		}
	}

	// Pass 2: Label layers on top of all geometry
	for (const { ds, mode, baseFilter, selGroups } of resolved) {
		const labelVis: 'visible' | 'none' = ds.visible && showLabels ? 'visible' : 'none';
		const labelExpr = buildLabelExpression(mode);
		const labelOpacity = opacityForSelection(hasAnySelection, selGroups, 1.0, 1.0, 0.14);
		const labelPaint = {
			'text-color': textColor,
			'text-halo-color': textHalo,
			'text-opacity': labelOpacity
		};

		if (ds.hasPolygons) {
			upsertLayer(map, {
				id: `${ds.id}-label-polygon`,
				type: 'symbol',
				source: ds.id,
				minzoom: ds.labelMinZoom,
				filter: combineFilters(['==', ['geometry-type'], 'Polygon'], ...baseFilter),
				staticLayout: {
					'text-font': ['Noto Sans Bold'],
					'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9.5, 14, 12],
					'text-justify': 'center'
				},
				layout: { 'text-field': labelExpr, visibility: labelVis },
				staticPaint: { 'text-halo-width': 1.8 },
				paint: labelPaint
			});
		}

		if (ds.hasLines) {
			upsertLayer(map, {
				id: `${ds.id}-label-line`,
				type: 'symbol',
				source: ds.id,
				minzoom: ds.labelMinZoom,
				filter: combineFilters(['==', ['geometry-type'], 'LineString'], ...baseFilter),
				staticLayout: {
					'symbol-placement': 'line',
					'text-font': ['Noto Sans Bold'],
					'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 15, 12],
					'text-max-angle': 30
				},
				layout: {
					'symbol-spacing': hasAnySelection ? 220 : 320,
					'text-field': labelExpr,
					visibility: labelVis
				},
				staticPaint: { 'text-halo-width': 1.8 },
				paint: labelPaint
			});
		}

		if (ds.hasPoints) {
			upsertLayer(map, {
				id: `${ds.id}-label-point`,
				type: 'symbol',
				source: ds.id,
				minzoom: Math.min(ds.labelMinZoom, 9.5),
				filter: combineFilters(['==', ['geometry-type'], 'Point'], ...baseFilter),
				staticLayout: {
					'text-font': ['Noto Sans Bold'],
					'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 10, 13, 12],
					'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
					'text-radial-offset': 0.95,
					'text-justify': 'auto',
					'text-max-width': 12
				},
				layout: { 'text-field': labelExpr, visibility: labelVis },
				staticPaint: { 'text-halo-width': 2 },
				paint: labelPaint
			});
		}
	}
}
