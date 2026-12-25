<script lang="ts">
import { Eye, EyeOff, Maximize2, Plus, Tag, X } from '@lucide/svelte';
import type {
	GlobalColorModeSummary,
	GlobalFilterSummary,
	LoadedDataset,
	SwatchShape
} from '#lib/data-viewer.js';

interface Props {
	datasets: readonly LoadedDataset[];
	colorModes: readonly GlobalColorModeSummary[];
	activeColorModeId: string | null;
	hiddenCategories: ReadonlySet<string>;
	filters: readonly GlobalFilterSummary[];
	activeFilterIds: ReadonlySet<string>;
	showLabels: boolean;
	onToggleDataset: (id: string) => void;
	onFitDataset: (dataset: LoadedDataset) => void;
	onRemoveDataset: (id: string) => void;
	onAddFiles: (files: FileList | File[]) => void;
	onColorModeChange: (id: string) => void;
	onToggleCategory: (key: string) => void;
	onToggleFilter: (id: string) => void;
	onToggleLabels: () => void;
}

let {
	datasets,
	colorModes,
	activeColorModeId,
	hiddenCategories,
	filters,
	activeFilterIds,
	showLabels,
	onToggleDataset,
	onFitDataset,
	onRemoveDataset,
	onAddFiles,
	onColorModeChange,
	onToggleCategory,
	onToggleFilter,
	onToggleLabels
}: Props = $props();

let fileInputEl = $state<HTMLInputElement | undefined>(undefined);

const activeMode = $derived(
	colorModes.find((m) => m.id === activeColorModeId) ?? colorModes[0] ?? null
);

const activeCategories = $derived(
	activeMode?.type === 'category' ? activeMode.categories : []
);

const hasSecondRow = $derived(
	colorModes.length > 1 || activeCategories.length > 0 || filters.length > 0
);

function handleFileInputChange(e: Event) {
	const input = e.currentTarget as HTMLInputElement;
	if (input.files && input.files.length > 0) {
		onAddFiles(input.files);
		input.value = '';
	}
}
</script>

{#snippet swatch(color: string, shape: SwatchShape)}
	{#if shape === 'diamond'}
		<span
			class="inline-block h-2 w-2 shrink-0 rotate-45 rounded-[1px]"
			style="background: {color}"
			aria-hidden="true"
		></span>
	{:else if shape === 'square'}
		<span
			class="inline-block h-2 w-2 shrink-0 rounded-[2px]"
			style="background: {color}"
			aria-hidden="true"
		></span>
	{:else if shape === 'circle'}
		<span
			class="inline-block h-2 w-2 shrink-0 rounded-full"
			style="background: {color}"
			aria-hidden="true"
		></span>
	{:else}
		<span
			class="inline-block h-1.5 w-3 shrink-0 rounded-full"
			style="background: {color}"
			aria-hidden="true"
		></span>
	{/if}
{/snippet}

<div class="space-y-2">
	<!-- Row 1: Loaded datasets + Labels & Add actions -->
	<div class="flex items-start justify-between gap-2">
		<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
			{#each datasets as ds (ds.id)}
				<div
					class="inline-flex max-w-full items-center overflow-hidden rounded-lg border text-[11px] transition-colors {ds.visible
						? 'border-neutral-200/90 bg-neutral-100/80 text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-100'
						: 'border-neutral-200/60 bg-neutral-100/40 text-neutral-400 dark:border-neutral-800/60 dark:bg-neutral-900/40 dark:text-neutral-500'}"
				>
					<button
						type="button"
						onclick={() => onToggleDataset(ds.id)}
						aria-pressed={ds.visible}
						title={ds.visible ? `Hide ${ds.name}` : `Show ${ds.name}`}
						class="flex min-w-0 items-center gap-1.5 px-2 py-1 hover:bg-neutral-200/60 dark:hover:bg-neutral-800/70"
					>
						{#if ds.visible}
							<Eye class="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
						{:else}
							<EyeOff class="h-3 w-3 shrink-0" />
						{/if}
						<span class="truncate font-medium {!ds.visible ? 'line-through' : ''}">
							{ds.name}
						</span>
						<span class="shrink-0 font-mono text-[10px] opacity-65 tabular-nums">
							{ds.featureCount.toLocaleString()}
						</span>
					</button>

					{#if ds.bbox}
						<button
							type="button"
							onclick={() => onFitDataset(ds)}
							aria-label="Zoom to fit {ds.name}"
							title="Zoom to fit {ds.name}"
							class="border-l border-neutral-200/80 px-1.5 py-1 text-neutral-500 transition-colors hover:bg-neutral-200/60 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800/70 dark:hover:text-neutral-100"
						>
							<Maximize2 class="h-3 w-3" />
						</button>
					{/if}

					<button
						type="button"
						onclick={() => onRemoveDataset(ds.id)}
						aria-label="Remove {ds.name}"
						title="Remove {ds.name}"
						class="border-l border-neutral-200/80 px-1.5 py-1 text-neutral-500 transition-colors hover:bg-rose-500/15 hover:text-rose-600 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-400"
					>
						<X class="h-3 w-3" />
					</button>
				</div>
			{/each}
		</div>

		<div class="flex shrink-0 items-center gap-1">
			<button
				type="button"
				onclick={onToggleLabels}
				aria-pressed={showLabels}
				title={showLabels ? 'Hide data labels' : 'Show data labels'}
				class="flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors {showLabels
					? 'border-amber-500/45 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/20'
					: 'border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
			>
				<Tag class="h-3 w-3" aria-hidden="true" />
				<span class="hidden sm:inline">Labels</span>
			</button>

			<button
				type="button"
				onclick={() => fileInputEl?.click()}
				aria-label="Add GeoJSON dataset"
				title="Add GeoJSON dataset (or drag & drop)"
				class="flex h-6 items-center gap-1 rounded-md border border-neutral-200 px-2 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
			>
				<Plus class="h-3 w-3" aria-hidden="true" />
				<span class="hidden sm:inline">Add</span>
			</button>

			<input
				bind:this={fileInputEl}
				type="file"
				multiple
				accept=".geojson,.json,application/geo+json,application/json"
				onchange={handleFileInputChange}
				class="hidden"
			/>
		</div>
	</div>

	<!-- Row 2: Color mode switcher, clickable category legend, and dataset filters -->
	{#if hasSecondRow}
		<div
			class="flex flex-wrap items-center gap-1.5 border-t border-neutral-200/75 pt-2 dark:border-neutral-800/75"
		>
			{#if colorModes.length > 1}
				<fieldset
					aria-label="Color mode"
					class="inline-flex shrink-0 items-center rounded-md border border-neutral-200 p-0.5 text-[11px] dark:border-neutral-800"
				>
					{#each colorModes as mode (mode.id)}
						{const isActive = $derived(activeMode?.id === mode.id)}
						<button
							type="button"
							onclick={() => onColorModeChange(mode.id)}
							aria-pressed={isActive}
							class="rounded px-2 py-0.5 font-medium transition-colors {isActive
								? 'bg-amber-500/20 text-amber-900 dark:bg-amber-400/20 dark:text-amber-200'
								: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
						>
							{mode.label}
						</button>
					{/each}
				</fieldset>
			{/if}

			{#if activeCategories.length > 0}
				<div class="flex flex-wrap items-center gap-1">
					{#each activeCategories as cat (cat.key)}
						{const isHidden = $derived(hiddenCategories.has(cat.key))}
						<button
							type="button"
							onclick={() => onToggleCategory(cat.key)}
							aria-pressed={!isHidden}
							title={isHidden ? `Show ${cat.label}` : `Hide ${cat.label}`}
							class="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] transition-all {isHidden
								? 'border-neutral-200/60 bg-transparent text-neutral-400 opacity-55 line-through dark:border-neutral-800/60 dark:text-neutral-500'
								: 'border-neutral-200/90 bg-neutral-100/70 text-neutral-800 hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-200 dark:hover:border-neutral-700'}"
						>
							{@render swatch(cat.color, cat.shape)}
							<span class="font-medium">{cat.label}</span>
							<span class="font-mono text-[10px] opacity-65 tabular-nums">{cat.count}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if filters.length > 0}
				<div class="flex flex-wrap items-center gap-1">
					{#each filters as fl (fl.id)}
						{const isActive = $derived(activeFilterIds.has(fl.id))}
						<button
							type="button"
							onclick={() => onToggleFilter(fl.id)}
							aria-pressed={isActive}
							class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors {isActive
								? 'border-amber-500/50 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-200 dark:hover:bg-amber-400/20'
								: 'border-neutral-200/90 bg-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
						>
							<span>{fl.label}</span>
							<span class="font-mono text-[10px] opacity-70 tabular-nums">{fl.matchCount}</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
