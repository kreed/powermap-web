<svelte:head>
	<title>About: ΩSM</title>
</svelte:head>

<div class="h-full overflow-y-auto px-4 py-8">
	<article
		class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300 [&_a]:text-amber-600 [&_a]:underline [&_a]:hover:text-amber-500 dark:[&_a]:text-amber-400 dark:[&_a]:hover:text-amber-300"
	>
		<header class="space-y-2">
			<h1 class="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">About</h1>
			<p>
				<strong title="ohmsm: OpenStreetMap electric grid"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				> (<em>ohmsm</em>) is a worldwide, minutely-updated map of the electric grid sourced from
				<a href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer"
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
					target="_blank"
					rel="noopener noreferrer">GitHub Issues</a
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
				<a href="https://supporting.openstreetmap.org/" target="_blank" rel="noopener noreferrer"
					>OpenStreetMap</a
				>
				and
				<a
					href="https://openfreemap.org/#how-can-i-sponsor-the-project"
					target="_blank"
					rel="noopener noreferrer">OpenFreeMap</a
				>.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-neutral-950 dark:text-white">Source</h2>
			<p>
				Open source on GitHub:
				<a href="https://github.com/kreed/powermap-web" target="_blank" rel="noopener noreferrer"
					>powermap-web</a
				>
				and
				<a href="https://github.com/kreed/powermap-tiles" target="_blank" rel="noopener noreferrer"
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
						target="_blank"
						rel="noopener noreferrer">OpenStreetMap contributors</a
					>.
				</li>
				<li>
					Streets basemap by
					<a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer"
						>OpenFreeMap</a
					>
					using ©
					<a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer"
						>OpenMapTiles</a
					>.
				</li>
				<li>
					Imagery basemap ©
					<a
						href="https://goto.arcgisonline.com/maps/World_Imagery"
						target="_blank"
						rel="noopener noreferrer">Esri</a
					>
					(Esri, Maxar, Earthstar Geographics, and the GIS User Community).
				</li>
				<li>
					Fuel and storage icons by Georgiana Ionescu, Oksana Latysheva, and Petr Papasov at
					<a href="https://thenounproject.com/" target="_blank" rel="noopener noreferrer"
						>the Noun Project</a
					>.
				</li>
				<li>
					Built with
					<a href="https://osm2pgsql.org/" target="_blank" rel="noopener noreferrer">osm2pgsql</a>,
					<a href="https://postgis.net/" target="_blank" rel="noopener noreferrer">PostGIS</a>,
					<a href="https://maplibre.org/martin/" target="_blank" rel="noopener noreferrer"
						>Martin</a
					>,
					<a href="https://maplibre.org/" target="_blank" rel="noopener noreferrer"
						>MapLibre GL JS</a
					>, and
					<a href="https://svelte.dev/" target="_blank" rel="noopener noreferrer">SvelteKit</a>.
				</li>
			</ul>
		</section>
	</article>
</div>
