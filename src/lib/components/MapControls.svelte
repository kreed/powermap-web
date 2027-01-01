<script lang="ts">
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronUp from '@lucide/svelte/icons/chevron-up';
import Layers from '@lucide/svelte/icons/layers';
import MapIcon from '@lucide/svelte/icons/map';
import Palette from '@lucide/svelte/icons/palette';
import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
import type { ImageryMode } from '#lib/style/basemaps.js';
import {
	HVDC_COLORS,
	MISSING_VOLTAGE_COLOR,
	VOLTAGE_GROUPS,
	VOLTAGE_TIERS
} from '#lib/style/palette.js';
import type { LayerVisibility } from '#lib/style/power-layers.js';

interface Props {
	imagery: ImageryMode;
	isDarkBg: boolean;
	visibility: LayerVisibility;
	showConnectivity: boolean;
	onImageryChange: (mode: ImageryMode) => void;
	onVisibilityChange: (key: keyof LayerVisibility) => void;
	onShowConnectivityChange: (next: boolean) => void;
}

let {
	imagery,
	isDarkBg,
	visibility,
	showConnectivity,
	onImageryChange,
	onVisibilityChange,
	onShowConnectivityChange
}: Props = $props();

let open = $state(typeof window !== 'undefined' ? window.innerWidth >= 640 : true);
let layersOpen = $state(false);
let legendOpen = $state(false);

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
					aria-expanded={layersOpen}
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
						<div class="border-t border-neutral-200/80 pt-1 dark:border-neutral-800/80">
							<label
								class="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-900/70"
								title="Synchronous grids & inferred electrical connectivity"
							>
								<span>Grid connectivity</span>
								<input
									type="checkbox"
									checked={showConnectivity}
									onchange={() => onShowConnectivityChange(!showConnectivity)}
									class="h-3.5 w-3.5 rounded border-neutral-300 bg-white accent-amber-500 dark:border-neutral-700 dark:bg-neutral-900 dark:accent-amber-400"
								/>
							</label>
						</div>
					</div>
				{/if}
			</div>

			<!-- Collapsible voltage legend -->
			<div class="border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
				<button
					type="button"
					onclick={() => (legendOpen = !legendOpen)}
					aria-expanded={legendOpen}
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
						<div class="flex items-center gap-1.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
							<span
								class="h-2 w-3.5 shrink-0 rounded-sm"
								style="background: {MISSING_VOLTAGE_COLOR}"
							></span>
							<span>Unknown voltage</span>
						</div>
						<div class="border-t border-neutral-200/80 pt-2 dark:border-neutral-800/80">
							<div
								class="mb-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500"
							>
								Line Styles
							</div>
							<div class="grid grid-cols-2 gap-x-2 gap-y-1">
								<div class="flex items-center gap-1.5">
									<svg class="h-2.5 w-5 shrink-0 text-neutral-700 dark:text-neutral-200" viewBox="0 0 20 10" aria-hidden="true">
										<line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
									</svg>
									<span class="truncate">Line</span>
								</div>
								<div class="flex items-center gap-1.5">
									<svg class="h-2.5 w-5 shrink-0 text-neutral-700 dark:text-neutral-200" viewBox="0 0 20 10" aria-hidden="true">
										<line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" stroke-width="2.5" stroke-dasharray="3.5 3.5" />
									</svg>
									<span class="truncate">Cable</span>
								</div>
								<div class="flex items-center gap-1.5">
									<svg class="h-2.5 w-5 shrink-0 text-neutral-700 dark:text-neutral-200" viewBox="0 0 20 10" aria-hidden="true">
										<line x1="1" y1="5" x2="19" y2="5" class="stroke-white dark:stroke-neutral-950" stroke-width="7" />
										<line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" stroke-width="4.5" />
									</svg>
									<span class="truncate">Busbar</span>
								</div>
								<div class="flex items-center gap-1.5">
									<svg class="h-2.5 w-5 shrink-0 text-neutral-700 dark:text-neutral-200" viewBox="0 0 20 10" aria-hidden="true">
										<line x1="1" y1="5" x2="19" y2="5" class="stroke-white dark:stroke-neutral-950" stroke-width="4" />
										<line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" stroke-width="1.8" />
									</svg>
									<span class="truncate">Bay</span>
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
