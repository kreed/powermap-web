<script lang="ts">
import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
import ExternalLink from '@lucide/svelte/icons/external-link';
import AlertTriangle from '@lucide/svelte/icons/triangle-alert';
import {
	type CircuitEdge,
	type CircuitSummary,
	collapsePathEdgesForDisplay,
	couplingBadgeInfo,
	edgeDisplayLabel,
	formatCircuitKm,
	intertieGridLabel,
	isInternalPath,
	nonBridgingCallout,
	type SubstationExclude,
	type SubstationSolverInfo,
	sortCircuitEdges,
	substationStrategyInfo
} from '#lib/circuits.js';
import type { InspectorController } from '#lib/controllers/inspector.svelte.js';
import { otherCollidingSeeds } from '#lib/grids.js';
import type { GridContextMeta } from '#lib/map-inspector.js';
import { osmUrl } from '#lib/osm.js';
import GraphRow from './GraphRow.svelte';
import ProvenanceBlock, { type ProvenanceItem } from './ProvenanceBlock.svelte';
import VoltageTokens from './VoltageTokens.svelte';

interface Props {
	circuit: CircuitSummary;
	gridContext?: GridContextMeta;
	isInternal?: boolean;
	subSolver?: SubstationSolverInfo | null;
	excludeSubstation?: SubstationExclude;
	inspector: InspectorController;
	interactive: boolean;
	isDarkUi: boolean;
}

let {
	circuit,
	gridContext,
	isInternal = false,
	subSolver = null,
	excludeSubstation,
	inspector,
	interactive,
	isDarkUi
}: Props = $props();

const rawEdges = $derived(circuit.edges ?? []);
const sortedRawEdges = $derived(sortCircuitEdges(rawEdges));
const displayEdges = $derived(collapsePathEdgesForDisplay(sortedRawEdges, !isInternal));
const isTruncated = $derived(Boolean(circuit.ec && circuit.ec > rawEdges.length));

const sectionHeading = $derived.by(() => {
	const count = displayEdges.length;
	const suffix = isTruncated ? `${count}+` : `${count}`;
	if (isInternal) return count === 1 && !isTruncated ? 'Junction' : `Junctions (${suffix})`;
	if (displayEdges.every(isInternalPath)) {
		return count === 1 && !isTruncated ? 'Substation' : `Substations (${suffix})`;
	}
	return count === 1 && !isTruncated ? 'Connection' : `Connections (${suffix})`;
});

const callout = $derived(nonBridgingCallout(circuit));

const boundarySplits = $derived((circuit.notes ?? []).filter((n) => n.k === 'boundary_split'));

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

const inferredSubEdges = $derived(displayEdges.filter((e) => e.ur === true));

const provenance = $derived.by(() => {
	const items: ProvenanceItem[] = [];
	if (isInternal) {
		const strat = substationStrategyInfo(circuit.k, subSolver);
		items.push({
			title: `${strat.label} internal bus`,
			detail: strat.detail
		});
		for (const [wid, pt] of splitWayEntries) {
			items.push({
				title: `Boundary split on Way #${wid}`,
				detail: 'Enters substation without a node split at the fence',
				href: osmUrl('W', wid),
				linkLabel: 'Way',
				onLocate: pt && interactive ? () => inspector.zoomToPoint(pt) : undefined,
				locateTitle: 'Zoom to split node',
				isAddition: true
			});
		}
		const badge =
			splitWayEntries.length > 0
				? {
						label: `${splitWayEntries.length} ${splitWayEntries.length === 1 ? 'boundary split' : 'boundary splits'}`,
						tone: 'neutral' as const
					}
				: null;
		return {
			summary: `${strat.label} internal bus`,
			badge,
			items
		};
	}

	if (circuit.k === 'mapped_circuit' && circuit.id > 0) {
		items.push({
			title: `Circuit #${circuit.id}`,
			detail: 'Mapped OSM power=circuit relation',
			href: osmUrl('R', circuit.id),
			linkLabel: 'OSM'
		});
	} else {
		items.push({
			title: 'Inferred path',
			detail: 'Traced across connected power lines with no mapped OSM circuit'
		});
	}

	for (const edge of inferredSubEdges) {
		const canLoc = interactive && Boolean((edge.pts && edge.pts.length > 0) || edge.bbox);
		const subName = edgeDisplayLabel(edge, undefined, true);
		const { st, sid, bbox } = edge;
		items.push({
			title: subName,
			detail: 'Line terminates in substation, omitted from OSM circuit members',
			href: st && sid !== undefined ? osmUrl(st, sid) : undefined,
			linkLabel: 'OSM',
			onOpen:
				interactive && st && sid !== undefined
					? () => inspector.openSubstation(st, sid, bbox)
					: undefined,
			onLocate: canLoc ? () => inspector.locateConnection(edge) : undefined,
			onLocateHover: canLoc ? (on) => inspector.hoverJunction(on ? edge : null) : undefined,
			locateTitle: 'Zoom to junction',
			isAddition: true
		});
	}

	for (const [wid, pt] of splitWayEntries) {
		items.push({
			title: `Boundary split on Way #${wid}`,
			detail: 'Enters a detailed substation without a node split at the fence',
			href: osmUrl('W', wid),
			linkLabel: 'Way',
			onLocate: pt && interactive ? () => inspector.zoomToPoint(pt) : undefined,
			locateTitle: 'Zoom to split node',
			isAddition: true
		});
	}

	const summary =
		circuit.k === 'mapped_circuit' && circuit.id > 0
			? `From Circuit #${circuit.id}`
			: 'Inferred path';

	const badge =
		inferredSubEdges.length > 0
			? { label: `+${inferredSubEdges.length} inferred`, tone: 'warning' as const }
			: splitWayEntries.length > 0
				? {
						label: `${splitWayEntries.length} ${splitWayEntries.length === 1 ? 'boundary split' : 'boundary splits'}`,
						tone: 'neutral' as const
					}
				: null;

	return { summary, badge, items };
});

const collidingOthers = $derived(
	circuit.g && gridContext?.collidingSeeds && gridContext.collidingSeeds.length > 1
		? otherCollidingSeeds(circuit.g, gridContext.collidingSeeds)
		: []
);
</script>

{#snippet edgeItem(edge: CircuitEdge)}
	{const isSubEndpoint = $derived(!isInternal && isInternalPath(edge))}
	{const label = $derived(edgeDisplayLabel(edge, excludeSubstation, isSubEndpoint))}
	{const canLocate = $derived(
		interactive && Boolean((edge.pts && edge.pts.length > 0) || edge.bbox)
	)}
	{const resolvedMech = $derived(inspector.resolveBarrierMechanism(edge))}
	{const coupling = $derived(
		circuit.nb && edge.lk === 'open_tie' ? null : couplingBadgeInfo(edge.lk, resolvedMech?.badge)
	)}
	{const crossGrid = $derived(intertieGridLabel(edge, circuit.g))}
	{const edgeVoltages = $derived(edge.mv !== undefined && edge.mv > 0 ? [edge.mv] : [])}
	{const textParts = $derived(
		[
			!isSubEndpoint && edge.km !== undefined ? formatCircuitKm(edge.km) : null,
			!isSubEndpoint && edge.k === 'mapped_circuit' ? 'Circuit' : null,
			isInternal && isInternalPath(edge) ? 'Internal path' : null,
			isInternal && edge.n && edge.n > 1 ? `${edge.n} junctions` : null
		].filter((x): x is string => x !== null)
	)}
	{const hasMeta = $derived(
		Boolean(
			edgeVoltages.length > 0 || textParts.length > 0 || coupling || crossGrid || edge.ur
		)
	)}
	{#snippet meta()}
		{#if edgeVoltages.length > 0}
			<VoltageTokens voltages={edgeVoltages} isDc={edge.dc === true} {isDarkUi} />
		{/if}
		{#each textParts as part, idx}
			{#if idx > 0 || edgeVoltages.length > 0}<span aria-hidden="true">·</span>{/if}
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
		{#if edge.ur}
			<span
				title="Inferred endpoint — line terminates in this substation, omitted from the OSM circuit relation"
				class="cursor-help rounded bg-amber-500/10 px-1 py-0 text-[10px] font-medium text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30"
			>
				+ Inferred
			</span>
		{/if}
	{/snippet}
	<GraphRow
		{label}
		onOpen={interactive
			? () => {
					if (isSubEndpoint && edge.st && edge.sid !== undefined) {
						inspector.openSubstation(edge.st, edge.sid, edge.bbox);
					} else {
						inspector.focusConnection(edge);
					}
				}
			: undefined}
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

{#if callout}
	<div
		class="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/8 p-2 text-[11px] dark:border-amber-400/25 dark:bg-amber-400/10"
	>
		<div class="font-medium text-amber-900 dark:text-amber-200">{callout.title}</div>
		<p class="mt-0.5 leading-snug text-neutral-700 dark:text-neutral-300">
			{callout.detail}
			{#if callout.nodeId}
				<a
					href={osmUrl('N', callout.nodeId)}
					target="_blank"
					rel="noopener noreferrer"
					class="ml-0.5 inline-flex items-center gap-0.5 font-medium text-amber-700 hover:underline dark:text-amber-300"
				>
					<span>node #{callout.nodeId}</span>
					<ExternalLink class="h-2.5 w-2.5 shrink-0" />
				</a>
			{/if}
		</p>
	</div>
{/if}

<ProvenanceBlock summary={provenance.summary} badge={provenance.badge} items={provenance.items} />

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

{#if displayEdges.length > 0}
	<div class="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
		<div class="mb-1.5 flex items-center justify-between gap-2">
			<span
				class="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
			>
				{sectionHeading}
			</span>
			{#if isTruncated && circuit.ec}
				<span class="text-[10px] text-neutral-400 dark:text-neutral-500">
					Showing {rawEdges.length} of {circuit.ec}
				</span>
			{/if}
		</div>
		<ul class="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
			{#each displayEdges as edge (`${edge.id}:${edge.st ?? ''}:${edge.sid ?? 0}:${edge.lk}:${edge.vid ?? 0}`)}
				{@render edgeItem(edge)}
			{/each}
		</ul>
	</div>
{/if}
