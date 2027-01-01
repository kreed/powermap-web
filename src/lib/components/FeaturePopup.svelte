<script lang="ts">
import ArrowLeft from '@lucide/svelte/icons/arrow-left';
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import ExternalLink from '@lucide/svelte/icons/external-link';
import Filter from '@lucide/svelte/icons/filter';
import Maximize2 from '@lucide/svelte/icons/maximize-2';
import X from '@lucide/svelte/icons/x';
import { mode } from 'mode-watcher';
import type { Snippet } from 'svelte';
import { isInternalPath, parseCircuitSummaries } from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import {
	featureHeader,
	featureLinks,
	featureRows,
	substationExcludeCandidates
} from '#lib/feature-format.js';
import { unionBboxes } from '#lib/geo.js';
import type { InspectedFeature } from '#lib/map-inspector.js';
import { needsCircuitHydration } from '#lib/mvt-hydrate.js';
import CircuitConnectionsSection from './popup/CircuitConnectionsSection.svelte';
import SubstationCircuitsSection from './popup/SubstationCircuitsSection.svelte';
import VoltageTokens from './popup/VoltageTokens.svelte';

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

const allCircuits = $derived(
	features.length > 0 && features.every((f) => f.kind === 'circuit')
);

const multiCircuitHeader = $derived.by(() => {
	if (!allCircuits) return `${features.length} features`;
	return showConnectivity ? `${features.length} paths` : `${features.length} circuits`;
});

const multiCircuitBbox = $derived(
	allCircuits && features.length > 1
		? unionBboxes(features.map((f) => (f.kind === 'circuit' ? f.circuit.bbox : null)))
		: null
);

function singleSubstationGrid(feature: InspectedFeature): { id: string; label: string } | null {
	if (!showConnectivity || feature.kind !== 'osm' || feature.props.kind !== 'substation') {
		return null;
	}
	const buses = parseCircuitSummaries(feature.props).filter(isInternalPath);
	if (buses.length === 0) return null;
	const grids = Array.from(new Set(buses.map((b) => b.g).filter((g): g is string => Boolean(g))));
	if (grids.length !== 1) return null;
	const id = grids[0];
	const name =
		feature.props.grid_id === id &&
		typeof feature.props.grid_name === 'string' &&
		feature.props.grid_name.trim()
			? feature.props.grid_name.trim()
			: id;
	return { id, label: name };
}
</script>

{#snippet metadataRow(label: string, content: Snippet)}
	<div class="flex justify-between gap-3 py-1">
		<dt class="text-neutral-500 dark:text-neutral-400">{label}</dt>
		<dd class="text-right font-medium text-neutral-900 dark:text-neutral-100">
			{@render content()}
		</dd>
	</div>
{/snippet}

{#snippet gridToken(gridId: string, label: string)}
	{const isIsolated = $derived(activeGridIds.includes(gridId))}
	<span class="inline-flex items-center gap-1">
		<span>{label}</span>
		{#if interactive && onIsolateGrid}
			<button
				type="button"
				onclick={() => onIsolateGrid(gridId)}
				aria-label={isIsolated ? `Clear grid filter (${gridId})` : `Isolate grid (${gridId})`}
				aria-pressed={isIsolated}
				title={isIsolated ? `Clear grid filter (${gridId})` : `Isolate grid (${gridId})`}
				class={isIsolated
					? 'inline-flex items-center rounded bg-amber-500/20 p-0.5 text-amber-700 hover:bg-amber-500/30 dark:text-amber-300'
					: 'inline-flex items-center rounded p-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-amber-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-amber-400'}
			>
				<Filter class="h-2.5 w-2.5" />
			</button>
		{/if}
	</span>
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
				<div class="flex items-center gap-0.5">
					{#if multiCircuitBbox && inspector.canZoomSelectedBbox}
						<button
							type="button"
							onclick={() => inspector.zoomToBbox(multiCircuitBbox)}
							title="Zoom to fit all"
							aria-label="Zoom to fit all"
							class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-amber-600 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-amber-400"
						>
							<Maximize2 class="h-3.5 w-3.5" />
						</button>
					{/if}
					<button
						type="button"
						onclick={() => inspector.close()}
						aria-label="Close inspector"
						class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
					>
						<X class="h-3.5 w-3.5" />
					</button>
				</div>
			</div>
		</div>
	{/if}

	<div class="divide-y divide-neutral-200 overflow-y-auto dark:divide-neutral-800">
		{#each features as feature, i}
			{const hdr = $derived(featureHeader(feature, showConnectivity))}
			{const rows = $derived(featureRows(feature, showConnectivity))}
			{const links = $derived(featureLinks(feature, showConnectivity))}
			{const circuit = $derived(feature.kind === 'circuit' ? feature.circuit : null)}
			{const isInternal = $derived(circuit ? isInternalPath(circuit) : false)}
			{const parentSubName = $derived(
				feature.kind === 'circuit' && isInternal
					? (feature.substationRef?.name ?? circuit?.subs?.[0] ?? null)
					: null
			)}
			{const parentSubRef = $derived(
				feature.kind === 'circuit' && isInternal ? feature.substationRef : undefined
			)}
			{const featureBbox = $derived(
				feature.kind === 'circuit' ? (feature.circuit.bbox ?? null) : null
			)}
			{const circuitGrid = $derived(
				showConnectivity && circuit?.g
					? {
							id: circuit.g,
							label:
								(feature.kind === 'circuit' ? feature.gridContext?.gridName : undefined) ??
								circuit.g
						}
					: null
			)}
			{const subGrid = $derived(singleSubstationGrid(feature))}
			{const activeGrid = $derived(circuitGrid ?? subGrid)}
			{const isIsolatedAcCircuit = $derived(
				Boolean(showConnectivity && circuit && !circuit.g && !circuit.nb && !circuit.dc)
			)}
			{const hasSpecs = $derived(
				hdr.voltages.length > 0 ||
					hdr.specs.length > 0 ||
					activeGrid !== null ||
					isIsolatedAcCircuit
			)}

			<section class="p-3.5">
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

				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1">
						{#if hdr.eyebrow}
							<div
								class="mb-0.5 text-[10px] font-semibold uppercase tracking-wider {feature.kind ===
								'data_viewer'
									? 'text-amber-700 dark:text-amber-300'
									: 'text-neutral-500 dark:text-neutral-400'}"
							>
								{hdr.eyebrow}
							</div>
						{/if}
						<h3 class="text-sm font-semibold leading-snug text-neutral-950 dark:text-white">
							{hdr.title}
						</h3>
					</div>

					<div class="flex shrink-0 items-center gap-0.5">
						{#if featureBbox && inspector.canZoomSelectedBbox}
							<button
								type="button"
								onclick={() => inspector.zoomToBbox(featureBbox)}
								title="Zoom to fit"
								aria-label="Zoom to fit"
								class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-amber-600 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-amber-400"
							>
								<Maximize2 class="h-3.5 w-3.5" />
							</button>
						{/if}
						{#if features.length === 1 && i === 0}
							<button
								type="button"
								onclick={() => inspector.close()}
								aria-label="Close inspector"
								class="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
							>
								<X class="h-3.5 w-3.5" />
							</button>
						{:else if features.length > 1 && feature.kind === 'data_viewer'}
							<button
								type="button"
								onclick={() => inspector.focusFeature(feature)}
								class="rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/40 dark:text-amber-300"
							>
								Solo
							</button>
						{/if}
					</div>
				</div>

				{#if hasSpecs}
					<div
						class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-neutral-600 dark:text-neutral-400"
					>
						{#if hdr.voltages.length > 0}
							<VoltageTokens voltages={hdr.voltages} isDc={hdr.isDc} {isDarkUi} />
						{/if}
						{#each hdr.specs as spec, sidx}
							{#if sidx > 0 || hdr.voltages.length > 0}
								<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
							{/if}
							{#if spec.href}
								<a
									href={spec.href}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-0.5 font-medium text-amber-600 hover:underline dark:text-amber-400"
								>
									<span>{spec.text}</span>
									<ExternalLink class="h-2.5 w-2.5 shrink-0" />
								</a>
							{:else if spec.title}
								<span
									class="cursor-help underline decoration-dotted underline-offset-2"
									title={spec.title}>{spec.text}</span
								>
							{:else}
								<span>{spec.text}</span>
							{/if}
						{/each}
						{#if activeGrid}
							{#if hdr.voltages.length > 0 || hdr.specs.length > 0}
								<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
							{/if}
							{@render gridToken(activeGrid.id, activeGrid.label)}
						{:else if isIsolatedAcCircuit}
							{#if hdr.voltages.length > 0 || hdr.specs.length > 0}
								<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
							{/if}
							<span>Isolated</span>
						{/if}
					</div>
				{/if}

				{#if rows.length > 0 || (isInternal && (parentSubName || parentSubRef))}
					<dl class="mt-2 divide-y divide-neutral-200/80 border-t border-neutral-200/80 pt-1.5 dark:divide-neutral-800/70 dark:border-neutral-800/80">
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
					</dl>
				{/if}

				{#if showConnectivity && feature.kind === 'circuit'}
					{#key feature.circuit.id}
						<CircuitConnectionsSection
							circuit={feature.circuit}
							gridContext={feature.gridContext}
							{isInternal}
							subSolver={feature.subSolver}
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
						/>
					{/if}
				{/if}

				{#if links.length > 0}
					<div
						class="mt-2.5 flex flex-wrap gap-2 border-t border-neutral-200/80 pt-2 text-[11px] dark:border-neutral-800/80"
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
