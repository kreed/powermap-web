<script lang="ts">
import { Maximize2, X } from '@lucide/svelte';
import {
	type CircuitBbox,
	type CircuitSummary,
	circuitChipLabel,
	circuitDescription,
	unionCircuitBbox
} from '#lib/circuits.js';

interface Props {
	circuits: readonly CircuitSummary[];
	inspectedCircuitId: number | null;
	onInspect: (circuit: CircuitSummary) => void;
	onRemove: (circuitId: number) => void;
	onZoomToFit: (bbox: CircuitBbox) => void;
	onClear: () => void;
}

let { circuits, inspectedCircuitId, onInspect, onRemove, onZoomToFit, onClear }: Props = $props();

const combinedBbox = $derived(unionCircuitBbox(circuits));
</script>

<section
	aria-label="Focused circuits"
	class="pointer-events-auto flex max-w-[min(94vw,44rem)] items-center gap-2 rounded-xl border border-neutral-200/90 bg-white/90 px-2.5 py-1.5 text-xs text-neutral-800 shadow-lg backdrop-blur-md dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl"
>
	<span
		class="shrink-0 text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
	>
		{circuits.length === 1 ? 'Circuit' : `Circuits (${circuits.length})`}
	</span>

	<div class="flex max-h-20 min-w-0 flex-1 flex-wrap items-center gap-1 overflow-y-auto">
		{#each circuits as circuit (circuit.id)}
			{const isInspected = $derived(inspectedCircuitId === circuit.id)}
			<div
				class="inline-flex max-w-52 items-center rounded-md border text-[11px] transition-colors {isInspected
					? 'border-amber-500/60 bg-amber-500/15 text-amber-900 dark:border-amber-400/55 dark:bg-amber-400/20 dark:text-amber-200'
					: 'border-neutral-200 bg-neutral-100/80 text-neutral-800 dark:border-neutral-700/80 dark:bg-neutral-900/80 dark:text-neutral-200'}"
			>
				<button
					type="button"
					onclick={() => onInspect(circuit)}
					title={circuitDescription(circuit)}
					class="min-w-0 truncate px-1.5 py-0.5 text-left font-medium hover:text-amber-700 dark:hover:text-amber-300"
				>
					{circuitChipLabel(circuit)}
				</button>
				<button
					type="button"
					onclick={() => onRemove(circuit.id)}
					aria-label={`Remove ${circuitChipLabel(circuit)}`}
					title="Remove circuit"
					class="shrink-0 rounded-r-md p-0.5 text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-white"
				>
					<X class="h-3 w-3" />
				</button>
			</div>
		{/each}
	</div>

	<div class="flex shrink-0 items-center gap-1 border-l border-neutral-200/80 pl-2 dark:border-neutral-800/80">
		{#if combinedBbox}
			<button
				type="button"
				onclick={() => onZoomToFit(combinedBbox)}
				title="Zoom to fit focused circuits"
				class="inline-flex h-6 items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 text-[11px] font-medium whitespace-nowrap text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20"
			>
				<Maximize2 class="h-3 w-3" />
				<span class="hidden sm:inline">Zoom to fit</span>
			</button>
		{/if}
		<button
			type="button"
			onclick={onClear}
			aria-label="Clear focused circuits"
			title="Clear focused circuits"
			class="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
		>
			<X class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Clear</span>
		</button>
	</div>
</section>
