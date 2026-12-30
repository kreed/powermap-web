export type CircuitBbox = [number, number, number, number];

export type SolvedCircuitKind =
	'mapped_circuit' | 'synthetic_circuit' | 'synthetic_bus_fine' | 'synthetic_bus_coarse';

export type SubstationModeReason =
	'internal_wiring' | 'barriers_present' | 'internal_wiring_with_barriers' | 'no_internal_wiring';

export type SubstationSolverRole = 'standard' | 'converter' | 'transition';
export type SubstationSolverDetail = 'detailed' | 'coarse';
export type SubstationSolverNote =
	| 'internal_wiring'
	| 'barriers_present'
	| 'internal_wiring_with_barriers'
	| 'frequency_conflict'
	| 'inferred_converter';

export interface SubstationSolverInfo {
	r: SubstationSolverRole;
	d: SubstationSolverDetail;
	n?: SubstationSolverNote;
}

export type NonBridgingReason =
	| 'tagged_open'
	| 'tagged_switchable'
	| 'interior_switch'
	| 'interior_jumper_no'
	| 'interior_converter'
	| 'frequency_conflict';

export type CircuitLinkKind =
	| 'shared_node'
	| 'substation_endpoint'
	| 'voltage_mismatch'
	| 'dc_converter'
	| 'async_tie'
	| 'open_tie'
	| 'frequency_barrier'
	| 'tie';

export type AnomalyKind = 'voltage_mismatch' | 'operator_mismatch' | 'unsplit_substation_line';

export interface CircuitAnomaly {
	nid: number;
	k: AnomalyKind;
	pt?: [number, number];
	w?: number[];
}

export interface CircuitEdge {
	id: number;
	k: SolvedCircuitKind;
	l?: string;
	v?: string;
	mv?: number;
	km?: number;
	g?: string;
	bi?: number;
	bc?: number;
	st?: string;
	sid?: number;
	lk: CircuitLinkKind;
	n?: number;
	it?: boolean;
	vt?: string;
	vid?: number;
	pts?: [number, number][];
	bbox?: CircuitBbox;
}

export interface CircuitSummary {
	id: number;
	k: SolvedCircuitKind;
	syn?: boolean;
	g?: string;
	mr?: SubstationModeReason;
	bi?: number;
	bc?: number;
	nb?: boolean;
	nbr?: NonBridgingReason;
	nbnid?: number;
	anom?: number;
	anoms?: CircuitAnomaly[];
	ec?: number;
	edges?: CircuitEdge[];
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
	const?: boolean;
	disused?: boolean;
	km?: number;
	subs?: string[];
	wd?: string;
	wp?: string;
	web?: string;
	bbox?: CircuitBbox;
}

const SOLVED_CIRCUIT_KINDS = new Set<string>([
	'mapped_circuit',
	'synthetic_circuit',
	'synthetic_bus_fine',
	'synthetic_bus_coarse'
]);

const SUBSTATION_MODE_REASONS = new Set<string>([
	'internal_wiring',
	'barriers_present',
	'internal_wiring_with_barriers',
	'no_internal_wiring'
]);

const SUBSTATION_SOLVER_ROLES = new Set<string>(['standard', 'converter', 'transition']);
const SUBSTATION_SOLVER_DETAILS = new Set<string>(['detailed', 'coarse']);
const SUBSTATION_SOLVER_NOTES = new Set<string>([
	'internal_wiring',
	'barriers_present',
	'internal_wiring_with_barriers',
	'frequency_conflict',
	'inferred_converter'
]);

const NON_BRIDGING_REASONS = new Set<string>([
	'tagged_open',
	'tagged_switchable',
	'interior_switch',
	'interior_jumper_no',
	'interior_converter',
	'frequency_conflict'
]);

const CIRCUIT_LINK_KINDS = new Set<string>([
	'shared_node',
	'substation_endpoint',
	'voltage_mismatch',
	'dc_converter',
	'async_tie',
	'open_tie',
	'frequency_barrier',
	'tie'
]);

export function parseSubstationSolver(raw: unknown): SubstationSolverInfo | null {
	if (!raw) return null;
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			return null;
		}
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
	const rec = parsed as Record<string, unknown>;
	if (
		typeof rec.r !== 'string' ||
		!SUBSTATION_SOLVER_ROLES.has(rec.r) ||
		typeof rec.d !== 'string' ||
		!SUBSTATION_SOLVER_DETAILS.has(rec.d)
	) {
		return null;
	}
	const info: SubstationSolverInfo = {
		r: rec.r as SubstationSolverRole,
		d: rec.d as SubstationSolverDetail
	};
	if (typeof rec.n === 'string' && SUBSTATION_SOLVER_NOTES.has(rec.n)) {
		info.n = rec.n as SubstationSolverNote;
	}
	return info;
}

const ANOMALY_KINDS = new Set<string>([
	'voltage_mismatch',
	'operator_mismatch',
	'unsplit_substation_line'
]);

function isCoordPair(raw: unknown): raw is [number, number] {
	return (
		Array.isArray(raw) &&
		raw.length === 2 &&
		typeof raw[0] === 'number' &&
		typeof raw[1] === 'number' &&
		Number.isFinite(raw[0]) &&
		Number.isFinite(raw[1])
	);
}

function parseCoordPairList(raw: unknown): [number, number][] {
	if (!Array.isArray(raw)) return [];
	const out: [number, number][] = [];
	for (const item of raw) {
		if (isCoordPair(item)) out.push([item[0], item[1]]);
	}
	return out;
}

export function parseCircuitAnomalies(raw: unknown): CircuitAnomaly[] {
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
	const out: CircuitAnomaly[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const nid = Number(rec.nid);
		if (!Number.isFinite(nid) || nid <= 0) continue;
		if (typeof rec.k !== 'string' || !ANOMALY_KINDS.has(rec.k)) continue;
		const k = rec.k as AnomalyKind;
		const anom: CircuitAnomaly = { nid, k };
		if (isCoordPair(rec.pt)) anom.pt = [rec.pt[0], rec.pt[1]];
		if (Array.isArray(rec.w)) {
			const ways = rec.w.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
			if (ways.length > 0) anom.w = ways;
		}
		out.push(anom);
	}
	return out;
}

export interface QaAnomalyInfo {
	title: string;
	summary: string;
	fixHint: string;
}

export function qaAnomalyInfo(k: AnomalyKind): QaAnomalyInfo {
	switch (k) {
		case 'unsplit_substation_line':
			return {
				title: 'Unsplit substation line',
				summary:
					'An external line enters this substation and continues across internal switches or branches without being split at the substation boundary. The solver split it here so internal wiring stays separate from outgoing paths.',
				fixHint:
					'Split the way at this node in OSM and tag the internal segment line=busbar or line=bay.'
			};
		case 'voltage_mismatch':
			return {
				title: 'Voltage mismatch',
				summary:
					'Lines with disjoint voltage tags meet directly at this node outside a substation without a mapped transformer.',
				fixHint:
					'Check the voltage tags on the meeting ways, or map the transformer/substation where voltage changes.'
			};
		case 'operator_mismatch':
			return {
				title: 'Operator mismatch',
				summary:
					'Lines with different operator tags meet directly at this node without a mapped substation boundary.',
				fixHint:
					'Verify the operator tags on both ways, or map the boundary substation if one exists.'
			};
	}
}

export function isQaWarningProps(p: Record<string, unknown>): boolean {
	return p.kind === 'qa_warning';
}

export function anomalyToFeatureProps(
	anom: CircuitAnomaly,
	parentLabel?: string,
	parentCircuitId?: number
): Record<string, unknown> {
	const props: Record<string, unknown> = {
		kind: 'qa_warning',
		qa_kind: anom.k,
		qa_node_id: anom.nid,
		osm_type: 'N',
		osm_id: anom.nid
	};
	if (anom.pt) {
		props.qa_pt = JSON.stringify(anom.pt);
		const [lon, lat] = anom.pt;
		props.bbox = JSON.stringify([lon - 0.0015, lat - 0.0015, lon + 0.0015, lat + 0.0015]);
	}
	if (anom.w && anom.w.length > 0) {
		props.qa_ways = JSON.stringify(anom.w);
	}
	if (parentLabel) props.qa_parent_label = parentLabel;
	if (parentCircuitId !== undefined) props.qa_parent_circuit_id = parentCircuitId;
	return props;
}

export function parseQaWayIds(p: Record<string, unknown>): number[] {
	if (!isQaWarningProps(p)) return [];
	const raw = p.qa_ways;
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
	return parsed.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
}

export function parseQaPoint(p: Record<string, unknown>): [number, number] | null {
	if (!isQaWarningProps(p)) return null;
	const raw = p.qa_pt;
	if (!raw) return null;
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			return null;
		}
	}
	return isCoordPair(parsed) ? [parsed[0], parsed[1]] : null;
}

export function anomalyKindLabel(k: AnomalyKind): string {
	switch (k) {
		case 'voltage_mismatch':
			return 'Voltage mismatch';
		case 'operator_mismatch':
			return 'Operator mismatch';
		case 'unsplit_substation_line':
			return 'Unsplit substation line';
	}
}

export function parseCircuitEdges(raw: unknown): CircuitEdge[] {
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
	const out: CircuitEdge[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const id = Number(rec.id);
		if (!Number.isFinite(id) || id === 0) continue;
		const rawKind = typeof rec.k === 'string' && SOLVED_CIRCUIT_KINDS.has(rec.k) ? rec.k : null;
		const k: SolvedCircuitKind = rawKind
			? (rawKind as SolvedCircuitKind)
			: id < 0
				? 'synthetic_circuit'
				: 'mapped_circuit';
		const lk: CircuitLinkKind =
			typeof rec.lk === 'string' && CIRCUIT_LINK_KINDS.has(rec.lk)
				? (rec.lk as CircuitLinkKind)
				: 'shared_node';
		const edge: CircuitEdge = { id, k, lk };
		const l = trimString(rec.l);
		if (l) edge.l = l;
		const v = trimString(rec.v);
		if (v) edge.v = v;
		if (typeof rec.mv === 'number' && Number.isFinite(rec.mv)) edge.mv = rec.mv;
		if (typeof rec.km === 'number' && Number.isFinite(rec.km) && rec.km > 0) edge.km = rec.km;
		const g = trimString(rec.g);
		if (g) edge.g = g;
		if (typeof rec.bi === 'number' && Number.isFinite(rec.bi) && rec.bi > 0) edge.bi = rec.bi;
		if (typeof rec.bc === 'number' && Number.isFinite(rec.bc) && rec.bc > 0) edge.bc = rec.bc;
		const st = trimString(rec.st);
		if (st) edge.st = st;
		if (typeof rec.sid === 'number' && Number.isFinite(rec.sid) && rec.sid > 0) edge.sid = rec.sid;
		if (typeof rec.n === 'number' && Number.isFinite(rec.n) && rec.n > 1) edge.n = rec.n;
		if (rec.it === true) edge.it = true;
		const vt = trimString(rec.vt);
		if (vt) edge.vt = vt;
		const vid = Number(rec.vid);
		if (Number.isFinite(vid) && vid > 0) edge.vid = vid;
		const pts = parseCoordPairList(rec.pts);
		if (pts.length > 0) edge.pts = pts;
		const bbox = parseCircuitBbox(rec.bbox);
		if (bbox) edge.bbox = bbox;
		out.push(edge);
	}
	return out;
}

export function edgeLinkKindLabel(lk: CircuitLinkKind, isIntertie = false): string {
	switch (lk) {
		case 'substation_endpoint':
			return 'Substation';
		case 'voltage_mismatch':
			return 'Voltage mismatch';
		case 'dc_converter':
			return isIntertie ? 'Intertie · Converter' : 'Converter';
		case 'async_tie':
			return isIntertie ? 'Intertie · Async' : 'Async tie';
		case 'open_tie':
			return isIntertie ? 'Intertie · Open' : 'Open tie';
		case 'frequency_barrier':
			return isIntertie ? 'Intertie · 50/60 Hz' : '50/60 Hz barrier';
		case 'tie':
			return isIntertie ? 'Intertie' : 'Tie';
		default:
			return 'Shared node';
	}
}

export function isBoundaryEdge(lk: CircuitLinkKind): boolean {
	return (
		lk === 'dc_converter' ||
		lk === 'async_tie' ||
		lk === 'open_tie' ||
		lk === 'frequency_barrier' ||
		lk === 'tie'
	);
}

export function isSuspiciousEdge(lk: CircuitLinkKind): boolean {
	return lk === 'voltage_mismatch';
}

export function edgeDisplayLabel(edge: CircuitEdge, excludeSubstation?: string): string {
	if (edge.k === 'synthetic_bus_fine') {
		const splitIdx = edge.bc && edge.bc > 1 && edge.bi ? `${edge.bi}/${edge.bc}` : null;
		if (edge.l) return splitIdx ? `${edge.l} (${splitIdx})` : edge.l;
		return splitIdx ? `Internal path ${edge.bi} of ${edge.bc}` : 'Internal path';
	}
	if (edge.k === 'synthetic_bus_coarse') {
		return edge.l ?? 'Internal path';
	}
	if (edge.l) {
		if (excludeSubstation) {
			const needle = excludeSubstation.trim().toLowerCase();
			if (edge.l.includes(' ↔ ') || edge.l.includes(', ')) {
				const sep = edge.l.includes(' ↔ ') ? ' ↔ ' : ', ';
				const parts = edge.l
					.split(sep)
					.map((s) => s.trim())
					.filter(Boolean);
				const others = parts.filter((s) => s.toLowerCase() !== needle);
				if (others.length > 0 && others.length < parts.length) {
					return `→ ${others.join(', ')}`;
				}
			}
		}
		return edge.l;
	}
	if (edge.k === 'synthetic_circuit') return 'Path';
	return `Circuit #${edge.id}`;
}

export function ungriddedReasonLabel(p: Record<string, unknown>): string {
	if (p.non_bridging === true || p.normally_open === true) return 'None (non-bridging)';
	if (p.is_dc === true) return 'None (DC)';
	if (p.kind === 'substation_bus') return 'None (isolated)';
	return 'None (<10 km isolated)';
}

export function substationNoBusReason(
	p: Record<string, unknown>,
	hasCircuits: boolean
): string | null {
	const solver = parseSubstationSolver(p.sub_solver);
	if (solver) {
		if (solver.r === 'standard' && solver.d === 'coarse' && solver.n === 'frequency_conflict') {
			return 'Not bridged — 50/60 Hz frequency conflict';
		}
		if (solver.r === 'converter') {
			if (solver.n === 'inferred_converter') {
				return 'Not bridged — converter station (inferred from AC & DC lines)';
			}
			return solver.d === 'detailed'
				? 'Not bridged — converter station (no internal wiring)'
				: 'Not bridged — converter station (coarse)';
		}
		if (solver.r === 'transition') {
			return 'Not bridged — line/cable transition (pass-through)';
		}
		if (solver.d === 'detailed' && hasCircuits) {
			return 'Not bridged — circuits connect only via shared nodes';
		}
	}
	const sub = typeof p.substation === 'string' ? p.substation.toLowerCase() : '';
	if (sub.includes('converter') || p.is_hvdc === true) {
		return 'Not bridged — HVDC / converter substation';
	}
	if (sub.includes('traction')) {
		return 'Not bridged — railway traction substation';
	}
	if (sub.includes('transition')) {
		return 'Not bridged — line/cable transition';
	}
	if (hasCircuits) {
		return 'Not bridged — circuits connect only via shared nodes';
	}
	return null;
}

export interface BusConnectedCircuit {
	circuit: CircuitSummary;
	/** Edge linking the enclosing internal path to this circuit/path (carries junction `pts`). */
	edge?: CircuitEdge;
}

export interface ExcludedSubstationCircuit {
	circuit: CircuitSummary;
	reason: string;
	isIntertie: boolean;
	edge?: CircuitEdge;
}

function circuitExclusionReason(c: CircuitSummary, buses: readonly CircuitSummary[]): string {
	if (c.nb) return nonBridgingReasonLabel(c.nbr);
	if (c.dc) return c.g ? `DC path (${c.g})` : 'DC path';
	if (buses.some((b) => b.k === 'synthetic_bus_fine')) {
		return 'No shared node with internal wiring';
	}
	return 'Not connected to internal path';
}

function findConnectingEdge(
	bus: CircuitSummary,
	circuit: CircuitSummary,
	allowBoundary = false
): CircuitEdge | undefined {
	const busMatches = (bus.edges ?? []).filter(
		(e) => e.id === circuit.id && (allowBoundary || !isBoundaryEdge(e.lk))
	);
	const busWithPts = busMatches.find((e) => e.pts && e.pts.length > 0);
	if (busWithPts) return busWithPts;

	const circMatches = (circuit.edges ?? []).filter(
		(e) => e.id === bus.id && (allowBoundary || !isBoundaryEdge(e.lk))
	);
	const circWithPts = circMatches.find((e) => e.pts && e.pts.length > 0);
	if (circWithPts) {
		return {
			...circWithPts,
			id: circuit.id,
			k: circuit.k,
			l: circuit.name ?? circuit.ref ?? circWithPts.l,
			v: circuit.v ?? circWithPts.v,
			mv: circuit.mv ?? circWithPts.mv,
			km: circuit.km ?? circWithPts.km,
			g: circuit.g ?? circWithPts.g,
			bbox: circuit.bbox ?? circWithPts.bbox
		};
	}
	return busMatches[0];
}

export function groupCircuitsByBusSection(
	buses: readonly CircuitSummary[],
	circuits: readonly CircuitSummary[]
): {
	sections: Array<{ bus: CircuitSummary; circuits: BusConnectedCircuit[] }>;
	excluded: ExcludedSubstationCircuit[];
} {
	const hasAnyEdges =
		buses.some((b) => (b.edges?.length ?? 0) > 0) ||
		circuits.some((c) => (c.edges?.length ?? 0) > 0);
	const circuitById = new Map(circuits.map((c) => [c.id, c]));
	const assignedIds = new Set<number>();
	const intertieCircuitIds = new Set<number>();

	for (const b of buses) {
		for (const edge of b.edges ?? []) {
			if (edge.it && circuitById.has(edge.id)) {
				intertieCircuitIds.add(edge.id);
			}
		}
	}
	for (const c of circuits) {
		if (c.edges?.some((e) => e.it)) {
			intertieCircuitIds.add(c.id);
		}
	}

	// Fallback for stale tiles without `edges`: attach active AC circuits to sole bus.
	if (!hasAnyEdges && buses.length === 1) {
		const connected: CircuitSummary[] = [];
		const excluded: ExcludedSubstationCircuit[] = [];
		for (const c of circuits) {
			if (!c.nb && !c.dc) {
				connected.push(c);
			} else {
				excluded.push({
					circuit: c,
					reason: circuitExclusionReason(c, buses),
					isIntertie: intertieCircuitIds.has(c.id)
				});
			}
		}
		return {
			sections: [
				{
					bus: buses[0],
					circuits: sortLineCircuits(connected).map((circuit) => ({ circuit }))
				}
			],
			excluded
		};
	}

	const sections = buses.map((bus) => {
		const matchedIds = new Set<number>();
		for (const edge of bus.edges ?? []) {
			if (!isBoundaryEdge(edge.lk) && circuitById.has(edge.id)) {
				matchedIds.add(edge.id);
			}
		}
		for (const c of circuits) {
			if (c.edges?.some((e) => e.id === bus.id && !isBoundaryEdge(e.lk))) {
				matchedIds.add(c.id);
			}
		}
		const matched: CircuitSummary[] = [];
		for (const c of circuits) {
			if (matchedIds.has(c.id)) {
				matched.push(c);
				assignedIds.add(c.id);
			}
		}
		return {
			bus,
			circuits: sortLineCircuits(matched).map((circuit) => ({
				circuit,
				edge: findConnectingEdge(bus, circuit, false)
			}))
		};
	});

	const excluded: ExcludedSubstationCircuit[] = sortLineCircuits(
		circuits.filter((c) => !assignedIds.has(c.id))
	).map((c) => {
		let edge: CircuitEdge | undefined;
		for (const bus of buses) {
			const hit = findConnectingEdge(bus, c, true);
			if (hit?.pts && hit.pts.length > 0) {
				edge = hit;
				break;
			}
			if (!edge && hit) edge = hit;
		}
		return {
			circuit: c,
			reason: circuitExclusionReason(c, buses),
			isIntertie: intertieCircuitIds.has(c.id),
			edge
		};
	});
	return { sections, excluded };
}

export function substationStrategyInfo(
	reason: unknown,
	kind?: unknown,
	solver?: SubstationSolverInfo | null
): { label: string; detail: string } {
	if (solver) {
		const rolePrefix = solver.r === 'converter' ? 'Converter · ' : '';
		if (solver.d === 'coarse' || kind === 'synthetic_bus_coarse') {
			return {
				label: `${rolePrefix}Coarse`,
				detail: 'Bridged — no internal wiring mapped'
			};
		}
		if (
			solver.n === 'internal_wiring_with_barriers' ||
			reason === 'internal_wiring_with_barriers'
		) {
			return {
				label: `${rolePrefix}Detailed`,
				detail: 'Solved from mapped internal wiring & barriers'
			};
		}
		if (solver.n === 'barriers_present' || reason === 'barriers_present') {
			return {
				label: `${rolePrefix}Detailed`,
				detail: 'Solved from mapped switches & barriers'
			};
		}
		return {
			label: `${rolePrefix}Detailed`,
			detail: 'Solved from mapped internal wiring'
		};
	}
	if (reason === 'no_internal_wiring' || kind === 'synthetic_bus_coarse') {
		return {
			label: 'Coarse',
			detail: 'Bridged — no internal wiring mapped'
		};
	}
	if (reason === 'internal_wiring_with_barriers') {
		return {
			label: 'Detailed',
			detail: 'Solved from mapped internal wiring & barriers'
		};
	}
	if (reason === 'barriers_present') {
		return {
			label: 'Detailed',
			detail: 'Solved from mapped switches & barriers'
		};
	}
	return {
		label: 'Detailed',
		detail: 'Solved from mapped internal wiring'
	};
}

export function edgeToCircuitProps(edge: CircuitEdge): Record<string, unknown> {
	const bus = isSubstationBus(edge);
	const props: Record<string, unknown> = {
		circuit_id: edge.id,
		circuit_kind: edge.k,
		kind: bus ? 'substation_bus' : 'circuit'
	};
	if (edge.k === 'mapped_circuit' && edge.id > 0) {
		props.osm_type = 'R';
		props.osm_id = edge.id;
	}
	if (edge.k !== 'mapped_circuit') props.is_synthetic = true;
	if (edge.l) {
		if (bus) {
			props.substations = JSON.stringify([edge.l]);
		} else {
			props.name = edge.l;
		}
	}
	if (edge.v) props.voltage_pretty = edge.v;
	if (edge.mv !== undefined) props.max_voltage = edge.mv;
	if (edge.g) props.grid_id = edge.g;
	if (edge.bi !== undefined) props.bus_index = edge.bi;
	if (edge.bc !== undefined) props.bus_count = edge.bc;
	if (bus && edge.st && edge.sid !== undefined) {
		props.substation_osm_type = edge.st;
		props.substation_osm_id = edge.sid;
	}
	if (edge.bbox) props.bbox = JSON.stringify(edge.bbox);
	return props;
}

export function isSubstationBus(c: Pick<CircuitSummary, 'k'>): boolean {
	return c.k === 'synthetic_bus_fine' || c.k === 'synthetic_bus_coarse';
}

export function isSolvedCircuitProps(p: Record<string, unknown>): boolean {
	return p.kind === 'circuit' || p.kind === 'substation_bus';
}

export function extractSolvedCircuitId(p: Record<string, unknown>): number | null {
	if (!isSolvedCircuitProps(p)) return null;
	const raw = p.circuit_id !== undefined ? p.circuit_id : p.osm_id;
	const id = Number(raw);
	return Number.isFinite(id) && id !== 0 ? id : null;
}

export function nonBridgingReasonLabel(reason: unknown): string {
	switch (reason) {
		case 'tagged_open':
			return 'Normally open (tagged)';
		case 'tagged_switchable':
			return 'Non-bridging (switchable)';
		case 'interior_switch':
			return 'Non-bridging — interior open switch';
		case 'interior_jumper_no':
			return 'Non-bridging — interior jumper=no';
		case 'interior_converter':
			return 'Non-bridging — interior converter';
		case 'frequency_conflict':
			return 'Non-bridging — 50/60 Hz conflict';
		default:
			return 'Non-bridging';
	}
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
		if (!Number.isFinite(id) || id === 0) continue;
		const rawKind = typeof rec.k === 'string' && SOLVED_CIRCUIT_KINDS.has(rec.k) ? rec.k : null;
		const k: SolvedCircuitKind = rawKind
			? (rawKind as SolvedCircuitKind)
			: rec.syn === true || id < 0
				? 'synthetic_circuit'
				: 'mapped_circuit';
		const summary: CircuitSummary = { id, k };
		if (rec.syn === true || k !== 'mapped_circuit') summary.syn = true;
		const gridId = trimString(rec.g);
		if (gridId) summary.g = gridId;
		if (typeof rec.mr === 'string' && SUBSTATION_MODE_REASONS.has(rec.mr)) {
			summary.mr = rec.mr as SubstationModeReason;
		}
		if (typeof rec.bi === 'number' && Number.isFinite(rec.bi) && rec.bi > 0) summary.bi = rec.bi;
		if (typeof rec.bc === 'number' && Number.isFinite(rec.bc) && rec.bc > 0) summary.bc = rec.bc;
		const rawNbr = typeof rec.nbr === 'string' ? rec.nbr : rec.or;
		if (typeof rawNbr === 'string' && NON_BRIDGING_REASONS.has(rawNbr)) {
			summary.nbr = rawNbr as NonBridgingReason;
		}
		const rawNbnid = typeof rec.nbnid === 'number' ? rec.nbnid : rec.onid;
		if (typeof rawNbnid === 'number' && Number.isFinite(rawNbnid) && rawNbnid > 0) {
			summary.nbnid = rawNbnid;
		}
		if (typeof rec.anom === 'number' && Number.isFinite(rec.anom) && rec.anom > 0) {
			summary.anom = rec.anom;
		}
		const anoms = parseCircuitAnomalies(rec.anoms);
		if (anoms.length > 0) summary.anoms = anoms;
		if (typeof rec.ec === 'number' && Number.isFinite(rec.ec) && rec.ec > 0) {
			summary.ec = rec.ec;
		}
		const edges = parseCircuitEdges(rec.edges);
		if (edges.length > 0) summary.edges = edges;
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
		if (rec.nb === true || rec.open === true) summary.nb = true;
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
 * Compact one-line label using name/ref (or endpoint substations / bus index).
 * When `excludeSubstation` is provided (e.g. inside a substation popup), that substation
 * is omitted from the generated substation-endpoint fallback label.
 */
/**
 * Approximate extent length in km from a WGS84 bounding box (used as a sort
 * fallback for edges that do not yet carry an explicit `km` field).
 */
function bboxSpanKm(bbox: CircuitBbox | undefined): number {
	if (!bbox) return -1;
	const [w, s, e, n] = bbox;
	const midLatRad = (((s + n) / 2) * Math.PI) / 180;
	const dx = (e - w) * 111.32 * Math.cos(midLatRad);
	const dy = (n - s) * 110.57;
	return Math.hypot(dx, dy);
}

/**
 * Sort mapped circuits and inferred links by voltage descending first, then
 * mapped circuits before inferred links, then length descending within each group.
 */
export function sortLineCircuits(circuits: readonly CircuitSummary[]): CircuitSummary[] {
	return [...circuits].sort((a, b) => {
		const mvDiff = (b.mv ?? -1) - (a.mv ?? -1);
		if (mvDiff !== 0) return mvDiff;
		const aInferred = a.k === 'mapped_circuit' ? 0 : 1;
		const bInferred = b.k === 'mapped_circuit' ? 0 : 1;
		if (aInferred !== bInferred) return aInferred - bInferred;
		const kmDiff = (b.km ?? -1) - (a.km ?? -1);
		if (kmDiff !== 0) return kmDiff;
		const aName = a.name ?? a.ref ?? '';
		const bName = b.name ?? b.ref ?? '';
		if (aName !== bName) {
			if (!aName) return 1;
			if (!bName) return -1;
			return aName.localeCompare(bName);
		}
		return a.id - b.id;
	});
}

/**
 * Sort connection/barrier edges by suspicious/intertie priority, voltage descending,
 * mapped circuits before inferred links, then length descending (using explicit `km`
 * or bbox extent fallback).
 */
export function sortCircuitEdges(edges: readonly CircuitEdge[]): CircuitEdge[] {
	return [...edges].sort((a, b) => {
		const aPriority = isSuspiciousEdge(a.lk) || a.it ? 0 : 1;
		const bPriority = isSuspiciousEdge(b.lk) || b.it ? 0 : 1;
		if (aPriority !== bPriority) return aPriority - bPriority;
		const mvDiff = (b.mv ?? -1) - (a.mv ?? -1);
		if (mvDiff !== 0) return mvDiff;
		const aMapped = a.k === 'mapped_circuit' ? 0 : 1;
		const bMapped = b.k === 'mapped_circuit' ? 0 : 1;
		if (aMapped !== bMapped) return aMapped - bMapped;
		const aLen = a.km ?? bboxSpanKm(a.bbox);
		const bLen = b.km ?? bboxSpanKm(b.bbox);
		if (bLen !== aLen) return bLen - aLen;
		return a.id - b.id;
	});
}

export function circuitDescription(c: CircuitSummary, excludeSubstation?: string): string {
	if (c.k === 'synthetic_bus_fine') {
		const pathLabel =
			c.bc && c.bc > 1 && c.bi ? `Internal path ${c.bi} of ${c.bc}` : 'Internal path';
		if (!excludeSubstation && c.subs?.[0]) {
			return `${c.subs[0]} — ${pathLabel}`;
		}
		return pathLabel;
	}
	if (c.k === 'synthetic_bus_coarse') {
		if (!excludeSubstation && c.subs?.[0]) {
			return `${c.subs[0]} — Internal path (bridged)`;
		}
		return 'Internal path (bridged)';
	}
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
	if (c.k === 'synthetic_circuit') return 'Path';
	return `Circuit #${c.id}`;
}

/**
 * Compact subtext combining voltage, length, and optional grid ID & provenance.
 * Pass `parentGridId` to omit redundant grid IDs when they match the enclosing internal path.
 */
export function circuitSubtext(
	c: CircuitSummary,
	showComputed = true,
	parentGridId?: string | null
): string | undefined {
	const parts: string[] = [];
	if (c.v) parts.push(c.v);
	if (c.km !== undefined) parts.push(formatCircuitKm(c.km));
	if (showComputed && c.g && c.g !== parentGridId) parts.push(c.g);
	if (c.nb) parts.push(c.nbr === 'tagged_open' ? 'Normally open' : 'Non-bridging');
	if (showComputed && c.k === 'synthetic_circuit') parts.push('Path');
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

/**
 * Convert a solved circuit or substation bus entry from `circuit_rels` into full
 * `FeaturePopup` properties. Optionally inherits grid name / overlap seam metadata
 * from the parent tile feature when the circuit belongs to the same primary grid.
 */
export function summaryToCircuitProps(
	c: CircuitSummary,
	parentProps?: Record<string, unknown>
): Record<string, unknown> {
	const bus = isSubstationBus(c);
	const props: Record<string, unknown> = {
		circuit_id: c.id,
		circuit_kind: c.k,
		kind: bus ? 'substation_bus' : 'circuit'
	};
	if (c.k === 'mapped_circuit' && c.id > 0) {
		props.osm_type = 'R';
		props.osm_id = c.id;
	}
	if (c.syn || c.k !== 'mapped_circuit') props.is_synthetic = true;
	if (c.g) {
		props.grid_id = c.g;
		if (parentProps && parentProps.grid_id === c.g) {
			if (typeof parentProps.grid_name === 'string' && parentProps.grid_name.trim()) {
				props.grid_name = parentProps.grid_name.trim();
			}
			if (parentProps.grid_colliding_seeds) {
				props.grid_colliding_seeds = parentProps.grid_colliding_seeds;
			}
			if (parentProps.grid_seams) {
				props.grid_seams = parentProps.grid_seams;
			}
		}
	}
	if (c.mr) props.mode_reason = c.mr;
	if (c.bi !== undefined) props.bus_index = c.bi;
	if (c.bc !== undefined) props.bus_count = c.bc;
	if (c.nbr) props.non_bridging_reason = c.nbr;
	if (c.nbnid !== undefined) props.non_bridging_via_node_id = c.nbnid;
	if (c.anom !== undefined) props.anomaly_count = c.anom;
	if (c.anoms && c.anoms.length > 0) props.circuit_anomalies = JSON.stringify(c.anoms);
	if (c.ec !== undefined) props.circuit_edge_count = c.ec;
	if (c.edges && c.edges.length > 0) props.circuit_edges = JSON.stringify(c.edges);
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
	if (c.nb) props.non_bridging = true;
	if (c.const) props.construction = true;
	if (c.disused) props.disused = true;
	if (c.km !== undefined) props.length_km = c.km;
	if (c.subs && c.subs.length > 0) {
		props.substations = JSON.stringify(c.subs);
	} else if (
		bus &&
		parentProps &&
		typeof parentProps.name === 'string' &&
		parentProps.name.trim()
	) {
		props.substations = JSON.stringify([parentProps.name.trim()]);
	}
	if (bus && parentProps?.sub_solver) {
		props.sub_solver = parentProps.sub_solver;
	}
	if (
		bus &&
		parentProps &&
		parentProps.kind === 'substation' &&
		typeof parentProps.osm_type === 'string' &&
		typeof parentProps.osm_id === 'number' &&
		parentProps.osm_id > 0
	) {
		props.substation_osm_type = parentProps.osm_type;
		props.substation_osm_id = parentProps.osm_id;
	}
	if (c.wd) props.wikidata = c.wd;
	if (c.wp) props.wikipedia = c.wp;
	if (c.web) props.website = c.web;
	if (c.bbox) props.bbox = JSON.stringify(c.bbox);
	return props;
}
