<script lang="ts">
import {
	AlertTriangle,
	Check,
	ChevronDown,
	ChevronUp,
	Crosshair,
	Minus,
	Plus,
	Search,
	X
} from '@lucide/svelte';
import { tick } from 'svelte';
import { slide } from 'svelte/transition';
import {
	activeGridEntries,
	cycleGridSelection,
	EMPTY_GRID_FILTER,
	formatGridKm,
	type GridFilter,
	type GridSeamSummary,
	type GridSelectionState,
	getGridSelectionState,
	gridDisplayLabel,
	gridSubLabel,
	hasGridFilter,
	otherCollidingSeeds,
	seamElementKindLabel,
	seamReasonLabel,
	type ViewportGrid
} from '#lib/grids.js';
import PaneIcon from './PaneIcon.svelte';

interface Props {
	splitView: boolean;
	leftGrid: GridFilter;
	rightGrid: GridFilter;
	grids: ViewportGrid[];
	onLeftGridChange: (next: GridFilter) => void;
	onRightGridChange: (next: GridFilter) => void;
	onJumpToSeam?: (seam: GridSeamSummary) => void;
}

let {
	splitView,
	leftGrid,
	rightGrid,
	grids,
	onLeftGridChange,
	onRightGridChange,
	onJumpToSeam
}: Props = $props();

let openSide = $state<'left' | 'right' | null>(null);
let searchQuery = $state('');
let expandedOverlapGridId = $state<string | null>(null);
let barRef: HTMLDivElement | undefined;
let searchInputEl = $state<HTMLInputElement | undefined>(undefined);

const gridById = $derived(new Map(grids.map((g) => [g.id, g])));
const overlappingViewportGrids = $derived(grids.filter((g) => g.collidingSeeds.length > 1));

const normalizedQuery = $derived(searchQuery.trim().toLowerCase());

const filteredGrids = $derived.by(() => {
	if (!normalizedQuery) return grids;
	return grids.filter(
		(g) =>
			g.id.toLowerCase().includes(normalizedQuery) ||
			(g.name?.toLowerCase().includes(normalizedQuery) ?? false)
	);
});

const showAllOption = $derived(
	!normalizedQuery || 'all grids'.includes(normalizedQuery) || 'unfiltered'.includes(normalizedQuery)
);

async function toggleMenu(side: 'left' | 'right') {
	if (openSide === side) {
		closeMenu();
		return;
	}
	openSide = side;
	searchQuery = '';
	await tick();
	searchInputEl?.focus();
}

function closeMenu() {
	openSide = null;
	searchQuery = '';
	expandedOverlapGridId = null;
}

function toggleOverlapExpand(gridId: string) {
	expandedOverlapGridId = expandedOverlapGridId === gridId ? null : gridId;
}

function handleJumpSeam(seam: GridSeamSummary) {
	closeMenu();
	onJumpToSeam?.(seam);
}

$effect(() => {
	void splitView;
	closeMenu();
});

function handleRowClick(side: 'left' | 'right', id: string) {
	const current = side === 'left' ? leftGrid : rightGrid;
	const next = cycleGridSelection(current, id);
	if (side === 'left') {
		onLeftGridChange(next);
	} else {
		onRightGridChange(next);
	}
}

function clearGrid(side: 'left' | 'right') {
	if (side === 'left') {
		onLeftGridChange(EMPTY_GRID_FILTER);
	} else {
		onRightGridChange(EMPTY_GRID_FILTER);
	}
	if (openSide === side) closeMenu();
}

function stateHint(label: string, state: GridSelectionState): string {
	if (state === 'include') return `${label}: included (click to exclude)`;
	if (state === 'exclude') return `${label}: excluded (click to clear)`;
	return `${label}: not selected (click to include)`;
}

function handleWindowClick(e: MouseEvent) {
	if (openSide && barRef && !barRef.contains(e.target as Node)) {
		closeMenu();
	}
}

function handleWindowKeydown(e: KeyboardEvent) {
	if (openSide && e.key === 'Escape') {
		closeMenu();
	}
}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

{#snippet paneIcon(side: 'left' | 'right', active: boolean)}
	<span
		title={side === 'left' ? 'Left map grid filter' : 'Right map grid filter'}
		class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border {active
			? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-400'
			: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-400'}"
	>
		<PaneIcon {side} />
	</span>
{/snippet}

{#snippet triStateBox(state: GridSelectionState)}
	<span
		aria-hidden="true"
		class="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors {state ===
		'include'
			? 'border-amber-500 bg-amber-500 text-white dark:border-amber-400 dark:bg-amber-400 dark:text-neutral-950'
			: state === 'exclude'
				? 'border-rose-500 bg-rose-500 text-white dark:border-rose-400 dark:bg-rose-500 dark:text-white'
				: 'border-neutral-300 bg-transparent dark:border-neutral-700'}"
	>
		{#if state === 'include'}
			<Plus class="h-3 w-3 stroke-[2.75]" />
		{:else if state === 'exclude'}
			<Minus class="h-3 w-3 stroke-[2.75]" />
		{/if}
	</span>
{/snippet}

{#snippet filterRow(side: 'left' | 'right', filter: GridFilter)}
	{const entries = $derived(activeGridEntries(filter))}
	{const isActive = $derived(hasGridFilter(filter))}
	{const singleEntry = $derived(entries.length === 1 ? entries[0] : null)}
	{const singleInfo = $derived(singleEntry ? gridById.get(singleEntry.id) : undefined)}
	{const singleKm = $derived(singleInfo ? formatGridKm(singleInfo.approxKm) : null)}
	{const offscreenEntries = $derived(
		entries.filter(
			(e) =>
				!gridById.has(e.id) &&
				(!normalizedQuery || e.id.toLowerCase().includes(normalizedQuery))
		)
	)}
	{const isOpen = $derived(openSide === side)}
	<div class="flex items-center gap-1.5">
		{#if splitView}
			{@render paneIcon(side, isActive)}
		{/if}

		<!-- Unified upward-opening tri-state viewport grid filter -->
		<div class="relative min-w-0 flex-1">
			<div
				class="flex h-7 w-full items-center rounded-lg border transition-colors {isActive
					? 'border-amber-500/45 bg-amber-500/10 text-neutral-900 hover:border-amber-500/65 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-neutral-100 dark:hover:border-amber-400/60'
					: 'border-neutral-200/90 bg-neutral-100/70 text-neutral-800 hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-200 dark:hover:border-neutral-700'}"
			>
				<button
					type="button"
					onclick={() => toggleMenu(side)}
					aria-haspopup="listbox"
					aria-expanded={isOpen}
					aria-label={splitView
						? side === 'left'
							? 'Left map grid filter'
							: 'Right map grid filter'
						: 'Filter synchronous grids'}
					class="flex h-full min-w-0 flex-1 items-center justify-between gap-2 px-2.5 text-left"
				>
					<span class="flex min-w-0 items-center gap-1.5">
						{#if !isActive}
							<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
							></span>
							<span class="truncate font-medium">All grids</span>
							{#if grids.length > 0}
								<span class="shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400">
									({grids.length} in view)
								</span>
							{/if}
							{#if overlappingViewportGrids.length > 0}
								<span
									class="inline-flex shrink-0 items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
								>
									<AlertTriangle class="h-2.5 w-2.5" />
									<span>
										{overlappingViewportGrids.length === 1
											? '1 overlap'
											: `${overlappingViewportGrids.length} overlaps`}
									</span>
								</span>
							{/if}
						{:else if singleEntry}
							{@render triStateBox(singleEntry.mode)}
							<span class="truncate font-semibold">
								{singleInfo ? gridDisplayLabel(singleInfo) : singleEntry.id}
							</span>
							{#if singleInfo && singleInfo.collidingSeeds.length > 1}
								{const others = $derived(otherCollidingSeeds(singleInfo.id, singleInfo.collidingSeeds))}
								<span
									class="inline-flex shrink-0 items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
									title={`Overlaps ${others.join(', ')}`}
								>
									<AlertTriangle class="h-2.5 w-2.5" />
									<span class="truncate">overlaps {others.join(', ')}</span>
								</span>
							{/if}
							{#if !singleInfo}
								<span
									class="shrink-0 rounded bg-neutral-200/80 px-1 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
								>
									off-screen
								</span>
							{/if}
						{:else}
							<span class="flex min-w-0 items-center gap-1 overflow-hidden">
								{#each entries.slice(0, 2) as entry (entry.id)}
									<span
										class="inline-flex max-w-32 shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] leading-none font-semibold {entry.mode ===
										'include'
											? 'bg-amber-500/20 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200'
											: 'bg-rose-500/20 text-rose-700 dark:bg-rose-500/25 dark:text-rose-200'}"
									>
										<span>{entry.mode === 'include' ? '+' : '−'}</span>
										<span class="truncate">{entry.id}</span>
									</span>
								{/each}
								{#if entries.length > 2}
									<span
										class="shrink-0 font-mono text-[11px] text-neutral-500 dark:text-neutral-400"
									>
										+{entries.length - 2}
									</span>
								{/if}
							</span>
						{/if}
					</span>

					<span class="flex shrink-0 items-center gap-1.5">
						{#if singleKm}
							<span
								class="hidden font-mono text-[11px] tabular-nums text-neutral-500 sm:inline dark:text-neutral-400"
							>
								{singleKm}
							</span>
						{/if}
						{#if isOpen}
							<ChevronUp class="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-400" />
						{:else}
							<ChevronDown class="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-400" />
						{/if}
					</span>
				</button>

				{#if isActive}
					<button
						type="button"
						onclick={() => clearGrid(side)}
						aria-label={splitView
							? side === 'left'
								? 'Clear left grid filter'
								: 'Clear right grid filter'
							: 'Clear grid filter'}
						title="Clear grid filter"
						class="flex h-full shrink-0 items-center justify-center border-l border-amber-500/25 px-1.5 text-neutral-500 transition-colors hover:bg-amber-500/15 hover:text-neutral-900 dark:border-amber-400/20 dark:text-neutral-400 dark:hover:bg-amber-400/15 dark:hover:text-neutral-100"
					>
						<X class="h-3.5 w-3.5" />
					</button>
				{/if}
			</div>

			{#if isOpen}
				<div
					role="listbox"
					aria-multiselectable="true"
					aria-label="Synchronous grids in viewport"
					class="absolute right-0 bottom-full left-0 z-30 mb-1.5 overflow-hidden rounded-xl border border-neutral-200/95 bg-white/95 shadow-xl backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-950/95 dark:shadow-2xl"
				>
					{#if grids.length > 6}
						<div class="border-b border-neutral-200/80 p-1.5 dark:border-neutral-800/80">
							<div class="relative flex items-center">
								<Search
									class="pointer-events-none absolute left-2 h-3.5 w-3.5 text-neutral-400 dark:text-neutral-500"
								/>
								<input
									bind:this={searchInputEl}
									bind:value={searchQuery}
									type="text"
									placeholder="Filter {grids.length} grids in view..."
									class="h-7 w-full rounded-md border border-neutral-200 bg-neutral-50/90 pr-2 pl-7 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-amber-500 focus:outline-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-amber-400"
								/>
							</div>
						</div>
					{/if}

					<div class="max-h-60 overflow-y-auto p-1">
						{#if showAllOption}
							<button
								type="button"
								role="option"
								aria-selected={!isActive}
								onclick={() => clearGrid(side)}
								class="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors {!isActive
									? 'bg-emerald-500/10 font-medium text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200'
									: 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900'}"
							>
								<span class="flex items-center gap-2">
									<span
										class="flex h-4 w-4 shrink-0 items-center justify-center"
										aria-hidden="true"
									>
										<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"
										></span>
									</span>
									<span>All grids</span>
								</span>
								{#if !isActive}
									<Check class="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
								{/if}
							</button>
						{/if}

						{#each offscreenEntries as entry (entry.id)}
							<button
								type="button"
								role="option"
								aria-selected="true"
								title={stateHint(entry.id, entry.mode)}
								onclick={() => handleRowClick(side, entry.id)}
								class="mt-0.5 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left font-medium transition-colors {entry.mode ===
								'include'
									? 'bg-amber-500/12 text-amber-900 hover:bg-amber-500/18 dark:bg-amber-400/15 dark:text-amber-200'
									: 'bg-rose-500/12 text-rose-800 hover:bg-rose-500/18 dark:bg-rose-500/15 dark:text-rose-200'}"
							>
								<span class="flex min-w-0 items-center gap-2">
									{@render triStateBox(entry.mode)}
									<span class="truncate">{entry.id}</span>
								</span>
								<span class="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400">
									off-screen
								</span>
							</button>
						{/each}

						{#if grids.length === 0}
							<p class="px-2.5 py-3 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
								No synchronous grids in the current viewport.
							</p>
						{:else if filteredGrids.length === 0}
							<p class="px-2.5 py-3 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
								No matching grids in view.
							</p>
						{:else}
							{#each filteredGrids as grid (grid.id)}
								{const state = $derived(getGridSelectionState(filter, grid.id))}
								{const label = $derived(gridDisplayLabel(grid))}
								{const sub = $derived(gridSubLabel(grid))}
								{const kmLabel = $derived(formatGridKm(grid.approxKm))}
								{const hasOverlap = $derived(grid.collidingSeeds.length > 1)}
								{const overlapOthers = $derived(
									hasOverlap ? otherCollidingSeeds(grid.id, grid.collidingSeeds) : []
								)}
								{const seamsExpanded = $derived(expandedOverlapGridId === grid.id)}
								<div class="mt-0.5">
									<div class="flex items-center gap-1">
										<button
											type="button"
											role="option"
											aria-selected={state !== 'none'}
											aria-label={stateHint(label, state)}
											title={stateHint(label, state)}
											onclick={() => handleRowClick(side, grid.id)}
											class="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors {state ===
											'include'
												? 'bg-amber-500/12 font-medium text-amber-900 hover:bg-amber-500/18 dark:bg-amber-400/15 dark:text-amber-200'
												: state === 'exclude'
													? 'bg-rose-500/12 font-medium text-rose-800 hover:bg-rose-500/18 dark:bg-rose-500/15 dark:text-rose-200'
													: 'text-neutral-800 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-900'}"
										>
											<span class="flex min-w-0 items-center gap-2">
												{@render triStateBox(state)}
												<span class="truncate">{label}</span>
												{#if sub}
													<span
														class="shrink-0 font-mono text-[10px] text-neutral-400 dark:text-neutral-500"
													>
														{sub}
													</span>
												{/if}
												{#if hasOverlap}
													<span
														class="inline-flex shrink-0 items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
														title={`Overlaps ${overlapOthers.join(', ')}`}
													>
														<AlertTriangle class="h-2.5 w-2.5" />
														<span>overlaps {overlapOthers.join(', ')}</span>
													</span>
												{/if}
											</span>
											{#if kmLabel}
												<span
													class="shrink-0 font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400"
												>
													{kmLabel}
												</span>
											{/if}
										</button>
										{#if hasOverlap && grid.seams.length > 0 && onJumpToSeam}
											<button
												type="button"
												onclick={() => toggleOverlapExpand(grid.id)}
												aria-expanded={seamsExpanded}
												title={seamsExpanded ? 'Hide suspect seams' : 'Show suspect seams'}
												class="shrink-0 rounded-lg border border-rose-500/35 bg-rose-500/10 px-1.5 py-1 text-[10px] font-medium text-rose-700 transition-colors hover:bg-rose-500/20 dark:border-rose-400/30 dark:text-rose-300 dark:hover:bg-rose-400/20"
											>
												{grid.seams.length} {grid.seams.length === 1 ? 'seam' : 'seams'}
											</button>
										{/if}
									</div>
									{#if seamsExpanded && grid.seams.length > 0 && onJumpToSeam}
										<div
											class="mt-1 ml-6 space-y-1 rounded-lg border border-rose-500/25 bg-rose-500/6 p-1.5 dark:border-rose-400/20 dark:bg-rose-500/10"
										>
											{#each grid.seams as seam}
												<div class="flex items-center justify-between gap-2 text-[11px]">
													<div class="min-w-0">
														<div class="truncate font-medium text-neutral-900 dark:text-neutral-100">
															{seam.label ?? seamElementKindLabel(seam.elementKind)}
														</div>
														<div class="truncate text-[10px] text-neutral-500 dark:text-neutral-400">
															{seam.seedA} ↔ {seam.seedB} · {seamReasonLabel(seam.reason)}
														</div>
													</div>
													<button
														type="button"
														onclick={() => handleJumpSeam(seam)}
														class="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-500/20 dark:border-rose-400/35 dark:text-rose-300 dark:hover:bg-rose-400/20"
													>
														<Crosshair class="h-2.5 w-2.5" />
														<span>Jump</span>
													</button>
												</div>
											{/each}
										</div>
									{/if}
								</div>
							{/each}
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>

	{#if singleInfo && singleInfo.collidingSeeds.length > 1 && singleInfo.seams.length > 0 && onJumpToSeam}
		<div
			class="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/8 px-2 py-1 text-[11px] dark:border-rose-400/25 dark:bg-rose-500/10"
		>
			<span class="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
				<AlertTriangle class="h-3 w-3 shrink-0" />
				<span>Suspect seams:</span>
			</span>
			{#each singleInfo.seams.slice(0, 4) as seam}
				<button
					type="button"
					onclick={() => handleJumpSeam(seam)}
					title={`${seam.seedA} ↔ ${seam.seedB}: ${seamReasonLabel(seam.reason)}`}
					class="inline-flex max-w-44 items-center gap-1 rounded border border-rose-500/35 bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 transition-colors hover:bg-rose-500/15 dark:border-rose-400/30 dark:bg-neutral-950/70 dark:text-rose-300 dark:hover:bg-rose-400/20"
				>
					<Crosshair class="h-2.5 w-2.5 shrink-0" />
					<span class="truncate">{seam.label ?? seamReasonLabel(seam.reason)}</span>
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

<div bind:this={barRef} class="flex min-w-0 flex-col">
	{@render filterRow('left', leftGrid)}

	{#if splitView}
		<div transition:slide={{ duration: 180 }} class="pt-1.5">
			{@render filterRow('right', rightGrid)}
		</div>
	{/if}
</div>
