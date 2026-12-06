# ΩSM (`ohmsm`) — OpenStreetMap High Voltage

Web frontend for **ΩSM** (`ohmsm`, [ohmsm.org](https://ohmsm.org)), an interactive map of worldwide OpenStreetMap electricity infrastructure (transmission and distribution lines, substations, power plants, generators, towers, poles, and transformers) backed by [`powermap-tiles`](https://github.com/kreed/powermap-tiles).

<!-- TODO: add screenshot once deployed
![powermap screenshot](docs/screenshot.png)
-->

## Architecture

`powermap-web` is a static single-page application built with SvelteKit and MapLibre GL JS:

- **Client-side vector rendering**: The browser fetches Mapbox Vector Tiles from [`powermap-tiles`](https://github.com/kreed/powermap-tiles) and styles them client-side with MapLibre GL JS over OpenFreeMap vector basemaps (Light/Dark) or Esri World Imagery.
- **Shared cartography & JOSM overlay**: A single voltage/color definition drives both the interactive web map and a build-generated `/josm-power-overlay.json` (Mapbox Style v8), so mappers can load the same live overlay directly in JOSM (*Preferences → Imagery → + MVT*).
- **Edge routing & caching (Cloudflare Worker)**: An optional Cloudflare Worker bundles the static SPA with edge caching for `/tiles/power/*` (1-hour TTL for `z0–z5` overview tiles, 60-second `stale-while-revalidate` for `z6–z14` tiles) and HTTP Range serving for `/tiles/history.pmtiles` from R2.

## Local development

```bash
npm ci
npm run build:sprites   # compile icons/*.svg -> static/sprites/power{,@2x}.{png,json}
npm run dev             # dev server on http://localhost:5173
```

By default, Vite proxies `/tiles/*` to `https://ohmsm.org` so the dev server works without running a local tile backend. To develop against a local [`powermap-tiles`](https://github.com/kreed/powermap-tiles) instance:

```bash
DEV_TILES_URL=http://localhost:3000 npm run dev
```

Other checks:

```bash
npm run lint            # Biome lint & format check
npm run check           # TypeScript + svelte-check
npm run build           # generates josm-power-overlay.json + static SPA in build/
npm run preview         # preview production build locally
```

## Deployment

Copy `.env.example` to `.env` (or configure build environment variables) to customize endpoints:

- `PUBLIC_TILES_URL` — tile URL template used by the browser (default: `/tiles/power/{z}/{x}/{y}`)
- `PUBLIC_JOSM_TILES_URL` — absolute tile URL embedded in `josm-power-overlay.json`
- `PUBLIC_IMAGERY_URL` / `PUBLIC_IMAGERY_ATTRIBUTION` — satellite raster layer

The production output in `build/` can be served from any static host. To deploy with the bundled Cloudflare Worker edge cache, set `TILE_ORIGIN_URL` in `wrangler.jsonc` to your tile backend origin, then run:

```bash
npm run build:sprites
npm run build
npm run deploy
```

## License & Credits

Licensed under the [MIT License](./LICENSE). See [CREDITS.md](./CREDITS.md) for icon attributions.
