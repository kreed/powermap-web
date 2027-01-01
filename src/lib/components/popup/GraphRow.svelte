<script lang="ts">
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import GitCommitHorizontal from '@lucide/svelte/icons/git-commit-horizontal';
import type { Snippet } from 'svelte';

interface Props {
	label: string;
	color?: string;
	onOpen?: () => void;
	onLocate?: () => void;
	onHover?: (active: boolean) => void;
	onLocateHover?: (active: boolean) => void;
	meta?: Snippet;
}

let { label, color, onOpen, onLocate, onHover, onLocateHover, meta }: Props = $props();
</script>

{#snippet labelBlock()}
	<div class="min-w-0">
		<div
			class="truncate font-medium text-neutral-900 dark:text-neutral-100"
			style:color={color}
			title={label}
		>
			{label}
		</div>
		{#if meta}
			<div
				class="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400"
			>
				{@render meta()}
			</div>
		{/if}
	</div>
{/snippet}

<li
	class="flex items-center gap-0.5 py-0.5 first:pt-0 last:pb-0"
	onmouseenter={(e) => {
		if (onHover) {
			e.stopPropagation();
			onHover(true);
		}
	}}
	onmouseleave={(e) => {
		if (onHover) {
			e.stopPropagation();
			onHover(false);
		}
	}}
>
	{#if onOpen}
		<button
			type="button"
			onclick={onOpen}
			class="group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
		>
			{@render labelBlock()}
			<ArrowRight
				class="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-amber-600 dark:text-neutral-500 dark:group-hover:text-amber-400"
			/>
		</button>
	{:else}
		<div class="min-w-0 flex-1 px-1.5 py-1">{@render labelBlock()}</div>
	{/if}
	{#if onLocate}
		<button
			type="button"
			onclick={onLocate}
			onmouseenter={() => onLocateHover?.(true)}
			onmouseleave={() => onLocateHover?.(false)}
			title="Zoom to junction"
			aria-label={`Zoom to junction with ${label}`}
			class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-amber-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-amber-400"
		>
			<GitCommitHorizontal class="h-3.5 w-3.5" />
		</button>
	{/if}
</li>
