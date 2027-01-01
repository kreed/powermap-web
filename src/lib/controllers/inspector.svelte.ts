import type { Map as MapLibreMap } from 'maplibre-gl';
import {
	type CircuitEdge,
	type CircuitSummary,
	edgeToCircuitSummary,
	isInternalPath,
	parseCircuitSummaries,
	parseSubstationSolver
} from '#lib/circuits.js';
import { config } from '#lib/config.js';
import { type Bbox, bboxCenter, bboxFromPoints, fitMapToBbox, unionBboxes } from '#lib/geo.js';
import type { GraphOverlayState } from '#lib/graph-overlay.js';
import { parseCollidingSeeds, type ViewportGrid } from '#lib/grids.js';
import { toAbsoluteUrl } from '#lib/map.js';
import type { GridContextMeta, InspectedFeature, SubstationRef } from '#lib/map-inspector.js';
import {
	findLoadedCircuitMetadata,
	hydrateCircuitSummaryFromTile,
	hydrateFeatureFromTile,
	mergeHydratedProps,
	needsCircuitHydration
} from '#lib/mvt-hydrate.js';
import type { DataViewerHighlightItem } from '#lib/style/data-viewer-layers.js';
import { POWER_LINE_LAYERS } from '#lib/style/power-layers.js';

export interface InspectorPaneTarget {
	map: MapLibreMap | undefined;
	styleLoaded: boolean;
	isLive: boolean;
}

export interface InspectorDeps {
	getPane: (side: 'left' | 'right') => InspectorPaneTarget;
	getViewportGrids: () => readonly ViewportGrid[];
}

type CircuitInspected = Extract<InspectedFeature, { kind: 'circuit' }>;

function isConnectivityOnly(f: InspectedFeature): boolean {
	return f.kind === 'circuit' && (f.circuit.k !== 'mapped_circuit' || isInternalPath(f.circuit));
}

function extractSubstationRef(p?: Record<string, unknown>): SubstationRef | undefined {
	if (
		p?.kind !== 'substation' ||
		typeof p.osm_type !== 'string' ||
		typeof p.osm_id !== 'number' ||
		p.osm_id <= 0
	) {
		return undefined;
	}
	const name =
		(typeof p.name === 'string' && p.name.trim()) ||
		(typeof p.ref === 'string' && p.ref.trim()) ||
		undefined;
	return { osmType: p.osm_type, osmId: p.osm_id, name };
}

function queryPaneFeatures<T>(
	pane: InspectorPaneTarget,
	layers: readonly string[],
	sourceLayers: readonly string[],
	scan: (features: Array<{ properties?: Record<string, unknown> | null }>) => T | null
): T | null {
	const map = pane.map;
	if (!map || !pane.styleLoaded || !map.getSource('power')) return null;
	const present = layers.filter((id) => map.getLayer(id));
	if (present.length > 0) {
		const hit = scan(map.queryRenderedFeatures({ layers: present }));
		if (hit) return hit;
	}
	for (const sourceLayer of sourceLayers) {
		const hit = scan(map.querySourceFeatures('power', { sourceLayer }));
		if (hit) return hit;
	}
	return null;
}

export class InspectorController {
	selected = $state<InspectedFeature[]>([]);
	selectedPane = $state<'left' | 'right'>('left');
	hydrating = $state(false);
	returnStack = $state<InspectedFeature[][]>([]);
	hoveredCircuitId = $state<number | null>(null);
	hoveredJunctionEdge = $state<CircuitEdge | null>(null);

	private hydrateAbort: AbortController | null = null;
	private cancelPendingIdle: (() => void) | null = null;
	private readonly deps: InspectorDeps;

	constructor(deps: InspectorDeps) {
		this.deps = deps;
	}

	readonly activeCircuitIds = $derived.by(() => {
		const ids: number[] = [];
		for (const f of this.selected) {
			if (f.kind === 'circuit') ids.push(f.circuit.id);
		}
		return Array.from(new Set(ids));
	});

	readonly highlightedCircuitIds = $derived(
		this.hoveredCircuitId !== null && !this.activeCircuitIds.includes(this.hoveredCircuitId)
			? [...this.activeCircuitIds, this.hoveredCircuitId]
			: this.activeCircuitIds
	);

	readonly canZoomSelectedBbox = $derived(this.selected.some((f) => f.kind === 'circuit'));

	readonly hasBack = $derived(this.returnStack.length > 0);

	readonly dataViewerHighlight = $derived<DataViewerHighlightItem[]>(
		this.selected
			.filter(
				(f): f is Extract<InspectedFeature, { kind: 'data_viewer' }> => f.kind === 'data_viewer'
			)
			.map((f) => ({ datasetId: f.data.datasetId, groupId: f.data.groupId }))
	);

	graphOverlayState(showConnectivity: boolean, isDarkBg: boolean): GraphOverlayState {
		const empty: GraphOverlayState = { active: false, edges: [], isDarkBg };
		if (!showConnectivity || this.selected.length !== 1) return empty;
		const f = this.selected[0];
		if (f.kind === 'circuit') return { active: true, edges: f.circuit.edges ?? [], isDarkBg };
		if (f.kind === 'osm' && f.props.kind === 'substation' && this.hoveredJunctionEdge) {
			return { active: true, edges: [this.hoveredJunctionEdge], isDarkBg };
		}
		return empty;
	}

	private activePane(): InspectorPaneTarget {
		return this.deps.getPane(this.selectedPane);
	}

	private cancelAsync(): void {
		this.hydrateAbort?.abort();
		this.hydrateAbort = null;
		this.cancelPendingIdle?.();
		this.cancelPendingIdle = null;
		this.hydrating = false;
	}

	private scheduleOnIdle(map: MapLibreMap, fn: () => void): void {
		this.cancelPendingIdle?.();
		const onIdle = () => {
			this.cancelPendingIdle = null;
			fn();
		};
		map.once('idle', onIdle);
		this.cancelPendingIdle = () => map.off('idle', onIdle);
	}

	/** Single selection setter: cancels in-flight hydration/idle hooks and optionally hydrates OSM features. */
	private setSelection(
		next: InspectedFeature[],
		opts?: { pushHistory?: boolean; clearHistory?: boolean; hydrate?: boolean }
	): void {
		this.cancelAsync();
		this.hoveredCircuitId = null;
		this.hoveredJunctionEdge = null;
		if (opts?.clearHistory) {
			this.returnStack = [];
		} else if (opts?.pushHistory && this.selected.length > 0) {
			this.returnStack = [...this.returnStack, this.selected];
		}
		this.selected = opts?.hydrate ? this.hydrateOsmSelection(this.activePane(), next) : next;
	}

	private buildGridContext(
		gridId: string | undefined,
		parentProps?: Record<string, unknown>
	): GridContextMeta | undefined {
		if (!gridId) return undefined;
		let gridName: string | undefined;
		let collidingSeeds: string[] | undefined;

		if (parentProps?.grid_id === gridId) {
			if (typeof parentProps.grid_name === 'string' && parentProps.grid_name.trim()) {
				gridName = parentProps.grid_name.trim();
			}
			const c = parseCollidingSeeds(parentProps.grid_colliding_seeds);
			if (c.length > 1) collidingSeeds = c;
		}
		if (!collidingSeeds) {
			const info = this.deps.getViewportGrids().find((g) => g.id === gridId);
			if (info) {
				if (!gridName && info.name) gridName = info.name;
				if (info.collidingSeeds.length > 1) collidingSeeds = info.collidingSeeds;
			}
		}
		return gridName || collidingSeeds ? { gridName, collidingSeeds } : undefined;
	}

	private hydrateOsmSelection(
		pane: InspectorPaneTarget,
		features: InspectedFeature[]
	): InspectedFeature[] {
		if (!pane.isLive || features.length === 0) return features;

		const synced = features.map((f) => {
			if (f.kind !== 'osm' || !needsCircuitHydration(f.props)) return f;
			const loaded = findLoadedCircuitMetadata(pane.map, f.props);
			return loaded ? { ...f, props: mergeHydratedProps(f.props, loaded) } : f;
		});

		const pendingIndices = synced.flatMap((item, idx) =>
			item.kind === 'osm' && needsCircuitHydration(item.props) ? [idx] : []
		);
		if (pendingIndices.length === 0) return synced;

		const controller = new AbortController();
		this.hydrateAbort = controller;
		this.hydrating = true;
		const tilesUrl = toAbsoluteUrl(config.tilesUrl);

		void Promise.all(
			pendingIndices.map(async (idx) => {
				const feat = synced[idx];
				if (feat.kind !== 'osm') return { idx, hydrated: null };
				return {
					idx,
					hydrated: await hydrateFeatureFromTile(
						feat.props,
						feat.anchorLngLat ?? feat.lngLat,
						tilesUrl,
						controller.signal,
						feat.vertexAnchorLngLat
					)
				};
			})
		)
			.then((results) => {
				if (controller.signal.aborted || this.hydrateAbort !== controller) return;
				this.hydrateAbort = null;
				this.hydrating = false;
				let changed = false;
				const next = [...this.selected];
				for (const { idx, hydrated } of results) {
					const cur = next[idx];
					if (!hydrated || cur?.kind !== 'osm') continue;
					const merged = mergeHydratedProps(cur.props, hydrated);
					if (merged !== cur.props) {
						next[idx] = { ...cur, props: merged };
						changed = true;
					}
				}
				if (changed) this.selected = next;
			})
			.catch(() => {
				if (this.hydrateAbort === controller) {
					this.hydrateAbort = null;
					this.hydrating = false;
				}
			});

		return synced;
	}

	private findRenderedCircuit(
		pane: InspectorPaneTarget,
		circuitId: number,
		preferSubstation = false
	): CircuitInspected | null {
		const needle = `;${circuitId};`;
		const subLayers = ['substation_point', 'substation_fill'];
		const lineLayers = POWER_LINE_LAYERS.map((l) => l.id);
		const layers = preferSubstation ? [...subLayers, ...lineLayers] : [...lineLayers, ...subLayers];
		const sources = preferSubstation
			? ['power-point', 'power-polygon', 'power-line']
			: ['power-line', 'power-polygon', 'power-point'];

		return queryPaneFeatures(pane, layers, sources, (features) => {
			for (const feat of features) {
				const p = feat.properties;
				if (!p || typeof p.circuit_ids !== 'string' || !p.circuit_ids.includes(needle)) continue;
				const match = parseCircuitSummaries(p).find((c) => c.id === circuitId);
				if (match) {
					return {
						kind: 'circuit',
						circuit: match,
						lngLat: this.selected[0]?.lngLat ?? [0, 0],
						gridContext: this.buildGridContext(match.g, p),
						substationRef: isInternalPath(match) ? extractSubstationRef(p) : undefined,
						subSolver: isInternalPath(match) ? parseSubstationSolver(p.sub_solver) : undefined
					};
				}
			}
			return null;
		});
	}

	private findRenderedSubstation(
		pane: InspectorPaneTarget,
		osmType: string,
		osmId: number
	): Record<string, unknown> | null {
		let best: Record<string, unknown> | null = null;
		queryPaneFeatures(
			pane,
			['substation_point', 'substation_fill'],
			['power-point', 'power-polygon'],
			(features) => {
				for (const feat of features) {
					const p = feat.properties;
					if (p?.kind !== 'substation' || p.osm_type !== osmType || Number(p.osm_id) !== osmId) {
						continue;
					}
					if (!best || Object.keys(p).length > Object.keys(best).length) best = { ...p };
				}
				return best;
			}
		);
		return best;
	}

	/**
	 * Inspect loaded equipment features on the active pane for a specific barrier `vid`
	 * so e.g. `transformer=variable_frequency` on an `async_tie` surfaces as `VFT`.
	 */
	resolveBarrierMechanism(
		edge: Pick<CircuitEdge, 'lk' | 'vid'>
	): { badge: string; title: string } | null {
		if (!edge.vid) return null;
		if (edge.lk === 'async_tie') {
			const hit = queryPaneFeatures(
				this.activePane(),
				[],
				['power-point', 'power-polygon'],
				(features) => {
					for (const feat of features) {
						const p = feat.properties;
						if (!p || Number(p.osm_id) !== edge.vid) continue;
						if (String(p.transformer ?? '').toLowerCase() === 'variable_frequency') {
							return { badge: 'VFT', title: 'Variable-frequency transformer' };
						}
						if (p.kind === 'converter' || String(p.substation ?? '').includes('converter')) {
							return { badge: 'AC-AC converter', title: 'Asynchronous AC-AC converter' };
						}
					}
					return null;
				}
			);
			return hit;
		}
		return null;
	}

	selectFromMap(paneSide: 'left' | 'right', features: InspectedFeature[]): void {
		this.selectedPane = paneSide;
		this.setSelection(features, { clearHistory: true, hydrate: true });
	}

	viewCircuits(circuits: readonly CircuitSummary[], parentProps?: Record<string, unknown>): void {
		if (circuits.length === 0) return;
		const lngLat = this.selected[0]?.lngLat ?? [0, 0];
		const parentSubRef = extractSubstationRef(parentProps);
		const parentSubSolver = parseSubstationSolver(parentProps?.sub_solver);
		this.setSelection(
			circuits.map((circuit) => ({
				kind: 'circuit',
				circuit,
				lngLat,
				gridContext: this.buildGridContext(circuit.g, parentProps),
				substationRef: isInternalPath(circuit) ? parentSubRef : undefined,
				subSolver: isInternalPath(circuit) ? parentSubSolver : undefined
			})),
			{ pushHistory: true }
		);
		const combined = unionBboxes(circuits.map((c) => c.bbox));
		if (combined) this.zoomToBbox(combined);
	}

	openSubstation(osmType: string, osmId: number, bbox?: Bbox | null): void {
		const pane = this.activePane();
		const lngLat: [number, number] = bbox ? bboxCenter(bbox) : (this.selected[0]?.lngLat ?? [0, 0]);
		const found = this.findRenderedSubstation(pane, osmType, osmId);
		if (found) {
			this.setSelection([{ kind: 'osm', props: found, lngLat }], {
				pushHistory: true,
				hydrate: true
			});
			if (pane.map && bbox && !pane.map.getBounds().contains(lngLat)) this.zoomToBbox(bbox);
			return;
		}
		const map = pane.map;
		if (!map || !bbox) return;
		this.zoomToBbox(bbox);
		this.scheduleOnIdle(map, () => {
			const loaded = this.findRenderedSubstation(this.activePane(), osmType, osmId);
			if (loaded) {
				this.setSelection([{ kind: 'osm', props: loaded, lngLat }], {
					pushHistory: true,
					hydrate: true
				});
			}
		});
	}

	locateConnection(edge: CircuitEdge): void {
		const map = this.activePane().map;
		if (!map) return;
		const pts = edge.pts;
		if (pts?.length === 1) {
			map.flyTo({ center: pts[0], zoom: Math.max(map.getZoom(), 16.5), duration: 500 });
		} else if (pts && pts.length > 1) {
			const bbox = bboxFromPoints(pts);
			if (bbox) fitMapToBbox(map, bbox, { padding: 100, maxZoom: 17, pointZoom: 16.5 });
		} else if (edge.bbox) {
			this.zoomToBbox(edge.bbox);
		}
	}

	focusConnection(edge: CircuitEdge): void {
		const pane = this.activePane();
		const lngLat: [number, number] = edge.pts?.[0]
			? edge.pts[0]
			: edge.bbox
				? bboxCenter(edge.bbox)
				: (this.selected[0]?.lngLat ?? [0, 0]);
		const internal = isInternalPath(edge);
		const edgeSubRef: SubstationRef | undefined =
			internal && edge.st && edge.sid !== undefined
				? { osmType: edge.st, osmId: edge.sid, name: edge.l }
				: undefined;

		const mergeSubRef = (feat: CircuitInspected): CircuitInspected => {
			if (!edgeSubRef) return feat;
			if (!feat.substationRef) return { ...feat, substationRef: edgeSubRef };
			if (!feat.substationRef.name && edgeSubRef.name) {
				return { ...feat, substationRef: { ...feat.substationRef, name: edgeSubRef.name } };
			}
			return feat;
		};

		const hydrated = this.findRenderedCircuit(pane, edge.id, internal);
		this.setSelection(
			[
				hydrated
					? mergeSubRef({ ...hydrated, lngLat })
					: {
							kind: 'circuit',
							circuit: edgeToCircuitSummary(edge),
							lngLat,
							gridContext: this.buildGridContext(edge.g),
							substationRef: edgeSubRef
						}
			],
			{ pushHistory: true }
		);

		const map = pane.map;
		if (!map) return;
		if (edge.bbox) this.zoomToBbox(edge.bbox);
		else if (edge.pts?.[0]) {
			map.flyTo({ center: edge.pts[0], zoom: Math.max(map.getZoom(), 15), duration: 500 });
		}

		if (hydrated) return;
		const targetId = edge.id;
		const anchor = edge.pts?.[0] ?? lngLat;
		const isStillTarget = () => {
			const cur = this.selected[0];
			return this.selected.length === 1 && cur?.kind === 'circuit' && cur.circuit.id === targetId
				? cur
				: null;
		};
		this.scheduleOnIdle(map, () => {
			const cur = isStillTarget();
			if (!cur) return;
			const loaded = this.findRenderedCircuit(this.activePane(), targetId, internal);
			if (loaded) {
				this.selected = [mergeSubRef({ ...loaded, lngLat: cur.lngLat })];
				return;
			}
			const controller = new AbortController();
			this.hydrateAbort = controller;
			void hydrateCircuitSummaryFromTile(
				targetId,
				anchor,
				toAbsoluteUrl(config.tilesUrl),
				controller.signal
			)
				.then((hit) => {
					if (controller.signal.aborted || this.hydrateAbort !== controller) return;
					this.hydrateAbort = null;
					const latest = isStillTarget();
					if (!hit || !latest) return;
					this.selected = [
						mergeSubRef({
							kind: 'circuit',
							circuit: hit.summary,
							lngLat: latest.lngLat,
							gridContext: this.buildGridContext(hit.summary.g),
							substationRef: hit.substationRef,
							subSolver: hit.subSolver
						})
					];
				})
				.catch(() => {
					if (this.hydrateAbort === controller) this.hydrateAbort = null;
				});
		});
	}

	zoomToBbox(bbox: Bbox): void {
		const map = this.activePane().map;
		if (map) fitMapToBbox(map, bbox);
	}

	zoomToPoint(pt: [number, number]): void {
		const map = this.activePane().map;
		if (map) map.flyTo({ center: pt, zoom: Math.max(map.getZoom(), 17), duration: 500 });
	}

	hoverCircuit(circuitId: number | null): void {
		this.hoveredCircuitId = circuitId;
	}

	hoverJunction(edge: CircuitEdge | null): void {
		this.hoveredJunctionEdge = edge;
	}

	focusFeature(feature: InspectedFeature): void {
		this.setSelection([feature]);
	}

	back(): void {
		const prev = this.returnStack.at(-1);
		this.returnStack = this.returnStack.slice(0, -1);
		this.setSelection(prev ?? [], prev ? undefined : { clearHistory: true });
	}

	close(): void {
		this.setSelection([], { clearHistory: true });
	}

	pruneConnectivityOnly(): void {
		if (!this.selected.some(isConnectivityOnly)) return;
		const safeReturn = this.returnStack.find((entry) => entry.every((f) => !isConnectivityOnly(f)));
		this.setSelection(safeReturn ?? [], { clearHistory: true });
	}

	pruneDataViewer(datasetId?: string): void {
		const drop = (f: InspectedFeature) =>
			f.kind === 'data_viewer' && (datasetId === undefined || f.data.datasetId === datasetId);
		if (this.selected.some(drop)) this.setSelection(this.selected.filter((f) => !drop(f)));
	}

	destroy(): void {
		this.cancelAsync();
	}
}
