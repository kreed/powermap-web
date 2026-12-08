<svelte:head>
	<title>About: ΩSM</title>
</svelte:head>

<div class="h-full overflow-y-auto px-4 py-8">
	<article
		class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300"
	>
		<header class="space-y-2">
			<h1 class="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">About</h1>
			<p>
				<strong title="ohmsm: OpenStreetMap electric grid"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				> (<em>ohmsm</em>) is a worldwide, minutely-updated map of the electric grid sourced from
				<a
					href="https://www.openstreetmap.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenStreetMap</a
				>.
			</p>
		</header>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Support</h2>
			<p>
				Report bugs or request features on
				<a
					href="https://github.com/kreed/powermap-web/issues/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>GitHub Issues</a
				>. I will do my best to respond to issues, though there is no SLA.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Donations</h2>
			<p>
				Donations are not accepted at this time, though that may be re-evaluated if traffic grows
				beyond Cloudflare's free tier limits.
			</p>
			<p>
				If you would like to support the open infrastructure that makes this map possible, please
				consider donating to
				<a
					href="https://supporting.openstreetmap.org/"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenStreetMap</a
				>
				and
				<a
					href="https://openfreemap.org/#how-can-i-sponsor-the-project"
					class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
					>OpenFreeMap</a
				>.
			</p>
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
			<ul class="list-disc space-y-1.5 pl-5">
				<li>
					Power and map data ©
					<a
						href="https://www.openstreetmap.org/copyright"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>OpenStreetMap contributors</a
					>.
				</li>
				<li>
					Streets basemap by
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
					>.
				</li>
				<li>
					Imagery basemap ©
					<a
						href="https://goto.arcgisonline.com/maps/World_Imagery"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>Esri</a
					>
					(Esri, Maxar, Earthstar Geographics, and the GIS User Community).
				</li>
				<li>
					Fuel and storage icons by Georgiana Ionescu, Oksana Latysheva, and Petr Papasov at
					<a
						href="https://thenounproject.com/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>the Noun Project</a
					>; power equipment symbols from
					<a
						href="https://josm.openstreetmap.de/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>JOSM</a
					>.
				</li>
				<li>
					Built with
					<a
						href="https://osm2pgsql.org/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>osm2pgsql</a
					>,
					<a
						href="https://postgis.net/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>PostGIS</a
					>,
					<a
						href="https://maplibre.org/martin/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>Martin</a
					>,
					<a
						href="https://maplibre.org/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>MapLibre GL JS</a
					>, and
					<a
						href="https://svelte.dev/"
						class="text-amber-600 underline hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
						>SvelteKit</a
					>.
				</li>
			</ul>
		</section>
	</article>
</div>
