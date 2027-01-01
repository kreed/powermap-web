<script lang="ts">
import { coloredVoltageTokens } from '#lib/style/palette.js';

interface Props {
	voltages: readonly number[];
	isDc?: boolean;
	isDarkUi: boolean;
}

let { voltages, isDc = false, isDarkUi }: Props = $props();

const tokens = $derived(coloredVoltageTokens(voltages, isDarkUi, isDc));
</script>

{#if tokens.length > 0}
	<span class="font-medium">
		{#each tokens as tok, idx}
			{#if idx > 0}<span class="text-neutral-400 dark:text-neutral-500">; </span>{/if}<span
				style:color={tok.color}>{tok.text}</span
			>
		{/each}
	</span>
{/if}
