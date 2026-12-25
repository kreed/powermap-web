<script lang="ts">
import { GripVertical } from '@lucide/svelte';
import { activeGridEntries, type GridFilter } from '#lib/grids.js';
import { formatMonthYear } from '#lib/map.js';
import type { MapTool } from './PowerMap.svelte';

interface Props {
	splitPercent: number;
	activeTool: MapTool;
	leftTs: number | null;
	rightTs: number | null;
	leftGrid: GridFilter;
	rightGrid: GridFilter;
	dataOverlayLabel?: string;
	getBounds: () => DOMRect | undefined;
	onSplitPercentChange: (pct: number) => void;
}

let {
	splitPercent,
	activeTool,
	leftTs,
	rightTs,
	leftGrid,
	rightGrid,
	dataOverlayLabel = 'Data',
	getBounds,
	onSplitPercentChange
}: Props = $props();

let dragging = $state(false);

function updateFromPointer(clientX: number) {
	const rect = getBounds();
	if (!rect) return;
	const pct = ((clientX - rect.left) / rect.width) * 100;
	onSplitPercentChange(Math.max(5, Math.min(95, pct)));
}

function onPointerDown(e: PointerEvent) {
	dragging = true;
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	updateFromPointer(e.clientX);
}

function onPointerMove(e: PointerEvent) {
	if (!dragging) return;
	updateFromPointer(e.clientX);
}

function onPointerUp() {
	dragging = false;
}
</script>

{#snippet sideBadge(side: 'left' | 'right', ts: number | null, grid: GridFilter)}
	{const entries = $derived(activeGridEntries(grid))}
	<div
		class="pointer-events-none absolute top-3 whitespace-nowrap rounded-md border border-neutral-200/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/90 {side ===
		'left'
			? 'right-5'
			: 'left-5'}"
	>
		{#if activeTool === 'history'}
			{#if ts === null}
				<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
					Today
				</span>
			{:else}
				<span class="text-neutral-900 dark:text-neutral-100">{formatMonthYear(ts)}</span>
			{/if}
		{:else if activeTool === 'grid'}
			{#if entries.length === 0}
				<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
					All grids
				</span>
			{:else}
				<span class="inline-flex max-w-44 items-center gap-1.5 overflow-hidden">
					{#each entries.slice(0, 2) as entry (entry.id)}
						<span
							class="inline-flex max-w-32 items-center gap-0.5 truncate {entry.mode === 'include'
								? 'text-amber-700 dark:text-amber-300'
								: 'text-rose-700 dark:text-rose-300'}"
						>
							<span>{entry.mode === 'include' ? '+' : '−'}</span>
							<span class="truncate">{entry.id}</span>
						</span>
					{/each}
					{#if entries.length > 2}
						<span class="shrink-0 text-neutral-500 dark:text-neutral-400">
							+{entries.length - 2}
						</span>
					{/if}
				</span>
			{/if}
		{:else if activeTool === 'data'}
			{#if side === 'left'}
				<span class="inline-flex max-w-44 items-center gap-1.5 truncate text-amber-700 dark:text-amber-300">
					<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"></span>
					<span class="truncate">{dataOverlayLabel}</span>
				</span>
			{:else}
				<span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
					Base map
				</span>
			{/if}
		{/if}
	</div>
{/snippet}

<div
	role="slider"
	tabindex="0"
	aria-label="Split view position"
	aria-valuemin={5}
	aria-valuemax={95}
	aria-valuenow={Math.round(splitPercent)}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	onkeydown={(e) => {
		if (e.key === 'ArrowLeft') onSplitPercentChange(Math.max(5, splitPercent - 2));
		if (e.key === 'ArrowRight') onSplitPercentChange(Math.min(95, splitPercent + 2));
	}}
	style="left: {splitPercent}%"
	class="absolute top-0 bottom-0 z-10 w-6 -translate-x-1/2 cursor-ew-resize touch-none select-none"
>
	<div class="mx-auto h-full w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(0,0,0,0.6)]"></div>
	<div
		class="absolute top-1/2 left-1/2 flex h-9 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-300 bg-white/95 text-neutral-700 shadow-md dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-200"
	>
		<GripVertical class="h-4 w-4" />
	</div>
	{@render sideBadge('left', leftTs, leftGrid)}
	{@render sideBadge('right', rightTs, rightGrid)}
</div>
