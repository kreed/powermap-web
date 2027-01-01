import type * as maplibregl from 'maplibre-gl';
import { config } from '#lib/config.js';
import type { GridFilter } from '#lib/grids.js';
import { registerPowerSprite, toAbsoluteUrl, waitForSourceLoaded } from '#lib/map.js';
import { updatePowerLayerVisibility, updatePowerTimeFilter } from '#lib/style/power-layer-state.js';
import {
	buildPowerLayers,
	clickableLayerIds,
	HISTORY_LAYER_PREFIX,
	HISTORY_SOURCE_ID,
	type LayerVisibility
} from '#lib/style/power-layers.js';
import { updatePowerParallax } from '#lib/style/power-parallax.js';

export const HISTORY_CLICKABLE_LAYER_IDS = clickableLayerIds(HISTORY_LAYER_PREFIX);

const MODE_HANDOFF_TIMEOUT_MS = 2_000;
const MIN_FILTER_INTERVAL_MS = 33;
const FILTER_BACKPRESSURE_TIMEOUT_MS = 1_000;

interface OverlayConfig {
	visibility: LayerVisibility;
	isDarkBg: boolean;
}

function ensureLiveOverlay(
	map: maplibregl.Map,
	cfg: OverlayConfig,
	showLive: boolean,
	gridFilter: GridFilter
): void {
	if (!map.getSource('power')) {
		map.addSource('power', {
			type: 'vector',
			tiles: [toAbsoluteUrl(config.tilesUrl)],
			minzoom: 0,
			maxzoom: 14
		});
	}
	for (const layer of buildPowerLayers({
		visibility: cfg.visibility,
		isDarkBg: cfg.isDarkBg,
		gridFilter,
		visible: showLive
	})) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
	}
	updatePowerParallax(map);
}

function attachHistoryOverlay(
	map: maplibregl.Map,
	cfg: OverlayConfig,
	ts: number,
	visible: boolean
): void {
	if (!map.getSource(HISTORY_SOURCE_ID)) {
		map.addSource(HISTORY_SOURCE_ID, {
			type: 'vector',
			tiles: [toAbsoluteUrl(config.historyUrl)],
			minzoom: 0,
			maxzoom: 14
		});
	}
	const layers = buildPowerLayers({
		visibility: cfg.visibility,
		isDarkBg: cfg.isDarkBg,
		gridFilter: null,
		source: HISTORY_SOURCE_ID,
		idPrefix: HISTORY_LAYER_PREFIX,
		timeFilter: ts,
		visible
	});
	for (const layer of layers) {
		if (!map.getLayer(layer.id)) {
			map.addLayer(layer);
		}
	}
	updatePowerParallax(map, HISTORY_LAYER_PREFIX);
}

export function attachMapOverlays(
	map: maplibregl.Map,
	cfg: OverlayConfig,
	ts: number | null,
	gridFilter: GridFilter
): void {
	map.setProjection({ type: 'globe' });
	registerPowerSprite(map);
	if (ts === null) {
		ensureLiveOverlay(map, cfg, true, gridFilter);
	} else {
		attachHistoryOverlay(map, cfg, ts, true);
	}
}

interface ModeHandoff {
	sync(
		map: maplibregl.Map | undefined,
		styleLoaded: boolean,
		isLive: boolean,
		fallbackTs: number,
		cfg: OverlayConfig,
		gridFilter: GridFilter,
		onIncomingLoaded?: () => void
	): void;
	reset(initialMode: 'live' | 'history'): void;
	cancel(): void;
}

/**
 * Coordinates flicker-free switching between the historical vector tile source and the live
 * tile source: keeps the outgoing overlay visible until the incoming source finishes
 * loading viewport tiles, eliminating the blank flash when entering/leaving History or Today.
 */
export function createModeHandoff(): ModeHandoff {
	let activeMode: 'live' | 'history' | null = null;
	let cleanup: (() => void) | undefined;

	const cancel = () => {
		cleanup?.();
		cleanup = undefined;
	};

	const reset = (initialMode: 'live' | 'history') => {
		cancel();
		activeMode = initialMode;
	};

	const sync: ModeHandoff['sync'] = (
		map,
		styleLoaded,
		isLive,
		fallbackTs,
		cfg,
		gridFilter,
		onIncomingLoaded
	) => {
		if (!map || !styleLoaded) return;

		const nextMode: 'live' | 'history' = isLive ? 'live' : 'history';
		const modeChanged = activeMode !== null && activeMode !== nextMode;
		activeMode = nextMode;

		if (isLive) {
			if (!map.getSource('power')) {
				ensureLiveOverlay(map, cfg, true, gridFilter);
			}
			updatePowerLayerVisibility(map, cfg.visibility, { visible: true });
		} else {
			if (!map.getSource(HISTORY_SOURCE_ID)) {
				attachHistoryOverlay(map, cfg, fallbackTs, true);
			} else if (modeChanged) {
				updatePowerTimeFilter(map, fallbackTs);
			}
			updatePowerLayerVisibility(map, cfg.visibility, {
				idPrefix: HISTORY_LAYER_PREFIX,
				visible: true
			});
		}

		const outgoingSourceId = isLive ? HISTORY_SOURCE_ID : 'power';
		const incomingSourceId = isLive ? 'power' : HISTORY_SOURCE_ID;
		const outgoingOpts = isLive ? { idPrefix: HISTORY_LAYER_PREFIX } : {};
		const setOutgoingVisible = (visible: boolean) => {
			if (!map.getSource(outgoingSourceId)) return;
			updatePowerLayerVisibility(map, cfg.visibility, { ...outgoingOpts, visible });
		};

		if (!map.getSource(outgoingSourceId)) {
			cancel();
			return;
		}
		if (!modeChanged && !cleanup) {
			setOutgoingVisible(false);
			return;
		}
		if (!modeChanged && cleanup) {
			// Reflect layer category toggles immediately on the outgoing overlay while waiting.
			setOutgoingVisible(true);
			return;
		}

		cancel();
		if (!map.getSource(incomingSourceId)) {
			setOutgoingVisible(false);
			return;
		}

		cleanup = waitForSourceLoaded(map, incomingSourceId, MODE_HANDOFF_TIMEOUT_MS, () => {
			cleanup = undefined;
			if (activeMode === nextMode) {
				setOutgoingVisible(false);
				onIncomingLoaded?.();
			}
		});
	};

	return { sync, reset, cancel };
}

interface FilterScheduler {
	schedule(ts: number): void;
	cancel(): void;
}

/**
 * Coalesces rapid timestamp updates (60fps playback / slider scrubbing) with true
 * worker backpressure: waits until MapLibre's worker pool finishes reloading the
 * visible history tiles (`isSourceLoaded`) before dispatching the next timestamp.
 */
export function createFilterScheduler(getMap: () => maplibregl.Map | undefined): FilterScheduler {
	let inFlight = false;
	let lastAppliedMs = 0;
	let queuedTs: number | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cleanupWait: (() => void) | undefined;

	const flush = () => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
		if (inFlight || queuedTs === null) return;

		const map = getMap();
		if (!map?.getSource(HISTORY_SOURCE_ID)) {
			queuedTs = null;
			return;
		}

		const waitMs = MIN_FILTER_INTERVAL_MS - (performance.now() - lastAppliedMs);
		if (waitMs > 0) {
			timer = setTimeout(flush, waitMs);
			return;
		}

		const ts = queuedTs;
		queuedTs = null;
		inFlight = true;
		lastAppliedMs = performance.now();
		updatePowerTimeFilter(map, ts);

		cleanupWait = waitForSourceLoaded(
			map,
			HISTORY_SOURCE_ID,
			FILTER_BACKPRESSURE_TIMEOUT_MS,
			() => {
				cleanupWait = undefined;
				inFlight = false;
				if (queuedTs !== null) {
					flush();
				}
			}
		);
	};

	return {
		schedule(ts: number) {
			queuedTs = ts;
			flush();
		},
		cancel() {
			queuedTs = null;
			inFlight = false;
			cleanupWait?.();
			cleanupWait = undefined;
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
		}
	};
}
