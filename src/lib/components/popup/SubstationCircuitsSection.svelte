<script lang="ts">
import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import Minimize2 from '@lucide/svelte/icons/minimize-2';
import {
	type CircuitEdge,
	type CircuitSummary,
	circuitDescription,
	circuitMetaParts,
	circuitVoltages,
	couplingBadgeInfo,
	extractSubstationInternalTies,
	groupSubstationPaths,
	type InternalSubstationTie,
	intertieGridLabel,
	isInternalPath,
	parseCircuitSummaries,
	parseSubstationSolver,
	sortLineCircuits,
	substationNoPathReason,
	substationStrategyInfo
} from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { substationExcludeCandidates } from '#lib/feature-format.js';
import GraphRow from './GraphRow.svelte';
import ProvenanceBlock, { type ProvenanceItem } from './ProvenanceBlock.svelte';
import VoltageTokens from './VoltageTokens.svelte';

interface Props {
	props: Record<string, unknown>;
	showConnectivity: boolean;
	inspector: InspectorController;
	interactive: boolean;
	isDarkUi: boolean;
}

let { props, showConnectivity, inspector, interactive, isDarkUi }: Props = $props();

const isSubstation = $derived(props.kind === 'substation');
const allSummaries = $derived(parseCircuitSummaries(props));
const internalPaths = $derived(showConnectivity ? allSummaries.filter(isInternalPath) : []);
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
const internalTies = $derived(
	showConnectivity && isSubstation && internalPaths.length > 1
		? extractSubstationInternalTies(internalPaths)
		: []
);
const hasUniqueBusGrids = $derived.by(() => {
	if (internalPaths.length < 2) return false;
	const grids = internalPaths.map((p) => p.g).filter((g): g is string => Boolean(g));
	return grids.length === internalPaths.length && new Set(grids).size === internalPaths.length;
});
const excludeSubstation = $derived(
	isSubstation ? substationExcludeCandidates(props.name, props.ref) : undefined
);

const substationProvenance = $derived.by(() => {
	if (!isSubstation || !showConnectivity || internalPaths.length === 0) return null;
	const first = internalPaths[0];
	const strat = substationStrategyInfo(first.k, subSolverInfo);

	if (internalPaths.length === 1) {
		const isCoarse = first.k === 'synthetic_bus_coarse';
		const summary = isCoarse ? '1 bridged bus (no internal wiring)' : '1 bus (internal wiring)';
		const items: ProvenanceItem[] = [
			{
				title: isCoarse ? 'Bridged single bus' : 'Internal bus',
				detail: isCoarse
					? 'No internal busbars, bays, or switches mapped; all AC paths terminating here share one bus.'
					: strat.detail,
				onOpen: interactive ? () => inspector.viewCircuits([first], props) : undefined
			}
		];
		return { summary, items };
	}

	const tiePart =
		internalTies.length > 0
			? ` · ${internalTies.length} ${internalTies.length === 1 ? 'tie' : 'ties'}`
			: '';
	const summary = `${internalPaths.length} buses${tiePart} (internal wiring)`;
	const items: ProvenanceItem[] = internalPaths.map((bus, idx) => ({
		title: `Internal path ${idx + 1} of ${internalPaths.length}${bus.g ? ` (${bus.g})` : ''}`,
		detail: idx === 0 ? strat.detail : undefined,
		onOpen: interactive ? () => inspector.viewCircuits([bus], props) : undefined
	}));
	return { summary, items };
});

function internalTieTitle(tie: InternalSubstationTie, overrideTitle?: string): string {
	if (overrideTitle) return overrideTitle;
	switch (tie.edge.lk) {
		case 'async_tie':
			return 'Asynchronous AC-AC tie';
		case 'dc_converter':
			return 'AC/DC converter';
		case 'open_tie':
			return 'Normally open bus tie';
		case 'frequency_barrier':
			return '50/60 Hz frequency boundary';
		default:
			return 'Internal tie';
	}
}
</script>

{#snippet viewAllButton(list: readonly CircuitSummary[])}
	<button
		type="button"
		onclick={() => inspector.viewCircuits(list, props)}
		class="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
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
	{const volts = $derived(circuitVoltages(circuit))}
	{const edge = $derived(opts?.junctionEdge)}
	{const resolvedMech = $derived(edge ? inspector.resolveBarrierMechanism(edge) : null)}
	{const coupling = $derived(
		opts?.showConnectivityBadges && edge ? couplingBadgeInfo(edge.lk, resolvedMech?.badge) : null
	)}
	{const crossGrid = $derived(
		opts?.showConnectivityBadges && edge
			? intertieGridLabel(edge, opts?.parentGridId)
			: null
	)}
	{const metaParts = $derived(
		circuitMetaParts(
			circuit,
			showConnectivity,
			crossGrid ? (edge?.g ?? opts?.parentGridId) : opts?.parentGridId,
			Boolean(coupling),
			desc
		)
	)}
	{const canLocate = $derived(
		Boolean(interactive && edge && ((edge.pts && edge.pts.length > 0) || edge.bbox))
	)}
	{const hasMeta = $derived(
		Boolean(volts.length > 0 || metaParts.length > 0 || coupling || crossGrid)
	)}
	{#snippet rowMeta()}
		{#if volts.length > 0}
			<VoltageTokens voltages={volts} isDc={circuit.dc === true} {isDarkUi} />
		{/if}
		{#each metaParts as part, idx}
			{#if idx > 0 || volts.length > 0}<span aria-hidden="true">·</span>{/if}
			<span>{part}</span>
		{/each}
		{#if coupling}
			<span
				title={resolvedMech?.title ?? coupling.title}
				class="cursor-help rounded bg-neutral-100 px-1 py-0 text-[10px] font-medium text-neutral-600 ring-1 ring-neutral-300/80 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700"
			>
				{coupling.label}
			</span>
		{/if}
		{#if crossGrid}
			<span
				title={`Crosses into ${crossGrid}`}
				class="inline-flex items-center gap-0.5 rounded bg-indigo-500/10 px-1 py-0 text-[10px] font-medium text-indigo-700 ring-1 ring-indigo-500/30 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/30"
			>
				<ArrowLeftRight class="h-2.5 w-2.5 shrink-0" />
				<span>{crossGrid}</span>
			</span>
		{/if}
	{/snippet}
	<GraphRow
		label={desc}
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

{#snippet tieConnector(tie: InternalSubstationTie, showBusIndices: boolean)}
	{const resolvedMech = $derived(inspector.resolveBarrierMechanism(tie.edge))}
	{const coupling = $derived(couplingBadgeInfo(tie.edge.lk, resolvedMech?.badge))}
	{const isCrossGrid = $derived(
		Boolean((tie.gridA && tie.gridB && tie.gridA !== tie.gridB) || tie.edge.it)
	)}
	{const canLocate = $derived(
		Boolean(interactive && ((tie.edge.pts && tie.edge.pts.length > 0) || tie.edge.bbox))
	)}
	{const title = $derived(internalTieTitle(tie, resolvedMech?.title))}
	<li
		onmouseenter={() => canLocate && inspector.hoverJunction(tie.edge)}
		onmouseleave={() => canLocate && inspector.hoverJunction(null)}
		class="flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] {isCrossGrid
			? 'border-indigo-500/30 bg-indigo-500/8 text-indigo-800 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-200'
			: 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-200'}"
	>
		<div class="min-w-0">
			<div class="flex items-center gap-1.5 font-medium">
				<ArrowLeftRight class="h-3 w-3 shrink-0 opacity-80" />
				<span class="truncate">{title}</span>
			</div>
			{#if showBusIndices}
				<div class="text-[10px] opacity-75">
					Bus {tie.busAIndex}{tie.gridA ? ` (${tie.gridA})` : ''} ↔ Bus {tie.busBIndex}{tie.gridB
						? ` (${tie.gridB})`
						: ''}
				</div>
			{/if}
		</div>
		<div class="flex shrink-0 items-center gap-1">
			{#if coupling}
				<span
					title={resolvedMech?.title ?? coupling.title}
					class="rounded px-1.5 py-0 text-[10px] font-medium ring-1 {isCrossGrid
						? 'bg-indigo-500/15 text-indigo-800 ring-indigo-500/30 dark:bg-indigo-400/20 dark:text-indigo-200 dark:ring-indigo-400/35'
						: 'bg-white text-neutral-600 ring-neutral-300/80 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700'}"
				>
					{coupling.label}
				</span>
			{/if}
			{#if canLocate}
				<button
					type="button"
					onclick={() => inspector.locateConnection(tie.edge)}
					title="Zoom to tie"
					aria-label={`Zoom to ${title}`}
					class="inline-flex h-5 w-5 items-center justify-center rounded transition-colors hover:bg-black/5 dark:hover:bg-white/10"
				>
					<Minimize2 class="h-3 w-3" />
				</button>
			{/if}
		</div>
	</li>
{/snippet}

{#if isSubstation && showConnectivity && (internalPaths.length > 0 || allLineCircuits.length > 0 || noPathReason)}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		{#if connectivityGroups && connectivityGroups.length > 1}
			{#if internalPaths.length > 2 && internalTies.length > 0}
				<ul class="mb-2 space-y-1.5">
					{#each internalTies as tie (tie.key)}
						{@render tieConnector(tie, true)}
					{/each}
				</ul>
			{/if}

			<ul class="space-y-2">
				{#each connectivityGroups as grp, idx (grp.internalPath.id)}
					{const grpGrid = $derived(grp.internalPath.g ?? null)}
					{const pathVoltages = $derived(circuitVoltages(grp.internalPath))}
					{const busLabel = $derived(
						hasUniqueBusGrids && grpGrid
							? grpGrid
							: `Bus ${idx + 1} of ${connectivityGroups.length}`
					)}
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
								class="group flex w-full items-center justify-between gap-2 border-b border-neutral-200/90 bg-neutral-50/95 px-2.5 py-1.5 text-left transition-colors hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/90 dark:hover:bg-neutral-800/80"
							>
								<div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
									<span class="font-semibold text-neutral-700 dark:text-neutral-200">
										{busLabel}
									</span>
									{#if pathVoltages.length > 0}
										<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
										<VoltageTokens
											voltages={pathVoltages}
											isDc={grp.internalPath.dc === true}
											{isDarkUi}
										/>
									{/if}
									{#if !hasUniqueBusGrids}
										<span class="text-neutral-400 dark:text-neutral-500" aria-hidden="true">·</span>
										<span class="text-neutral-500 dark:text-neutral-400">
											{grpGrid ?? 'Isolated'}
										</span>
									{/if}
								</div>
								<ArrowRight
									class="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-amber-600 dark:text-neutral-500 dark:group-hover:text-amber-400"
								/>
							</button>
						{:else}
							<div
								class="border-b border-neutral-200/90 bg-neutral-50/95 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/90 dark:text-neutral-200"
							>
								{busLabel}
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

					{#if connectivityGroups.length === 2 && idx === 0 && internalTies.length > 0}
						{#each internalTies as tie (tie.key)}
							{@render tieConnector(tie, false)}
						{/each}
					{/if}
				{/each}
			</ul>
		{:else if connectivityGroups && connectivityGroups.length === 1}
			{const singleGrp = $derived(connectivityGroups[0])}
			{const singleGrid = $derived(singleGrp.internalPath.g ?? null)}
			{#if singleGrp.circuits.length > 0 && interactive}
				<div class="mb-1.5 flex items-center justify-between gap-2">
					<span
						class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
					>
						{singleGrp.circuits.length === 1 ? 'Path' : `Paths (${singleGrp.circuits.length})`}
					</span>
					{#if singleGrp.circuits.length > 1}
						{@render viewAllButton(singleGrp.circuits.map((c) => c.circuit))}
					{/if}
				</div>
				<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
					{#each singleGrp.circuits as conn (conn.circuit.id)}
						{@render pathRow(conn.circuit, {
							parentGridId: singleGrid,
							junctionEdge: conn.edge,
							showConnectivityBadges: true
						})}
					{/each}
				</ul>
			{:else}
				<p class="py-1 text-[11px] text-neutral-500 dark:text-neutral-400">No connected paths</p>
			{/if}
		{:else}
			{#if noPathReason}
				<p class="text-[11px] text-neutral-500 dark:text-neutral-400">{noPathReason}</p>
			{/if}
			{#if allLineCircuits.length > 0 && interactive}
				<div class="{noPathReason ? 'mt-2 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80' : ''}">
					<div class="mb-1.5 flex items-center justify-between gap-2">
						<span
							class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
						>
							{allLineCircuits.length === 1 ? 'Path' : `Paths (${allLineCircuits.length})`}
						</span>
						{#if allLineCircuits.length > 1}
							{@render viewAllButton(allLineCircuits)}
						{/if}
					</div>
					<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
						{#each allLineCircuits as circuit (circuit.id)}
							{@render pathRow(circuit, { showConnectivityBadges: true })}
						{/each}
					</ul>
				</div>
			{/if}
		{/if}

		{#if substationProvenance}
			<ProvenanceBlock
				summary={substationProvenance.summary}
				items={substationProvenance.items}
			/>
		{/if}
	</div>
{:else if interactive && allLineCircuits.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div class="mb-1.5 flex items-center justify-between gap-2">
			<span
				class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
			>
				{#if showConnectivity}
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
