<script lang="ts">
import { config } from '#lib/config.js';
import type { ImageryMode } from '#lib/style/basemaps.js';

interface Props {
	imagery: ImageryMode;
	zClass?: string;
}

let { imagery, zClass = 'z-10' }: Props = $props();

const isDefaultEsri =
	config.imageryUrl.includes('arcgisonline.com') && config.imageryAttribution.startsWith('© Esri');
</script>

<!-- OSM.org-style non-collapsible bottom-right attribution -->
<div
	class="absolute right-0 bottom-0 {zClass} border-t border-l border-neutral-300/80 bg-white/85 px-2 py-0.5 text-[11px] leading-tight text-neutral-700 backdrop-blur-xs dark:border-neutral-800 dark:bg-neutral-950/85 dark:text-neutral-300"
>
	<a
		href="https://www.openstreetmap.org/copyright"
		target="_blank"
		rel="noopener noreferrer"
		class="hover:underline">© OpenStreetMap contributors</a
	>
	{#if imagery === 'imagery'}
		·
		{#if isDefaultEsri}
			<a
				href="https://goto.arcgisonline.com/maps/World_Imagery"
				target="_blank"
				rel="noopener noreferrer"
				title={config.imageryAttribution}
				class="hover:underline">© Esri</a
			>
		{:else}
			<span>{config.imageryAttribution}</span>
		{/if}
	{:else if imagery === 'streets'}
		·
		<a
			href="https://openfreemap.org/"
			target="_blank"
			rel="noopener noreferrer"
			class="hover:underline">OpenFreeMap</a
		>
		·
		<a
			href="https://openmaptiles.org/"
			target="_blank"
			rel="noopener noreferrer"
			class="hover:underline">© OpenMapTiles</a
		>
	{/if}
</div>
