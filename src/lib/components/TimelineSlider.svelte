<script lang="ts">
import { HISTORY_MIN_TS } from '$lib/style/history-layers.js';

interface Props {
	timestamp: number | null; // null = Today (current production tiles)
	maxTs: number;
	ariaLabel: string;
	onChange: (ts: number | null) => void;
	onFocusSide?: () => void;
}

let { timestamp, maxTs, ariaLabel, onChange, onFocusSide }: Props = $props();

const STEP_SECS = 86_400 * 7;

// Reserve a ~6% resistance/detent zone past maxTs so reaching Today requires
// pulling deliberately past the end of the historical archive.
const historySpan = $derived(Math.max(1, maxTs - HISTORY_MIN_TS));
const detentSpan = $derived(Math.round(historySpan * 0.06));
const sliderMax = $derived(maxTs + detentSpan);
const todaySnapIn = $derived(maxTs + Math.round(detentSpan * 0.85));
const todaySnapOut = $derived(maxTs + Math.round(detentSpan * 0.35));
const sliderValue = $derived(timestamp === null ? sliderMax : timestamp);
const historyEndPct = $derived((historySpan / (historySpan + detentSpan)) * 100);

function formatMonthYear(ts: number): string {
	return new Date(ts * 1000).toLocaleDateString('en-US', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

function handleInput(e: Event & { currentTarget: HTMLInputElement }) {
	onFocusSide?.();
	const raw = Number(e.currentTarget.value);

	if (timestamp === null) {
		if (raw > todaySnapOut) {
			e.currentTarget.value = String(sliderMax);
			return;
		}
		const clamped = Math.min(raw, maxTs);
		e.currentTarget.value = String(clamped);
		onChange(clamped);
		return;
	}

	if (raw >= todaySnapIn) {
		e.currentTarget.value = String(sliderMax);
		onChange(null);
	} else if (raw > maxTs) {
		e.currentTarget.value = String(maxTs);
		if (timestamp !== maxTs) {
			onChange(maxTs);
		}
	} else {
		onChange(raw);
	}
}

function handleKeyDown(e: KeyboardEvent) {
	onFocusSide?.();
	if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
		if (timestamp !== null && timestamp >= maxTs - STEP_SECS) {
			e.preventDefault();
			onChange(null);
		}
	} else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
		if (timestamp === null) {
			e.preventDefault();
			onChange(maxTs);
		}
	} else if (e.key === 'End') {
		e.preventDefault();
		onChange(null);
	} else if (e.key === 'Home') {
		e.preventDefault();
		onChange(HISTORY_MIN_TS);
	}
}
</script>

<div class="relative flex items-center">
	<input
		type="range"
		min={HISTORY_MIN_TS}
		max={sliderMax}
		step={STEP_SECS}
		value={sliderValue}
		onpointerdown={() => onFocusSide?.()}
		oninput={handleInput}
		onkeydown={handleKeyDown}
		aria-label={ariaLabel}
		aria-valuetext={timestamp === null ? 'Today' : formatMonthYear(timestamp)}
		class="h-1.5 w-full cursor-pointer {timestamp === null
			? 'accent-emerald-500 dark:accent-emerald-400'
			: 'accent-amber-500 dark:accent-amber-400'}"
	/>
	<!-- Subtle detent notch marking the boundary before Today -->
	<span
		aria-hidden="true"
		style="left: {historyEndPct}%"
		class="pointer-events-none absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-neutral-400/70 dark:bg-neutral-500/70"
	></span>
</div>
