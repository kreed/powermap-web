<svelte:head>
	<title>Edit: ΩSM</title>
</svelte:head>

<div class="h-full overflow-y-auto px-4 py-8">
	<article
		class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300"
	>
		<header class="space-y-2">
			<h1
				class="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white"
				aria-label="ohmsm"
				title="ohmsm: OpenStreetMap electric grid"
			>
				Edit the Electric Grid
			</h1>
			<p>
				<strong title="ohmsm: OpenStreetMap electric grid"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				> (<em>ohmsm</em>) is a worldwide, minutely-updated map of electricity infrastructure in
				<a
					href="https://www.openstreetmap.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenStreetMap</a
				>. Changes you map in OpenStreetMap appear here within ~1–2 minutes.
			</p>
		</header>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">JOSM Vector Overlay</h2>
			<p>
				You can load the live vector tile overlay directly inside <strong>JOSM</strong> while
				mapping by adding this Mapbox Vector Style URL in
				<em>Preferences → Imagery → + MVT</em>:
			</p>
			<pre
				class="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 text-xs text-amber-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-amber-300"
			>https://ohmsm.org/josm-power-overlay.json</pre>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Source</h2>
			<p>
				Open source on GitHub:
				<a
					href="https://github.com/kreed/powermap-web"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>powermap-web</a
				>
				and
				<a
					href="https://github.com/kreed/powermap-tiles"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>powermap-tiles</a
				>.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Credits</h2>
			<p>
				Power and map data ©
				<a
					href="https://www.openstreetmap.org/copyright"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenStreetMap contributors</a
				>. Streets basemap by
				<a
					href="https://openfreemap.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenFreeMap</a
				>
				using ©
				<a
					href="https://openmaptiles.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenMapTiles</a
				>. Satellite imagery © Esri (Esri, Maxar, Earthstar Geographics, and the GIS User
				Community). Fuel and storage icons by Georgiana Ionescu, Oksana Latysheva, and Petr Papasov
				at
				<a
					href="https://thenounproject.com/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>the Noun Project</a
				>. Power equipment symbols from
				<a
					href="https://josm.openstreetmap.de/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>JOSM</a
				>.
			</p>
		</section>
	</article>
</div>
