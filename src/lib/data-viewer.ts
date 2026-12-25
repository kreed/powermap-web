import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';

export type MarkerShape = 'circle' | 'diamond' | 'square';
export type FeatureSize = 'sm' | 'md' | 'lg';
export type PolygonMode = 'territory' | 'corridor';
export type SwatchShape = MarkerShape | 'line';
export type DatasetBbox = [number, number, number, number];

export interface OhmsmColorModeSpec {
	id: string;
	label: string;
	type: 'direct' | 'category';
	property?: string;
	palette?: Record<string, string>;
	shapes?: Record<string, SwatchShape>;
	labels?: Record<string, string>;
	default_color?: string;
	label_suffix_property?: string;
}

export interface OhmsmFilterSpec {
	id: string;
	label: string;
	property: string;
	equals: string | number | boolean;
}

export interface OhmsmStyleSpec {
	polygon_mode?: PolygonMode;
	color?: string;
	dashed?: boolean;
	label_min_zoom?: number;
}

export interface OhmsmDatasetMeta {
	version?: number;
	name?: string;
	description?: string;
	source?: string;
	default_color_mode?: string;
	color_modes?: OhmsmColorModeSpec[];
	filters?: OhmsmFilterSpec[];
	style?: OhmsmStyleSpec;
}

export interface NormalizedColorMode {
	id: string;
	label: string;
	type: 'direct' | 'category';
	property: string;
	palette: Record<string, string>;
	shapes: Record<string, SwatchShape>;
	labels: Record<string, string>;
	defaultColor: string;
	labelSuffixProperty?: string;
	/** Per-category feature counts within this dataset (for category modes). */
	counts: Record<string, number>;
}

export interface NormalizedFilterSpec {
	id: string;
	label: string;
	property: string;
	equals: string | number | boolean;
	matchCount: number;
}

export interface LoadedDataset {
	id: string;
	fileName: string;
	name: string;
	description?: string;
	source?: string;
	visible: boolean;
	featureCount: number;
	bbox: DatasetBbox | null;
	defaultColor: string;
	defaultColorModeId: string;
	colorModes: NormalizedColorMode[];
	filters: NormalizedFilterSpec[];
	labelMinZoom: number;
	hasPoints: boolean;
	hasLines: boolean;
	hasPolygons: boolean;
	geojson: FeatureCollection;
}

export interface GlobalColorModeSummary {
	id: string;
	label: string;
	type: 'direct' | 'category';
	categories: {
		key: string;
		label: string;
		color: string;
		shape: SwatchShape;
		count: number;
	}[];
}

export interface GlobalFilterSummary {
	id: string;
	label: string;
	matchCount: number;
}

export interface ParsedDataViewerFeature {
	datasetId: string;
	datasetName: string;
	groupId: string;
	groupKey: string;
	title: string;
	subtitle?: string;
	osm?: { type: 'node' | 'way' | 'relation'; id: string };
	url?: string;
	rows: { label: string; value: string }[];
}

export const DATA_VIEWER_FALLBACK_COLORS = [
	'#f59e0b',
	'#3b82f6',
	'#10b981',
	'#ec4899',
	'#8b5cf6',
	'#06b6d4'
] as const;

const RESERVED_FEATURE_KEYS = new Set([
	'id',
	'name',
	'label',
	'subtitle',
	'category',
	'color',
	'shape',
	'size',
	'ring',
	'polygon_mode',
	'dashed',
	'osm',
	'url',
	'details'
]);

const NOISE_PLAIN_KEYS = new Set([
	'OBJECTID',
	'GLOBALID',
	'GlobalID',
	'FID',
	'Shape_Length',
	'Shape_Area'
]);

const NAME_FALLBACK_KEYS = [
	'name',
	'NAME',
	'Name',
	'title',
	'TITLE',
	'ROUTE',
	'route',
	'label',
	'ref',
	'id'
];

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNonEmptyString(v: unknown): string | undefined {
	if (typeof v === 'string') {
		const trimmed = v.trim();
		return trimmed.length > 0 ? trimmed : undefined;
	}
	if (typeof v === 'number' && Number.isFinite(v)) {
		return String(v);
	}
	return undefined;
}

function normalizeShape(v: unknown): MarkerShape {
	if (v === 'diamond' || v === 'square') return v;
	return 'circle';
}

function normalizeSize(v: unknown): FeatureSize {
	if (v === 'sm' || v === 'lg') return v;
	return 'md';
}

function normalizePolygonMode(v: unknown, fallback: PolygonMode): PolygonMode {
	if (v === 'territory' || v === 'corridor') return v;
	return fallback;
}

function prettifyKey(key: string): string {
	return key
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.trim()
		.replace(/^\w/, (c) => c.toUpperCase());
}

function formatDetailValue(v: unknown): string | null {
	if (v === null || v === undefined) return null;
	if (typeof v === 'boolean') return v ? 'Yes' : 'No';
	if (typeof v === 'number') {
		if (!Number.isFinite(v)) return null;
		return String(v);
	}
	const s = String(v).trim();
	return s.length > 0 ? s : null;
}

export function prettifyFileName(fileName: string): string {
	const base = fileName.replace(/\.(geo)?json$/i, '').trim();
	if (!base) return 'Dataset';
	return base
		.replace(/[_-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function extendBboxWithPosition(bbox: DatasetBbox, pos: Position): void {
	const lng = pos[0];
	const lat = pos[1];
	if (typeof lng !== 'number' || typeof lat !== 'number') return;
	if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
	if (lng < bbox[0]) bbox[0] = lng;
	if (lat < bbox[1]) bbox[1] = lat;
	if (lng > bbox[2]) bbox[2] = lng;
	if (lat > bbox[3]) bbox[3] = lat;
}

function extendBboxWithCoords(bbox: DatasetBbox, coords: unknown): void {
	if (!Array.isArray(coords) || coords.length === 0) return;
	if (typeof coords[0] === 'number') {
		extendBboxWithPosition(bbox, coords as Position);
		return;
	}
	for (const child of coords) {
		extendBboxWithCoords(bbox, child);
	}
}

function extendBboxWithGeometry(bbox: DatasetBbox, geom: Geometry | null | undefined): void {
	if (!geom) return;
	if (geom.type === 'GeometryCollection') {
		for (const g of geom.geometries) {
			extendBboxWithGeometry(bbox, g);
		}
		return;
	}
	extendBboxWithCoords(bbox, geom.coordinates);
}

function geometryKinds(geom: Geometry | null | undefined): {
	point: boolean;
	line: boolean;
	polygon: boolean;
} {
	if (!geom) return { point: false, line: false, polygon: false };
	switch (geom.type) {
		case 'Point':
		case 'MultiPoint':
			return { point: true, line: false, polygon: false };
		case 'LineString':
		case 'MultiLineString':
			return { point: false, line: true, polygon: false };
		case 'Polygon':
		case 'MultiPolygon':
			return { point: false, line: false, polygon: true };
		case 'GeometryCollection': {
			let point = false;
			let line = false;
			let polygon = false;
			for (const g of geom.geometries) {
				const k = geometryKinds(g);
				point ||= k.point;
				line ||= k.line;
				polygon ||= k.polygon;
			}
			return { point, line, polygon };
		}
	}
}

export function unionDatasetBboxes(bboxes: readonly (DatasetBbox | null)[]): DatasetBbox | null {
	let minLng = Infinity;
	let minLat = Infinity;
	let maxLng = -Infinity;
	let maxLat = -Infinity;
	for (const b of bboxes) {
		if (!b) continue;
		if (b[0] < minLng) minLng = b[0];
		if (b[1] < minLat) minLat = b[1];
		if (b[2] > maxLng) maxLng = b[2];
		if (b[3] > maxLat) maxLat = b[3];
	}
	if (!Number.isFinite(minLng)) return null;
	return [minLng, minLat, maxLng, maxLat];
}

function parseOsmRef(raw: unknown): { type: 'node' | 'way' | 'relation'; id: string } | undefined {
	if (typeof raw !== 'string') return undefined;
	const match = /^(node|way|relation)\/(\d+)$/i.exec(raw.trim());
	if (!match) return undefined;
	return {
		type: match[1].toLowerCase() as 'node' | 'way' | 'relation',
		id: match[2]
	};
}

function buildDetailEntries(
	rawProps: Record<string, unknown>,
	hasOhmsmMeta: boolean
): [string, string][] {
	const entries: [string, string][] = [];
	if (isRecord(rawProps.details)) {
		for (const [k, v] of Object.entries(rawProps.details)) {
			const formatted = formatDetailValue(v);
			if (formatted !== null) {
				entries.push([k, formatted]);
			}
		}
		return entries;
	}

	if (hasOhmsmMeta) {
		// Standardized file without explicit details: show category if present
		const cat = asNonEmptyString(rawProps.category);
		if (cat) entries.push(['Category', cat]);
		return entries;
	}

	// Plain GeoJSON fallback: expose human-readable scalar properties
	for (const [k, v] of Object.entries(rawProps)) {
		if (RESERVED_FEATURE_KEYS.has(k) || NOISE_PLAIN_KEYS.has(k) || k.startsWith('_')) continue;
		if (isRecord(v) || Array.isArray(v)) continue;
		const formatted = formatDetailValue(v);
		if (formatted !== null) {
			entries.push([prettifyKey(k), formatted]);
		}
	}
	return entries;
}

function inferFeatureName(
	rawProps: Record<string, unknown>,
	featureId: unknown,
	fallback: string
): string {
	for (const key of NAME_FALLBACK_KEYS) {
		const val = asNonEmptyString(rawProps[key]);
		if (val) return val;
	}
	const fid = asNonEmptyString(featureId);
	if (fid) return `${fallback} #${fid}`;
	return fallback;
}

let nextDatasetSeq = 1;

export function parseDataViewerGeoJson(
	raw: unknown,
	fileName: string,
	colorIndex = 0
): LoadedDataset {
	if (!isRecord(raw)) {
		throw new Error('File must contain a JSON object.');
	}

	let rawFeatures: unknown[];
	let meta: OhmsmDatasetMeta | undefined;

	if (raw.type === 'FeatureCollection' && Array.isArray(raw.features)) {
		rawFeatures = raw.features;
		if (isRecord(raw.ohmsm)) {
			meta = raw.ohmsm as OhmsmDatasetMeta;
		}
	} else if (raw.type === 'Feature' && isRecord(raw.geometry)) {
		rawFeatures = [raw];
	} else {
		throw new Error('Expected a GeoJSON FeatureCollection or Feature.');
	}

	const validFeatures: Feature[] = [];
	for (const item of rawFeatures) {
		if (isRecord(item) && item.type === 'Feature' && isRecord(item.geometry)) {
			validFeatures.push(item as unknown as Feature);
		}
	}

	if (validFeatures.length === 0) {
		throw new Error('GeoJSON contains no features with geometry.');
	}

	const datasetId = `dv-${nextDatasetSeq++}`;
	const datasetName = asNonEmptyString(meta?.name) ?? prettifyFileName(fileName);
	const description = asNonEmptyString(meta?.description);
	const source = asNonEmptyString(meta?.source);
	const fallbackColor =
		asNonEmptyString(meta?.style?.color) ??
		DATA_VIEWER_FALLBACK_COLORS[colorIndex % DATA_VIEWER_FALLBACK_COLORS.length];
	const defaultPolygonMode: PolygonMode = meta?.style?.polygon_mode ?? 'territory';
	const defaultDashed = meta?.style?.dashed === true;
	const labelMinZoom =
		typeof meta?.style?.label_min_zoom === 'number' && Number.isFinite(meta.style.label_min_zoom)
			? meta.style.label_min_zoom
			: 11;

	const rawColorModes = Array.isArray(meta?.color_modes) ? meta.color_modes : [];
	const colorModes: NormalizedColorMode[] = rawColorModes
		.filter(
			(m): m is OhmsmColorModeSpec =>
				isRecord(m) && typeof m.id === 'string' && typeof m.label === 'string'
		)
		.map((m) => ({
			id: m.id,
			label: m.label,
			type: m.type === 'direct' ? 'direct' : 'category',
			property: asNonEmptyString(m.property) ?? (m.type === 'direct' ? 'color' : 'category'),
			palette: isRecord(m.palette)
				? Object.fromEntries(
						Object.entries(m.palette).filter(([, v]) => typeof v === 'string') as [string, string][]
					)
				: {},
			shapes: isRecord(m.shapes)
				? Object.fromEntries(
						Object.entries(m.shapes).filter(
							([, v]) => v === 'circle' || v === 'diamond' || v === 'square' || v === 'line'
						) as [string, SwatchShape][]
					)
				: {},
			labels: isRecord(m.labels)
				? Object.fromEntries(
						Object.entries(m.labels).filter(([, v]) => typeof v === 'string') as [string, string][]
					)
				: {},
			defaultColor: asNonEmptyString(m.default_color) ?? fallbackColor,
			labelSuffixProperty: asNonEmptyString(m.label_suffix_property),
			counts: {}
		}));

	const defaultColorModeId =
		asNonEmptyString(meta?.default_color_mode) ?? colorModes[0]?.id ?? 'default';

	const rawFilters = Array.isArray(meta?.filters) ? meta.filters : [];
	const filters: NormalizedFilterSpec[] = rawFilters
		.filter(
			(f): f is OhmsmFilterSpec =>
				isRecord(f) &&
				typeof f.id === 'string' &&
				typeof f.label === 'string' &&
				typeof f.property === 'string' &&
				(typeof f.equals === 'string' ||
					typeof f.equals === 'number' ||
					typeof f.equals === 'boolean')
		)
		.map((f) => ({
			id: f.id,
			label: f.label,
			property: f.property,
			equals: f.equals,
			matchCount: 0
		}));

	// Track which scalar property keys are referenced by color modes or filters
	const preservedKeys = new Set<string>();
	for (const cm of colorModes) {
		preservedKeys.add(cm.property);
		if (cm.labelSuffixProperty) preservedKeys.add(cm.labelSuffixProperty);
	}
	for (const fl of filters) {
		preservedKeys.add(fl.property);
	}

	const bbox: DatasetBbox = [Infinity, Infinity, -Infinity, -Infinity];
	let hasPoints = false;
	let hasLines = false;
	let hasPolygons = false;
	const hasOhmsmMeta = meta !== undefined;

	const normalizedFeatures: Feature[] = validFeatures.map((feat, idx) => {
		const rawProps = isRecord(feat.properties) ? feat.properties : {};
		extendBboxWithGeometry(bbox, feat.geometry);
		const kinds = geometryKinds(feat.geometry);
		hasPoints ||= kinds.point;
		hasLines ||= kinds.line;
		hasPolygons ||= kinds.polygon;

		const groupId = asNonEmptyString(rawProps.id) ?? asNonEmptyString(feat.id) ?? String(idx);
		const name = inferFeatureName(rawProps, feat.id, datasetName);
		const label = asNonEmptyString(rawProps.label) ?? name;
		const subtitle = asNonEmptyString(rawProps.subtitle);
		const category = asNonEmptyString(rawProps.category);
		const color = asNonEmptyString(rawProps.color) ?? fallbackColor;
		const shape = normalizeShape(rawProps.shape);
		const size = normalizeSize(rawProps.size);
		const ring = rawProps.ring === true;
		const polygonMode = normalizePolygonMode(rawProps.polygon_mode, defaultPolygonMode);
		const dashed = typeof rawProps.dashed === 'boolean' ? rawProps.dashed : defaultDashed;
		const osm = asNonEmptyString(rawProps.osm);
		const url = asNonEmptyString(rawProps.url);
		const detailEntries = buildDetailEntries(rawProps, hasOhmsmMeta);

		const props: Record<string, unknown> = {
			_dv_dataset_id: datasetId,
			_dv_dataset_name: datasetName,
			_dv_group: groupId,
			_dv_name: name,
			_dv_label: label,
			_dv_color: color,
			_dv_shape: shape,
			_dv_size: size,
			_dv_ring: ring,
			_dv_polygon_mode: polygonMode,
			_dv_dashed: dashed,
			_dv_details: JSON.stringify(detailEntries)
		};
		if (subtitle) props._dv_subtitle = subtitle;
		if (category) props._dv_category = category;
		if (osm) props._dv_osm = osm;
		if (url) props._dv_url = url;

		// Preserve referenced properties (without clobbering _dv_* or osm_id/osm_type)
		for (const key of preservedKeys) {
			if (key.startsWith('_dv_') || key === 'osm_id' || key === 'osm_type') continue;
			const val = rawProps[key];
			if (val !== undefined && val !== null) {
				props[key] = val;
			}
		}

		// Accumulate category counts for category color modes
		for (const cm of colorModes) {
			if (cm.type !== 'category') continue;
			const rawVal = rawProps[cm.property];
			const val = asNonEmptyString(rawVal);
			if (val) {
				cm.counts[val] = (cm.counts[val] ?? 0) + 1;
			}
		}

		// Accumulate filter match counts
		for (const fl of filters) {
			if (rawProps[fl.property] === fl.equals) {
				fl.matchCount += 1;
			}
		}

		return {
			type: 'Feature',
			geometry: feat.geometry,
			properties: props
		};
	});

	const finalBbox: DatasetBbox | null = Number.isFinite(bbox[0]) ? bbox : null;

	return {
		id: datasetId,
		fileName,
		name: datasetName,
		description,
		source,
		visible: true,
		featureCount: normalizedFeatures.length,
		bbox: finalBbox,
		defaultColor: fallbackColor,
		defaultColorModeId,
		colorModes,
		filters,
		labelMinZoom,
		hasPoints,
		hasLines,
		hasPolygons,
		geojson: {
			type: 'FeatureCollection',
			features: normalizedFeatures
		}
	};
}

export function resolveDatasetColorMode(
	dataset: LoadedDataset,
	globalColorModeId: string | null
): NormalizedColorMode | null {
	if (dataset.colorModes.length === 0) return null;
	if (globalColorModeId) {
		const match = dataset.colorModes.find((m) => m.id === globalColorModeId);
		if (match) return match;
	}
	return (
		dataset.colorModes.find((m) => m.id === dataset.defaultColorModeId) ??
		dataset.colorModes[0] ??
		null
	);
}

/**
 * Merges declared color modes across visible datasets by mode `id`,
 * preserving category palette order and summing live feature counts.
 */
export function collectGlobalColorModes(
	datasets: readonly LoadedDataset[]
): GlobalColorModeSummary[] {
	const visible = datasets.filter((d) => d.visible);
	const byId = new Map<
		string,
		{
			id: string;
			label: string;
			type: 'direct' | 'category';
			paletteOrder: string[];
			catMeta: Map<string, { label: string; color: string; shape: SwatchShape; count: number }>;
		}
	>();

	for (const ds of visible) {
		for (const mode of ds.colorModes) {
			let entry = byId.get(mode.id);
			if (!entry) {
				entry = {
					id: mode.id,
					label: mode.label,
					type: mode.type,
					paletteOrder: [],
					catMeta: new Map()
				};
				byId.set(mode.id, entry);
			}
			if (mode.type === 'category') {
				const defaultShape: SwatchShape =
					ds.hasPoints && !ds.hasLines && !ds.hasPolygons ? 'circle' : 'line';
				const orderedKeys = [
					...Object.keys(mode.palette),
					...Object.keys(mode.counts).filter((k) => !(k in mode.palette))
				];
				for (const key of orderedKeys) {
					const count = mode.counts[key] ?? 0;
					const existing = entry.catMeta.get(key);
					if (!existing) {
						entry.paletteOrder.push(key);
						entry.catMeta.set(key, {
							label: mode.labels[key] ?? key,
							color: mode.palette[key] ?? mode.defaultColor,
							shape: mode.shapes[key] ?? defaultShape,
							count
						});
					} else {
						existing.count += count;
					}
				}
			}
		}
	}

	return Array.from(byId.values()).map((entry) => ({
		id: entry.id,
		label: entry.label,
		type: entry.type,
		categories: entry.paletteOrder
			.map((key) => {
				const meta = entry.catMeta.get(key);
				if (!meta || meta.count === 0) return null;
				return { key, ...meta };
			})
			.filter((c): c is NonNullable<typeof c> => c !== null)
	}));
}

export function collectGlobalFilters(datasets: readonly LoadedDataset[]): GlobalFilterSummary[] {
	const visible = datasets.filter((d) => d.visible);
	const byId = new Map<string, GlobalFilterSummary>();
	for (const ds of visible) {
		for (const f of ds.filters) {
			const existing = byId.get(f.id);
			if (!existing) {
				byId.set(f.id, { id: f.id, label: f.label, matchCount: f.matchCount });
			} else {
				existing.matchCount += f.matchCount;
			}
		}
	}
	return Array.from(byId.values());
}

export function isDataViewerFeature(props: Record<string, unknown>): boolean {
	return typeof props._dv_dataset_id === 'string' && props._dv_dataset_id.length > 0;
}

export function parseDataViewerFeature(
	props: Record<string, unknown>
): ParsedDataViewerFeature | null {
	const datasetId = asNonEmptyString(props._dv_dataset_id);
	if (!datasetId) return null;
	const datasetName = asNonEmptyString(props._dv_dataset_name) ?? 'Dataset';
	const groupId = asNonEmptyString(props._dv_group) ?? '';
	const title = asNonEmptyString(props._dv_name) ?? datasetName;
	const subtitle = asNonEmptyString(props._dv_subtitle);
	const osm = parseOsmRef(props._dv_osm);
	const url = asNonEmptyString(props._dv_url);

	const rows: { label: string; value: string }[] = [];
	const rawDetails = props._dv_details;
	if (typeof rawDetails === 'string') {
		try {
			const parsed = JSON.parse(rawDetails);
			if (Array.isArray(parsed)) {
				for (const item of parsed) {
					if (Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') {
						rows.push({ label: item[0], value: item[1] });
					}
				}
			}
		} catch {
			// Ignore malformed details JSON
		}
	}

	return {
		datasetId,
		datasetName,
		groupId,
		groupKey: `${datasetId}::${groupId}`,
		title,
		subtitle,
		osm,
		url,
		rows
	};
}
