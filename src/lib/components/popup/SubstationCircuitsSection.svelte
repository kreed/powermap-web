<script lang="ts">
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import {
	boundaryBadgeInfo,
	type CircuitEdge,
	type CircuitSummary,
	circuitDescription,
	circuitSubtext,
	circuitVoltages,
	groupSubstationPaths,
	isInternalPath,
	parseCircuitSummaries,
	parseSubstationSolver,
	sortLineCircuits,
	substationNoPathReason,
	substationStrategyInfo
} from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { substationExcludeCandidates } from '#lib/feature-format.js';
import type { SubstationTab } from '#lib/location.js';
import { coloredVoltageTokens, voltageTextColor } from '#lib/style/palette.js';
import GraphRow from './GraphRow.svelte';

interface Props {
	props: Record<string, unknown>;
	showConnectivity: boolean;
	inspector: InspectorController;
	interactive: boolean;
	isDarkUi: boolean;
	subTab: SubstationTab;
	onSelectSubTab: (tab: SubstationTab) => void;
}

let { props, showConnectivity, inspector, interactive, isDarkUi, subTab, onSelectSubTab }: Props =
	$props();

const isSubstation = $derived(props.kind === 'substation');
const allSummaries = $derived(parseCircuitSummaries(props));
const internalPaths = $derived(showConnectivity ? allSummaries.filter(isInternalPath) : []);
const mappedLineCircuits = $derived(
	sortLineCircuits(allSummaries.filter((c) => c.k === 'mapped_circuit' && !c.ur))
);
const allLineCircuits = $derived(
	sortLineCircuits(
		(showConnectivity
			? allSummaries
			: allSummaries.filter((c) => c.k === 'mapped_circuit' && !c.ur)
		).filter((c) => !isInternalPath(c))
	)
);
const subSolverInfo = $derived(parseSubstationSolver(props.sub_solver));
const noPathReason = $derived(
	showConnectivity && isSubstation && internalPaths.length === 0
		? substationNoPathReason(props, allLineCircuits.length > 0)
		: null
);
const connectivityGroups = $derived(
	showConnectivity && isSubstation && internalPaths.length > 0
		? groupSubstationPaths(internalPaths, allLineCircuits)
		: null
);
const excludeSubstation = $derived(
	isSubstation ? substationExcludeCandidates(props.name, props.ref) : undefined
);
const hasMappedLine = $derived(allLineCircuits.some((c) => c.k === 'mapped_circuit'));
const hasInferredLine = $derived(allLineCircuits.some((c) => c.k !== 'mapped_circuit'));
</script>

{#snippet viewAllButton(list: readonly CircuitSummary[])}
	<button
		type="button"
		onclick={() => inspector.viewCircuits(list, props)}
		class="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 dark:hover:bg-amber-400/20"
	>
		View all
	</button>
{/snippet}

{#snippet pathRow(
	circuit: CircuitSummary,
	opts?: {
		parentGridId?: string | null;
		hoverLeaveId?: number | null;
		junctionEdge?: CircuitEdge;
		showConnectivityBadges?: boolean;
	}
)}
	{const desc = $derived(circuitDescription(circuit, excludeSubstation))}
	{const subtext = $derived(circuitSubtext(circuit, showConnectivity, opts?.parentGridId))}
	{const edge = $derived(opts?.junctionEdge)}
	{const boundaryBadge = $derived(
		opts?.showConnectivityBadges && edge ? boundaryBadgeInfo(edge.lk, edge.it === true) : null
	)}
	{const unlistedInRel = $derived(
		Boolean(opts?.showConnectivityBadges && (circuit.ur || edge?.ur))
	)}
	{const canLocate = $derived(
		Boolean(interactive && edge && ((edge.pts && edge.pts.length > 0) || edge.bbox))
	)}
	{const hasMeta = $derived(Boolean(subtext || boundaryBadge || unlistedInRel))}
	{#snippet rowMeta()}
		{#if subtext}<span>{subtext}</span>{/if}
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
		{#if unlistedInRel}
			<span
				title="Physically enters this substation, but this substation isn't listed in the OSM circuit relation"
				class="cursor-help rounded bg-amber-500/10 px-1 py-0 text-[10px] font-medium text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30"
			>
				Not in relation
			</span>
		{/if}
	{/snippet}
	<GraphRow
		label={desc}
		color={voltageTextColor(circuit.mv, circuit.dc, isDarkUi)}
		onOpen={interactive ? () => inspector.viewCircuits([circuit], props) : undefined}
		onLocate={canLocate && edge ? () => inspector.locateConnection(edge) : undefined}
		onLocateHover={canLocate && edge ? (on) => inspector.hoverJunction(on ? edge : null) : undefined}
		onHover={interactive
			? (on) => {
					inspector.hoverCircuit(on ? circuit.id : (opts?.hoverLeaveId ?? null));
					if (!on) inspector.hoverJunction(null);
				}
			: undefined}
		meta={hasMeta ? rowMeta : undefined}
	/>
{/snippet}

{#if isSubstation && showConnectivity && (mappedLineCircuits.length > 0 || internalPaths.length > 0 || allLineCircuits.length > 0 || noPathReason)}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div
			role="tablist"
			aria-label="Substation circuits and connectivity"
			class="mb-2 grid grid-cols-2 gap-1 rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-900"
		>
			{#each [['circuits', 'Circuits'], ['connectivity', 'Connectivity']] as const as [id, label]}
				<button
					type="button"
					role="tab"
					aria-selected={subTab === id}
					onclick={() => onSelectSubTab(id)}
					class="rounded-md px-2 py-1 text-[11px] font-medium transition-colors {subTab === id
						? 'bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
				>
					{label}
				</button>
			{/each}
		</div>

		{#if subTab === 'circuits'}
			{#if mappedLineCircuits.length > 0 && interactive}
				{#if mappedLineCircuits.length > 1}
					<div class="mb-1.5 flex items-center justify-end">
						{@render viewAllButton(mappedLineCircuits)}
					</div>
				{/if}
				<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
					{#each mappedLineCircuits as circuit (circuit.id)}
						{@render pathRow(circuit)}
					{/each}
				</ul>
			{:else}
				<p class="py-1 text-[11px] text-neutral-500 dark:text-neutral-400">
					No mapped OSM circuits
				</p>
			{/if}
		{:else if connectivityGroups}
			<ul class="space-y-2.5">
				{#each connectivityGroups as grp, idx (grp.internalPath.id)}
					{const grpGrid = $derived(grp.internalPath.g ?? null)}
					{const strategy = $derived(substationStrategyInfo(grp.internalPath.k, subSolverInfo))}
					{const grpTitle = $derived(
						internalPaths.length === 1
							? 'Internal path'
							: `Internal path ${idx + 1} of ${internalPaths.length}`
					)}
					{const pathVoltages = $derived(circuitVoltages(grp.internalPath))}
					<li
						onmouseenter={() => interactive && inspector.hoverCircuit(grp.internalPath.id)}
						onmouseleave={() => {
							if (!interactive) return;
							inspector.hoverCircuit(null);
							inspector.hoverJunction(null);
						}}
						class="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950/60"
					>
						{#if interactive}
							<button
								type="button"
								onclick={() => inspector.viewCircuits([grp.internalPath], props)}
								class="group flex w-full items-center justify-between gap-2 border-b border-neutral-200/90 bg-neutral-100/90 px-2.5 py-2 text-left transition-colors hover:bg-neutral-200/70 dark:border-neutral-800 dark:bg-neutral-900/90 dark:hover:bg-neutral-800/80"
							>
								<div class="min-w-0">
									<div class="flex flex-wrap items-center gap-1.5">
										<span
											class="text-[10px] font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-200"
										>
											{grpTitle}
										</span>
										<span
											class="cursor-help rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 ring-1 ring-neutral-200/90 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700/80"
											title={strategy.detail}
										>
											{strategy.label}
										</span>
									</div>
									<div class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px]">
										{#if pathVoltages.length > 0}
											<span class="font-medium">
												{#each coloredVoltageTokens(pathVoltages, isDarkUi, grp.internalPath.dc === true) as tok, tidx}
													{#if tidx > 0}<span class="text-neutral-400 dark:text-neutral-500">; </span>{/if}<span
														style:color={tok.color}>{tok.text}</span
													>
												{/each}
											</span>
											<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
										{/if}
										<span class="text-neutral-500 dark:text-neutral-400">
											{grpGrid ?? 'Isolated'}
										</span>
									</div>
								</div>
								<ArrowRight
									class="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-amber-600 dark:text-neutral-500 dark:group-hover:text-amber-400"
								/>
							</button>
						{:else}
							<div
								class="border-b border-neutral-200/90 bg-neutral-100/90 px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/90 dark:text-neutral-200"
							>
								{grpTitle}
							</div>
						{/if}
						{#if grp.circuits.length > 0 && interactive}
							<ul class="divide-y divide-neutral-200/60 p-1 dark:divide-neutral-800/60">
								{#each grp.circuits as conn (conn.circuit.id)}
									{@render pathRow(conn.circuit, {
										parentGridId: grpGrid,
										hoverLeaveId: grp.internalPath.id,
										junctionEdge: conn.edge,
										showConnectivityBadges: true
									})}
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
		{:else}
			<div>
				{#if noPathReason}
					<p class="px-1 text-[11px] text-neutral-500 dark:text-neutral-400">{noPathReason}</p>
				{/if}
				{#if allLineCircuits.length > 0 && interactive}
					<ul
						class="mt-2 divide-y divide-neutral-200/70 border-t border-neutral-200/80 pt-2 dark:divide-neutral-800/70 dark:border-neutral-800/80"
					>
						{#each allLineCircuits as circuit (circuit.id)}
							{@render pathRow(circuit, { showConnectivityBadges: true })}
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</div>
{:else if interactive && allLineCircuits.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div class="mb-1.5 flex items-center justify-between gap-2">
			<span
				class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
			>
				{#if hasMappedLine && hasInferredLine}
					Circuits & paths ({allLineCircuits.length})
				{:else if hasInferredLine}
					{allLineCircuits.length === 1 ? 'Path' : `Paths (${allLineCircuits.length})`}
				{:else}
					{allLineCircuits.length === 1 ? 'Circuit' : `Circuits (${allLineCircuits.length})`}
				{/if}
			</span>
			{#if allLineCircuits.length > 1}
				{@render viewAllButton(allLineCircuits)}
			{/if}
		</div>
		<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
			{#each allLineCircuits as circuit (circuit.id)}
				{@render pathRow(circuit)}
			{/each}
		</ul>
	</div>
{/if}
