# powermap-web

SvelteKit 5 + MapLibre GL JS frontend, `spreet` icon sprite pipeline, JOSM overlay generator, and Cloudflare Workers Static Assets edge router for `powermap`.

## Architecture

- **Frontend (`src/`)**: SvelteKit 2 + Svelte 5 runes (`adapter-static`), Tailwind CSS v4, `maplibre-gl` + `svelte-maplibre-gl` (globe projection at low zooms), OpenFreeMap light/dark basemaps + configurable Esri World Imagery toggle.
- **Shared Palette (`src/lib/style/palette.ts`)**: Single source of truth for voltage colors and zoom tiers powering both MapLibre layers (`power-layers.ts`) and the build-generated JOSM overlay (`static/josm-power-overlay.json`).
- **Sprites (`scripts/build-sprites.sh`)**: Uses `spreet` to compile `icons/*.svg` into `@1x` and `@2x` MapLibre sprite sheets (`static/sprites/power*`).
- **Edge Router (`worker/index.ts` + `wrangler.jsonc`)**: Cloudflare Worker with Static Assets serving the SPA for free at `/`, tiered `stale-while-revalidate` tile caching at `/tiles/power/*`, and R2 byte-range serving at `/tiles/history.pmtiles`.

## Commands

```bash
npm ci
npm run build:sprites   # Compile icons/*.svg -> static/sprites/power{,@2x}.{png,json}
npm run dev             # Local dev server on :5173 (proxies /tiles/* -> localhost:3000)
npm run check           # svelte-check + TypeScript
npm run lint            # Biome lint & format check
npm run build           # Generates static/josm-power-overlay.json + builds SPA to build/
```
