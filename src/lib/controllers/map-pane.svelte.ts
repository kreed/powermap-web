import * as maplibregl from 'maplibre-gl';
import {
	attachGraphOverlayInteractions,
	type GraphOverlayState,
	setGraphJunctionPulsePhase,
	syncGraphOverlay,
	updateGraphOverlayHover
} from '#lib/graph-overlay.js';
import type { GridFilter } from '#lib/grids.js';
import { attachFeatureInspector, type InspectedFeature } from '#lib/map-inspector.js';
import { attachMapOverlays, createFilterScheduler, createModeHandoff } from '#lib/map-overlays.js';
import { type BasemapId, getBasemapStyle } from '#lib/style/basemaps.js';
import {
	type DataViewerSyncOptions,
	syncDataViewerOverlay
} from '#lib/style/data-viewer-layers.js';
import {
	HISTORY_LAYER_PREFIX,
	HISTORY_SOURCE_ID,
	type LayerVisibility,
	setPowerCircuitHoverHighlight,
	updatePowerGridHighlight,
	updatePowerParallax,
	updatePowerSeamVisibility
} from '#lib/style/power-layers.js';

export interface MountPaneOptions {
	container: HTMLDivElement;
	basemap: BasemapId;
	mapOptions: Omit<maplibregl.MapOptions, 'container' | 'style' | 'attributionControl'>;
	getInitialState: () => {
		ts: number | null;
		visibility: LayerVisibility;
		isDarkBg: boolean;
		gridFilter: GridFilter;
	};
	getClickableLayers: () => readonly string[];
	onSelectFeatures: (features: InspectedFeature[]) => void;
	getGraphOverlay: () => GraphOverlayState;
	onSelectGraphEdge: (edgeId: number) => void;
	onHoverGraphCircuit: (circuitId: number | null) => void;
	onStyleLoad?: (map: maplibregl.Map) => void;
}

export class MapPaneController {
	map = $state.raw<maplibregl.Map | undefined>(undefined);
	styleLoaded = $state(false);

	private mountedBasemap: BasemapId | undefined;
	private hasCoincidentJunctions = false;
	private readonly handoff = createModeHandoff();
	private readonly filterScheduler = createFilterScheduler(() => this.map);

	mount(opts: MountPaneOptions): () => void {
		this.mountedBasemap = opts.basemap;
		this.styleLoaded = false;

		const map = new maplibregl.Map({
			container: opts.container,
			style: getBasemapStyle(opts.basemap),
			attributionControl: false,
			...opts.mapOptions
		});
		this.map = map;
		map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

		const syncParallax = () => {
			if (!this.styleLoaded) return;
			updatePowerParallax(map);
			updatePowerParallax(map, HISTORY_LAYER_PREFIX);
		};

		const onStyleLoad = () => {
			this.styleLoaded = true;
			const { ts, visibility, isDarkBg, gridFilter } = opts.getInitialState();
			this.handoff.reset(ts === null ? 'live' : 'history');
			attachMapOverlays(map, { visibility, isDarkBg }, ts, gridFilter);
			syncParallax();
			opts.onStyleLoad?.(map);
		};

		const onZoom = () => {
			syncParallax();
			if (this.hasCoincidentJunctions) {
				const overlay = opts.getGraphOverlay();
				if (overlay.active) {
					syncGraphOverlay(map, this.styleLoaded, overlay);
				}
			}
		};

		map.on('style.load', onStyleLoad);
		map.on('zoom', onZoom);
		map.on('pitch', syncParallax);
		map.on('rotate', syncParallax);

		const detachInspector = attachFeatureInspector(
			map,
			opts.getClickableLayers,
			opts.onSelectFeatures
		);
		const detachGraphOverlay = attachGraphOverlayInteractions(map, {
			onSelectEdge: opts.onSelectGraphEdge,
			onHoverCircuitId: opts.onHoverGraphCircuit
		});

		return () => {
			detachGraphOverlay();
			detachInspector();
			map.off('style.load', onStyleLoad);
			map.off('zoom', onZoom);
			map.off('pitch', syncParallax);
			map.off('rotate', syncParallax);
			this.handoff.cancel();
			this.filterScheduler.cancel();
			map.remove();
			this.map = undefined;
			this.styleLoaded = false;
			this.mountedBasemap = undefined;
			this.hasCoincidentJunctions = false;
		};
	}

	switchBasemap(next: BasemapId): void {
		if (this.map && next !== this.mountedBasemap) {
			this.mountedBasemap = next;
			this.styleLoaded = false;
			this.map.setStyle(getBasemapStyle(next));
		}
	}

	syncMode(
		isLive: boolean,
		fallbackTs: number,
		cfg: { visibility: LayerVisibility; isDarkBg: boolean },
		gridFilter: GridFilter,
		onIncomingLoaded?: () => void
	): void {
		this.handoff.sync(
			this.map,
			this.styleLoaded,
			isLive,
			fallbackTs,
			cfg,
			gridFilter,
			onIncomingLoaded
		);
	}

	syncGridHighlight(filter: GridFilter, dark: boolean, circuitIds: readonly number[]): void {
		const map = this.map;
		if (!map || !this.styleLoaded || !map.getSource('power')) return;
		updatePowerGridHighlight(map, filter, dark, circuitIds);
	}

	syncSeamVisibility(visible: boolean): void {
		const map = this.map;
		if (!map || !this.styleLoaded || !map.getSource('power')) return;
		updatePowerSeamVisibility(map, visible);
	}

	setCircuitHoverHighlight(circuitId: number | null, dark: boolean): void {
		const map = this.map;
		if (!map || !this.styleLoaded || !map.getSource('power')) return;
		setPowerCircuitHoverHighlight(map, circuitId, dark);
	}

	syncTimeFilter(ts: number | null): void {
		if (ts === null) {
			this.filterScheduler.cancel();
			return;
		}
		if (!this.map || !this.styleLoaded || !this.map.getSource(HISTORY_SOURCE_ID)) return;
		this.filterScheduler.schedule(ts);
	}

	syncGraphOverlay(state: GraphOverlayState): void {
		this.hasCoincidentJunctions = syncGraphOverlay(this.map ?? null, this.styleLoaded, state);
	}

	updateGraphHover(hoveredCircuitId: number | null, hoveredJunctionEdgeId: number | null): void {
		updateGraphOverlayHover(
			this.map ?? null,
			this.styleLoaded,
			hoveredCircuitId,
			hoveredJunctionEdgeId
		);
	}

	setPulsePhase(phase: number): void {
		setGraphJunctionPulsePhase(this.map ?? null, this.styleLoaded, phase);
	}

	syncDataViewer(opts: DataViewerSyncOptions): void {
		syncDataViewerOverlay(this.map, this.styleLoaded, opts);
	}
}
