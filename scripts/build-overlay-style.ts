#!/usr/bin/env node
// Generates a standalone transparent MapLibre v8 overlay style directly from
// src/lib/style/power-layers.ts.
//
// Usage:
//   npm run build:style
//   node --experimental-strip-types scripts/build-overlay-style.ts \
//     --tiles-url /power/{z}/{x}/{y} \
//     --out ../powermap-tiles/charts/powermap/files/styles/power.json

import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// power-layers.ts uses TypeScript ESM `.js` relative imports resolved by Vite;
// map them back to `.ts` when executed directly under Node.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.endsWith('.js') && specifier.startsWith('.')) {
			try {
				return nextResolve(specifier, context);
			} catch {
				return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
			}
		}
		return nextResolve(specifier, context);
	}
});

const { buildPowerLayers } = await import('../src/lib/style/power-layers.ts');

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultOut = resolve(__dirname, '../static/power-overlay.json');

const { values } = parseArgs({
	options: {
		out: { type: 'string', default: defaultOut },
		'tiles-url': {
			type: 'string',
			default: process.env.PUBLIC_TILES_URL || 'https://ohmsm.org/tiles/power/{z}/{x}/{y}'
		},
		'sprite-url': { type: 'string', default: 'https://ohmsm.org/sprites/power' },
		glyphs: {
			type: 'string',
			default: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
		}
	}
});

const layers = buildPowerLayers({
	visibility: { lines: true, substations: true, plants: true, equipment: true },
	isDarkBg: true,
	highlightGridId: null
}).map((layer) => {
	if (layer.type === 'symbol' && layer.layout && 'text-field' in layer.layout) {
		return {
			...layer,
			layout: {
				...layer.layout,
				'text-font': ['Noto Sans Regular']
			}
		};
	}
	return layer;
});

const style = {
	version: 8,
	name: 'ΩSM Power Overlay',
	glyphs: values.glyphs,
	sprite: [{ id: 'power', url: values['sprite-url'] }],
	sources: {
		power: {
			type: 'vector',
			tiles: [values['tiles-url']],
			minzoom: 0,
			maxzoom: 14,
			attribution: '© OpenStreetMap contributors'
		}
	},
	layers
};

const outPath = resolve(values.out);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(style, null, 2)}\n`);
console.log(`Generated ${outPath} (${layers.length} layers, tiles=${values['tiles-url']})`);
