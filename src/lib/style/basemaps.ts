import type { StyleSpecification } from 'maplibre-gl';
import { config } from '$lib/config.js';

export type ImageryMode = 'streets' | 'imagery' | 'off';
export type BasemapId = 'light' | 'dark' | 'imagery' | 'none-light' | 'none-dark';

export const OPENFREEMAP_STYLES: Record<'light' | 'dark', string> = {
	light: 'https://tiles.openfreemap.org/styles/positron',
	dark: 'https://tiles.openfreemap.org/styles/dark'
};

export function blankStyleSpec(isDark: boolean): StyleSpecification {
	return {
		version: 8,
		glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
		sources: {},
		layers: [
			{
				id: 'background',
				type: 'background',
				paint: {
					'background-color': isDark ? '#09090b' : '#f8fafc'
				}
			}
		]
	};
}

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
	if (basemap === 'imagery') {
		return satelliteStyleSpec();
	}
	if (basemap === 'none-dark') {
		return blankStyleSpec(true);
	}
	if (basemap === 'none-light') {
		return blankStyleSpec(false);
	}
	return OPENFREEMAP_STYLES[basemap];
}
