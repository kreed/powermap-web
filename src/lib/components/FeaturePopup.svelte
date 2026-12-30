<script lang="ts">
import { AlertTriangle, ArrowLeft, ArrowRight, ExternalLink, Filter, Maximize2, X } from '@lucide/svelte';
import { mode } from 'mode-watcher';
import type { Snippet } from 'svelte';
import { isInternalPath, substationStrategyInfo, ungriddedReasonLabel } from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import {
	featureLinks,
	featureRows,
	featureTitle,
	substationExcludeCandidates
} from '#lib/feature-format.js';
import { unionBboxes } from '#lib/geo.js';
import {
	loadPersistedSubstationTab,
	type SubstationTab,
	savePersistedSubstationTab
} from '#lib/location.js';
import { needsCircuitHydration } from '#lib/mvt-hydrate.js';
import { parseVoltageTextTokens, voltageTextColor } from '#lib/style/palette.js';
import CircuitConnectionsSection from './popup/CircuitConnectionsSection.svelte';
import SubstationCircuitsSection from './popup/SubstationCircuitsSection.svelte';

interface Props {
	inspector: InspectorController;
	showConnectivity?: boolean;
	interactive?: boolean;
	activeGridIds?: readonly string[];
	onIsolateGrid?: (gridId: string) => void;
}

let {
	inspector,
	showConnectivity = false,
	interactive = true,
	activeGridIds = [],
	onIsolateGrid
}: Props = $props();

const isDarkUi = $derived(mode.current === 'dark');
const features = $derived(inspector.selected);

let subTab = $state<SubstationTab>(loadPersistedSubstationTab());

function selectSubTab(next: SubstationTab) {
	subTab = next;
	savePersistedSubstationTab(next);
}

const allCircuits = $derived(
	features.length > 0 && features.every((f) => f.kind === 'circuit')
);

const multiCircuitHeader = $derived.by(() => {
	if (!allCircuits) return `${features.length} features`;
	const hasMapped = features.some((f) => f.kind === 'circuit' && f.circuit.k === 'mapped_circuit');
	const hasPath = features.some((f) => f.kind === 'circuit' && f.circuit.k !== 'mapped_circuit');
	if (hasMapped && hasPath) return `${features.length} circuits & paths`;
	return hasPath ? `${features.length} paths` : `${features.length} circuits`;
});

const multiCircuitBbox = $derived(
	allCircuits && features.length > 1
		? unionBboxes(features.map((f) => (f.kind === 'circuit' ? f.circuit.bbox : null)))
		: null
);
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
		<div class="shrink-0 border-b border-neutral-200/80 px-3.5 py-2 dark:border-neutral-800/80">
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					{#if inspector.hasBack}
						<button
							type="button"
							onclick={() => inspector.back()}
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
					onclick={() => inspector.close()}
					aria-label="Close inspector"
					class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
				>
					<X class="h-3.5 w-3.5" />
				</button>
			</div>
			{#if multiCircuitBbox && inspector.canZoomSelectedBbox}
				<button
					type="button"
					onclick={() => inspector.zoomToBbox(multiCircuitBbox)}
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
			{const title = $derived(featureTitle(feature))}
			{const rows = $derived(featureRows(feature, showConnectivity))}
			{const links = $derived(featureLinks(feature))}
			{const circuit = $derived(feature.kind === 'circuit' ? feature.circuit : null)}
			{const isInternal = $derived(circuit ? isInternalPath(circuit) : false)}
			{const strategy = $derived(
				circuit && isInternal && feature.kind === 'circuit'
					? substationStrategyInfo(circuit.mr, circuit.k, feature.subSolver)
					: null
			)}
			{const parentSubName = $derived(
				feature.kind === 'circuit' && isInternal
					? (feature.substationRef?.name ?? circuit?.subs?.[0] ?? null)
					: null
			)}
			{const parentSubRef = $derived(
				feature.kind === 'circuit' && isInternal ? feature.substationRef : undefined
			)}
			{const featureBbox = $derived(
				feature.kind === 'circuit'
					? (feature.circuit.bbox ?? null)
					: feature.kind === 'seam'
						? feature.seam.bbox
						: null
			)}
			{const titleColor = $derived(
				circuit ? voltageTextColor(circuit.mv, circuit.dc, isDarkUi) : undefined
			)}
			{const voltageText = $derived(
				circuit
					? (circuit.v ?? null)
					: feature.kind === 'osm' && feature.props.voltage_pretty
						? String(feature.props.voltage_pretty)
						: null
			)}
			{const voltageIsDc = $derived(
				circuit ? circuit.dc === true : feature.kind === 'osm' && feature.props.is_dc === true
			)}
			{const showPathSubtitle = $derived(
				circuit?.k === 'synthetic_circuit' && title !== 'Path'
			)}
			{const gridId = $derived(showConnectivity && circuit?.g ? circuit.g : null)}
			{const gridName = $derived(
				feature.kind === 'circuit' ? (feature.gridContext?.gridName ?? null) : null
			)}

			<section class="p-3.5">
				<div class="mb-2 flex items-start justify-between gap-2">
					<div class="min-w-0">
						{#if features.length === 1 && i === 0 && inspector.hasBack}
							<button
								type="button"
								onclick={() => inspector.back()}
								class="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
							>
								<ArrowLeft class="h-3 w-3" />
								<span>Back</span>
							</button>
						{/if}
						{#if feature.kind === 'data_viewer'}
							<span
								class="mb-1 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
							>
								{feature.data.datasetName}
							</span>
						{/if}
						<h3
							class="text-sm font-semibold text-neutral-950 dark:text-white"
							style:color={titleColor}
						>
							{title}
						</h3>
						{#if feature.kind === 'data_viewer' && feature.data.subtitle}
							<p class="text-[11px] text-amber-600 dark:text-amber-400">{feature.data.subtitle}</p>
						{:else if feature.kind === 'seam' && feature.seam.seedA && feature.seam.seedB}
							<p class="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
								<AlertTriangle class="h-3 w-3 shrink-0" />
								<span>{feature.seam.seedA} ↔ {feature.seam.seedB}</span>
							</p>
						{:else if voltageText || strategy || showPathSubtitle}
							<p class="text-[11px] font-medium">
								{#if voltageText}
									{@render voltageValues(voltageText, voltageIsDc)}
								{/if}
								{#if strategy}
									<span class="font-normal text-neutral-500 dark:text-neutral-400">
										{#if voltageText} · {/if}Internal path · <span
											class="cursor-help underline decoration-dotted underline-offset-2"
											title={strategy.detail}>{strategy.label}</span
										>
									</span>
								{:else if showPathSubtitle}
									<span class="font-normal text-neutral-500 dark:text-neutral-400">
										{#if voltageText} · {/if}<span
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
							onclick={() => inspector.close()}
							aria-label="Close inspector"
							class="shrink-0 rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
						>
							<X class="h-3.5 w-3.5" />
						</button>
					{:else if features.length > 1 && feature.kind === 'data_viewer'}
						<button
							type="button"
							onclick={() => inspector.focusFeature(feature)}
							class="shrink-0 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/40 dark:text-amber-300"
						>
							Solo
						</button>
					{/if}
				</div>

				{#if featureBbox && inspector.canZoomSelectedBbox}
					<div class="mb-2.5">
						<button
							type="button"
							onclick={() => inspector.zoomToBbox(featureBbox)}
							class={feature.kind === 'seam'
								? 'inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-500/20 dark:border-rose-400/35 dark:bg-rose-400/10 dark:text-rose-300 dark:hover:bg-rose-400/20'
								: 'inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20'}
						>
							<Maximize2 class="h-3 w-3" />
							<span>{feature.kind === 'seam' ? 'Zoom to seam' : 'Zoom to fit'}</span>
						</button>
					</div>
				{/if}

				{#if rows.length > 0 || (showConnectivity && circuit) || (isInternal && (parentSubName || parentSubRef))}
					<dl class="divide-y divide-neutral-200/80 dark:divide-neutral-800/70">
						{#if isInternal && (parentSubName || parentSubRef)}
							{#snippet parentSubContent()}
								{#if interactive && parentSubRef}
									<button
										type="button"
										onclick={() =>
											inspector.openSubstation(
												parentSubRef.osmType,
												parentSubRef.osmId,
												featureBbox
											)}
										class="group inline-flex max-w-full items-center gap-1 rounded px-1 -mr-1 py-0.5 text-right font-medium text-amber-700 transition-colors hover:bg-amber-500/10 hover:text-amber-800 dark:text-amber-400 dark:hover:bg-amber-400/15 dark:hover:text-amber-300"
										title="Open substation popup"
									>
										<span class="truncate">
											{parentSubName ?? `Substation #${parentSubRef.osmId}`}
										</span>
										<ArrowRight
											class="h-3 w-3 shrink-0 transition-transform group-hover:translate-x-0.5"
										/>
									</button>
								{:else}
									<span>{parentSubName ?? `Substation #${parentSubRef?.osmId}`}</span>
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

						{#if gridId}
							{const isIsolated = $derived(activeGridIds.includes(gridId))}
							{#snippet gridContent()}
								<span class="inline-flex items-center gap-1">
									<span>{gridName ?? gridId}</span>
									{#if interactive && onIsolateGrid}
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
							{/snippet}
							{@render metadataRow('Grid', gridContent)}
						{:else if showConnectivity && circuit}
							{#snippet ungriddedContent()}
								<span class="font-normal text-neutral-500 dark:text-neutral-400">
									{ungriddedReasonLabel(circuit)}
								</span>
							{/snippet}
							{@render metadataRow('Grid', ungriddedContent)}
						{/if}
					</dl>
				{/if}

				{#if showConnectivity && feature.kind === 'circuit'}
					{#key feature.circuit.id}
						<CircuitConnectionsSection
							circuit={feature.circuit}
							gridContext={feature.gridContext}
							excludeSubstation={isInternal
								? substationExcludeCandidates(parentSubName)
								: undefined}
							{inspector}
							{interactive}
							{isDarkUi}
						/>
					{/key}
				{:else if feature.kind === 'osm'}
					{#if inspector.hydrating && needsCircuitHydration(feature.props)}
						<div
							class="mt-2.5 border-t border-neutral-200/80 pt-2 text-[11px] text-neutral-500 animate-pulse dark:border-neutral-800/80 dark:text-neutral-400"
						>
							Loading…
						</div>
					{:else}
						<SubstationCircuitsSection
							props={feature.props}
							{showConnectivity}
							{inspector}
							{interactive}
							{isDarkUi}
							{subTab}
							onSelectSubTab={selectSubTab}
						/>
					{/if}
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
