export type CircuitBbox = [number, number, number, number];

export interface CircuitSummary {
	id: number;
	name?: string;
	ref?: string;
	refs?: Record<string, string>;
	v?: string;
	mv?: number;
	freq?: string;
	dc?: boolean;
	cables?: string;
	op?: string;
	op_wd?: string;
	start?: string;
	open?: boolean;
	const?: boolean;
	disused?: boolean;
	km?: number;
	subs?: string[];
	wd?: string;
	wp?: string;
	web?: string;
	bbox?: CircuitBbox;
}

function isBbox(raw: unknown): raw is CircuitBbox {
	return (
		Array.isArray(raw) &&
		raw.length === 4 &&
		raw.every((n) => typeof n === 'number' && Number.isFinite(n))
	);
}

export function parseCircuitBbox(raw: unknown): CircuitBbox | null {
	if (isBbox(raw)) return raw;
	if (typeof raw === 'string') {
		try {
			const parsed: unknown = JSON.parse(raw);
			if (isBbox(parsed)) return parsed;
		} catch {
			return null;
		}
	}
	return null;
}

export function parseCircuitSubstations(raw: unknown): string[] {
	if (!raw) return [];
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(parsed)) return [];
	return parsed
		.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
		.map((s) => s.trim());
}

function trimString(raw: unknown): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const t = raw.trim();
	return t ? t : undefined;
}

function parseRefsObj(raw: unknown): Record<string, string> | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
	const entries = Object.entries(raw as Record<string, unknown>)
		.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
		.map(([k, v]) => [k, String(v).trim()] as const);
	return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export function parseCircuitSummaries(props: Record<string, unknown>): CircuitSummary[] {
	const raw = props.circuit_rels;
	if (!raw) return [];
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(parsed)) return [];

	const out: CircuitSummary[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const id = Number(rec.id);
		if (!Number.isFinite(id) || id <= 0) continue;
		const summary: CircuitSummary = { id };
		const name = trimString(rec.name);
		if (name) summary.name = name;
		const ref = trimString(rec.ref);
		if (ref) summary.ref = ref;
		const refs = parseRefsObj(rec.refs);
		if (refs) summary.refs = refs;
		const v = trimString(rec.v);
		if (v) summary.v = v;
		if (typeof rec.mv === 'number' && Number.isFinite(rec.mv)) summary.mv = rec.mv;
		const freq = trimString(rec.freq);
		if (freq) summary.freq = freq;
		if (rec.dc === true) summary.dc = true;
		const cables = trimString(rec.cables);
		if (cables) summary.cables = cables;
		const op = trimString(rec.op);
		if (op) summary.op = op;
		const opWd = trimString(rec.op_wd);
		if (opWd) summary.op_wd = opWd;
		const start = trimString(rec.start);
		if (start) summary.start = start;
		if (rec.open === true) summary.open = true;
		if (rec.const === true) summary.const = true;
		if (rec.disused === true) summary.disused = true;
		if (typeof rec.km === 'number' && Number.isFinite(rec.km) && rec.km > 0) summary.km = rec.km;
		const subs = parseCircuitSubstations(rec.subs);
		if (subs.length > 0) summary.subs = subs;
		const wd = trimString(rec.wd);
		if (wd) summary.wd = wd;
		const wp = trimString(rec.wp);
		if (wp) summary.wp = wp;
		const web = trimString(rec.web);
		if (web) summary.web = web;
		const bbox = parseCircuitBbox(rec.bbox);
		if (bbox) summary.bbox = bbox;
		out.push(summary);
	}
	return out;
}

export function formatCircuitSubstations(subs: readonly string[]): string {
	return subs.length === 2 ? subs.join(' ↔ ') : subs.join(', ');
}

/**
 * Compact one-line label using name/ref (or endpoint substations).
 * When `excludeSubstation` is provided (e.g. inside a substation popup), that substation
 * is omitted from the generated substation-endpoint fallback label.
 */
export function circuitDescription(c: CircuitSummary, excludeSubstation?: string): string {
	if (c.name && c.ref) {
		return c.name.includes(c.ref) ? c.name : `${c.name} (${c.ref})`;
	}
	if (c.name) return c.name;
	if (c.ref) return c.ref;
	if (c.subs && c.subs.length > 0) {
		if (excludeSubstation) {
			const needle = excludeSubstation.trim().toLowerCase();
			const others = c.subs.filter((s) => s.trim().toLowerCase() !== needle);
			if (others.length > 0) {
				return `→ ${others.join(', ')}`;
			}
		} else {
			return formatCircuitSubstations(c.subs);
		}
	}
	return `Circuit #${c.id}`;
}

/** Compact subtext combining voltage (when present) and length, e.g. `115 kV · 4.2 km`. */
export function circuitSubtext(c: CircuitSummary): string | undefined {
	const parts: string[] = [];
	if (c.v) parts.push(c.v);
	if (c.km !== undefined) parts.push(formatCircuitKm(c.km));
	return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function formatCircuitKm(km: number): string {
	return `${km.toFixed(1)} km`;
}

export function formatCircuitLengthFull(km: number): string {
	const mi = km * 0.621371;
	return `${km.toFixed(1)} km (${mi.toFixed(1)} mi)`;
}

/** Compute the combined WGS84 bounding box covering all provided bboxes. */
export function unionCircuitBboxes(bboxes: readonly CircuitBbox[]): CircuitBbox | null {
	if (bboxes.length === 0) return null;
	let minW = Number.POSITIVE_INFINITY;
	let minS = Number.POSITIVE_INFINITY;
	let maxE = Number.NEGATIVE_INFINITY;
	let maxN = Number.NEGATIVE_INFINITY;
	for (const [w, s, e, n] of bboxes) {
		if (w < minW) minW = w;
		if (s < minS) minS = s;
		if (e > maxE) maxE = e;
		if (n > maxN) maxN = n;
	}
	return [minW, minS, maxE, maxN];
}

/** Convert a circuit entry from `circuit_rels` into full `FeaturePopup` properties. */
export function summaryToCircuitProps(c: CircuitSummary): Record<string, unknown> {
	const props: Record<string, unknown> = {
		osm_type: 'R',
		osm_id: c.id,
		kind: 'circuit'
	};
	if (c.name) props.name = c.name;
	if (c.ref) props.ref = c.ref;
	if (c.refs) props.refs = c.refs;
	if (c.v) props.voltage_pretty = c.v;
	if (c.mv !== undefined) props.max_voltage = c.mv;
	if (c.freq) props.frequency = c.freq;
	if (c.dc) props.is_dc = true;
	if (c.cables) props.cables = c.cables;
	if (c.op) props.operator = c.op;
	if (c.op_wd) props.operator_wikidata = c.op_wd;
	if (c.start) props.start_date = c.start;
	if (c.open) props.normally_open = true;
	if (c.const) props.construction = true;
	if (c.disused) props.disused = true;
	if (c.km !== undefined) props.length_km = c.km;
	if (c.subs && c.subs.length > 0) props.substations = JSON.stringify(c.subs);
	if (c.wd) props.wikidata = c.wd;
	if (c.wp) props.wikipedia = c.wp;
	if (c.web) props.website = c.web;
	if (c.bbox) props.bbox = JSON.stringify(c.bbox);
	return props;
}
