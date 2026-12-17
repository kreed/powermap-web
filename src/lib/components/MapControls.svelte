<script lang="ts">
import {
	ChevronDown,
	ChevronUp,
	Layers,
	Map as MapIcon,
	Palette,
	SlidersHorizontal
} from '@lucide/svelte';
import { onMount } from 'svelte';
import type { ImageryMode } from '#lib/style/basemaps.js';
import {
	HVDC_COLORS,
	MISSING_VOLTAGE_COLOR,
	VOLTAGE_GROUPS,
	VOLTAGE_TIERS
} from '#lib/style/palette.js';
import type { LayerVisibility } from '#lib/style/power-layers.js';

export type { ImageryMode };

interface Props {
	imagery: ImageryMode;
	isDarkBg: boolean;
	visibility: LayerVisibility;
	highlightGridId?: string | null;
	invertGridHighlight?: boolean;
	onImageryChange: (mode: ImageryMode) => void;
	onVisibilityChange: (key: keyof LayerVisibility) => void;
	onToggleInvertGridHighlight?: () => void;
	onClearGridHighlight?: () => void;
}

let {
	imagery,
	isDarkBg,
	visibility,
	highlightGridId = null,
	invertGridHighlight = false,
	onImageryChange,
	onVisibilityChange,
	onToggleInvertGridHighlight,
	onClearGridHighlight
}: Props = $props();

let open = $state(false);
let layersOpen = $state(false);
let legendOpen = $state(false);

onMount(() => {
	open = window.innerWidth >= 640;
});

const imageryOptions: { id: ImageryMode; label: string }[] = [
	{ id: 'streets', label: 'Streets' },
	{ id: 'imagery', label: 'Imagery' },
	{ id: 'off', label: 'Off' }
];

const toggleItems: { key: keyof LayerVisibility; label: string }[] = [
	{ key: 'lines', label: 'Lines & cables' },
	{ key: 'substations', label: 'Substations' },
	{ key: 'plants', label: 'Plants & generators' },
	{ key: 'equipment', label: 'Towers & equipment' }
];

const legendGroups = $derived(
	VOLTAGE_GROUPS.map((group) => {
		const tiers = [...VOLTAGE_TIERS]
			.reverse()
			.filter((t) => t.group === group.id)
			.map((t) => ({ color: t.color, label: t.label, bordered: false }));
		const hvdcColor = isDarkBg ? HVDC_COLORS.dark : HVDC_COLORS.light;
		const items =
			group.id === 'transmission'
				? [{ color: hvdcColor, label: 'HVDC', bordered: true }, ...tiers]
				: group.id === 'distribution'
					? [...tiers, { color: MISSING_VOLTAGE_COLOR, label: '< 20 kV / other', bordered: false }]
					: tiers;
		return { id: group.id, label: group.label, items };
	})
);
</script>

{#if !open}
	<button
		type="button"
		onclick={() => (open = true)}
		aria-label="Map Settings"
		aria-expanded="false"
		title="Map Settings"
		class="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-xl border border-neutral-200/90 bg-white/90 text-neutral-800 shadow-lg backdrop-blur-md transition-colors hover:bg-neutral-100/90 dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl dark:hover:bg-neutral-900/90"
	>
		<SlidersHorizontal class="h-4 w-4 text-amber-500 dark:text-amber-400" aria-hidden="true" />
	</button>
{:else}
	<div
		class="pointer-events-auto w-64 rounded-xl border border-neutral-200/90 bg-white/90 text-xs text-neutral-800 shadow-lg backdrop-blur-md dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl"
	>
		<button
			type="button"
			onclick={() => (open = false)}
			aria-expanded="true"
			class="flex w-full items-center justify-between rounded-xl px-3 py-2.5 font-medium text-neutral-900 hover:bg-neutral-100/70 dark:text-neutral-100 dark:hover:bg-neutral-900/60"
		>
			<span class="flex items-center gap-2">
				<SlidersHorizontal class="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
				Map Settings
			</span>
			<ChevronUp class="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-400" />
		</button>

		<div class="space-y-3 border-t border-neutral-200/80 p-3 dark:border-neutral-800/80">
			<!-- Compact Streets vs Satellite basemap selector -->
			<div class="flex items-center justify-between gap-2">
				<span
					class="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400"
				>
					<MapIcon class="h-3 w-3" />
					Basemap
				</span>
				<fieldset
					aria-label="Basemap"
					class="inline-flex items-center rounded-md border border-neutral-200 p-0.5 text-[11px] dark:border-neutral-800"
				>
					{#each imageryOptions as opt}
						<button
							type="button"
							onclick={() => onImageryChange(opt.id)}
							aria-pressed={imagery === opt.id}
							class="rounded px-1.5 py-0.5 font-medium transition-colors {imagery === opt.id
								? 'bg-neutral-200/80 text-neutral-950 dark:bg-neutral-800 dark:text-neutral-100'
								: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
						>
							{opt.label}
						</button>
					{/each}
				</fieldset>
			</div>

			<!-- Collapsible layers section -->
			<div class="border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
				<button
					type="button"
					onclick={() => (layersOpen = !layersOpen)}
					class="flex w-full items-center justify-between text-[11px] font-medium uppercase tracking-wider text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
				>
					<span class="flex items-center gap-1.5">
						<Layers class="h-3 w-3" />
						Layers
					</span>
					{#if layersOpen}
						<ChevronUp class="h-3 w-3" />
					{:else}
						<ChevronDown class="h-3 w-3" />
					{/if}
				</button>

				{#if layersOpen}
					<div class="mt-2 space-y-1">
						{#each toggleItems as item}
							<label
								class="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-900/70"
							>
								<span>{item.label}</span>
								<input
									type="checkbox"
									checked={visibility[item.key]}
									onchange={() => onVisibilityChange(item.key)}
									class="h-3.5 w-3.5 rounded border-neutral-300 bg-white accent-amber-500 dark:border-neutral-700 dark:bg-neutral-900 dark:accent-amber-400"
								/>
							</label>
						{/each}
					</div>
				{/if}
			</div>

			{#if highlightGridId}
				<div
					class="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5"
				>
					<span
						class="truncate text-amber-800 dark:text-amber-200"
						title={invertGridHighlight
							? `Excluding grid: ${highlightGridId}`
							: `Grid: ${highlightGridId}`}
						>Grid: <strong>{highlightGridId}</strong></span
					>
					<div class="ml-2 flex shrink-0 items-center gap-1.5">
						{#if onToggleInvertGridHighlight}
							<button
								type="button"
								onclick={onToggleInvertGridHighlight}
								aria-pressed={invertGridHighlight}
								title={invertGridHighlight
									? `Show only ${highlightGridId}`
									: `Highlight everything except ${highlightGridId}`}
								class="rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors {invertGridHighlight
									? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-neutral-950'
									: 'text-amber-700 hover:bg-amber-500/20 hover:text-neutral-950 dark:text-amber-300 dark:hover:text-white'}"
							>
								Invert
							</button>
						{/if}
						<button
							type="button"
							onclick={onClearGridHighlight}
							class="text-[11px] text-amber-700 underline hover:text-neutral-950 dark:text-amber-300 dark:hover:text-white"
						>
							Clear
						</button>
					</div>
				</div>
			{/if}

			<!-- Collapsible voltage legend -->
			<div class="border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
				<button
					type="button"
					onclick={() => (legendOpen = !legendOpen)}
					class="flex w-full items-center justify-between text-[11px] font-medium uppercase tracking-wider text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
				>
					<span class="flex items-center gap-1.5">
						<Palette class="h-3 w-3" />
						Voltage Legend
					</span>
					{#if legendOpen}
						<ChevronUp class="h-3 w-3" />
					{:else}
						<ChevronDown class="h-3 w-3" />
					{/if}
				</button>

				{#if legendOpen}
					<div class="mt-2 space-y-2.5 text-[11px]">
						{#each legendGroups as group}
							<div>
								<div
									class="mb-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500"
								>
									{group.label}
								</div>
								<div class="grid grid-cols-2 gap-x-2 gap-y-1">
									{#each group.items as item}
										<div class="flex items-center gap-1.5">
											<span
												class="h-2 w-3.5 shrink-0 rounded-sm {item.bordered
													? 'border border-neutral-400/60 dark:border-neutral-600'
													: ''}"
												style="background: {item.color}"
											></span>
											<span class="truncate">{item.label}</span>
										</div>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
