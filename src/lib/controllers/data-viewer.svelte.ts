import {
	collectGlobalColorModes,
	collectGlobalFilters,
	type LoadedDataset,
	parseDataViewerGeoJson
} from '#lib/data-viewer.js';
import { type Bbox, unionBboxes } from '#lib/geo.js';
import type {
	DataViewerHighlightItem,
	DataViewerSyncOptions
} from '#lib/style/data-viewer-layers.js';

export interface DataViewerCallbacks {
	onActivated: () => void;
	onEmptied: () => void;
	onZoomToBbox: (bbox: Bbox) => void;
	onDatasetPruned: (id: string) => void;
}

function isFileDrag(e: DragEvent): boolean {
	return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
}

export class DataViewerController {
	datasets = $state<LoadedDataset[]>([]);
	colorModeId = $state<string | null>(null);
	hiddenCategories = $state<Set<string>>(new Set());
	activeFilterIds = $state<Set<string>>(new Set());
	showLabels = $state(true);
	dragDepth = $state(0);
	dropError = $state<string | null>(null);

	private nextFallbackColorIdx = 0;
	private readonly callbacks: DataViewerCallbacks;

	constructor(callbacks: DataViewerCallbacks) {
		this.callbacks = callbacks;
	}

	readonly colorModes = $derived(collectGlobalColorModes(this.datasets));
	readonly filters = $derived(collectGlobalFilters(this.datasets));
	readonly effectiveColorModeId = $derived(
		this.colorModes.some((m) => m.id === this.colorModeId)
			? this.colorModeId
			: (this.colorModes[0]?.id ?? null)
	);
	readonly activeColorMode = $derived(
		this.colorModes.find((m) => m.id === this.effectiveColorModeId) ?? null
	);
	readonly overlayLabel = $derived.by(() => {
		const visible = this.datasets.filter((d) => d.visible);
		if (visible.length === 0) return 'Data (hidden)';
		if (visible.length === 1) return visible[0].name;
		return `${visible.length} datasets`;
	});

	async addFiles(files: FileList | File[]): Promise<void> {
		const list = Array.from(files);
		if (list.length === 0) return;
		this.dropError = null;

		const added: LoadedDataset[] = [];
		const errors: string[] = [];

		for (const file of list) {
			try {
				const text = await file.text();
				const parsed = JSON.parse(text) as unknown;
				added.push(parseDataViewerGeoJson(parsed, file.name, this.nextFallbackColorIdx++));
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Invalid GeoJSON file';
				errors.push(`${file.name}: ${message}`);
			}
		}

		if (errors.length > 0) this.dropError = errors.join(' · ');
		if (added.length === 0) return;

		const next = [...this.datasets];
		for (const ds of added) {
			const idx = next.findIndex((existing) => existing.fileName === ds.fileName);
			if (idx >= 0) next[idx] = ds;
			else next.push(ds);
		}
		this.datasets = next;

		const nextModes = collectGlobalColorModes(next);
		if (!this.colorModeId || !nextModes.some((m) => m.id === this.colorModeId)) {
			this.colorModeId = added[0].defaultColorModeId;
		}

		this.callbacks.onActivated();
		const bbox = unionBboxes(added.map((d) => d.bbox));
		if (bbox) this.callbacks.onZoomToBbox(bbox);
	}

	toggleDataset(id: string): void {
		this.datasets = this.datasets.map((d) => (d.id === id ? { ...d, visible: !d.visible } : d));
		this.callbacks.onDatasetPruned(id);
	}

	removeDataset(id: string): void {
		const remaining = this.datasets.filter((d) => d.id !== id);
		this.datasets = remaining;
		this.callbacks.onDatasetPruned(id);
		if (remaining.length === 0) {
			this.colorModeId = null;
			this.hiddenCategories = new Set();
			this.activeFilterIds = new Set();
			this.callbacks.onEmptied();
		}
	}

	fitDataset(ds: LoadedDataset): void {
		if (ds.bbox) this.callbacks.onZoomToBbox(ds.bbox);
	}

	toggleCategory(key: string): void {
		const next = new Set(this.hiddenCategories);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		this.hiddenCategories = next;
	}

	toggleFilter(id: string): void {
		const next = new Set(this.activeFilterIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		this.activeFilterIds = next;
	}

	setColorMode(id: string): void {
		this.colorModeId = id;
		this.hiddenCategories = new Set();
	}

	toggleLabels(): void {
		this.showLabels = !this.showLabels;
	}

	dismissError(): void {
		this.dropError = null;
	}

	overlayOptions(
		active: boolean,
		isDarkBg: boolean,
		highlight: readonly DataViewerHighlightItem[]
	): DataViewerSyncOptions {
		return {
			active,
			datasets: this.datasets,
			colorModeId: this.effectiveColorModeId,
			hiddenCategories: this.hiddenCategories,
			activeFilterIds: this.activeFilterIds,
			showLabels: this.showLabels,
			isDarkBg,
			highlight
		};
	}

	handleDragEnter = (e: DragEvent): void => {
		if (!isFileDrag(e)) return;
		e.preventDefault();
		this.dragDepth += 1;
	};

	handleDragOver = (e: DragEvent): void => {
		if (!isFileDrag(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
	};

	handleDragLeave = (e: DragEvent): void => {
		if (!isFileDrag(e)) return;
		e.preventDefault();
		this.dragDepth = Math.max(0, this.dragDepth - 1);
	};

	handleDrop = (e: DragEvent): void => {
		if (!isFileDrag(e)) return;
		e.preventDefault();
		this.dragDepth = 0;
		if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
			void this.addFiles(e.dataTransfer.files);
		}
	};
}
