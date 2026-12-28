<script module lang="ts">
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';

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
export function attachFeatureInspector(
	map: MapLibreMap,
	getLayerIds: () => readonly string[],
	onSelect: (features: InspectedFeature[]) => void
): void {
	const activeLayers = () => getLayerIds().filter((id) => map.getLayer(id));

	map.on('mousemove', (e: MapMouseEvent) => {
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) {
			map.getCanvas().style.cursor = '';
			return;
		}
		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		map.getCanvas().style.cursor = features.length ? 'pointer' : '';
	});

	map.on('mouseout', () => {
		map.getCanvas().style.cursor = '';
	});

	map.on('click', (e: MapMouseEvent) => {
		const presentLayers = activeLayers();
		if (presentLayers.length === 0) return;

		const features = map.queryRenderedFeatures(e.point, { layers: presentLayers });
		if (!features.length) {
			onSelect([]);
			return;
		}

		const byKey = new Map<string, InspectedFeature>();
		for (const f of features) {
			const properties = (f.properties ?? {}) as Record<string, unknown>;
			const key = properties._dv_dataset_id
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
import { ArrowLeft, ExternalLink, Filter, Maximize2, X } from '@lucide/svelte';
import { mode } from 'mode-watcher';
import type { Snippet } from 'svelte';
import {
	type CircuitBbox,
	type CircuitSummary,
	circuitDescription,
	circuitSubtext,
	formatCircuitLengthFull,
	formatCircuitSubstations,
	parseCircuitBbox,
	parseCircuitSubstations,
	parseCircuitSummaries,
	unionCircuitBboxes
} from '#lib/circuits.js';
import {
	isDataViewerFeature,
	type ParsedDataViewerFeature,
	parseDataViewerFeature
} from '#lib/data-viewer.js';
import { parseFeatureGridIds } from '#lib/grids.js';
import { resolveRefUrl } from '#lib/ref-links.js';
import { parseVoltageTextTokens, voltageTextColor } from '#lib/style/palette.js';

interface Props {
	features: InspectedFeature[];
	onClose: () => void;
	activeGridIds?: readonly string[];
	onIsolateGrid?: (gridId: string) => void;
	onViewCircuits?: (circuits: readonly CircuitSummary[]) => void;
	onBack?: () => void;
	onZoomToBbox?: (bbox: CircuitBbox) => void;
	onFocusFeature?: (feature: InspectedFeature) => void;
}

let {
	features,
	onClose,
	activeGridIds = [],
	onIsolateGrid,
	onViewCircuits,
	onBack,
	onZoomToBbox,
	onFocusFeature
}: Props = $props();

const isDarkUi = $derived(mode.current === 'dark');

const allCircuits = $derived(
	features.length > 0 && features.every((f) => f.props.kind === 'circuit')
);
const multiCircuitBbox = $derived(
	allCircuits && features.length > 1
		? unionCircuitBboxes(
				features
					.map((f) => parseCircuitBbox(f.props.bbox))
					.filter((b): b is CircuitBbox => b !== null)
			)
		: null
);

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
	if (p.name) return String(p.name);
	if (p.kind === 'circuit') {
		if (p.ref) return String(p.ref);
		const subs = parseCircuitSubstations(p.substations);
		if (subs.length > 0) return formatCircuitSubstations(subs);
		return 'Power circuit';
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
	voltage?: { raw: string; isDc: boolean };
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
	const list: FeatureRow[] = [];
	if (p.kind) {
		list.push({
			label: 'Type',
			value: p.kind === 'circuit' ? 'Power circuit' : prettyKind(p.kind)
		});
	}
	if (p.line_subtype) list.push({ label: 'Line type', value: prettyKind(p.line_subtype) });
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
	if (p.voltage_pretty) {
		const raw = String(p.voltage_pretty);
		list.push({ label: 'Voltage', value: raw, voltage: { raw, isDc: p.is_dc === true } });
	}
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
	if (substations.length > 0) {
		list.push({
			label: substations.length === 1 ? 'Substation' : 'Substations',
			value: formatCircuitSubstations(substations)
		});
	}
	if (p.start_date) list.push({ label: 'Start date', value: String(p.start_date) });
	if (p.normally_open === true) list.push({ label: 'Status', value: 'Normally open' });
	if (p.construction === true) list.push({ label: 'Status', value: 'Under construction' });
	if (p.disused === true) list.push({ label: 'Status', value: 'Disused' });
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

function featureLinks(p: Record<string, unknown>): FeatureLink[] {
	const links: FeatureLink[] = [];
	if (p.osm_id) {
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
						{allCircuits ? `${features.length} circuits` : `${features.length} features`}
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
			{const title = $derived(dv ? dv.title : featureTitle(p))}
			{const rows = $derived<FeatureRow[]>(dv ? dv.rows : featureRows(p))}
			{const links = $derived(dv ? dataViewerLinks(dv) : featureLinks(p))}
			{const gridIds = $derived(dv ? [] : parseFeatureGridIds(p))}
			{const circuitSummaries = $derived(dv ? [] : parseCircuitSummaries(p))}
			{const circuitBbox = $derived(p.kind === 'circuit' ? parseCircuitBbox(p.bbox) : null)}
			{const circuitTitleColor = $derived(
				p.kind === 'circuit'
					? voltageTextColor(
							typeof p.max_voltage === 'number' ? p.max_voltage : undefined,
							p.is_dc === true,
							isDarkUi
						)
					: undefined
			)}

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
						{/if}
						<h3
							class="text-sm font-semibold text-neutral-950 dark:text-white"
							style:color={circuitTitleColor}
						>
							{title}
						</h3>
						{#if dv?.subtitle}
							<p class="text-[11px] text-amber-600 dark:text-amber-400">{dv.subtitle}</p>
						{:else if !dv && p.voltage_pretty}
							<p class="text-[11px] font-medium">
								{@render voltageValues(String(p.voltage_pretty), p.is_dc === true)}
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

				{#if circuitBbox && onZoomToBbox}
					<div class="mb-2.5">
						<button
							type="button"
							onclick={() => onZoomToBbox(circuitBbox)}
							class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20"
						>
							<Maximize2 class="h-3 w-3" />
							<span>Zoom to fit</span>
						</button>
					</div>
				{/if}

				<dl class="divide-y divide-neutral-200/80 dark:divide-neutral-800/70">
					{#each rows as row}
						{#snippet rowContent()}
							{#if row.links}
								<span class="inline-flex flex-wrap justify-end gap-1.5">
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
							{:else if row.voltage}
								{@render voltageValues(row.voltage.raw, row.voltage.isDc)}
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
										<span>{gridId}</span>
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
					{/if}
				</dl>

				{#if onViewCircuits && circuitSummaries.length > 0}
					{const excludeSubstation = $derived(
						p.kind === 'substation' && typeof p.name === 'string'
							? p.name.trim() || undefined
							: undefined
					)}
					<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
						<div class="mb-1.5 flex items-center justify-between gap-2">
							<span
								class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
							>
								{circuitSummaries.length === 1
									? 'Circuit'
									: `Circuits (${circuitSummaries.length})`}
							</span>
							{#if circuitSummaries.length > 1}
								<button
									type="button"
									onclick={() => onViewCircuits(circuitSummaries)}
									class="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 dark:hover:bg-amber-400/20"
								>
									View all
								</button>
							{/if}
						</div>
						<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
							{#each circuitSummaries as circuit (circuit.id)}
								{const desc = $derived(circuitDescription(circuit, excludeSubstation))}
								{const subtext = $derived(circuitSubtext(circuit))}
								{const nameColor = $derived(voltageTextColor(circuit.mv, circuit.dc, isDarkUi))}
								<li class="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
									<div class="min-w-0">
										<div
											class="truncate font-medium text-neutral-900 dark:text-neutral-100"
											style:color={nameColor}
											title={desc}
										>
											{desc}
										</div>
										{#if subtext}
											<div class="text-[11px] text-neutral-500 dark:text-neutral-400">
												{subtext}
											</div>
										{/if}
									</div>
									<button
										type="button"
										onclick={() => onViewCircuits([circuit])}
										class="shrink-0 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 dark:hover:bg-amber-400/20"
									>
										View
									</button>
								</li>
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
