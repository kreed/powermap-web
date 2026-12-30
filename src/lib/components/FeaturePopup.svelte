<script module lang="ts">
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import { GRAPH_OVERLAY_INTERACTIVE_LAYERS } from '#lib/graph-overlay.js';

export interface InspectedFeature {
	props: Record<string, unknown>;
	lngLat: [number, number];
}

/**
 * Wires hover cursor feedback and click-to-inspect feature selection onto a
 * MapLibre map, deduplicating overlapping layer hits for the same OSM object
 * (e.g. parallel line tracks or substation point + polygon) by keeping the
 * representation with richer properties.
 */
const HOVER_QUERY_MIN_INTERVAL_MS = 32;

export function attachFeatureInspector(
	map: MapLibreMap,
	getLayerIds: () => readonly string[],
	onSelect: (features: InspectedFeature[]) => void
): void {
	let cachedInputIds: readonly string[] | null = null;
	let cachedPresentLayers: string[] = [];
	let cachedOverlayLayers: string[] | null = null;
	let styleDirty = true;

	const invalidateLayerCache = () => {
		styleDirty = true;
		cachedOverlayLayers = null;
	};
	map.on('styledata', invalidateLayerCache);

	const activeLayers = (): string[] => {
		const ids = getLayerIds();
		if (!styleDirty && ids === cachedInputIds) {
			return cachedPresentLayers;
		}
		cachedInputIds = ids;
		cachedPresentLayers = ids.filter((id) => map.getLayer(id));
		styleDirty = false;
		return cachedPresentLayers;
	};

	const hitsGraphOverlay = (point: MapMouseEvent['point']): boolean => {
		if (cachedOverlayLayers === null) {
			cachedOverlayLayers = GRAPH_OVERLAY_INTERACTIVE_LAYERS.filter((id) => map.getLayer(id));
		}
		return (
			cachedOverlayLayers.length > 0 &&
			map.queryRenderedFeatures(point, { layers: cachedOverlayLayers }).length > 0
		);
	};

	let lastCursor = '';
	const setCursor = (next: string) => {
		if (next === lastCursor) return;
		lastCursor = next;
		map.getCanvas().style.cursor = next;
	};

	let pendingPoint: MapMouseEvent['point'] | null = null;
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	let hoverRafId: number | undefined;
	let lastHoverQueryMs = 0;

	const cancelPendingHover = () => {
		pendingPoint = null;
		if (hoverTimer !== undefined) {
			clearTimeout(hoverTimer);
			hoverTimer = undefined;
		}
		if (hoverRafId !== undefined) {
			cancelAnimationFrame(hoverRafId);
			hoverRafId = undefined;
		}
	};

	const runHoverCheck = () => {
		hoverRafId = undefined;
		const pt = pendingPoint;
		pendingPoint = null;
		if (!pt || map.isMoving()) return;
		lastHoverQueryMs = performance.now();

		if (hitsGraphOverlay(pt)) {
			setCursor('pointer');
			return;
		}
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) {
			setCursor('');
			return;
		}
		const features = map.queryRenderedFeatures(pt, { layers: presentLayers });
		setCursor(features.length ? 'pointer' : '');
	};

	const scheduleHoverCheck = () => {
		if (hoverRafId !== undefined || hoverTimer !== undefined) return;
		const waitMs = HOVER_QUERY_MIN_INTERVAL_MS - (performance.now() - lastHoverQueryMs);
		if (waitMs > 0) {
			hoverTimer = setTimeout(() => {
				hoverTimer = undefined;
				if (pendingPoint !== null) {
					hoverRafId = requestAnimationFrame(runHoverCheck);
				}
			}, waitMs);
		} else {
			hoverRafId = requestAnimationFrame(runHoverCheck);
		}
	};

	map.on('mousemove', (e: MapMouseEvent) => {
		if (map.isMoving()) return;
		pendingPoint = e.point;
		scheduleHoverCheck();
	});

	map.on('movestart', () => {
		cancelPendingHover();
		setCursor('');
	});

	map.on('mouseout', () => {
		cancelPendingHover();
		setCursor('');
	});

	map.on('remove', () => {
		cancelPendingHover();
		map.off('styledata', invalidateLayerCache);
	});

	map.on('click', (e: MapMouseEvent) => {
		if (hitsGraphOverlay(e.point)) return;
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			onSelect([]);
			return;
		}

		const byKey = new Map<string, InspectedFeature>();
		for (const f of features) {
			const rawProperties = (f.properties ?? {}) as Record<string, unknown>;
			const isSeamLayer = f.layer.id === 'grid_seam_point' || f.layer.id === 'grid_seam_line';
			const properties = isSeamLayer ? { ...rawProperties, kind: 'grid_seam' } : rawProperties;
			const key = isSeamLayer
				? `seam:${properties.seed_a ?? ''}:${properties.seed_b ?? ''}:${properties.corridor_idx ?? 0}:${properties.hop_idx ?? 0}`
				: properties._dv_dataset_id
					? `dv:${properties._dv_dataset_id}:${properties._dv_group ?? properties._dv_name ?? f.layer.id}`
					: properties.osm_id
						? `${properties.osm_type ?? 'W'}:${properties.osm_id}`
						: `${f.layer.id}:${properties.kind ?? ''}:${properties.name ?? ''}`;
			const existing = byKey.get(key);
			if (!existing || Object.keys(properties).length > Object.keys(existing.props).length) {
				byKey.set(key, {
					props: properties,
					lngLat: [e.lngLat.lng, e.lngLat.lat]
				});
			}
		}
		onSelect(Array.from(byKey.values()));
	});
}
</script>

<script lang="ts">
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	ChevronDown,
	ChevronRight,
	ExternalLink,
	Filter,
	GitCommitHorizontal,
	Maximize2,
	X
} from '@lucide/svelte';
import { mode } from 'mode-watcher';
import type { Snippet } from 'svelte';
import {
	type AnomalyKind,
	anomalyKindLabel,
	type CircuitAnomaly,
	type CircuitBbox,
	type CircuitEdge,
	type CircuitSummary,
	circuitDescription,
	circuitSubtext,
	edgeDisplayLabel,
	edgeLinkKindLabel,
	extractSolvedCircuitId,
	formatCircuitKm,
	formatCircuitLengthFull,
	formatCircuitSubstations,
	groupCircuitsByBusSection,
	isBoundaryEdge,
	isQaWarningProps,
	isSolvedCircuitProps,
	isSubstationBus,
	isSuspiciousEdge,
	nonBridgingReasonLabel,
	parseCircuitAnomalies,
	parseCircuitBbox,
	parseCircuitEdges,
	parseCircuitSubstations,
	parseCircuitSummaries,
	parseQaWayIds,
	parseSubstationSolver,
	qaAnomalyInfo,
	sortCircuitEdges,
	sortLineCircuits,
	substationNoBusReason,
	substationStrategyInfo,
	ungriddedReasonLabel,
	unionCircuitBboxes
} from '#lib/circuits.js';
import {
	isDataViewerFeature,
	type ParsedDataViewerFeature,
	parseDataViewerFeature
} from '#lib/data-viewer.js';
import {
	type GridSeamSummary,
	josmRemoteUrl,
	otherCollidingSeeds,
	parseCollidingSeeds,
	parseFeatureGridIds,
	parseGridSeams,
	seamElementKindLabel,
	seamReasonLabel
} from '#lib/grids.js';
import {
	loadPersistedSubstationTab,
	type SubstationTab, 
	savePersistedSubstationTab
} from '#lib/location.js';
import { resolveRefUrl } from '#lib/ref-links.js';
import { parseVoltageTextTokens, voltageTextColor } from '#lib/style/palette.js';

interface Props {
	features: InspectedFeature[];
	onClose: () => void;
	showComputed?: boolean;
	activeGridIds?: readonly string[];
	onIsolateGrid?: (gridId: string) => void;
	onViewCircuits?: (
		circuits: readonly CircuitSummary[],
		parentProps?: Record<string, unknown>
	) => void;
	onOpenSubstation?: (osmType: string, osmId: number, bbox?: CircuitBbox | null) => void;
	onLocateConnection?: (edge: CircuitEdge) => void;
	onFocusConnection?: (edge: CircuitEdge) => void;
	onHoverJunctionEdge?: (edge: CircuitEdge | null) => void;
	onOpenQaWarning?: (
		anom: CircuitAnomaly,
		parentLabel?: string,
		parentCircuitId?: number
	) => void;
	onHoverCircuitId?: (circuitId: number | null) => void;
	onJumpToSeam?: (seam: GridSeamSummary) => void;
	onBack?: () => void;
	onZoomToBbox?: (bbox: CircuitBbox) => void;
	onFocusFeature?: (feature: InspectedFeature) => void;
}

let {
	features,
	onClose,
	showComputed = false,
	activeGridIds = [],
	onIsolateGrid,
	onViewCircuits,
	onOpenSubstation,
	onLocateConnection,
	onFocusConnection,
	onHoverJunctionEdge,
	onOpenQaWarning,
	onHoverCircuitId,
	onJumpToSeam,
	onBack,
	onZoomToBbox,
	onFocusFeature
}: Props = $props();

const isDarkUi = $derived(mode.current === 'dark');

let barriersOpen = $state<Record<number, boolean>>({});
let subTab = $state<SubstationTab>(loadPersistedSubstationTab());

function selectSubTab(next: SubstationTab) {
	subTab = next;
	savePersistedSubstationTab(next);
}

$effect(() => {
	features;
	barriersOpen = {};
});

const allCircuits = $derived(
	features.length > 0 && features.every((f) => isSolvedCircuitProps(f.props))
);
const multiCircuitHeader = $derived.by(() => {
	if (!allCircuits) return `${features.length} features`;
	const hasMapped = features.some((f) => f.props.is_synthetic !== true);
	const hasPath = features.some((f) => f.props.is_synthetic === true);
	if (hasMapped && hasPath) return `${features.length} circuits & paths`;
	return hasPath ? `${features.length} paths` : `${features.length} circuits`;
});
const multiCircuitBbox = $derived(
	allCircuits && features.length > 1
		? unionCircuitBboxes(
				features
					.map((f) => parseCircuitBbox(f.props.bbox))
					.filter((b): b is CircuitBbox => b !== null)
			)
		: null
);

function isSeamProps(p: Record<string, unknown>): boolean {
	return p.kind === 'grid_seam';
}

function osmTypePath(osmType: unknown): string {
	if (osmType === 'N') return 'node';
	if (osmType === 'R') return 'relation';
	return 'way';
}

function prettyKind(raw: unknown): string {
	return String(raw || 'power')
		.replace(/[_:]/g, ' ')
		.replace(/^\w/, (c) => c.toUpperCase());
}

const COMPENSATOR_LABELS: Record<string, string> = {
	filter: 'Harmonic filter',
	static_var: 'Static VAR compensator',
	statcom: 'STATCOM',
	sssc: 'SSSC',
	mscdn: 'MSCDN'
};

function prettyCompensator(raw: unknown): string {
	return String(raw)
		.split(';')
		.map((part) => {
			const trimmed = part.trim();
			const lower = trimmed.toLowerCase();
			if (!trimmed || lower === 'yes') return '';
			return COMPENSATOR_LABELS[lower] ?? prettyKind(trimmed);
		})
		.filter(Boolean)
		.join('; ');
}

function featureTitle(p: Record<string, unknown>): string {
	if (isQaWarningProps(p)) {
		const k = (typeof p.qa_kind === 'string' ? p.qa_kind : 'voltage_mismatch') as AnomalyKind;
		return qaAnomalyInfo(k).title;
	}
	if (isSeamProps(p)) {
		if (p.label) return String(p.label);
		return 'Grid overlap seam';
	}
	if (p.kind === 'substation_bus') {
		const bi = Number(p.bus_index);
		const bc = Number(p.bus_count);
		if (Number.isFinite(bc) && bc > 1 && Number.isFinite(bi) && bi > 0) {
			return `Internal path ${bi} of ${bc}`;
		}
		return 'Internal path';
	}
	if (p.name) return String(p.name);
	if (p.kind === 'circuit') {
		if (p.ref) return String(p.ref);
		const subs = parseCircuitSubstations(p.substations);
		if (subs.length > 0) return formatCircuitSubstations(subs);
		return p.is_synthetic === true ? 'Path' : 'Power circuit';
	}
	if (p.compensator) {
		const comp = prettyCompensator(p.compensator);
		if (comp) return comp;
	}
	if (p.line_subtype) return prettyKind(p.line_subtype);
	return prettyKind(p.kind);
}

function wikipediaUrl(raw: string): string | null {
	const [lang, ...rest] = raw.trim().split(':');
	const page = rest.join(':').trim();
	if (!lang || !page) return null;
	return `https://${encodeURIComponent(lang)}.wikipedia.org/wiki/${encodeURIComponent(page)}`;
}

function wikidataUrl(qid: string): string {
	return `https://www.wikidata.org/wiki/${encodeURIComponent(qid)}`;
}

function websiteUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
		const url = new URL(hasScheme ? trimmed : `https://${trimmed}`);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

interface FeatureRow {
	label: string;
	value: string;
	links?: { label: string; href: string }[];
	/** When true, renders `value` followed by `links` instead of replacing `value`. */
	appendLinks?: boolean;
}

interface FeatureLink {
	label: string;
	href: string;
	primary?: boolean;
}

function operatorRow(operatorRaw: unknown, wikidataRaw: unknown): FeatureRow | null {
	const operator = operatorRaw ? String(operatorRaw).trim() : '';
	if (!operator) return null;
	const qid = wikidataRaw ? String(wikidataRaw).trim() : '';
	if (qid && !operator.includes(';') && !qid.includes(';')) {
		return {
			label: 'Operator',
			value: operator,
			links: [{ label: operator, href: wikidataUrl(qid) }]
		};
	}
	return { label: 'Operator', value: operator };
}

function parseRefs(raw: unknown): Record<string, string> {
	if (!raw) return {};
	if (typeof raw === 'object') {
		return Object.fromEntries(
			Object.entries(raw as Record<string, unknown>)
				.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
				.map(([k, v]) => [k, String(v).trim()])
		);
	}
	if (typeof raw === 'string') {
		try {
			const parsed = JSON.parse(raw) as Record<string, unknown>;
			if (parsed && typeof parsed === 'object') {
				return parseRefs(parsed);
			}
		} catch {
			return {};
		}
	}
	return {};
}

function featureRows(p: Record<string, unknown>): FeatureRow[] {
	if (isSeamProps(p)) {
		const list: FeatureRow[] = [];
		list.push({ label: 'Type', value: 'Grid overlap seam' });
		if (p.seed_a && p.seed_b) {
			list.push({ label: 'Colliding seeds', value: `${p.seed_a} ↔ ${p.seed_b}` });
		}
		if (p.element_kind) {
			list.push({ label: 'Suspect', value: seamElementKindLabel(String(p.element_kind)) });
		}
		if (p.reason) {
			list.push({ label: 'Reason', value: seamReasonLabel(String(p.reason)) });
		}
		const cid = Number(p.circuit_id);
		if (Number.isFinite(cid) && cid !== 0) {
			list.push({
				label: cid > 0 ? 'Circuit' : 'Path',
				value: cid > 0 ? `OSM relation #${cid}` : 'Inferred path'
			});
		}
		return list;
	}

	if (isQaWarningProps(p)) {
		return [];
	}

	const list: FeatureRow[] = [];
	if (p.kind && p.kind !== 'substation_bus') {
		const typeValue =
			p.kind === 'circuit'
				? p.is_synthetic === true
					? 'Path'
					: 'Power circuit'
				: prettyKind(p.kind);
		list.push({ label: 'Type', value: typeValue });
	}
	if (p.line_subtype) list.push({ label: 'Line type', value: prettyKind(p.line_subtype) });
	if (p.line_management) {
		const lm = String(p.line_management).trim().toLowerCase();
		list.push({
			label: 'Line management',
			value: lm === 'cross' ? 'Crossing (non-connecting)' : prettyKind(p.line_management)
		});
	}
	if (p.substation) list.push({ label: 'Substation', value: prettyKind(p.substation) });
	if (p.transformer && String(p.transformer).toLowerCase() !== 'yes') {
		list.push({ label: 'Transformer', value: prettyKind(p.transformer) });
	}
	if (p.switch && String(p.switch).toLowerCase() !== 'yes') {
		list.push({ label: 'Switch', value: prettyKind(p.switch) });
	}
	if (p.compensator) {
		const comp = prettyCompensator(p.compensator);
		if (comp) list.push({ label: 'Compensator', value: comp });
	}
	if (p.rating) list.push({ label: 'Rating', value: String(p.rating) });
	if (p.is_dc === true) {
		list.push({ label: 'Frequency', value: 'DC (0 Hz)' });
	} else if (p.frequency) {
		list.push({ label: 'Frequency', value: `${p.frequency} Hz` });
	}
	if (p.fuel) list.push({ label: 'Fuel', value: prettyKind(p.fuel) });
	if (p.capacity_pretty) list.push({ label: 'Capacity', value: String(p.capacity_pretty) });
	if (p.circuits) list.push({ label: 'Circuits', value: String(p.circuits) });
	if (p.cables) list.push({ label: 'Cables', value: String(p.cables) });
	const operator = operatorRow(p.operator, p.operator_wikidata);
	if (operator) list.push(operator);
	if (p.ref) list.push({ label: 'Ref', value: String(p.ref) });
	for (const [suffix, val] of Object.entries(parseRefs(p.refs)).sort(([a], [b]) =>
		a.localeCompare(b)
	)) {
		const ids = val
			.split(';')
			.map((s) => s.trim())
			.filter(Boolean);
		const links = ids
			.map((id) => {
				const href = resolveRefUrl(suffix, id);
				return href ? { label: id, href } : null;
			})
			.filter((x): x is { label: string; href: string } => x !== null);

		if (links.length > 0) {
			list.push({ label: `Ref (${suffix})`, value: val, links });
		} else {
			list.push({ label: `Ref (${suffix})`, value: val });
		}
	}
	if (p.location) list.push({ label: 'Location', value: prettyKind(p.location) });
	if (typeof p.length_km === 'number' && p.length_km > 0) {
		list.push({ label: 'Length', value: formatCircuitLengthFull(p.length_km) });
	}
	const substations = parseCircuitSubstations(p.substations);
	if (substations.length > 0 && p.kind !== 'substation_bus') {
		list.push({
			label: substations.length === 1 ? 'Substation' : 'Substations',
			value: formatCircuitSubstations(substations)
		});
	}
	if (p.start_date) list.push({ label: 'Start date', value: String(p.start_date) });
	if (typeof p.transmission_system === 'string' && p.transmission_system.trim()) {
		list.push({ label: 'Transmission system', value: prettyKind(p.transmission_system) });
	}
	if (typeof p.jumper === 'string' && p.jumper.trim()) {
		list.push({ label: 'Jumper', value: prettyKind(p.jumper) });
	} else if (
		p.normally_open === true &&
		(p.kind === 'tower' ||
			p.kind === 'pole' ||
			p.kind === 'portal' ||
			p.kind === 'insulator')
	) {
		list.push({ label: 'Jumper', value: 'No' });
	} else if (p.non_bridging === true) {
		const nbNodeId = Number(p.non_bridging_via_node_id);
		if (showComputed && Number.isFinite(nbNodeId) && nbNodeId > 0) {
			list.push({
				label: 'Grid status',
				value: nonBridgingReasonLabel(p.non_bridging_reason),
				links: [
					{
						label: `node #${nbNodeId}`,
						href: `https://www.openstreetmap.org/node/${nbNodeId}`
					}
				],
				appendLinks: true
			});
		} else {
			list.push({
				label: 'Grid status',
				value: nonBridgingReasonLabel(p.non_bridging_reason)
			});
		}
	} else if (p.normally_open === true) {
		list.push({ label: 'Status', value: 'Normally open' });
	}
	if (p.construction === true) list.push({ label: 'Status', value: 'Under construction' });
	if (p.disused === true) list.push({ label: 'Status', value: 'Disused' });
	const parsedAnoms = showComputed ? parseCircuitAnomalies(p.circuit_anomalies) : [];
	if (
		showComputed &&
		parsedAnoms.length === 0 &&
		typeof p.anomaly_count === 'number' &&
		p.anomaly_count > 0
	) {
		list.push({
			label: 'Anomalies',
			value: `${p.anomaly_count} internal junction ${p.anomaly_count === 1 ? 'warning' : 'warnings'}`
		});
	}
	return list;
}

function dataViewerLinks(dv: ParsedDataViewerFeature): FeatureLink[] {
	const links: FeatureLink[] = [];
	if (dv.osm) {
		links.push({
			label: `OSM #${dv.osm.id}`,
			href: `https://www.openstreetmap.org/${dv.osm.type}/${dv.osm.id}`,
			primary: true
		});
	}
	if (dv.url) {
		const href = websiteUrl(dv.url);
		if (href) links.push({ label: 'Link', href });
	}
	return links;
}

function featureLinks(p: Record<string, unknown>, lngLat: [number, number]): FeatureLink[] {
	const links: FeatureLink[] = [];
	if (isQaWarningProps(p)) {
		const nid = Number(p.qa_node_id);
		if (Number.isFinite(nid) && nid > 0) {
			links.push({
				label: `OSM #${nid}`,
				href: `https://www.openstreetmap.org/node/${nid}`,
				primary: true
			});
			links.push({
				label: 'Edit in iD',
				href: `https://www.openstreetmap.org/edit?editor=id&node=${nid}`
			});
			const bbox = parseCircuitBbox(p.bbox) ?? [lngLat[0], lngLat[1], lngLat[0], lngLat[1]];
			links.push({
				label: 'Open in JOSM',
				href: josmRemoteUrl(bbox, 'N', nid)
			});
		}
		return links;
	}
	if (isSeamProps(p)) {
		const osmId = Number(p.osm_id);
		const cid = Number(p.circuit_id);
		let targetType: string | undefined;
		let targetId: number | undefined;
		if (Number.isFinite(osmId) && osmId > 0) {
			targetType = typeof p.osm_type === 'string' ? p.osm_type : 'W';
			targetId = osmId;
		} else if (Number.isFinite(cid) && cid > 0) {
			targetType = 'R';
			targetId = cid;
		}
		if (targetId && targetType) {
			links.push({
				label: `OSM #${targetId}`,
				href: `https://www.openstreetmap.org/${osmTypePath(targetType)}/${targetId}`,
				primary: true
			});
		}
		const bbox = parseCircuitBbox(p.bbox) ?? [lngLat[0], lngLat[1], lngLat[0], lngLat[1]];
		links.push({
			label: 'Edit in JOSM',
			href: josmRemoteUrl(bbox, targetType, targetId)
		});
		return links;
	}
	if (typeof p.osm_id === 'number' && p.osm_id > 0) {
		links.push({
			label: `OSM #${p.osm_id}`,
			href: `https://www.openstreetmap.org/${osmTypePath(p.osm_type)}/${p.osm_id}`,
			primary: true
		});
	}
	if (p.wikipedia) {
		const href = wikipediaUrl(String(p.wikipedia));
		if (href) links.push({ label: 'Wikipedia', href });
	}
	if (p.wikidata) {
		links.push({ label: 'Wikidata', href: wikidataUrl(String(p.wikidata)) });
	}
	if (p.website) {
		const href = websiteUrl(String(p.website));
		if (href) links.push({ label: 'Website', href });
	}
	return links;
}
</script>

{#snippet voltageValues(raw: string, isDc: boolean)}
	{#each parseVoltageTextTokens(raw, isDc, isDarkUi) as tok, idx}
		{#if idx > 0}<span class="text-neutral-400 dark:text-neutral-500">; </span>{/if}<span
			style:color={tok.color}>{tok.text}</span
		>
	{/each}
{/snippet}

{#snippet metadataRow(label: string, content: Snippet)}
	<div class="flex justify-between gap-3 py-1">
		<dt class="text-neutral-500 dark:text-neutral-400">{label}</dt>
		<dd class="text-right font-medium text-neutral-900 dark:text-neutral-100">
			{@render content()}
		</dd>
	</div>
{/snippet}

{#snippet graphRow(opts: {
	label: string;
	color?: string;
	onOpen?: () => void;
	onLocate?: () => void;
	onLocateHoverStart?: () => void;
	onLocateHoverEnd?: () => void;
	onHoverStart?: () => void;
	onHoverEnd?: () => void;
	meta?: Snippet;
})}
	<li
		class="flex items-center gap-0.5 py-0.5 first:pt-0 last:pb-0"
		onmouseenter={(e) => {
			if (opts.onHoverStart) {
				e.stopPropagation();
				opts.onHoverStart();
			}
		}}
		onmouseleave={(e) => {
			if (opts.onHoverEnd) {
				e.stopPropagation();
				opts.onHoverEnd();
			}
		}}
	>
		{#if opts.onOpen}
			<button
				type="button"
				onclick={opts.onOpen}
				class="group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
			>
				<div class="min-w-0">
					<div
						class="truncate font-medium text-neutral-900 dark:text-neutral-100"
						style:color={opts.color}
						title={opts.label}
					>
						{opts.label}
					</div>
					{#if opts.meta}
						<div
							class="flex flex-wrap items-center gap-x-1 text-[11px] text-neutral-500 dark:text-neutral-400"
						>
							{@render opts.meta()}
						</div>
					{/if}
				</div>
				<ArrowRight
					class="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-amber-600 dark:text-neutral-500 dark:group-hover:text-amber-400"
				/>
			</button>
		{:else}
			<div class="min-w-0 flex-1 px-1.5 py-1">
				<div
					class="truncate font-medium text-neutral-900 dark:text-neutral-100"
					style:color={opts.color}
					title={opts.label}
				>
					{opts.label}
				</div>
				{#if opts.meta}
					<div
						class="flex flex-wrap items-center gap-x-1 text-[11px] text-neutral-500 dark:text-neutral-400"
					>
						{@render opts.meta()}
					</div>
				{/if}
			</div>
		{/if}
		{#if opts.onLocate}
			<button
				type="button"
				onclick={opts.onLocate}
				onmouseenter={opts.onLocateHoverStart}
				onmouseleave={opts.onLocateHoverEnd}
				title="Zoom to junction"
				aria-label={`Zoom to junction with ${opts.label}`}
				class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-amber-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-amber-400"
			>
				<GitCommitHorizontal class="h-3.5 w-3.5" />
			</button>
		{/if}
	</li>
{/snippet}

{#snippet circuitSummaryItem(
	circuit: CircuitSummary,
	parentProps: Record<string, unknown>,
	excludeSubstation?: string,
	parentGridId?: string | null,
	hoverLeaveId: number | null = null,
	junctionEdge?: CircuitEdge
)}
	{const desc = $derived(circuitDescription(circuit, excludeSubstation))}
	{const subtext = $derived(circuitSubtext(circuit, showComputed, parentGridId))}
	{const nameColor = $derived(voltageTextColor(circuit.mv, circuit.dc, isDarkUi))}
	{const canLocate = $derived(
		Boolean(
			junctionEdge &&
				onLocateConnection &&
				((junctionEdge.pts && junctionEdge.pts.length > 0) || junctionEdge.bbox)
		)
	)}
	{#snippet meta()}
		{#if subtext}
			<span>{subtext}</span>
		{/if}
	{/snippet}
	{@render graphRow({
		label: desc,
		color: nameColor,
		onOpen: onViewCircuits ? () => onViewCircuits([circuit], parentProps) : undefined,
		onLocate:
			canLocate && junctionEdge && onLocateConnection
				? () => onLocateConnection(junctionEdge)
				: undefined,
		onLocateHoverStart:
			canLocate && junctionEdge && onHoverJunctionEdge
				? () => onHoverJunctionEdge(junctionEdge)
				: undefined,
		onLocateHoverEnd:
			canLocate && onHoverJunctionEdge ? () => onHoverJunctionEdge(null) : undefined,
		onHoverStart: () => onHoverCircuitId?.(circuit.id),
		onHoverEnd: () => {
			onHoverCircuitId?.(hoverLeaveId);
			onHoverJunctionEdge?.(null);
		},
		meta: subtext ? meta : undefined
	})}
{/snippet}

{#snippet circuitEdgeItem(
	edge: CircuitEdge,
	currentGridId?: string | null,
	excludeSubstation?: string
)}
	{const label = $derived(edgeDisplayLabel(edge, excludeSubstation))}
	{const nameColor = $derived(voltageTextColor(edge.mv, false, isDarkUi))}
	{const suspicious = $derived(isSuspiciousEdge(edge.lk))}
	{const canLocate = $derived(
		Boolean(onLocateConnection && ((edge.pts && edge.pts.length > 0) || edge.bbox))
	)}
	{const showGrid = $derived(Boolean(edge.g && edge.g !== currentGridId))}
	{const notableKindText = $derived.by(() => {
		if (edge.k === 'synthetic_bus_coarse' && !edge.it && edge.lk === 'substation_endpoint') {
			return 'Bridged';
		}
		if (!edge.it && (edge.lk === 'shared_node' || edge.lk === 'substation_endpoint')) {
			return null;
		}
		return edgeLinkKindLabel(edge.lk, edge.it === true);
	})}
	{const pathKindTag = $derived.by(() => {
		if (isSubstationBus(edge)) return 'Internal path';
		if (edge.k === 'synthetic_circuit' && label !== 'Path') return 'Path';
		return null;
	})}
	{const hasMeta = $derived(
		Boolean(
			edge.v ||
				edge.km !== undefined ||
				showGrid ||
				notableKindText ||
				(edge.n && edge.n > 1) ||
				pathKindTag
		)
	)}
	{const parts = $derived(
		[
			edge.v ?? null,
			edge.km !== undefined ? formatCircuitKm(edge.km) : null,
			showGrid ? (edge.g ?? null) : null
		].filter((x): x is string => x !== null)
	)}
	{#snippet meta()}
		{#each parts as part, idx}
			{#if idx > 0}<span aria-hidden="true">·</span>{/if}
			<span class={showGrid && part === edge.g ? 'font-medium text-neutral-700 dark:text-neutral-300' : ''}>{part}</span>
		{/each}
		{#if notableKindText}
			{#if parts.length > 0}<span aria-hidden="true">·</span>{/if}
			<span
				class={suspicious
					? 'font-medium text-rose-600 dark:text-rose-400'
					: edge.it
						? 'font-medium text-indigo-600 dark:text-indigo-400'
						: ''}
			>
				{notableKindText}
			</span>
		{/if}
		{#if edge.n && edge.n > 1}
			{#if parts.length > 0 || notableKindText}<span aria-hidden="true">·</span>{/if}
			<span>{edge.n} junctions</span>
		{/if}
		{#if pathKindTag}
			{#if parts.length > 0 || notableKindText || (edge.n && edge.n > 1)}<span aria-hidden="true">·</span>{/if}
			<span>{pathKindTag}</span>
		{/if}
	{/snippet}
	{@render graphRow({
		label,
		color: nameColor,
		onOpen: onFocusConnection ? () => onFocusConnection(edge) : undefined,
		onLocate: canLocate && onLocateConnection ? () => onLocateConnection(edge) : undefined,
		onLocateHoverStart:
			canLocate && onHoverJunctionEdge ? () => onHoverJunctionEdge(edge) : undefined,
		onLocateHoverEnd:
			canLocate && onHoverJunctionEdge ? () => onHoverJunctionEdge(null) : undefined,
		onHoverStart: () => onHoverCircuitId?.(edge.id),
		onHoverEnd: () => {
			onHoverCircuitId?.(null);
			onHoverJunctionEdge?.(null);
		},
		meta: hasMeta ? meta : undefined
	})}
{/snippet}

<div
	class="pointer-events-auto flex max-h-[75vh] w-72 flex-col rounded-xl border border-neutral-200 bg-white/95 text-xs text-neutral-800 shadow-lg backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-950/95 dark:text-neutral-200 dark:shadow-2xl"
>
	{#if features.length > 1}
		<div
			class="shrink-0 border-b border-neutral-200/80 px-3.5 py-2 dark:border-neutral-800/80"
		>
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					{#if onBack}
						<button
							type="button"
							onclick={onBack}
							class="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
						>
							<ArrowLeft class="h-3 w-3" />
							<span>Back</span>
						</button>
						<span class="text-neutral-300 dark:text-neutral-700" aria-hidden="true">·</span>
					{/if}
					<span
						class="text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
					>
						{multiCircuitHeader}
					</span>
				</div>
				<button
					type="button"
					onclick={onClose}
					aria-label="Close inspector"
					class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
				>
					<X class="h-3.5 w-3.5" />
				</button>
			</div>
			{#if multiCircuitBbox && onZoomToBbox}
				<button
					type="button"
					onclick={() => onZoomToBbox(multiCircuitBbox)}
					class="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20"
				>
					<Maximize2 class="h-3 w-3" />
					<span>Zoom to fit all</span>
				</button>
			{/if}
		</div>
	{/if}

	<div class="divide-y divide-neutral-200 overflow-y-auto dark:divide-neutral-800">
		{#each features as feature, i}
			{const p = $derived(feature.props)}
			{const dv = $derived(parseDataViewerFeature(p))}
			{const seam = $derived(!dv && isSeamProps(p))}
			{const qaWarning = $derived(!dv && isQaWarningProps(p))}
			{const solvedCircuit = $derived(!dv && isSolvedCircuitProps(p))}
			{const title = $derived(dv ? dv.title : featureTitle(p))}
			{const rows = $derived<FeatureRow[]>(dv ? dv.rows : featureRows(p))}
			{const links = $derived(dv ? dataViewerLinks(dv) : featureLinks(p, feature.lngLat))}
			{const gridIds = $derived(showComputed && solvedCircuit ? parseFeatureGridIds(p) : [])}
			{const gridName = $derived(
				typeof p.grid_name === 'string' && p.grid_name.trim() ? p.grid_name.trim() : null
			)}
			{const collidingSeeds = $derived(
				showComputed && solvedCircuit ? parseCollidingSeeds(p.grid_colliding_seeds) : []
			)}
			{const gridSeams = $derived(
				showComputed && solvedCircuit ? parseGridSeams(p.grid_seams) : []
			)}
			{const circuitEdges = $derived(
				showComputed && solvedCircuit ? parseCircuitEdges(p.circuit_edges) : []
			)}
			{const conductingEdges = $derived(
				sortCircuitEdges(circuitEdges.filter((e) => !isBoundaryEdge(e.lk)))
			)}
			{const barrierEdges = $derived(
				sortCircuitEdges(circuitEdges.filter((e) => isBoundaryEdge(e.lk)))
			)}
			{const circuitAnomalies = $derived(
				showComputed && solvedCircuit ? parseCircuitAnomalies(p.circuit_anomalies) : []
			)}
			{const totalEdgeCount = $derived(
				typeof p.circuit_edge_count === 'number' && p.circuit_edge_count > circuitEdges.length
					? p.circuit_edge_count
					: circuitEdges.length
			)}
			{const isSubstationFeature = $derived(!dv && !seam && !qaWarning && p.kind === 'substation')}
			{const allCircuitSummaries = $derived(dv || seam || qaWarning ? [] : parseCircuitSummaries(p))}
			{const busSummaries = $derived(showComputed ? allCircuitSummaries.filter(isSubstationBus) : [])}
			{const mappedLineCircuits = $derived(
				sortLineCircuits(allCircuitSummaries.filter((c) => c.k === 'mapped_circuit'))
			)}
			{const allLineCircuits = $derived(
				sortLineCircuits(
					(showComputed
						? allCircuitSummaries
						: allCircuitSummaries.filter((c) => c.k === 'mapped_circuit')
					).filter((c) => !isSubstationBus(c))
				)
			)}
			{const subSolverInfo = $derived(parseSubstationSolver(p.sub_solver))}
			{const subNoBusReason = $derived(
				showComputed && isSubstationFeature && busSummaries.length === 0
					? substationNoBusReason(p, allLineCircuits.length > 0)
					: null
			)}
			{const subConnectivityGroups = $derived(
				showComputed && isSubstationFeature && busSummaries.length > 0
					? groupCircuitsByBusSection(busSummaries, allLineCircuits)
					: null
			)}
			{const featureBbox = $derived(
				solvedCircuit || seam || qaWarning ? parseCircuitBbox(p.bbox) : null
			)}
			{const circuitTitleColor = $derived(
				solvedCircuit
					? voltageTextColor(
							typeof p.max_voltage === 'number' ? p.max_voltage : undefined,
							p.is_dc === true,
							isDarkUi
						)
					: undefined
			)}
			{const busStrategy = $derived(
				p.kind === 'substation_bus'
					? substationStrategyInfo(p.mode_reason, p.circuit_kind, subSolverInfo)
					: null
			)}
			{const busParentSubName = $derived(
				p.kind === 'substation_bus' ? (parseCircuitSubstations(p.substations)[0] ?? null) : null
			)}
			{const busParentSubType = $derived(
				p.kind === 'substation_bus' &&
					typeof p.substation_osm_type === 'string' &&
					p.substation_osm_type.trim()
					? p.substation_osm_type.trim()
					: null
			)}
			{const busParentSubId = $derived(
				p.kind === 'substation_bus' &&
					typeof p.substation_osm_id === 'number' &&
					Number.isFinite(p.substation_osm_id) &&
					p.substation_osm_id > 0
					? p.substation_osm_id
					: null
			)}
			{const busExcludeSubstation = $derived(busParentSubName ?? undefined)}
			{const currentGridId = $derived(gridIds[0] ?? null)}
			{const qaInfo = $derived(
				qaWarning
					? qaAnomalyInfo(
							(typeof p.qa_kind === 'string' ? p.qa_kind : 'voltage_mismatch') as AnomalyKind
						)
					: null
			)}
			{const qaNodeId = $derived(qaWarning ? Number(p.qa_node_id) : 0)}
			{const qaWayIds = $derived(qaWarning ? parseQaWayIds(p) : [])}

			<section class="p-3.5">
				<div class="mb-2 flex items-start justify-between gap-2">
					<div class="min-w-0">
						{#if features.length === 1 && i === 0 && onBack}
							<button
								type="button"
								onclick={onBack}
								class="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
							>
								<ArrowLeft class="h-3 w-3" />
								<span>Back</span>
							</button>
						{/if}
						{#if dv}
							<span
								class="mb-1 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
							>
								{dv.datasetName}
							</span>
						{:else if qaWarning}
							<span
								class="mb-1 inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
							>
								<AlertTriangle class="h-2.5 w-2.5 shrink-0" />
								<span>Issue</span>
							</span>
						{/if}
						<h3
							class="text-sm font-semibold text-neutral-950 dark:text-white"
							style:color={circuitTitleColor}
						>
							{title}
						</h3>
						{#if dv?.subtitle}
							<p class="text-[11px] text-amber-600 dark:text-amber-400">{dv.subtitle}</p>
						{:else if qaWarning}
							<p class="text-[11px] text-neutral-500 dark:text-neutral-400">
								Node #{qaNodeId}{p.qa_parent_label ? ` · ${p.qa_parent_label}` : ''}
							</p>
						{:else if seam && p.seed_a && p.seed_b}
							<p class="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
								<AlertTriangle class="h-3 w-3 shrink-0" />
								<span>{p.seed_a} ↔ {p.seed_b}</span>
							</p>
						{:else if !dv && (p.voltage_pretty || p.circuit_kind === 'synthetic_circuit' || busStrategy)}
							<p class="text-[11px] font-medium">
								{#if p.voltage_pretty}
									{@render voltageValues(String(p.voltage_pretty), p.is_dc === true)}
								{/if}
								{#if busStrategy}
									<span class="font-normal text-neutral-500 dark:text-neutral-400">
										{#if p.voltage_pretty} · {/if}<span
											class="cursor-help underline decoration-dotted underline-offset-2"
											title={busStrategy.detail}>{busStrategy.label}</span
										>
									</span>
								{:else if p.circuit_kind === 'synthetic_circuit'}
									<span class="font-normal text-neutral-500 dark:text-neutral-400">
										{#if p.voltage_pretty} · {/if}<span
											class="cursor-help underline decoration-dotted underline-offset-2"
											title="Inferred transmission path from line connectivity">Path</span
										>
									</span>
								{/if}
							</p>
						{/if}
					</div>
					{#if features.length === 1 && i === 0}
						<button
							type="button"
							onclick={onClose}
							aria-label="Close inspector"
							class="shrink-0 rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
						>
							<X class="h-3.5 w-3.5" />
						</button>
					{:else if features.length > 1 && onFocusFeature && isDataViewerFeature(p)}
						<button
							type="button"
							onclick={() => onFocusFeature(feature)}
							class="shrink-0 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/40 dark:text-amber-300"
						>
							Solo
						</button>
					{/if}
				</div>

				{#if featureBbox && onZoomToBbox}
					<div class="mb-2.5">
						<button
							type="button"
							onclick={() => onZoomToBbox(featureBbox)}
							class={seam
								? 'inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-500/20 dark:border-rose-400/35 dark:bg-rose-400/10 dark:text-rose-300 dark:hover:bg-rose-400/20'
								: 'inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20'}
						>
							<Maximize2 class="h-3 w-3" />
							<span>{seam ? 'Zoom to seam' : qaWarning ? 'Zoom to node' : 'Zoom to fit'}</span>
						</button>
					</div>
				{/if}

				{#if qaWarning && qaInfo}
					<div class="space-y-2.5 text-[11px]">
						<p class="leading-relaxed text-neutral-700 dark:text-neutral-300">
							{qaInfo.summary}
						</p>
						<div
							class="rounded-lg border border-amber-500/35 bg-amber-500/8 p-2 dark:border-amber-400/30 dark:bg-amber-400/10"
						>
							<div class="font-medium text-amber-800 dark:text-amber-300">How to fix in OSM</div>
							<p class="mt-0.5 leading-snug text-neutral-700 dark:text-neutral-300">
								{qaInfo.fixHint}
							</p>
						</div>
						<div class="border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
							<div
								class="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
							>
								Involved OSM elements
							</div>
							<div class="flex flex-wrap gap-1.5">
								{#if qaNodeId > 0}
									<a
										href={`https://www.openstreetmap.org/node/${qaNodeId}`}
										target="_blank"
										rel="noopener noreferrer"
										class="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 text-[10px] font-medium text-neutral-800 hover:border-amber-500/50 hover:text-amber-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:text-amber-300"
									>
										<span>Node #{qaNodeId}</span>
										<ExternalLink class="h-2.5 w-2.5 shrink-0" />
									</a>
								{/if}
								{#each qaWayIds as wid (wid)}
									<a
										href={`https://www.openstreetmap.org/way/${wid}`}
										target="_blank"
										rel="noopener noreferrer"
										class="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 text-[10px] font-medium text-neutral-800 hover:border-amber-500/50 hover:text-amber-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:text-amber-300"
									>
										<span>Way #{wid}</span>
										<ExternalLink class="h-2.5 w-2.5 shrink-0" />
									</a>
								{/each}
							</div>
						</div>
					</div>
				{/if}

				{#if rows.length > 0 || gridIds.length > 0 || (showComputed && solvedCircuit) || (p.kind === 'substation_bus' && (busParentSubName || (busParentSubType && busParentSubId)))}
					<dl class="divide-y divide-neutral-200/80 dark:divide-neutral-800/70">
						{#if p.kind === 'substation_bus' && (busParentSubName || (busParentSubType && busParentSubId))}
							{#snippet parentSubContent()}
								{#if onOpenSubstation && busParentSubType && busParentSubId}
									<button
										type="button"
										onclick={() => onOpenSubstation(busParentSubType, busParentSubId, featureBbox)}
										class="group inline-flex max-w-full items-center gap-1 rounded px-1 -mr-1 py-0.5 text-right font-medium text-amber-700 transition-colors hover:bg-amber-500/10 hover:text-amber-800 dark:text-amber-400 dark:hover:bg-amber-400/15 dark:hover:text-amber-300"
										title="Open substation popup"
									>
										<span class="truncate">{busParentSubName ?? `Substation #${busParentSubId}`}</span>
										<ArrowRight
											class="h-3 w-3 shrink-0 transition-transform group-hover:translate-x-0.5"
										/>
									</button>
								{:else}
									<span>{busParentSubName ?? `Substation #${busParentSubId}`}</span>
								{/if}
							{/snippet}
							{@render metadataRow('Substation', parentSubContent)}
						{/if}
						{#each rows as row}
							{#snippet rowContent()}
								{#if row.links}
									<span class="inline-flex flex-wrap items-center justify-end gap-1.5">
										{#if row.appendLinks}
											<span>{row.value}</span>
										{/if}
										{#each row.links as link}
											<a
												href={link.href}
												target="_blank"
												rel="noopener noreferrer"
												class="inline-flex items-center gap-0.5 text-amber-600 hover:underline dark:text-amber-400"
											>
												<span>{link.label}</span>
												<ExternalLink class="h-2.5 w-2.5 shrink-0" />
											</a>
										{/each}
									</span>
								{:else}
									{row.value}
								{/if}
							{/snippet}
							{@render metadataRow(row.label, rowContent)}
						{/each}

						{#if gridIds.length > 0}
							{#snippet gridContent()}
								<span class="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
									{#each gridIds as gridId}
										{const isIsolated = $derived(activeGridIds.includes(gridId))}
										<span class="inline-flex items-center gap-1">
											<span>{gridIds.length === 1 && gridName ? gridName : gridId}</span>
											{#if onIsolateGrid}
												<button
													type="button"
													onclick={() => onIsolateGrid(gridId)}
													aria-label={isIsolated
														? `Clear grid filter (${gridId})`
														: `Isolate grid (${gridId})`}
													aria-pressed={isIsolated}
													title={isIsolated
														? `Clear grid filter (${gridId})`
														: `Isolate grid (${gridId})`}
													class={isIsolated
														? 'inline-flex items-center rounded bg-amber-500/20 p-0.5 text-amber-700 hover:bg-amber-500/30 dark:text-amber-300'
														: 'inline-flex items-center rounded p-0.5 text-amber-600 hover:bg-amber-500/15 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300'}
												>
													<Filter class="h-3 w-3" />
												</button>
											{/if}
										</span>
									{/each}
								</span>
							{/snippet}
							{@render metadataRow(gridIds.length > 1 ? 'Grids' : 'Grid', gridContent)}
						{:else if showComputed && solvedCircuit}
							{#snippet ungriddedContent()}
								<span class="font-normal text-neutral-500 dark:text-neutral-400">
									{ungriddedReasonLabel(p)}
								</span>
							{/snippet}
							{@render metadataRow('Grid', ungriddedContent)}
						{/if}
					</dl>
				{/if}

				{#if showComputed && solvedCircuit && circuitAnomalies.length > 0}
					{const solvedCid = $derived(extractSolvedCircuitId(p) ?? undefined)}
					<div
						class="mt-2.5 rounded-lg border border-amber-500/35 bg-amber-500/8 p-2 text-[11px] dark:border-amber-400/30 dark:bg-amber-400/10"
					>
						<div class="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
							<AlertTriangle class="h-3.5 w-3.5 shrink-0" />
							<span>
								{circuitAnomalies.length === 1
									? '1 issue'
									: `${circuitAnomalies.length} issues`}
							</span>
						</div>
						<ul class="mt-1 space-y-0.5">
							{#each circuitAnomalies as anom (`${anom.nid}:${anom.k}`)}
								<li>
									{#if onOpenQaWarning}
										<button
											type="button"
											onclick={() => onOpenQaWarning(anom, title, solvedCid)}
											class="flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left text-[11px] transition-colors hover:bg-amber-500/15"
										>
											<span class="min-w-0 truncate text-neutral-800 dark:text-neutral-200">
												{anomalyKindLabel(anom.k)}
											</span>
											<span class="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
												<span>Inspect</span>
												<ChevronRight class="h-2.5 w-2.5 shrink-0" />
											</span>
										</button>
									{:else}
										<div class="flex items-center justify-between gap-2 text-[11px]">
											<span class="text-neutral-700 dark:text-neutral-300">
												{anomalyKindLabel(anom.k)}
											</span>
											<a
												href={`https://www.openstreetmap.org/node/${anom.nid}`}
												target="_blank"
												rel="noopener noreferrer"
												class="inline-flex shrink-0 items-center gap-0.5 text-amber-700 hover:underline dark:text-amber-300"
											>
												<span>node #{anom.nid}</span>
												<ExternalLink class="h-2.5 w-2.5 shrink-0" />
											</a>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</div>
				{/if}

				{#if solvedCircuit && collidingSeeds.length > 1 && gridIds.length > 0}
					{const others = $derived(otherCollidingSeeds(gridIds[0], collidingSeeds))}
					<div
						class="mt-2.5 rounded-lg border border-rose-500/35 bg-rose-500/8 p-2 text-[11px] dark:border-rose-400/30 dark:bg-rose-500/10"
					>
						<div class="flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-300">
							<AlertTriangle class="h-3.5 w-3.5 shrink-0" />
							<span>Grid overlaps {others.join(', ')}</span>
						</div>
						{#if gridSeams.length > 0 && onJumpToSeam}
							<ul class="mt-1.5 space-y-0.5">
								{#each gridSeams.slice(0, 3) as s}
									<li>
										<button
											type="button"
											onclick={() => onJumpToSeam(s)}
											class="group flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left transition-colors hover:bg-rose-500/15"
										>
											<span class="min-w-0 truncate text-neutral-700 dark:text-neutral-300">
												{s.label ?? seamReasonLabel(s.reason)}
											</span>
											<ArrowRight
												class="h-3 w-3 shrink-0 text-rose-500 transition-colors group-hover:text-rose-700 dark:text-rose-400 dark:group-hover:text-rose-200"
											/>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}

				{#if showComputed && solvedCircuit && conductingEdges.length > 0}
					<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
						<div class="mb-1.5 flex items-center justify-between gap-2">
							<span
								class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
							>
								{#if totalEdgeCount > circuitEdges.length}
									Junctions ({conductingEdges.length}+)
								{:else}
									{conductingEdges.length === 1
										? 'Junction'
										: `Junctions (${conductingEdges.length})`}
								{/if}
							</span>
							{#if totalEdgeCount > circuitEdges.length}
								<span class="text-[10px] text-neutral-400 dark:text-neutral-500">
									Showing {circuitEdges.length} of {totalEdgeCount}
								</span>
							{/if}
						</div>
						<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
							{#each conductingEdges as edge (`${edge.id}:${edge.lk}:${edge.vid ?? 0}`)}
								{@render circuitEdgeItem(edge, currentGridId, busExcludeSubstation)}
							{/each}
						</ul>
					</div>
				{/if}

				{#if showComputed && solvedCircuit && barrierEdges.length > 0}
					{const isBarriersOpen = $derived(barriersOpen[i] === true)}
					<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
						<button
							type="button"
							onclick={() => {
								barriersOpen[i] = !isBarriersOpen;
							}}
							aria-expanded={isBarriersOpen}
							class="flex w-full items-center justify-between gap-2 text-left text-[10px] font-medium uppercase tracking-wider text-neutral-500 transition-colors hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
						>
							<span>
								{barrierEdges.length === 1
									? 'Barrier (1)'
									: `Barriers (${barrierEdges.length})`}
							</span>
							{#if isBarriersOpen}
								<ChevronDown class="h-3 w-3 shrink-0" />
							{:else}
								<ChevronRight class="h-3 w-3 shrink-0" />
							{/if}
						</button>
						{#if isBarriersOpen}
							<ul class="mt-1.5 divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
								{#each barrierEdges as edge (`${edge.id}:${edge.lk}:${edge.vid ?? 0}`)}
									{@render circuitEdgeItem(edge, currentGridId, busExcludeSubstation)}
								{/each}
							</ul>
						{/if}
					</div>
				{/if}

				{#if isSubstationFeature && showComputed && (mappedLineCircuits.length > 0 || busSummaries.length > 0 || allLineCircuits.length > 0 || subNoBusReason)}
					{const excludeSubstation = $derived(
						typeof p.name === 'string' ? p.name.trim() || undefined : undefined
					)}
					<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
						<div
							role="tablist"
							aria-label="Substation circuits and connectivity"
							class="mb-2 grid grid-cols-2 gap-1 rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-900"
						>
							<button
								type="button"
								role="tab"
								aria-selected={subTab === 'circuits'}
								onclick={() => selectSubTab('circuits')}
								class="rounded-md px-2 py-1 text-[11px] font-medium transition-colors {subTab ===
								'circuits'
									? 'bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white'
									: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
							>
								Circuits
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={subTab === 'connectivity'}
								onclick={() => selectSubTab('connectivity')}
								class="rounded-md px-2 py-1 text-[11px] font-medium transition-colors {subTab ===
								'connectivity'
									? 'bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white'
									: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
							>
								Connectivity
							</button>
						</div>

						{#if subTab === 'circuits'}
							{#if mappedLineCircuits.length > 0 && onViewCircuits}
								{#if mappedLineCircuits.length > 1}
									<div class="mb-1.5 flex items-center justify-end">
										<button
											type="button"
											onclick={() => onViewCircuits(mappedLineCircuits, p)}
											class="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 dark:hover:bg-amber-400/20"
										>
											View all
										</button>
									</div>
								{/if}
								<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
									{#each mappedLineCircuits as circuit (circuit.id)}
										{@render circuitSummaryItem(circuit, p, excludeSubstation)}
									{/each}
								</ul>
							{:else}
								<p class="py-1 text-[11px] text-neutral-500 dark:text-neutral-400">
									No mapped OSM circuits
								</p>
							{/if}
						{:else if subConnectivityGroups}
							<ul class="space-y-2.5">
								{#each subConnectivityGroups.sections as sec, idx (sec.bus.id)}
									{const secGrid = $derived(sec.bus.g ?? null)}
									{const strategy = $derived(
										substationStrategyInfo(sec.bus.mr, sec.bus.k, subSolverInfo)
									)}
									{const secTitle = $derived(
										busSummaries.length === 1
											? 'Internal path'
											: `Internal path ${idx + 1} of ${busSummaries.length}`
									)}
									{const qaCount = $derived(sec.bus.anoms?.length ?? 0)}
									<li
										onmouseenter={() => onHoverCircuitId?.(sec.bus.id)}
										onmouseleave={() => {
											onHoverCircuitId?.(null);
											onHoverJunctionEdge?.(null);
										}}
										class="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950/60"
									>
										{#if onViewCircuits}
											<button
												type="button"
												onclick={() => onViewCircuits([sec.bus], p)}
												class="group flex w-full items-center justify-between gap-2 border-b border-neutral-200/90 bg-neutral-100/90 px-2.5 py-2 text-left transition-colors hover:bg-neutral-200/70 dark:border-neutral-800 dark:bg-neutral-900/90 dark:hover:bg-neutral-800/80"
											>
												<div class="min-w-0">
													<div class="flex flex-wrap items-center gap-1.5">
														<span
															class="text-[10px] font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-200"
														>
															{secTitle}
														</span>
														<span
															class="cursor-help rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 ring-1 ring-neutral-200/90 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700/80"
															title={strategy.detail}
														>
															{strategy.label}
														</span>
														{#if qaCount > 0}
															<span
																class="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
																title={`${qaCount} ${qaCount === 1 ? 'issue' : 'issues'} — click internal path to inspect`}
															>
																<AlertTriangle class="h-2.5 w-2.5 shrink-0" />
																<span>{qaCount}</span>
															</span>
														{/if}
													</div>
													<div class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px]">
														{#if sec.bus.v}
															<span class="font-medium">
																{@render voltageValues(sec.bus.v, sec.bus.dc === true)}
															</span>
															<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
														{/if}
														<span class="text-neutral-500 dark:text-neutral-400">
															{secGrid ?? 'Isolated'}
														</span>
													</div>
												</div>
												<ArrowRight
													class="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-amber-600 dark:text-neutral-500 dark:group-hover:text-amber-400"
												/>
											</button>
										{:else}
											<div
												class="border-b border-neutral-200/90 bg-neutral-100/90 px-2.5 py-2 dark:border-neutral-800 dark:bg-neutral-900/90"
											>
												<div
													class="text-[10px] font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-200"
												>
													{secTitle}
												</div>
											</div>
										{/if}
										{#if sec.circuits.length > 0 && onViewCircuits}
											<ul class="divide-y divide-neutral-200/60 p-1 dark:divide-neutral-800/60">
												{#each sec.circuits as conn (conn.circuit.id)}
													{@render circuitSummaryItem(
														conn.circuit,
														p,
														excludeSubstation,
														secGrid,
														sec.bus.id,
														conn.edge
													)}
												{/each}
											</ul>
										{:else}
											<p class="px-2.5 py-2 text-[11px] text-neutral-400 dark:text-neutral-500">
												No connected paths
											</p>
										{/if}
									</li>
								{/each}
							</ul>
							{#if subConnectivityGroups.excluded.length > 0 && onViewCircuits}
								<div class="mt-2.5 border-t border-neutral-200/70 pt-2 dark:border-neutral-800/70">
									<div class="mb-1 text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
										Not connected ({subConnectivityGroups.excluded.length})
									</div>
									<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
										{#each subConnectivityGroups.excluded as item (item.circuit.id)}
											{const desc = $derived(circuitDescription(item.circuit, excludeSubstation))}
											{const nameColor = $derived(
												voltageTextColor(item.circuit.mv, item.circuit.dc, isDarkUi)
											)}
											{const locateEdge = $derived(
												item.edge &&
													onLocateConnection &&
													((item.edge.pts && item.edge.pts.length > 0) || item.edge.bbox)
													? item.edge
													: null
											)}
											{#snippet excludedMeta()}
												{#if item.circuit.v}
													<span>{item.circuit.v}</span>
													<span aria-hidden="true">·</span>
												{/if}
												{#if item.circuit.km !== undefined}
													<span>{formatCircuitKm(item.circuit.km)}</span>
													<span aria-hidden="true">·</span>
												{/if}
												{#if item.isIntertie}
													<span class="font-medium text-indigo-600 dark:text-indigo-400">
														Intertie
													</span>
													<span aria-hidden="true">·</span>
												{/if}
												<span>{item.reason}</span>
											{/snippet}
											{@render graphRow({
												label: desc,
												color: nameColor,
												onOpen: () => onViewCircuits([item.circuit], p),
												onLocate:
													locateEdge && onLocateConnection
														? () => onLocateConnection(locateEdge)
														: undefined,
												onLocateHoverStart:
													locateEdge && onHoverJunctionEdge
														? () => onHoverJunctionEdge(locateEdge)
														: undefined,
												onLocateHoverEnd:
													locateEdge && onHoverJunctionEdge
														? () => onHoverJunctionEdge(null)
														: undefined,
												onHoverStart: () => onHoverCircuitId?.(item.circuit.id),
												onHoverEnd: () => {
													onHoverCircuitId?.(null);
													onHoverJunctionEdge?.(null);
												},
												meta: excludedMeta
											})}
										{/each}
									</ul>
								</div>
							{/if}
						{:else}
							<div>
								{#if subNoBusReason}
									<p class="px-1 text-[11px] text-neutral-500 dark:text-neutral-400">
										{subNoBusReason}
									</p>
								{/if}
								{#if allLineCircuits.length > 0 && onViewCircuits}
									<ul class="mt-2 divide-y divide-neutral-200/70 border-t border-neutral-200/80 pt-2 dark:divide-neutral-800/70 dark:border-neutral-800/80">
										{#each allLineCircuits as circuit (circuit.id)}
											{@render circuitSummaryItem(circuit, p, excludeSubstation)}
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
					</div>
				{:else if onViewCircuits && allLineCircuits.length > 0}
					{const excludeSubstation = $derived(
						isSubstationFeature && typeof p.name === 'string'
							? p.name.trim() || undefined
							: undefined
					)}
					{const hasMappedLine = $derived(
						allLineCircuits.some((c) => c.k === 'mapped_circuit')
					)}
					{const hasInferredLine = $derived(
						allLineCircuits.some((c) => c.k !== 'mapped_circuit')
					)}
					<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
						<div class="mb-1.5 flex items-center justify-between gap-2">
							<span
								class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
							>
								{#if hasMappedLine && hasInferredLine}
									Circuits & paths ({allLineCircuits.length})
								{:else if hasInferredLine}
									{allLineCircuits.length === 1
										? 'Path'
										: `Paths (${allLineCircuits.length})`}
								{:else}
									{allLineCircuits.length === 1
										? 'Circuit'
										: `Circuits (${allLineCircuits.length})`}
								{/if}
							</span>
							{#if allLineCircuits.length > 1}
								<button
									type="button"
									onclick={() => onViewCircuits(allLineCircuits, p)}
									class="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 dark:hover:bg-amber-400/20"
								>
									View all
								</button>
							{/if}
						</div>
						<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
							{#each allLineCircuits as circuit (circuit.id)}
								{@render circuitSummaryItem(circuit, p, excludeSubstation)}
							{/each}
						</ul>
					</div>
				{/if}

				{#if links.length > 0}
					<div
						class="mt-3 flex flex-wrap gap-2 border-t border-neutral-200/80 pt-2.5 text-[11px] dark:border-neutral-800/80"
					>
						{#each links as link}
							<a
								href={link.href}
								target="_blank"
								rel="noopener noreferrer"
								class={link.primary
									? 'inline-flex items-center gap-1 text-amber-600 hover:underline dark:text-amber-400'
									: 'inline-flex items-center gap-1 text-neutral-600 hover:text-neutral-950 hover:underline dark:text-neutral-400 dark:hover:text-white'}
							>
								{link.label}
								<ExternalLink class="h-2.5 w-2.5 shrink-0" />
							</a>
						{/each}
					</div>
				{/if}
			</section>
		{/each}
	</div>
</div>
