<script lang="ts">
import {
	AlertTriangle,
	ArrowRight,
	ChevronDown,
	ChevronRight,
	ExternalLink,
	GitCommitHorizontal,
	Info
} from '@lucide/svelte';
import {
	type CircuitEdge,
	type CircuitSummary,
	edgeDisplayLabel,
	edgeLinkKindLabel,
	formatCircuitKm,
	isBoundaryEdge,
	isInternalPath,
	type SubstationExclude,
	sortCircuitEdges
} from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { otherCollidingSeeds, seamReasonLabel } from '#lib/grids.js';
import type { GridContextMeta } from '#lib/map-inspector.js';
import { osmUrl } from '#lib/osm.js';
import { voltageTextColor } from '#lib/style/palette.js';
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

let barriersOpen = $state(false);

const edges = $derived(circuit.edges ?? []);
const conductingEdges = $derived(sortCircuitEdges(edges.filter((e) => !isBoundaryEdge(e.lk))));
const barrierEdges = $derived(sortCircuitEdges(edges.filter((e) => isBoundaryEdge(e.lk))));
const totalEdgeCount = $derived(
	circuit.ec && circuit.ec > edges.length ? circuit.ec : edges.length
);

const splitWayEntries = $derived.by(() => {
	const byWay = new Map<number, [number, number] | undefined>();
	for (const s of circuit.splits ?? []) {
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
	{const nameColor = $derived(voltageTextColor(edge.mv, false, isDarkUi))}
	{const canLocate = $derived(
		interactive && Boolean((edge.pts && edge.pts.length > 0) || edge.bbox)
	)}
	{const showGrid = $derived(Boolean(edge.g && edge.g !== circuit.g))}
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
		if (isInternalPath(edge)) return 'Internal path';
		if (edge.k === 'synthetic_circuit' && label !== 'Path') return 'Path';
		return null;
	})}
	{const parts = $derived(
		[
			edge.v ?? null,
			edge.km !== undefined ? formatCircuitKm(edge.km) : null,
			showGrid ? (edge.g ?? null) : null
		].filter((x): x is string => x !== null)
	)}
	{const hasMeta = $derived(
		Boolean(parts.length > 0 || notableKindText || (edge.n && edge.n > 1) || pathKindTag)
	)}
	{#snippet meta()}
		{#each parts as part, idx}
			{#if idx > 0}<span aria-hidden="true">·</span>{/if}
			<span class={showGrid && part === edge.g ? 'font-medium text-neutral-700 dark:text-neutral-300' : ''}>{part}</span>
		{/each}
		{#if notableKindText}
			{#if parts.length > 0}<span aria-hidden="true">·</span>{/if}
			<span class={edge.it ? 'font-medium text-indigo-600 dark:text-indigo-400' : ''}>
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

{#if (circuit.splits?.length ?? 0) > 0}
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
		{#if gridContext?.seams && gridContext.seams.length > 0 && interactive}
			<ul class="mt-1.5 space-y-0.5">
				{#each gridContext.seams.slice(0, 3) as s}
					<li>
						<button
							type="button"
							onclick={() => inspector.jumpToSeam(s)}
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

{#if conductingEdges.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div class="mb-1.5 flex items-center justify-between gap-2">
			<span
				class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
			>
				{#if totalEdgeCount > edges.length}
					Junctions ({conductingEdges.length}+)
				{:else}
					{conductingEdges.length === 1 ? 'Junction' : `Junctions (${conductingEdges.length})`}
				{/if}
			</span>
			{#if totalEdgeCount > edges.length}
				<span class="text-[10px] text-neutral-400 dark:text-neutral-500">
					Showing {edges.length} of {totalEdgeCount}
				</span>
			{/if}
		</div>
		<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
			{#each conductingEdges as edge (`${edge.id}:${edge.lk}:${edge.vid ?? 0}`)}
				{@render edgeItem(edge)}
			{/each}
		</ul>
	</div>
{/if}

{#if barrierEdges.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<button
			type="button"
			onclick={() => (barriersOpen = !barriersOpen)}
			aria-expanded={barriersOpen}
			class="flex w-full items-center justify-between gap-2 text-left text-[10px] font-medium uppercase tracking-wider text-neutral-500 transition-colors hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
		>
			<span>
				{barrierEdges.length === 1 ? 'Barrier (1)' : `Barriers (${barrierEdges.length})`}
			</span>
			{#if barriersOpen}
				<ChevronDown class="h-3 w-3 shrink-0" />
			{:else}
				<ChevronRight class="h-3 w-3 shrink-0" />
			{/if}
		</button>
		{#if barriersOpen}
			<ul class="mt-1.5 divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
				{#each barrierEdges as edge (`${edge.id}:${edge.lk}:${edge.vid ?? 0}`)}
					{@render edgeItem(edge)}
				{/each}
			</ul>
		{/if}
	</div>
{/if}
