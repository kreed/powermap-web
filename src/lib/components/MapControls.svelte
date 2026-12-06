<script lang="ts">
import { ChevronDown, ChevronUp, Layers, SlidersHorizontal } from '@lucide/svelte';
import type { BasemapId } from '$lib/style/basemaps.js';
import { HVDC_COLOR, VOLTAGE_TIERS } from '$lib/style/palette.js';
import type { LayerVisibility } from '$lib/style/power-layers.js';

interface Props {
	basemap: BasemapId;
	visibility: LayerVisibility;
	highlightGridId: string | null;
	onBasemapChange: (b: BasemapId) => void;
	onVisibilityChange: (key: keyof LayerVisibility) => void;
	onClearGridHighlight: () => void;
}

let {
	basemap,
	visibility,
	highlightGridId,
	onBasemapChange,
	onVisibilityChange,
	onClearGridHighlight
}: Props = $props();

let open = $state(true);
let legendOpen = $state(false);

const basemapOptions: { id: BasemapId; label: string }[] = [
	{ id: 'light', label: 'Light' },
	{ id: 'dark', label: 'Dark' },
	{ id: 'satellite', label: 'Satellite' }
];

const toggleItems: { key: keyof LayerVisibility; label: string }[] = [
	{ key: 'lines', label: 'Lines & cables' },
	{ key: 'substations', label: 'Substations' },
	{ key: 'plants', label: 'Plants & generators' },
	{ key: 'equipment', label: 'Towers & equipment' }
];
</script>

<div
	class="pointer-events-auto w-64 rounded-xl border border-neutral-800/90 bg-neutral-950/90 text-xs text-neutral-200 shadow-2xl backdrop-blur-md"
>
	<button
		type="button"
		onclick={() => (open = !open)}
		class="flex w-full items-center justify-between px-3 py-2.5 font-medium text-neutral-100 hover:bg-neutral-900/60"
	>
		<span class="flex items-center gap-2">
			<SlidersHorizontal class="h-3.5 w-3.5 text-amber-400" />
			Map Settings
		</span>
		{#if open}
			<ChevronUp class="h-3.5 w-3.5 text-neutral-400" />
		{:else}
			<ChevronDown class="h-3.5 w-3.5 text-neutral-400" />
		{/if}
	</button>

	{#if open}
		<div class="space-y-3 border-t border-neutral-800/80 p-3">
			<!-- Basemap switcher -->
			<div class="space-y-1.5">
				<div class="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Basemap</div>
				<div class="grid grid-cols-3 gap-1 rounded-lg bg-neutral-900 p-1">
					{#each basemapOptions as opt}
						<button
							type="button"
							onclick={() => onBasemapChange(opt.id)}
							class="rounded-md px-2 py-1 text-center font-medium transition-colors {basemap ===
							opt.id
								? 'bg-neutral-700 text-white shadow-sm'
								: 'text-neutral-400 hover:text-neutral-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Layer toggles -->
			<div class="space-y-1.5">
				<div class="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Layers</div>
				<div class="space-y-1">
					{#each toggleItems as item}
						<label
							class="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1 hover:bg-neutral-900/70"
						>
							<span>{item.label}</span>
							<input
								type="checkbox"
								checked={visibility[item.key]}
								onchange={() => onVisibilityChange(item.key)}
								class="h-3.5 w-3.5 rounded border-neutral-700 bg-neutral-900 accent-amber-400"
							/>
						</label>
					{/each}
				</div>
			</div>

			{#if highlightGridId}
				<div
					class="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5"
				>
					<span class="truncate text-amber-200">Grid: <strong>{highlightGridId}</strong></span>
					<button
						type="button"
						onclick={onClearGridHighlight}
						class="ml-2 shrink-0 text-[11px] text-amber-300 underline hover:text-white"
					>
						Clear
					</button>
				</div>
			{/if}

			<!-- Collapsible voltage legend -->
			<div class="border-t border-neutral-800/80 pt-2">
				<button
					type="button"
					onclick={() => (legendOpen = !legendOpen)}
					class="flex w-full items-center justify-between text-[11px] font-medium uppercase tracking-wider text-neutral-400 hover:text-neutral-200"
				>
					<span class="flex items-center gap-1.5">
						<Layers class="h-3 w-3" />
						Voltage Legend
					</span>
					{#if legendOpen}
						<ChevronUp class="h-3 w-3" />
					{:else}
						<ChevronDown class="h-3 w-3" />
					{/if}
				</button>

				{#if legendOpen}
					<div class="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
						<div class="flex items-center gap-1.5">
							<span class="h-2 w-3.5 rounded-sm" style="background: {HVDC_COLOR}"></span>
							<span>HVDC</span>
						</div>
						{#each [...VOLTAGE_TIERS].reverse() as tier}
							<div class="flex items-center gap-1.5">
								<span class="h-2 w-3.5 rounded-sm" style="background: {tier.color}"></span>
								<span class="truncate">{tier.label}</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
