<script lang="ts">
import ExternalLink from '@lucide/svelte/icons/external-link';
import GitCommitHorizontal from '@lucide/svelte/icons/git-commit-horizontal';
import Info from '@lucide/svelte/icons/info';
import AlertTriangle from '@lucide/svelte/icons/triangle-alert';
import {
	boundaryBadgeInfo,
	type CircuitEdge,
	type CircuitSummary,
	edgeDisplayLabel,
	formatCircuitKm,
	isInternalPath,
	type SubstationExclude,
	sortCircuitEdges
} from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { otherCollidingSeeds } from '#lib/grids.js';
import type { GridContextMeta } from '#lib/map-inspector.js';
import { osmUrl } from '#lib/osm.js';
import { formatVoltage, voltageTextColor } from '#lib/style/palette.js';
import GraphRow from './GraphRow.svelte';

interface Props {
	circuit: CircuitSummary;
	gridContext?: GridContextMeta;
	excludeSubstation?: SubstationExclude;
	inspector: InspectorController;
	interactive: boolean;
	isDarkUi: boolean;
}

let { circuit, gridContext, excludeSubstation, inspector, interactive, isDarkUi }: Props =
	$props();

const edges = $derived(circuit.edges ?? []);
const sortedEdges = $derived(sortCircuitEdges(edges));
const totalEdgeCount = $derived(
	circuit.ec && circuit.ec > edges.length ? circuit.ec : edges.length
);

const boundarySplits = $derived(
	(circuit.notes ?? []).filter((n) => n.k === 'boundary_split')
);

const splitWayEntries = $derived.by(() => {
	const byWay = new Map<number, [number, number] | undefined>();
	for (const s of boundarySplits) {
		for (const wid of s.w ?? []) {
			if (!byWay.has(wid) || (!byWay.get(wid) && s.pt)) {
				byWay.set(wid, s.pt);
			}
		}
	}
	return Array.from(byWay.entries());
});

const collidingOthers = $derived(
	circuit.g && gridContext?.collidingSeeds && gridContext.collidingSeeds.length > 1
		? otherCollidingSeeds(circuit.g, gridContext.collidingSeeds)
		: []
);
</script>

{#snippet edgeItem(edge: CircuitEdge)}
	{const label = $derived(edgeDisplayLabel(edge, excludeSubstation))}
	{const nameColor = $derived(voltageTextColor(edge.mv, edge.dc === true, isDarkUi))}
	{const canLocate = $derived(
		interactive && Boolean((edge.pts && edge.pts.length > 0) || edge.bbox)
	)}
	{const showGrid = $derived(Boolean(edge.g && edge.g !== circuit.g))}
	{const boundaryBadge = $derived(boundaryBadgeInfo(edge.lk, edge.it === true))}
	{const bridgedTag = $derived(
		edge.k === 'synthetic_bus_coarse' && !edge.it && edge.lk === 'substation_endpoint'
			? 'Bridged'
			: null
	)}
	{const pathKindTag = $derived.by(() => {
		if (isInternalPath(edge)) return 'Internal path';
		if (edge.k === 'synthetic_circuit' && label !== 'Path') return 'Path';
		return null;
	})}
	{const parts = $derived(
		[
			edge.mv !== undefined && edge.mv > 0 ? formatVoltage(edge.mv) : null,
			edge.km !== undefined ? formatCircuitKm(edge.km) : null,
			showGrid ? (edge.g ?? null) : null,
			bridgedTag,
			edge.n && edge.n > 1 ? `${edge.n} junctions` : null,
			pathKindTag
		].filter((x): x is string => x !== null)
	)}
	{const hasMeta = $derived(Boolean(parts.length > 0 || boundaryBadge || edge.ur))}
	{#snippet meta()}
		{#each parts as part, idx}
			{#if idx > 0}<span aria-hidden="true">·</span>{/if}
			<span class={showGrid && part === edge.g ? 'font-medium text-neutral-700 dark:text-neutral-300' : ''}>{part}</span>
		{/each}
		{#if boundaryBadge}
			<span
				title={boundaryBadge.title}
				class="cursor-help rounded px-1 py-0 text-[10px] font-medium ring-1 {boundaryBadge.isIntertie
					? 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/30 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/30'
					: 'bg-neutral-100 text-neutral-600 ring-neutral-300/80 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700'}"
			>
				{boundaryBadge.label}
			</span>
		{/if}
		{#if edge.ur}
			<span
				title="Physically enters this substation, but this substation isn't listed in the OSM circuit relation"
				class="cursor-help rounded bg-amber-500/10 px-1 py-0 text-[10px] font-medium text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30"
			>
				Not in relation
			</span>
		{/if}
	{/snippet}
	<GraphRow
		{label}
		color={nameColor}
		onOpen={interactive ? () => inspector.focusConnection(edge) : undefined}
		onLocate={canLocate ? () => inspector.locateConnection(edge) : undefined}
		onLocateHover={canLocate ? (on) => inspector.hoverJunction(on ? edge : null) : undefined}
		onHover={interactive
			? (on) => {
					inspector.hoverCircuit(on ? edge.id : null);
					if (!on) inspector.hoverJunction(null);
				}
			: undefined}
		meta={hasMeta ? meta : undefined}
	/>
{/snippet}

{#if boundarySplits.length > 0}
	<div
		class="mt-2.5 rounded-lg border border-neutral-200/90 bg-neutral-50/90 p-2 text-[11px] dark:border-neutral-800 dark:bg-neutral-900/70"
	>
		<div class="flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-200">
			<Info class="h-3.5 w-3.5 shrink-0 text-neutral-500 dark:text-neutral-400" />
			<span>
				{splitWayEntries.length > 1
					? `${splitWayEntries.length} ways split at substation boundary`
					: 'Way split at substation boundary'}
			</span>
		</div>
		<p class="mt-1 leading-snug text-neutral-600 dark:text-neutral-400">
			{splitWayEntries.length <= 1
				? 'This OSM way enters a detailed substation without being split at the boundary, so the solver split it to separate internal wiring from outgoing paths.'
				: 'These OSM ways enter a detailed substation without being split at the boundary, so the solver split them to separate internal wiring from outgoing paths.'}
		</p>
		{#if splitWayEntries.length > 0}
			<div class="mt-1.5 flex flex-wrap gap-1">
				{#each splitWayEntries as [wid, pt] (wid)}
					<span
						class="inline-flex items-center rounded-md border border-neutral-200 bg-white text-[10px] font-medium text-neutral-700 dark:border-neutral-700/80 dark:bg-neutral-950 dark:text-neutral-300"
					>
						<a
							href={osmUrl('W', wid)}
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-0.5 px-1.5 py-0.5 hover:text-amber-700 dark:hover:text-amber-300"
						>
							<span>Way #{wid}</span>
							<ExternalLink class="h-2.5 w-2.5 shrink-0" />
						</a>
						{#if pt && interactive}
							<button
								type="button"
								onclick={() => inspector.zoomToPoint(pt)}
								title="Zoom to split node"
								aria-label={`Zoom to split node on way #${wid}`}
								class="inline-flex items-center border-l border-neutral-200 px-1 py-0.5 text-neutral-400 hover:text-amber-600 dark:border-neutral-700/80 dark:text-neutral-500 dark:hover:text-amber-400"
							>
								<GitCommitHorizontal class="h-2.5 w-2.5" />
							</button>
						{/if}
					</span>
				{/each}
			</div>
		{/if}
	</div>
{/if}

{#if collidingOthers.length > 0}
	<div
		class="mt-2.5 rounded-lg border border-rose-500/35 bg-rose-500/8 p-2 text-[11px] dark:border-rose-400/30 dark:bg-rose-500/10"
	>
		<div class="flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-300">
			<AlertTriangle class="h-3.5 w-3.5 shrink-0" />
			<span>Grid overlaps {collidingOthers.join(', ')}</span>
		</div>
	</div>
{/if}

{#if sortedEdges.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div class="mb-1.5 flex items-center justify-between gap-2">
			<span
				class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
			>
				{#if totalEdgeCount > edges.length}
					Junctions ({sortedEdges.length}+)
				{:else}
					{sortedEdges.length === 1 ? 'Junction' : `Junctions (${sortedEdges.length})`}
				{/if}
			</span>
			{#if totalEdgeCount > edges.length}
				<span class="text-[10px] text-neutral-400 dark:text-neutral-500">
					Showing {edges.length} of {totalEdgeCount}
				</span>
			{/if}
		</div>
		<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
			{#each sortedEdges as edge (`${edge.id}:${edge.lk}:${edge.vid ?? 0}`)}
				{@render edgeItem(edge)}
			{/each}
		</ul>
	</div>
{/if}
