<script lang="ts">
import { Columns2, Pause, Play } from '@lucide/svelte';
import { slide } from 'svelte/transition';
import { HISTORY_MIN_TS } from '$lib/style/power-layers.js';
import TimelineSlider from './TimelineSlider.svelte';

interface Props {
	splitView: boolean;
	leftTs: number | null;
	rightTs: number | null;
	maxTs: number;
	onSplitViewChange: (split: boolean) => void;
	onLeftTsChange: (ts: number | null) => void;
	onRightTsChange: (ts: number | null) => void;
}

let {
	splitView,
	leftTs,
	rightTs,
	maxTs,
	onSplitViewChange,
	onLeftTsChange,
	onRightTsChange
}: Props = $props();

const SPEEDS = [0.5, 1, 2, 4] as const;
const SECS_PER_YEAR = 365.25 * 86_400;

let playing = $state(false);
let speedIdx = $state(1); // default 1x (0.4 simulated years per second)
let activeSide = $state<'left' | 'right'>('left');

const speed = $derived(SPEEDS[speedIdx]);

const startYear = new Date(HISTORY_MIN_TS * 1000).getUTCFullYear();
const endYear = $derived(new Date(maxTs * 1000).getUTCFullYear());

const yearMarkers = $derived.by(() => {
	const marks: { label: string; ts: number }[] = [];
	for (let y = startYear; y <= endYear; y += 2) {
		const ts = Math.floor(Date.UTC(y, 0, 1) / 1000);
		if (ts <= maxTs - SECS_PER_YEAR * 0.75) {
			marks.push({ label: String(y), ts });
		}
	}
	return marks;
});

function formatMonthYear(ts: number): string {
	return new Date(ts * 1000).toLocaleDateString('en-US', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

function togglePlay() {
	if (!playing) {
		if (leftTs === null || leftTs >= maxTs - 86_400) {
			onLeftTsChange(HISTORY_MIN_TS);
		}
		if (splitView) {
			activeSide = 'left';
		}
	}
	playing = !playing;
}

function cycleSpeed() {
	speedIdx = (speedIdx + 1) % SPEEDS.length;
}

function handleToggleSplit() {
	playing = false;
	activeSide = 'left';
	onSplitViewChange(!splitView);
}

function handleMarkerClick(ts: number | null) {
	if (splitView && activeSide === 'right') {
		onRightTsChange(ts);
	} else {
		playing = false;
		onLeftTsChange(ts);
	}
}

const activeToday = $derived(
	splitView ? (activeSide === 'right' ? rightTs === null : leftTs === null) : leftTs === null
);

// Single 60fps requestAnimationFrame loop: always animates the primary / left pane.
$effect(() => {
	if (!playing) return;
	let rafId = 0;
	let lastMs = performance.now();

	const tick = (nowMs: number) => {
		const cur = leftTs;
		if (cur === null) {
			playing = false;
			return;
		}
		const dtSec = Math.min((nowMs - lastMs) / 1000, 0.1);
		lastMs = nowMs;
		const advance = dtSec * 0.4 * speed * SECS_PER_YEAR;
		const next = cur + advance;
		if (next >= maxTs) {
			onLeftTsChange(maxTs);
			playing = false;
			return;
		}
		onLeftTsChange(Math.round(next));
		rafId = requestAnimationFrame(tick);
	};

	rafId = requestAnimationFrame(tick);
	return () => cancelAnimationFrame(rafId);
});
</script>

{#snippet datePill(ts: number | null, side?: 'left' | 'right')}
	{@const isActive = side ? activeSide === side : false}
	{@const isToday = ts === null}
	{#if side}
		<button
			type="button"
			onclick={() => (activeSide = side)}
			title={side === 'left' ? 'Left map date' : 'Right map date'}
			aria-label={side === 'left' ? 'Select left map timeline' : 'Select right map timeline'}
			class="flex h-5 w-[5.5rem] shrink-0 items-center justify-between gap-1 rounded-md border px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors {isToday
				? isActive
					? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/50 dark:bg-emerald-400/15 dark:text-emerald-300'
					: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:border-emerald-500/50 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300'
				: isActive
					? 'border-amber-500/50 bg-amber-500/10 text-neutral-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-neutral-100'
					: 'border-neutral-200/90 bg-neutral-100/80 text-neutral-800 hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-200 dark:hover:border-neutral-700'}"
		>
			<svg
				viewBox="0 0 14 14"
				class="h-3 w-3 shrink-0 {isActive
					? isToday
						? 'text-emerald-600 dark:text-emerald-400'
						: 'text-amber-600 dark:text-amber-400'
					: 'text-neutral-400 dark:text-neutral-500'}"
				aria-hidden="true"
			>
				<rect
					x="1.25"
					y="2"
					width="11.5"
					height="10"
					rx="2"
					fill="none"
					stroke="currentColor"
					stroke-width="1.3"
				/>
				<rect
					x={side === 'left' ? 1.25 : 7}
					y="2"
					width="5.75"
					height="10"
					rx="1.5"
					fill="currentColor"
				/>
			</svg>
			{#if isToday}
				<span class="inline-flex items-center gap-1">
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
					Today
				</span>
			{:else}
				<span>{formatMonthYear(ts)}</span>
			{/if}
		</button>
	{:else}
		<div
			class="flex h-5 w-[5.5rem] shrink-0 items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors {isToday
				? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/10 dark:text-emerald-300'
				: 'border-neutral-200/90 bg-neutral-100/80 text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-100'}"
		>
			{#if isToday}
				<span class="inline-flex items-center gap-1">
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
					Today
				</span>
			{:else}
				<span>{formatMonthYear(ts)}</span>
			{/if}
		</div>
	{/if}
{/snippet}

<div
	class="pointer-events-auto w-[min(94vw,40rem)] rounded-xl border border-neutral-200/90 bg-white/90 px-3 py-2 text-xs text-neutral-800 shadow-lg backdrop-blur-md sm:px-3.5 sm:py-2.5 dark:border-neutral-800/90 dark:bg-neutral-950/90 dark:text-neutral-200 dark:shadow-2xl"
>
	<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2.5">
		<div
			class="order-2 flex items-center justify-between border-t border-neutral-200/70 pt-2 sm:contents dark:border-neutral-800/70"
		>
			<!-- Playback controls stay vertically centered in both single and split modes -->
			<div class="flex w-[4.5rem] shrink-0 items-center gap-1.5 sm:order-1">
				<button
					type="button"
					onclick={togglePlay}
					aria-label={playing
						? splitView
							? 'Pause left map time-lapse'
							: 'Pause time-lapse'
						: splitView
							? 'Play left map time-lapse'
							: 'Play time-lapse'}
					title={playing
						? 'Pause time-lapse'
						: splitView
							? 'Play left map time-lapse'
							: 'Play time-lapse'}
					class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors {playing
						? 'border-amber-500/50 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25'
						: 'border-neutral-200 text-amber-600 hover:bg-neutral-100 hover:text-amber-700 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-900 dark:hover:text-amber-300'}"
				>
					{#if playing}
						<Pause class="h-3.5 w-3.5 fill-current" />
					{:else}
						<Play class="h-3.5 w-3.5 translate-x-[1px] fill-current" />
					{/if}
				</button>
				<button
					type="button"
					onclick={cycleSpeed}
					title="Playback speed"
					class="h-7 flex-1 rounded-md border border-neutral-200 px-1 text-center font-mono text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
				>
					{speed}×
				</button>
			</div>

			<div
				class="hidden w-px shrink-0 self-stretch bg-neutral-200/80 sm:order-3 sm:block dark:bg-neutral-800/80"
			></div>

			<button
				type="button"
				onclick={handleToggleSplit}
				aria-pressed={splitView}
				aria-label={splitView ? 'Exit split view' : 'Split view'}
				title={splitView ? 'Exit split view' : 'Split view'}
				class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2 font-medium transition-colors sm:order-4 {splitView
					? 'border-amber-500/50 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25'
					: 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'}"
			>
				<Columns2 class="h-3.5 w-3.5" />
				<span>Split</span>
			</button>
		</div>

		<div class="order-1 flex min-w-0 flex-1 flex-col sm:order-2">
			<!-- Primary / Left pane slider + attached date pill (always playable) -->
			<div class="flex items-center gap-2">
				<div class="flex h-5 min-w-0 flex-1 items-center">
					<div class="w-full">
						<TimelineSlider
							timestamp={leftTs}
							{maxTs}
							ariaLabel={splitView ? 'Left map date' : 'Historical date'}
							onFocusSide={splitView ? () => (activeSide = 'left') : undefined}
							onChange={(ts) => {
								playing = false;
								onLeftTsChange(ts);
							}}
						/>
					</div>
				</div>
				{@render datePill(leftTs, splitView ? 'left' : undefined)}
			</div>

			<!-- Right pane slider + attached date pill smoothly slides open below Left pane -->
			{#if splitView}
				<div transition:slide={{ duration: 180 }} class="pt-1.5">
					<div class="flex items-center gap-2">
						<div class="flex h-5 min-w-0 flex-1 items-center">
							<div class="w-full">
								<TimelineSlider
									timestamp={rightTs}
									{maxTs}
									ariaLabel="Right map date"
									onFocusSide={() => (activeSide = 'right')}
									onChange={(ts) => onRightTsChange(ts)}
								/>
							</div>
						</div>
						{@render datePill(rightTs, 'right')}
					</div>
				</div>
			{/if}

			<!-- Shared pixel-aligned year ruler directly beneath slider track(s) -->
			<div class="mt-1 flex items-center gap-2">
				<div
					class="flex min-w-0 flex-1 items-center justify-between text-[10px] leading-none text-neutral-500 dark:text-neutral-400"
				>
					{#each yearMarkers as mark, i}
						<button
							type="button"
							onclick={() => handleMarkerClick(mark.ts)}
							class="hover:text-neutral-900 dark:hover:text-neutral-100 {i % 2 === 1
								? 'hidden sm:inline'
								: ''}"
						>
							{mark.label}
						</button>
					{/each}
					<button
						type="button"
						onclick={() => handleMarkerClick(null)}
						class="font-medium transition-colors {activeToday
							? 'text-emerald-600 dark:text-emerald-400'
							: 'hover:text-emerald-600 dark:hover:text-emerald-400'}"
					>
						Today
					</button>
				</div>
				<div class="w-[5.5rem] shrink-0"></div>
			</div>
		</div>
	</div>
</div>
