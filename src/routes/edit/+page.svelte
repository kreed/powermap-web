<svelte:head>
	<title>Edit: ΩSM</title>
</svelte:head>

<div class="h-full overflow-y-auto px-4 py-8">
	<article
		class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300"
	>
		<header class="space-y-2">
			<h1 class="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">Edit</h1>
			<p>
				Everything shown on
				<strong title="ohmsm: OpenStreetMap electric grid"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				>
				comes directly from
				<a
					href="https://www.openstreetmap.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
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
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>OpenStreetMap Beginners' guide</a
					>.
				</li>
				<li>
					For conventions on mapping power lines, substations, plants, and storage, see the
					<a
						href="https://wiki.openstreetmap.org/wiki/Power_networks"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>Power networks wiki guide</a
					>.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Editor Overlay (TMS)</h2>
			<p>
				You can load this live transparent power grid overlay in
				<a
					href="https://josm.openstreetmap.de/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>JOSM</a
				>
				(<em>Preferences → Imagery → + TMS</em>), iD / Rapid (<em>Background Settings → Custom</em>),
				Vespucci, or QGIS using the TMS URL below (max zoom 18):
			</p>
			<pre
				class="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 text-[11px] text-amber-700 sm:text-xs dark:border-neutral-800 dark:bg-neutral-900 dark:text-amber-300"
			>https://ohmsm.org/tiles/raster/&#123;z&#125;/&#123;x&#125;/&#123;y&#125;@2x.png</pre>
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
			<pre
				class="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 text-[11px] text-amber-700 sm:text-xs dark:border-neutral-800 dark:bg-neutral-900 dark:text-amber-300"
			>https://ohmsm.org/ohmsm.mapcss</pre>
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
