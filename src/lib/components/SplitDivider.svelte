<script module lang="ts">
import type { GridFilterEntry } from '#lib/grids.js';

export type SplitBadge =
	| { kind: 'label'; text: string; tone?: 'emerald' | 'amber' | 'neutral'; dot?: boolean }
	| { kind: 'grids'; entries: readonly GridFilterEntry[] };
</script>

<script lang="ts">
import GripVertical from '@lucide/svelte/icons/grip-vertical';

interface Props {
	splitPercent: number;
	leftBadge?: SplitBadge | null;
	rightBadge?: SplitBadge | null;
	getBounds: () => DOMRect | undefined;
	onSplitPercentChange: (pct: number) => void;
}

let {
	splitPercent,
	leftBadge = null,
	rightBadge = null,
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

{#snippet sideBadge(side: 'left' | 'right', badge: SplitBadge | null)}
	{#if badge}
		<div
			class="pointer-events-none absolute top-3 whitespace-nowrap rounded-md border border-neutral-200/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/90 {side ===
			'left'
				? 'right-5'
				: 'left-5'}"
		>
			{#if badge.kind === 'grids'}
				<span class="inline-flex max-w-44 items-center gap-1.5 overflow-hidden">
					{#each badge.entries.slice(0, 2) as entry (entry.id)}
						<span
							class="inline-flex max-w-32 items-center gap-0.5 truncate {entry.mode === 'include'
								? 'text-amber-700 dark:text-amber-300'
								: 'text-rose-700 dark:text-rose-300'}"
						>
							<span>{entry.mode === 'include' ? '+' : '−'}</span>
							<span class="truncate">{entry.id}</span>
						</span>
					{/each}
					{#if badge.entries.length > 2}
						<span class="shrink-0 text-neutral-500 dark:text-neutral-400">
							+{badge.entries.length - 2}
						</span>
					{/if}
				</span>
			{:else}
				<span
					class="inline-flex max-w-44 items-center gap-1.5 truncate {badge.tone === 'emerald'
						? 'text-emerald-600 dark:text-emerald-400'
						: badge.tone === 'amber'
							? 'text-amber-700 dark:text-amber-300'
							: 'text-neutral-900 dark:text-neutral-100'}"
				>
					{#if badge.dot}
						<span
							class="h-1.5 w-1.5 shrink-0 rounded-full {badge.tone === 'amber'
								? 'bg-amber-500 dark:bg-amber-400'
								: 'bg-emerald-500 dark:bg-emerald-400'}"
						></span>
					{/if}
					<span class="truncate">{badge.text}</span>
				</span>
			{/if}
		</div>
	{/if}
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
	{@render sideBadge('left', leftBadge)}
	{@render sideBadge('right', rightBadge)}
</div>
