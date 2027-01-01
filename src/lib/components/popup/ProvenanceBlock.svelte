<script lang="ts" module>
export interface ProvenanceItem {
	title: string;
	detail?: string;
	href?: string;
	linkLabel?: string;
	onLocate?: () => void;
	onLocateHover?: (active: boolean) => void;
	locateTitle?: string;
	onOpen?: () => void;
	isAddition?: boolean;
}
</script>

<script lang="ts">
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import ExternalLink from '@lucide/svelte/icons/external-link';
import Minimize2 from '@lucide/svelte/icons/minimize-2';

interface Props {
	summary: string;
	badge?: { label: string; tone: 'warning' | 'neutral' } | null;
	items?: readonly ProvenanceItem[];
}

let { summary, badge = null, items = [] }: Props = $props();

let expanded = $state(false);
const canExpand = $derived(items.length > 0);
const additionCount = $derived(items.filter((item) => item.isAddition).length);
</script>

<div
	class="mt-2.5 overflow-hidden rounded-lg border border-neutral-200/90 bg-neutral-50/90 text-[11px] dark:border-neutral-800 dark:bg-neutral-900/70"
>
	{#if canExpand}
		<button
			type="button"
			onclick={() => (expanded = !expanded)}
			aria-expanded={expanded}
			class="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-neutral-100/90 dark:hover:bg-neutral-800/70"
		>
			<span class="inline-flex min-w-0 items-center gap-1.5">
				{#if expanded}
					<ChevronDown class="h-3 w-3 shrink-0 text-neutral-400 dark:text-neutral-500" />
				{:else}
					<ChevronRight class="h-3 w-3 shrink-0 text-neutral-400 dark:text-neutral-500" />
				{/if}
				<span class="truncate font-medium text-neutral-600 dark:text-neutral-300">{summary}</span>
			</span>
			{#if badge}
				<span
					class="shrink-0 rounded px-1.5 py-0 text-[10px] font-medium ring-1 {badge.tone ===
					'warning'
						? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30'
						: 'bg-white text-neutral-600 ring-neutral-200/90 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700'}"
				>
					{badge.label}
				</span>
			{/if}
		</button>
	{:else}
		<div class="flex items-center justify-between gap-2 px-2.5 py-1.5">
			<span class="truncate font-medium text-neutral-600 dark:text-neutral-300">{summary}</span>
			{#if badge}
				<span
					class="shrink-0 rounded px-1.5 py-0 text-[10px] font-medium ring-1 {badge.tone ===
					'warning'
						? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30'
						: 'bg-white text-neutral-600 ring-neutral-200/90 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700'}"
				>
					{badge.label}
				</span>
			{/if}
		</div>
	{/if}

	{#if expanded && canExpand}
		<div
			class="space-y-1.5 border-t border-neutral-200/80 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-950/70"
		>
			{#each items as item, idx}
				{#if item.isAddition && (idx === 0 || !items[idx - 1]?.isAddition)}
					<div
						class="pt-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400"
					>
						{additionCount > 1 ? '+ Inferred additions' : '+ Inferred addition'}
					</div>
				{/if}
				<div
					class="rounded-md border px-2 py-1.5 {item.isAddition
						? 'border-amber-500/30 bg-amber-500/8 dark:border-amber-400/25 dark:bg-amber-400/10'
						: 'border-neutral-200/80 bg-neutral-50/80 dark:border-neutral-800 dark:bg-neutral-900/60'}"
				>
					<div class="flex items-center justify-between gap-1.5">
						{#if item.onOpen}
							<button
								type="button"
								onclick={item.onOpen}
								class="group inline-flex min-w-0 items-center gap-1 text-left font-medium {item.isAddition
									? 'text-amber-800 hover:text-amber-950 dark:text-amber-300 dark:hover:text-amber-200'
									: 'text-neutral-800 hover:text-amber-700 dark:text-neutral-200 dark:hover:text-amber-300'}"
							>
								<span class="truncate">{item.title}</span>
								<ArrowRight class="h-3 w-3 shrink-0 text-neutral-400 group-hover:text-amber-600" />
							</button>
						{:else}
							<span
								class="min-w-0 truncate font-medium {item.isAddition
									? 'text-amber-800 dark:text-amber-300'
									: 'text-neutral-800 dark:text-neutral-200'}"
							>
								{item.title}
							</span>
						{/if}

						<div class="flex shrink-0 items-center gap-1">
							{#if item.href}
								<a
									href={item.href}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-600 hover:underline dark:text-amber-400"
								>
									<span>{item.linkLabel ?? 'OSM'}</span>
									<ExternalLink class="h-2.5 w-2.5 shrink-0" />
								</a>
							{/if}
							{#if item.onLocate}
								<button
									type="button"
									onclick={item.onLocate}
									onmouseenter={() => item.onLocateHover?.(true)}
									onmouseleave={() => item.onLocateHover?.(false)}
									title={item.locateTitle ?? 'Zoom to location'}
									aria-label={`${item.locateTitle ?? 'Zoom to location'} (${item.title})`}
									class="inline-flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-amber-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-amber-400"
								>
									<Minimize2 class="h-3 w-3" />
								</button>
							{/if}
						</div>
					</div>
					{#if item.detail}
						<p class="mt-0.5 leading-snug text-[10px] text-neutral-600 dark:text-neutral-400">
							{item.detail}
						</p>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
