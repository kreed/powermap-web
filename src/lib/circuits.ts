export interface CircuitSummary {
	id: number;
	name?: string;
	ref?: string;
	subs?: string[];
	v?: string;
	mv?: number;
	km?: number;
	bbox?: [number, number, number, number];
}

export type CircuitBbox = [number, number, number, number];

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
		if (typeof rec.name === 'string' && rec.name.trim()) summary.name = rec.name.trim();
		if (typeof rec.ref === 'string' && rec.ref.trim()) summary.ref = rec.ref.trim();
		const subs = parseCircuitSubstations(rec.subs);
		if (subs.length > 0) summary.subs = subs;
		if (typeof rec.v === 'string' && rec.v.trim()) summary.v = rec.v.trim();
		if (typeof rec.mv === 'number' && Number.isFinite(rec.mv)) summary.mv = rec.mv;
		if (typeof rec.km === 'number' && Number.isFinite(rec.km) && rec.km > 0) summary.km = rec.km;
		const bbox = parseCircuitBbox(rec.bbox);
		if (bbox) summary.bbox = bbox;
		out.push(summary);
	}
	return out;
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

export function formatCircuitSubstations(subs: readonly string[]): string {
	return subs.length === 2 ? subs.join(' ↔ ') : subs.join(', ');
}

/** Compact one-line description combining name/ref (or endpoint substations) and voltage. */
export function circuitDescription(c: CircuitSummary): string {
	let label = '';
	if (c.name && c.ref) {
		label = c.name.includes(c.ref) ? c.name : `${c.name} (${c.ref})`;
	} else if (c.name) {
		label = c.name;
	} else if (c.ref) {
		label = c.ref;
	} else if (c.subs && c.subs.length > 0) {
		label = formatCircuitSubstations(c.subs);
	}

	if (label && c.v) {
		return `${label} · ${c.v}`;
	}
	if (label) return label;
	if (c.v) return `${c.v} circuit`;
	return `Circuit #${c.id}`;
}

export function formatCircuitKm(km: number): string {
	return `${km.toFixed(1)} km`;
}

export function formatCircuitLengthFull(km: number): string {
	const mi = km * 0.621371;
	return `${km.toFixed(1)} km (${mi.toFixed(1)} mi)`;
}

/** Seed feature properties for immediate circuit popup opening before `/tiles/circuits` hydrates. */
export function summaryToCircuitProps(c: CircuitSummary): Record<string, unknown> {
	const props: Record<string, unknown> = {
		osm_type: 'R',
		osm_id: c.id,
		kind: 'circuit'
	};
	if (c.name) props.name = c.name;
	if (c.ref) props.ref = c.ref;
	if (c.subs && c.subs.length > 0) props.substations = JSON.stringify(c.subs);
	if (c.v) props.voltage_pretty = c.v;
	if (c.mv !== undefined) props.max_voltage = c.mv;
	if (c.km !== undefined) props.length_km = c.km;
	if (c.bbox) props.bbox = JSON.stringify(c.bbox);
	return props;
}
