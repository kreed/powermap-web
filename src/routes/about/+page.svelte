<div class="h-full overflow-y-auto px-4 py-8">
	<article class="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-neutral-300">
		<header class="space-y-2">
			<h1
				class="text-2xl font-bold tracking-tight text-white"
				aria-label="ohmsm"
				title="ohmsm — OpenStreetMap High Voltage"
			>
				ΩSM
			</h1>
			<p class="text-xs font-medium uppercase tracking-wider text-amber-400">
				OpenStreetMap High Voltage
			</p>
			<p>
				<strong title="ohmsm — OpenStreetMap High Voltage"
					><span aria-hidden="true">ΩSM</span><span class="sr-only">ohmsm</span></strong
				> (<em>ohmsm</em>) provides a worldwide,
				minutely-updated view of electricity infrastructure mapped in
				<a href="https://www.openstreetmap.org/" class="text-amber-400 underline hover:text-amber-300"
					>OpenStreetMap</a
				>.
			</p>
		</header>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-white">Mapping &amp; JOSM Overlay</h2>
			<p>
				Want to add or fix power lines, substations, or plants? Edit directly in OpenStreetMap —
				changes appear here within ~1–2 minutes.
			</p>
			<p>
				You can load the live vector tile overlay directly inside <strong>JOSM</strong> while
				mapping by adding this Mapbox Vector Style URL in
				<em>Preferences → Imagery → + MVT</em>:
			</p>
			<pre
				class="overflow-x-auto rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs text-amber-300"
			>https://ohmsm.org/josm-power-overlay.json</pre>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-white">Stack</h2>
			<ul class="list-disc space-y-1 pl-5">
				<li>
					<a href="https://osm2pgsql.org/" class="text-amber-400 underline">osm2pgsql</a> (v2 Flex
					output + minutely replication) ingests worldwide OSM power data into PostgreSQL 18 /
					PostGIS 3.6.
				</li>
				<li>
					<a href="https://maplibre.org/martin/" class="text-amber-400 underline">Martin</a>
					generates Mapbox Vector Tiles directly from PostGIS.
				</li>
				<li>
					<a href="https://maplibre.org/" class="text-amber-400 underline">MapLibre GL JS</a> +
					SvelteKit renders the interactive map over
					<a href="https://openfreemap.org/" class="text-amber-400 underline">OpenFreeMap</a> and
					Esri World Imagery.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-semibold text-white">Credits</h2>
			<p>
				Fuel icons by Georgiana Ionescu and Oksana Latysheva at the Noun Project. Power equipment
				symbols from JOSM. Map data © OpenStreetMap contributors.
			</p>
		</section>
	</article>
</div>
