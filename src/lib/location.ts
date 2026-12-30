import type { ImageryMode } from '#lib/style/basemaps.js';

export interface MapView {
	center: [number, number];
	zoom: number;
	bearing?: number;
	pitch?: number;
}

const STORAGE_KEY = 'ohmsm:view';
const BASEMAP_STORAGE_KEY = 'ohmsm:basemap';
const CONNECTIVITY_STORAGE_KEY = 'ohmsm:computed';
const SUBSTATION_TAB_STORAGE_KEY = 'ohmsm:sub-tab';
const VALID_BASEMAPS: ReadonlySet<string> = new Set<ImageryMode>(['streets', 'imagery', 'off']);

export type SubstationTab = 'circuits' | 'connectivity';

/** Global fallback when URL hash, localStorage, and GeoIP are all unavailable. */
export const FALLBACK_VIEW: MapView = {
	center: [0, 20],
	zoom: 2
};

/**
 * Representative [lng, lat, zoom] per ISO 3166-1 alpha-2 country code,
 * sized so the country's high-voltage grid fits cleanly in the viewport
 * (similar to openstreetmap.org's GeoIP country centering).
 */
const COUNTRY_VIEWS: Record<string, [number, number, number]> = {
	// North America
	US: [-98.5, 39.5, 4],
	CA: [-96.8, 56.1, 3.5],
	MX: [-102.5, 23.6, 5],
	// Central America & Caribbean
	CR: [-84.0, 9.9, 7],
	CU: [-79.5, 21.5, 6],
	DO: [-70.2, 18.9, 7],
	GT: [-90.3, 15.6, 7],
	HN: [-86.6, 14.8, 7],
	JM: [-77.3, 18.1, 8],
	NI: [-85.2, 12.9, 7],
	PA: [-80.1, 8.5, 7],
	PR: [-66.5, 18.2, 8],
	SV: [-88.9, 13.8, 8],
	// South America
	AR: [-64.5, -36.5, 4],
	BO: [-64.7, -16.7, 5.5],
	BR: [-51.9, -14.2, 4],
	CL: [-71.5, -35.7, 4.5],
	CO: [-74.1, 4.6, 5.5],
	EC: [-78.5, -1.8, 6.5],
	PE: [-75.0, -9.2, 5],
	PY: [-58.4, -23.4, 6],
	UY: [-55.8, -32.5, 6.5],
	VE: [-66.6, 7.1, 5.5],
	// Europe
	AT: [13.3, 47.6, 6.5],
	BE: [4.5, 50.5, 7.5],
	BG: [25.5, 42.7, 6.5],
	CH: [8.2, 46.8, 7.5],
	CZ: [15.5, 49.8, 7],
	DE: [10.4, 51.2, 5.5],
	DK: [10.0, 56.1, 6.5],
	EE: [25.0, 58.6, 7],
	ES: [-3.7, 40.4, 5.5],
	FI: [25.7, 63.0, 5],
	FR: [2.2, 46.6, 5.5],
	GB: [-2.5, 54.4, 5.5],
	GR: [22.9, 39.1, 6],
	HR: [16.0, 45.1, 6.5],
	HU: [19.5, 47.2, 6.5],
	IE: [-8.2, 53.4, 6.5],
	IS: [-19.0, 64.9, 6],
	IT: [12.6, 42.5, 5.5],
	LT: [23.9, 55.2, 7],
	LU: [6.1, 49.8, 9],
	LV: [24.6, 56.9, 7],
	NL: [5.3, 52.2, 7],
	NO: [10.7, 62.0, 4.5],
	PL: [19.1, 52.0, 6],
	PT: [-8.2, 39.6, 6.5],
	RO: [25.0, 45.9, 6],
	RS: [20.9, 44.0, 6.5],
	RU: [60.0, 58.0, 3],
	SE: [16.3, 62.0, 4.5],
	SI: [14.8, 46.1, 7.5],
	SK: [19.7, 48.7, 7],
	UA: [31.2, 48.4, 5.5],
	// Middle East & Africa
	AE: [54.4, 24.2, 7],
	EG: [30.8, 26.8, 5.5],
	IL: [34.9, 31.4, 7.5],
	IQ: [43.7, 33.2, 6],
	IR: [53.7, 32.4, 5],
	JO: [36.2, 31.2, 7],
	KE: [37.9, 0.0, 6],
	MA: [-7.1, 31.8, 5.5],
	NG: [8.7, 9.1, 5.5],
	OM: [56.0, 21.5, 6],
	QA: [51.2, 25.3, 8.5],
	SA: [45.1, 23.9, 5],
	TN: [9.5, 34.0, 6.5],
	TR: [35.2, 39.0, 5.5],
	ZA: [24.7, -29.0, 5],
	// Asia & Oceania
	AU: [133.8, -25.3, 4],
	BD: [90.4, 23.7, 6.5],
	CN: [104.2, 35.9, 4],
	HK: [114.2, 22.3, 10],
	ID: [113.9, -2.5, 4.5],
	IN: [78.9, 21.1, 4.5],
	JP: [138.2, 36.2, 5],
	KR: [127.8, 36.5, 6.5],
	KZ: [66.9, 48.0, 4.5],
	LK: [80.7, 7.9, 7],
	MY: [109.7, 4.2, 5.5],
	NZ: [172.8, -41.3, 5],
	PH: [121.8, 12.9, 5.5],
	PK: [69.3, 30.4, 5.5],
	SG: [103.8, 1.35, 11],
	TH: [100.9, 15.9, 5.5],
	TW: [121.0, 23.7, 7],
	VN: [106.5, 16.0, 5.5]
};

function parseViewParts(parts: string[]): MapView | null {
	if (parts.length < 3) return null;
	const nums = parts.map(Number);
	if (nums.some((n) => !Number.isFinite(n))) return null;

	const [zoom, lat, lng, bearing, pitch] = nums;
	if (zoom < 0 || zoom > 24 || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
		return null;
	}

	const view: MapView = { center: [lng, lat], zoom };
	if (bearing !== undefined && Number.isFinite(bearing)) view.bearing = bearing;
	if (pitch !== undefined && Number.isFinite(pitch)) view.pitch = pitch;
	return view;
}

/**
 * Parse a URL hash in either `#<basemap>/z/lat/lng[/bearing[/pitch]]` or
 * legacy `#z/lat/lng[/bearing[/pitch]]` format.
 */
export function parseHash(hash: string): { view: MapView | null; basemap: ImageryMode | null } {
	const raw = hash.replace(/^#/, '').trim();
	if (!raw) return { view: null, basemap: null };

	const parts = raw.split('/');
	const first = parts[0]?.toLowerCase();
	if (first && VALID_BASEMAPS.has(first)) {
		return {
			basemap: first as ImageryMode,
			view: parseViewParts(parts.slice(1))
		};
	}

	return {
		basemap: null,
		view: parseViewParts(parts)
	};
}

/** Parse just the viewport from a URL hash. */
export function parseHashView(hash: string): MapView | null {
	return parseHash(hash).view;
}

/** Parse just the basemap mode from a URL hash. */
export function parseHashBasemap(hash: string): ImageryMode | null {
	return parseHash(hash).basemap;
}

/** Format `#<basemap>/z/lat/lng[/bearing[/pitch]]` with zoom-scaled coordinate precision. */
export function formatMapHash(view: MapView, basemap: ImageryMode): string {
	const zoom = Math.round(view.zoom * 100) / 100;
	const precision = Math.max(
		0,
		Math.ceil((zoom * Math.LN2 + Math.log(512 / 360 / 0.5)) / Math.LN10)
	);
	const m = 10 ** precision;
	const lng = Math.round(view.center[0] * m) / m;
	const lat = Math.round(view.center[1] * m) / m;
	const bearing = view.bearing ? Math.round(view.bearing * 10) / 10 : 0;
	const pitch = view.pitch ? Math.round(view.pitch) : 0;

	let out = `#${basemap}/${zoom}/${lat}/${lng}`;
	if (bearing || pitch) out += `/${bearing}`;
	if (pitch) out += `/${pitch}`;
	return out;
}

/** Replace the URL hash with `#<basemap>/z/lat/lng` without adding a history entry. */
export function writeMapHash(view: MapView, basemap: ImageryMode): void {
	if (typeof window === 'undefined') return;
	const nextHash = formatMapHash(view, basemap);
	if (nextHash === window.location.hash) return;
	const nextUrl = window.location.href.replace(/(#.*)?$/, nextHash);
	window.history.replaceState(window.history.state, '', nextUrl);
}

/** Load the last persisted basemap mode from localStorage. */
export function loadPersistedBasemap(): ImageryMode | null {
	if (typeof window === 'undefined') return null;
	try {
		const raw = window.localStorage.getItem(BASEMAP_STORAGE_KEY)?.trim().toLowerCase();
		if (raw && VALID_BASEMAPS.has(raw)) {
			return raw as ImageryMode;
		}
		return null;
	} catch {
		return null;
	}
}

/** Persist the selected basemap mode to localStorage. */
export function savePersistedBasemap(mode: ImageryMode): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(BASEMAP_STORAGE_KEY, mode);
	} catch {
		// Ignore storage quota or private-mode errors
	}
}

/** Load the persisted "Grid connectivity" toggle state from localStorage (defaults to off). */
export function loadPersistedShowConnectivity(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		const raw = window.localStorage.getItem(CONNECTIVITY_STORAGE_KEY)?.trim().toLowerCase();
		return raw === '1' || raw === 'true';
	} catch {
		return false;
	}
}

/** Persist the "Grid connectivity" toggle state to localStorage. */
export function savePersistedShowConnectivity(enabled: boolean): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(CONNECTIVITY_STORAGE_KEY, enabled ? '1' : '0');
	} catch {
		// Ignore storage quota or private-mode errors
	}
}

/** Load the persisted substation popup tab ('circuits' | 'connectivity') from localStorage. */
export function loadPersistedSubstationTab(): SubstationTab {
	if (typeof window === 'undefined') return 'circuits';
	try {
		const raw = window.localStorage.getItem(SUBSTATION_TAB_STORAGE_KEY)?.trim().toLowerCase();
		return raw === 'connectivity' ? 'connectivity' : 'circuits';
	} catch {
		return 'circuits';
	}
}

/** Persist the selected substation popup tab to localStorage. */
export function savePersistedSubstationTab(tab: SubstationTab): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(SUBSTATION_TAB_STORAGE_KEY, tab);
	} catch {
		// Ignore storage quota or private-mode errors
	}
}

/**
 * Resolve initial basemap using precedence:
 * 1. URL hash (`#<basemap>/z/lat/lng`)
 * 2. Persisted preference (`localStorage`)
 * 3. Default `'streets'`
 */
export function resolveInitialBasemap(): ImageryMode {
	if (typeof window === 'undefined') return 'streets';
	return parseHashBasemap(window.location.hash) ?? loadPersistedBasemap() ?? 'streets';
}

/** Load the last persisted map viewport from localStorage. */
export function loadPersistedView(): MapView | null {
	if (typeof window === 'undefined') return null;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { lng?: unknown; lat?: unknown; zoom?: unknown };
		const lng = Number(parsed.lng);
		const lat = Number(parsed.lat);
		const zoom = Number(parsed.zoom);
		if (
			!Number.isFinite(lng) ||
			!Number.isFinite(lat) ||
			!Number.isFinite(zoom) ||
			zoom < 0 ||
			zoom > 24 ||
			lat < -90 ||
			lat > 90 ||
			lng < -180 ||
			lng > 180
		) {
			return null;
		}
		return { center: [lng, lat], zoom };
	} catch {
		return null;
	}
}

/** Persist the current map viewport to localStorage. */
export function savePersistedView(view: MapView): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				lng: Math.round(view.center[0] * 1e4) / 1e4,
				lat: Math.round(view.center[1] * 1e4) / 1e4,
				zoom: Math.round(view.zoom * 100) / 100
			})
		);
	} catch {
		// Ignore storage quota or private-mode errors
	}
}

/**
 * Resolve initial map location using precedence:
 * 1. URL hash (`#z/lat/lng`)
 * 2. Persisted previous location (`localStorage`)
 * 3. GeoIP country default (fetched asynchronously when `needsGeoIp` is true)
 */
export function resolveInitialView(): { view: MapView; needsGeoIp: boolean } {
	if (typeof window === 'undefined') {
		return { view: FALLBACK_VIEW, needsGeoIp: false };
	}

	const fromHash = parseHashView(window.location.hash);
	if (fromHash) {
		return { view: fromHash, needsGeoIp: false };
	}

	const persisted = loadPersistedView();
	if (persisted) {
		return { view: persisted, needsGeoIp: false };
	}

	return { view: FALLBACK_VIEW, needsGeoIp: true };
}

/** Resolve a country-level default view from `/api/geo` (Cloudflare `request.cf`). */
export async function fetchGeoIpView(): Promise<MapView | null> {
	try {
		const res = await fetch('/api/geo', {
			signal: AbortSignal.timeout(2500)
		});
		if (!res.ok) return null;
		const data = (await res.json()) as {
			country?: string | null;
			latitude?: number | string | null;
			longitude?: number | string | null;
		};

		const code = typeof data.country === 'string' ? data.country.toUpperCase() : '';
		const countryView = COUNTRY_VIEWS[code];
		if (countryView) {
			return { center: [countryView[0], countryView[1]], zoom: countryView[2] };
		}

		const lat = Number(data.latitude);
		const lng = Number(data.longitude);
		if (
			Number.isFinite(lat) &&
			Number.isFinite(lng) &&
			lat >= -90 &&
			lat <= 90 &&
			lng >= -180 &&
			lng <= 180
		) {
			return { center: [lng, lat], zoom: 6 };
		}
		return null;
	} catch {
		return null;
	}
}
