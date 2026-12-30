import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
	fetchGeoIpView,
	type MapView,
	parseHash,
	savePersistedBasemap,
	savePersistedView,
	writeMapHash
} from '#lib/location.js';
import type { BasemapId, ImageryMode } from '#lib/style/basemaps.js';

let workerInitialized = false;

/**
 * Configures MapLibre's web worker bundle and scales the worker pool to the host
 * device once per page load.
 */
export function ensureMapLibreWorker(): void {
	if (typeof window === 'undefined' || workerInitialized) return;
	maplibregl.setWorkerUrl(workerUrl);
	// 2 workers parallelize tile decoding & history re-bucketing without spawning heavy
	// worker pools whose simultaneous postMessage bursts stall main-thread frame pacing.
	const cores = navigator.hardwareConcurrency || 4;
	maplibregl.setWorkerCount(cores >= 4 ? 2 : 1);
	workerInitialized = true;
}

export function resolveBasemap(imagery: ImageryMode, themeMode: string | undefined): BasemapId {
	if (imagery === 'imagery') return 'imagery';
	if (imagery === 'off') return themeMode === 'light' ? 'none-light' : 'none-dark';
	return themeMode === 'light' ? 'light' : 'dark';
}

export function isDarkBasemap(basemap: BasemapId): boolean {
	return basemap === 'dark' || basemap === 'imagery' || basemap === 'none-dark';
}

export function formatMonthYear(ts: number): string {
	return new Date(ts * 1000).toLocaleDateString('en-US', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

export function toAbsoluteUrl(path: string): string {
	if (path.startsWith('http://') || path.startsWith('https://')) {
		return path;
	}
	if (typeof window !== 'undefined') {
		return `${window.location.origin}${path}`;
	}
	return path;
}

function registerParallaxSprites(map: maplibregl.Map): void {
	if (typeof document === 'undefined') return;

	if (!map.hasImage('power:parallax_leg')) {
		const w = 16;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			// Soft light halo on left/right of vertical steel post
			ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
			ctx.fillRect(4, 0, 8, h);
			// Vertical steel column core (slightly darker near base for 3D depth)
			const grad = ctx.createLinearGradient(0, 0, 0, h);
			grad.addColorStop(0, '#52525b');
			grad.addColorStop(1, '#27272a');
			ctx.fillStyle = grad;
			ctx.fillRect(6, 0, 4, h);
			map.addImage('power:parallax_leg', ctx.getImageData(0, 0, w, h), { pixelRatio: 2 });
		}
	}

	if (!map.hasImage('power:parallax_tower_leg')) {
		const w = 32;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			const drawTruss = (strokeStyle: string, lineWidth: number) => {
				ctx.strokeStyle = strokeStyle;
				ctx.lineWidth = lineWidth;
				ctx.lineCap = 'round';
				ctx.lineJoin = 'round';
				// Tapered outer pylon legs (top width 6px -> base width 18px)
				ctx.beginPath();
				ctx.moveTo(13, 1);
				ctx.lineTo(7, h - 1);
				ctx.moveTo(19, 1);
				ctx.lineTo(25, h - 1);
				// Two clean X-brace bays
				ctx.moveTo(13, 4);
				ctx.lineTo(22, 36);
				ctx.moveTo(19, 4);
				ctx.lineTo(10, 36);
				ctx.moveTo(10, 36);
				ctx.lineTo(24, h - 3);
				ctx.moveTo(22, 36);
				ctx.lineTo(8, h - 3);
				ctx.stroke();
			};
			drawTruss('rgba(244, 244, 245, 0.8)', 4.2);
			drawTruss('#3f3f46', 2.0);
			map.addImage('power:parallax_tower_leg', ctx.getImageData(0, 0, w, h), { pixelRatio: 2 });
		}
	}

	if (!map.hasImage('power:parallax_dropper')) {
		// SDF vertical bar tinted with exact voltage color via icon-color + icon-halo-color
		// for mixed-tier junctions (vertical drop-leads connecting overhead lines to bays/busbars).
		const w = 16;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(6, 0, 4, h);
			map.addImage('power:parallax_dropper', ctx.getImageData(0, 0, w, h), {
				pixelRatio: 2,
				sdf: true
			});
		}
	}

	if (!map.hasImage('power:parallax_portal_base')) {
		// Ground-level end-post footings matching the two circles at (4, 6) and (16, 6) of the
		// 20x12 `power:portal` icon (no crossbar), so node portals sit on two grounded posts in 3D.
		const w = 40;
		const h = 24;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			for (const cx of [8, 32]) {
				ctx.beginPath();
				ctx.arc(cx, 12, 6.4, 0, Math.PI * 2);
				ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
				ctx.fill();
				ctx.beginPath();
				ctx.arc(cx, 12, 4.4, 0, Math.PI * 2);
				ctx.fillStyle = '#3f3f46';
				ctx.fill();
			}
			map.addImage('power:parallax_portal_base', ctx.getImageData(0, 0, w, h), {
				pixelRatio: 2
			});
		}
	}
}

export function registerPowerSprite(map: maplibregl.Map): void {
	const spriteUrl = `${window.location.origin}/sprites/power`;
	try {
		map.addSprite('power', spriteUrl);
	} catch {
		// Sprite already registered on this style
	}
	registerParallaxSprites(map);
}

export function currentMapView(map: maplibregl.Map): MapView {
	const c = map.getCenter();
	return {
		center: [c.lng, c.lat],
		zoom: map.getZoom(),
		bearing: map.getBearing(),
		pitch: map.getPitch()
	};
}

/**
 * Binds URL hash sync, localStorage view persistence, and initial GeoIP fallback
 * onto a MapLibre map. Returns a teardown function to call on unmount.
 */
export function bindMapNavigation(
	map: maplibregl.Map,
	initial: { view: MapView; needsGeoIp: boolean },
	getImagery: () => ImageryMode,
	onImageryChange: (next: ImageryMode) => void
): () => void {
	let geoIpApplied = !initial.needsGeoIp;
	let userInteracted = false;

	if (geoIpApplied) {
		writeMapHash(initial.view, getImagery());
	}

	const onHashChange = () => {
		const { view, basemap: fromHash } = parseHash(window.location.hash);
		if (fromHash && fromHash !== getImagery()) {
			onImageryChange(fromHash);
			savePersistedBasemap(fromHash);
		}
		if (view) {
			map.jumpTo({
				center: view.center,
				zoom: view.zoom,
				bearing: view.bearing ?? 0,
				pitch: view.pitch ?? 0
			});
		}
	};
	window.addEventListener('hashchange', onHashChange);

	const onMoveStart = (e: maplibregl.MapLibreEvent & { originalEvent?: Event }) => {
		if (e.originalEvent) {
			userInteracted = true;
		}
	};

	const onMoveEnd = () => {
		if (!geoIpApplied && !userInteracted) return;
		const view = currentMapView(map);
		writeMapHash(view, getImagery());
		savePersistedView(view);
	};

	map.on('movestart', onMoveStart);
	map.on('moveend', onMoveEnd);

	if (!geoIpApplied) {
		void fetchGeoIpView().then((geo) => {
			geoIpApplied = true;
			if (geo && !userInteracted) {
				map.jumpTo({ center: geo.center, zoom: geo.zoom });
			}
		});
	}

	return () => {
		window.removeEventListener('hashchange', onHashChange);
		map.off('movestart', onMoveStart);
		map.off('moveend', onMoveEnd);
	};
}

/**
 * Invokes `onDone` once `sourceId` finishes loading visible tiles (after the next
 * render frame so newly dispatched filters/sources have transitioned out of loaded),
 * bounded by `timeoutMs`. Returns a cancel function that detaches all listeners.
 */
export function waitForSourceLoaded(
	map: maplibregl.Map,
	sourceId: string,
	timeoutMs: number,
	onDone: () => void
): () => void {
	let done = false;
	const cleanup = () => {
		clearTimeout(safety);
		map.off('render', onFirstRender);
		map.off('sourcedata', onSourceData);
		map.off('idle', onIdle);
	};
	const finish = () => {
		if (done) return;
		done = true;
		cleanup();
		onDone();
	};
	const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
		if (e.sourceId === sourceId && map.isSourceLoaded(sourceId)) {
			finish();
		}
	};
	const onIdle = () => {
		if (map.isSourceLoaded(sourceId)) {
			finish();
		}
	};
	const onFirstRender = () => {
		if (map.isSourceLoaded(sourceId)) {
			finish();
		} else {
			map.on('sourcedata', onSourceData);
			map.once('idle', onIdle);
		}
	};
	const safety = setTimeout(finish, timeoutMs);
	map.once('render', onFirstRender);
	return cleanup;
}
