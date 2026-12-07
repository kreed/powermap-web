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
				>, an open map anyone can edit. Changes saved to OpenStreetMap appear here within ~1–2
				minutes at zoom 6+ (and ~15 minutes at world/continental zoom). If you don't see a recent
				edit right away, force-refresh your browser (<kbd>Ctrl+Shift+R</kbd> /
				<kbd>Cmd+Shift+R</kbd>) to clear cached tiles.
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
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">JOSM Vector Overlay</h2>
			<p>
				If you use
				<a
					href="https://josm.openstreetmap.de/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>JOSM</a
				>, you can load this live vector tile overlay directly as an imagery layer by adding the
				Mapbox Vector Style URL below in <em>Preferences → Imagery → + MVT</em>:
			</p>
			<pre
				class="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 text-xs text-amber-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-amber-300"
			>https://ohmsm.org/josm-power-overlay.json</pre>
			<p class="text-xs text-neutral-500 dark:text-neutral-400">
				Tip: right-click the overlay layer in JOSM and choose <em>Flush Tile Cache</em> to pull newly
				saved edits immediately.
			</p>
		</section>
	</article>
</div>
