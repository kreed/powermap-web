<script lang="ts">
import Check from '@lucide/svelte/icons/check';
import Copy from '@lucide/svelte/icons/copy';

const TMS_URL = 'https://ohmsm.org/tiles/raster/{z}/{x}/{y}@2x.png';
const MAPCSS_URL = 'https://ohmsm.org/ohmsm.mapcss';

let copiedKey = $state<string | null>(null);
let resetTimer: ReturnType<typeof setTimeout> | undefined;

async function copyText(key: string, text: string) {
	try {
		await navigator.clipboard.writeText(text);
		copiedKey = key;
		if (resetTimer !== undefined) clearTimeout(resetTimer);
		resetTimer = setTimeout(() => {
			copiedKey = null;
		}, 1500);
	} catch {
		// Ignore clipboard permission errors
	}
}
</script>

<svelte:head>
	<title>Edit: ΩSM</title>
</svelte:head>

{#snippet copyableUrl(key: string, url: string, label: string)}
	<div
		class="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900"
	>
		<pre class="min-w-0 flex-1 overflow-x-auto text-[11px] text-amber-700 sm:text-xs dark:text-amber-300">{url}</pre>
		<button
			type="button"
			onclick={() => copyText(key, url)}
			aria-label={copiedKey === key ? `Copied ${label}` : `Copy ${label}`}
			title={copiedKey === key ? 'Copied' : `Copy ${label}`}
			class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-200/80 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
		>
			{#if copiedKey === key}
				<Check class="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
			{:else}
				<Copy class="h-3.5 w-3.5" />
			{/if}
		</button>
	</div>
{/snippet}

<div class="h-full overflow-y-auto px-4 py-8">
	<article
		class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300 [&_a]:text-amber-600 [&_a]:underline [&_a]:hover:text-amber-500 dark:[&_a]:text-amber-400 dark:[&_a]:hover:text-amber-300"
	>
		<header class="space-y-2">
			<h1 class="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">Edit</h1>
			<p>
				Everything shown on
				<strong title="ohmsm: OpenStreetMap electric grid"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				>
				comes directly from
				<a href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer"
					>OpenStreetMap</a
				>, an open map anyone can edit. Changes saved to OpenStreetMap are imported within ~1–2
				minutes. Reload the page to fetch fresh tiles at zoom 6+; lower world/continental zoom
				levels remain cached for up to several hours.
			</p>
		</header>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Getting Started</h2>
			<ul class="list-disc space-y-1.5 pl-5">
				<li>
					New to OpenStreetMap? Start with the
					<a
						href="https://wiki.openstreetmap.org/wiki/Beginners%27_guide"
						target="_blank"
						rel="noopener noreferrer">OpenStreetMap Beginners' guide</a
					>.
				</li>
				<li>
					For conventions on mapping power lines, substations, plants, and storage, see the
					<a
						href="https://wiki.openstreetmap.org/wiki/Power_networks"
						target="_blank"
						rel="noopener noreferrer">Power networks wiki guide</a
					>.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Editor Overlay (TMS)</h2>
			<p>
				You can load this live transparent power grid overlay in
				<a href="https://josm.openstreetmap.de/" target="_blank" rel="noopener noreferrer">JOSM</a>
				(<em>Preferences → Imagery → + TMS</em>), iD / Rapid (<em>Background Settings → Custom</em>),
				Vespucci, or QGIS using the TMS URL below (max zoom 18):
			</p>
			{@render copyableUrl('tms', TMS_URL, 'TMS URL')}
			<p class="text-xs text-neutral-500 dark:text-neutral-400">
				Standard 256px tiles are also available without <code>@2x</code>. In JOSM, right-click the
				overlay layer and choose <em>Flush Tile Cache</em> to pull newly saved edits at zoom 6+
				immediately.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">
				JOSM Paint Style (MapCSS)
			</h2>
			<p>
				To render vector data directly inside JOSM with the ΩSM voltage palette, busbar/bay styling,
				and matching multi-circuit way-direction offsets, add the MapCSS URL below in
				<em>Preferences → Map Paint Styles → +</em>:
			</p>
			{@render copyableUrl('mapcss', MAPCSS_URL, 'MapCSS URL')}
			<p class="text-xs text-neutral-500 dark:text-neutral-400">
				Multi-voltage and multi-circuit lines offset tracks to the exact same left/center/right
				sides relative to way direction as on ohmsm.org (highest voltage on the left), so reversing
				a way in JOSM immediately previews how it will render here. Lines that belong to a
				<code>power=circuit</code> relation highlight with a green glow, and legacy
				<code>route=power</code> relations highlight with a yellow glow.
			</p>
		</section>
	</article>
</div>
