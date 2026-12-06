import type { StyleSpecification } from 'maplibre-gl';
import { config } from '$lib/config.js';

export type BasemapId = 'light' | 'dark' | 'satellite';

export const OPENFREEMAP_STYLES: Record<'light' | 'dark', string> = {
	light: 'https://tiles.openfreemap.org/styles/positron',
	dark: 'https://tiles.openfreemap.org/styles/dark'
};

export function satelliteStyleSpec(): StyleSpecification {
	return {
		version: 8,
		glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
		sources: {
			imagery: {
				type: 'raster',
				tiles: [config.imageryUrl],
				tileSize: 256,
				maxzoom: 19,
				attribution: config.imageryAttribution
			}
		},
		layers: [
			{
				id: 'satellite-imagery',
				type: 'raster',
				source: 'imagery'
			}
		]
	};
}

export function getBasemapStyle(basemap: BasemapId): string | StyleSpecification {
	if (basemap === 'satellite') {
		return satelliteStyleSpec();
	}
	return OPENFREEMAP_STYLES[basemap];
}
