import { type Bbox, parseBbox } from '#lib/geo.js';
import { formatNameWithRef } from '#lib/osm.js';

const SOLVED_CIRCUIT_KINDS = new Set([
	'mapped_circuit',
	'synthetic_circuit',
	'synthetic_bus_fine',
	'synthetic_bus_coarse'
] as const);
export type SolvedCircuitKind = typeof SOLVED_CIRCUIT_KINDS extends Set<infer T> ? T : never;

const SUBSTATION_SOLVER_ROLES = new Set(['standard', 'converter', 'transition'] as const);
export type SubstationSolverRole = typeof SUBSTATION_SOLVER_ROLES extends Set<infer T> ? T : never;

const SUBSTATION_SOLVER_DETAILS = new Set(['detailed', 'coarse'] as const);
export type SubstationSolverDetail =
	typeof SUBSTATION_SOLVER_DETAILS extends Set<infer T> ? T : never;

const SUBSTATION_SOLVER_NOTES = new Set([
	'internal_wiring',
	'barriers_present',
	'internal_wiring_with_barriers',
	'frequency_conflict',
	'inferred_converter'
] as const);
export type SubstationSolverNote = typeof SUBSTATION_SOLVER_NOTES extends Set<infer T> ? T : never;

export interface SubstationSolverInfo {
	r: SubstationSolverRole;
	d: SubstationSolverDetail;
	n?: SubstationSolverNote;
}

const NON_BRIDGING_REASONS = new Set([
	'tagged_open',
	'tagged_switchable',
	'interior_switch',
	'interior_jumper_no',
	'interior_converter',
	'frequency_conflict'
] as const);
export type NonBridgingReason = typeof NON_BRIDGING_REASONS extends Set<infer T> ? T : never;

const CIRCUIT_LINK_KINDS = new Set([
	'shared_node',
	'substation_endpoint',
	'dc_converter',
	'async_tie',
	'open_tie',
	'frequency_barrier'
] as const);
export type CircuitLinkKind = typeof CIRCUIT_LINK_KINDS extends Set<infer T> ? T : never;

const CIRCUIT_NOTE_KINDS = new Set(['boundary_split'] as const);
export type CircuitNoteKind = typeof CIRCUIT_NOTE_KINDS extends Set<infer T> ? T : never;

export interface CircuitNote {
	k: CircuitNoteKind;
	nid: number;
	pt?: [number, number];
	w?: number[];
}

export interface CircuitEdge {
	id: number;
	k: SolvedCircuitKind;
	l?: string;
	mv?: number;
	dc?: boolean;
	km?: number;
	g?: string;
	bi?: number;
	bc?: number;
	st?: string;
	sid?: number;
	lk: CircuitLinkKind;
	n?: number;
	it?: boolean;
	/** True when this junction attaches a mapped OSM circuit to a substation omitted from the relation. */
	ur?: boolean;
	vid?: number;
	pts?: [number, number][];
	bbox?: Bbox;
}

export interface CircuitSummary {
	id: number;
	k: SolvedCircuitKind;
	g?: string;
	bi?: number;
	bc?: number;
	nb?: boolean;
	nbr?: NonBridgingReason;
	nbnid?: number;
	notes?: CircuitNote[];
	ec?: number;
	edges?: CircuitEdge[];
	name?: string;
	ref?: string;
	refs?: Record<string, string>;
	vs?: number[];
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
	/** True on substation summaries when the solver attached a mapped OSM circuit whose relation omits this substation. */
	ur?: boolean;
	subs?: string[];
	wd?: string;
	wp?: string;
	web?: string;
	bbox?: Bbox;
}

function parseJson(raw: unknown): unknown {
	if (typeof raw !== 'string') return raw;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

function trimStr(raw: unknown): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const t = raw.trim();
	return t || undefined;
}

function posNum(raw: unknown, min = 0): number | undefined {
	return typeof raw === 'number' && Number.isFinite(raw) && raw > min ? raw : undefined;
}

function parseCircuitVoltages(raw: unknown): number[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const out: number[] = [];
	for (const item of raw) {
		const v = typeof item === 'number' ? item : Number(item);
		if (Number.isFinite(v) && v > 0) out.push(v);
	}
	return out.length > 0 ? out : undefined;
}

/** Returns circuit voltages in Volts descending, preferring explicit `vs` array over `mv`. */
export function circuitVoltages(c: Pick<CircuitSummary, 'mv' | 'vs'>): number[] {
	if (c.vs && c.vs.length > 0) return c.vs;
	return c.mv && c.mv > 0 ? [c.mv] : [];
}

function finNum(raw: unknown): number | undefined {
	return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

function pickEnum<T extends string>(raw: unknown, allowed: ReadonlySet<T>): T | undefined {
	return typeof raw === 'string' && allowed.has(raw as T) ? (raw as T) : undefined;
}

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

export function parseRefsObj(raw: unknown): Record<string, string> | undefined {
	const parsed = parseJson(raw);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
	const entries = Object.entries(parsed as Record<string, unknown>)
		.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
		.map(([k, v]) => [k, String(v).trim()] as const);
	return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export function parseSubstationSolver(raw: unknown): SubstationSolverInfo | null {
	const parsed = parseJson(raw);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
	const rec = parsed as Record<string, unknown>;
	const r = pickEnum(rec.r, SUBSTATION_SOLVER_ROLES);
	const d = pickEnum(rec.d, SUBSTATION_SOLVER_DETAILS);
	if (!r || !d) return null;
	const n = pickEnum(rec.n, SUBSTATION_SOLVER_NOTES);
	return n ? { r, d, n } : { r, d };
}

/** Parse solver provenance notes from `notes` (or legacy `anoms`). */
export function parseCircuitNotes(raw: unknown): CircuitNote[] {
	const parsed = parseJson(raw);
	if (!Array.isArray(parsed)) return [];
	const out: CircuitNote[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const nid = Number(rec.nid);
		if (!Number.isFinite(nid) || nid <= 0) continue;
		const rawKind = rec.k === 'unsplit_substation_line' ? 'boundary_split' : rec.k;
		const k = pickEnum(rawKind, CIRCUIT_NOTE_KINDS);
		if (!k) continue;
		const note: CircuitNote = { k, nid };
		if (isCoordPair(rec.pt)) note.pt = [rec.pt[0], rec.pt[1]];
		const ways = (Array.isArray(rec.w) ? rec.w : typeof rec.w === 'number' ? [rec.w] : [])
			.map(Number)
			.filter((n) => Number.isFinite(n) && n > 0);
		if (ways.length > 0) note.w = ways;
		out.push(note);
	}
	return out;
}

export function parseCircuitEdges(raw: unknown): CircuitEdge[] {
	const parsed = parseJson(raw);
	if (!Array.isArray(parsed)) return [];
	const out: CircuitEdge[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const id = Number(rec.id);
		if (!Number.isFinite(id) || id === 0) continue;
		const k =
			pickEnum(rec.k, SOLVED_CIRCUIT_KINDS) ?? (id < 0 ? 'synthetic_circuit' : 'mapped_circuit');
		const lk = pickEnum(rec.lk, CIRCUIT_LINK_KINDS) ?? 'shared_node';
		const pts = Array.isArray(rec.pts)
			? rec.pts.filter(isCoordPair).map(([x, y]): [number, number] => [x, y])
			: [];
		const vid = Number(rec.vid);
		const edge: CircuitEdge = {
			id,
			k,
			lk,
			l: trimStr(rec.l),
			mv: finNum(rec.mv),
			dc: rec.dc === true ? true : undefined,
			km: posNum(rec.km),
			g: trimStr(rec.g),
			bi: posNum(rec.bi),
			bc: posNum(rec.bc),
			st: trimStr(rec.st),
			sid: posNum(rec.sid),
			n: posNum(rec.n, 1),
			it: rec.it === true ? true : undefined,
			ur: rec.ur === true ? true : undefined,
			vid: Number.isFinite(vid) && vid > 0 ? vid : undefined,
			pts: pts.length > 0 ? pts : undefined,
			bbox: parseBbox(rec.bbox) ?? undefined
		};
		out.push(edge);
	}
	return out;
}

export function parseCircuitSubstations(raw: unknown): string[] {
	const parsed = parseJson(raw);
	if (!Array.isArray(parsed)) return [];
	return parsed
		.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
		.map((s) => s.trim());
}

export function parseCircuitSummariesRaw(raw: unknown): CircuitSummary[] {
	const parsed = parseJson(raw);
	if (!Array.isArray(parsed)) return [];
	const out: CircuitSummary[] = [];
	for (const item of parsed) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const id = Number(rec.id);
		if (!Number.isFinite(id) || id === 0) continue;
		const k =
			pickEnum(rec.k, SOLVED_CIRCUIT_KINDS) ?? (id < 0 ? 'synthetic_circuit' : 'mapped_circuit');
		const notes = parseCircuitNotes(rec.notes ?? rec.anoms);
		const edges = parseCircuitEdges(rec.edges);
		const subs = parseCircuitSubstations(rec.subs);
		out.push({
			id,
			k,
			g: trimStr(rec.g),
			bi: posNum(rec.bi),
			bc: posNum(rec.bc),
			nb: rec.nb === true ? true : undefined,
			nbr: pickEnum(rec.nbr, NON_BRIDGING_REASONS),
			nbnid: posNum(rec.nbnid),
			notes: notes.length > 0 ? notes : undefined,
			ec: posNum(rec.ec),
			edges: edges.length > 0 ? edges : undefined,
			name: trimStr(rec.name),
			ref: trimStr(rec.ref),
			refs: parseRefsObj(rec.refs),
			vs: parseCircuitVoltages(rec.vs),
			mv: finNum(rec.mv),
			freq: trimStr(rec.freq),
			dc: rec.dc === true ? true : undefined,
			cables: trimStr(rec.cables),
			op: trimStr(rec.op),
			op_wd: trimStr(rec.op_wd),
			start: trimStr(rec.start),
			const: rec.const === true ? true : undefined,
			disused: rec.disused === true ? true : undefined,
			km: posNum(rec.km),
			ur: rec.ur === true ? true : undefined,
			subs: subs.length > 0 ? subs : undefined,
			wd: trimStr(rec.wd),
			wp: trimStr(rec.wp),
			web: trimStr(rec.web),
			bbox: parseBbox(rec.bbox) ?? undefined
		});
	}
	return out;
}

export function parseCircuitSummaries(props: Record<string, unknown>): CircuitSummary[] {
	return parseCircuitSummariesRaw(props.circuit_rels);
}

/** Build a lightweight placeholder `CircuitSummary` from a `CircuitEdge` before z13 hydration completes. */
export function edgeToCircuitSummary(edge: CircuitEdge): CircuitSummary {
	const internal = isInternalPath(edge);
	return {
		id: edge.id,
		k: edge.k,
		subs: internal && edge.l ? [edge.l] : undefined,
		name: !internal ? edge.l : undefined,
		mv: edge.mv,
		dc: edge.dc,
		km: edge.km,
		g: edge.g,
		bi: edge.bi,
		bc: edge.bc,
		bbox: edge.bbox
	};
}

export function isInternalPath(c: Pick<CircuitSummary, 'k'>): boolean {
	return c.k === 'synthetic_bus_fine' || c.k === 'synthetic_bus_coarse';
}

export function isBoundaryEdge(lk: CircuitLinkKind): boolean {
	return lk !== 'shared_node' && lk !== 'substation_endpoint';
}

export function edgeLinkKindLabel(lk: CircuitLinkKind, _isIntertie = false): string {
	switch (lk) {
		case 'substation_endpoint':
			return 'Substation';
		case 'dc_converter':
			return 'DC converter';
		case 'async_tie':
			return 'Async converter';
		case 'open_tie':
			return 'Normally open';
		case 'frequency_barrier':
			return '50/60 Hz';
		default:
			return 'Shared node';
	}
}

export interface CouplingBadgeInfo {
	label: string;
	title: string;
}

/** Mechanism pill metadata for non-synchronous junction types (decoupled from cross-grid intertie status). */
export function couplingBadgeInfo(
	lk: CircuitLinkKind,
	overrideLabel?: string | null
): CouplingBadgeInfo | null {
	if (!isBoundaryEdge(lk)) return null;
	const label = overrideLabel || edgeLinkKindLabel(lk);
	switch (lk) {
		case 'dc_converter':
			return {
				label,
				title: 'AC/DC converter — synchronous grid connectivity does not cross here'
			};
		case 'async_tie':
			return {
				label,
				title: 'Asynchronous AC-AC tie — synchronous grid connectivity does not cross here'
			};
		case 'open_tie':
			return {
				label,
				title: 'Open switch or tie — disconnected under normal operation'
			};
		case 'frequency_barrier':
			return {
				label,
				title: '50/60 Hz frequency boundary — synchronous grid connectivity does not cross here'
			};
		default:
			return null;
	}
}

/** Target grid label when a junction crosses into a different synchronous grid (intertie). */
export function intertieGridLabel(
	edge: Pick<CircuitEdge, 'g' | 'it'>,
	parentGridId?: string | null
): string | null {
	if (edge.g && parentGridId && edge.g !== parentGridId) return edge.g;
	if (edge.it) return edge.g ?? 'Intertie';
	return null;
}

export interface NonBridgingCallout {
	title: string;
	detail: string;
	nodeId?: number;
}

/** Plain-language explanation bubble for paths excluded from synchronous grid connectivity. */
export function nonBridgingCallout(
	c: Pick<CircuitSummary, 'nb' | 'nbr' | 'nbnid'>
): NonBridgingCallout | null {
	if (!c.nb) return null;
	switch (c.nbr) {
		case 'tagged_open':
			return {
				title: 'Normally open — doesn’t connect grids',
				detail:
					'Open under normal operation, so synchronous grid connectivity doesn’t flow across this path.'
			};
		case 'interior_switch':
		case 'interior_jumper_no':
			return {
				title: 'Open switch — doesn’t connect grids',
				detail:
					'An open switch or jumper along this path interrupts synchronous grid connectivity.',
				nodeId: c.nbnid
			};
		case 'tagged_switchable':
			return {
				title: 'Switchable — excluded from grid connectivity',
				detail: 'Can be switched between grids rather than permanently tying them together.'
			};
		case 'interior_converter':
			return {
				title: 'Converter along path — doesn’t connect grids',
				detail: 'Contains a power converter that decouples synchronous AC grid connectivity.',
				nodeId: c.nbnid
			};
		case 'frequency_conflict':
			return {
				title: '50/60 Hz mismatch — excluded from grid connectivity',
				detail: 'Combines 50 Hz and 60 Hz lines without a mapped converter.'
			};
		default:
			return {
				title: 'Excluded from grid connectivity',
				detail: 'Does not carry synchronous grid connectivity under normal operation.'
			};
	}
}

export type SubstationExclude = string | readonly string[];

const UNNAMED_SUB_COUNT_RE = /^(\d+) (unnamed )?substations$/i;

function collapseUnnamedSubstations(subs: readonly string[]): string[] {
	if (subs.length < 3) return [...subs];
	const named = subs.filter((s) => s.trim().toLowerCase() !== 'substation');
	const unnamed = subs.length - named.length;
	return unnamed < 2
		? [...subs]
		: [...named, `${unnamed} ${named.length > 0 ? 'unnamed ' : ''}substations`];
}

/** Remove at most ONE occurrence of the enclosing substation from endpoint labels. */
function excludeOneSubstation(
	rawParts: readonly string[],
	exclude: SubstationExclude
): string[] | null {
	const parts = collapseUnnamedSubstations(rawParts);
	const needles = (typeof exclude === 'string' ? [exclude] : exclude)
		.map((c) => c.trim().toLowerCase())
		.filter(Boolean);
	for (const needle of needles) {
		const idx = parts.findIndex((s) => s.trim().toLowerCase() === needle);
		if (idx !== -1) return [...parts.slice(0, idx), ...parts.slice(idx + 1)];
	}
	if (needles.includes('substation')) {
		for (let i = 0; i < parts.length; i++) {
			const m = UNNAMED_SUB_COUNT_RE.exec(parts[i].trim());
			if (!m) continue;
			const rem = Number(m[1]) - 1;
			const repl =
				rem <= 0 ? [] : [rem === 1 ? 'Substation' : `${rem} ${m[2] ? 'unnamed ' : ''}substations`];
			return [...parts.slice(0, i), ...repl, ...parts.slice(i + 1)];
		}
	}
	return null;
}

export function formatInternalPathLabel(
	name: string | undefined,
	k: SolvedCircuitKind,
	bi?: number,
	bc?: number
): string {
	const base = name?.trim() || 'Substation';
	const splitIdx = k === 'synthetic_bus_fine' && bc && bc > 1 && bi ? `${bi}/${bc}` : null;
	return splitIdx ? `${base} (${splitIdx})` : base;
}

export function formatCircuitSubstations(subs: readonly string[]): string {
	return subs.length === 2 && !subs.some((s) => UNNAMED_SUB_COUNT_RE.test(s))
		? subs.join(' ↔ ')
		: collapseUnnamedSubstations(subs).join(', ');
}

function countRepresentedSubstations(subs: readonly string[]): number {
	let total = 0;
	for (const s of subs) {
		const m = UNNAMED_SUB_COUNT_RE.exec(s.trim());
		total += m ? Number(m[1]) : 1;
	}
	return total;
}

/** Bounded endpoint title for paths so multi-tap networks never overflow the popup header. */
export function formatCircuitSubstationsTitle(subs: readonly string[]): string {
	if (subs.length === 2 && !subs.some((s) => UNNAMED_SUB_COUNT_RE.test(s))) {
		return subs.join(' ↔ ');
	}
	const collapsed = collapseUnnamedSubstations(subs);
	const total = countRepresentedSubstations(subs);
	if (total <= 3 && collapsed.length <= 3) {
		return collapsed.join(', ');
	}
	const named = collapsed.filter((s) => !UNNAMED_SUB_COUNT_RE.test(s));
	const shown = named.slice(0, 2);
	if (shown.length === 0) return collapsed.join(', ');
	const remaining = total - shown.length;
	return remaining > 0 ? `${shown.join(', ')} + ${remaining} more` : shown.join(', ');
}

export function edgeDisplayLabel(
	edge: CircuitEdge,
	excludeSubstation?: SubstationExclude,
	progressiveSubstation = false
): string {
	if (isInternalPath(edge)) {
		if (progressiveSubstation) return edge.l?.trim() || 'Substation';
		return formatInternalPathLabel(edge.l, edge.k, edge.bi, edge.bc);
	}
	if (edge.l) {
		if (excludeSubstation) {
			const parts = edge.l
				.split(edge.l.includes(' ↔ ') ? ' ↔ ' : ', ')
				.map((s) => s.trim())
				.filter(Boolean);
			const others = excludeOneSubstation(parts, excludeSubstation);
			if (others && others.length > 0) return `→ ${formatCircuitSubstationsTitle(others)}`;
		}
		return edge.l;
	}
	return edge.k === 'synthetic_circuit' ? 'Path' : `Circuit #${edge.id}`;
}

/**
 * Collapse multiple internal-bus edges belonging to the same substation `(st, sid)`
 * when displaying progressive substation-level endpoints on an inter-substation path.
 */
export function collapsePathEdgesForDisplay(
	edges: readonly CircuitEdge[],
	collapseSubstations: boolean
): CircuitEdge[] {
	if (!collapseSubstations) return [...edges];
	const out: CircuitEdge[] = [];
	const subIdxByKey = new Map<string, number>();

	for (const e of edges) {
		if (!isInternalPath(e) || !e.st || e.sid === undefined) {
			out.push(e);
			continue;
		}
		const key = `${e.st}:${e.sid}:${e.g ?? ''}:${e.lk}`;
		const existingIdx = subIdxByKey.get(key);
		if (existingIdx === undefined) {
			subIdxByKey.set(key, out.length);
			out.push({ ...e });
			continue;
		}
		const prev = out[existingIdx];
		const mergedPts = [...(prev.pts ?? [])];
		for (const pt of e.pts ?? []) {
			if (!mergedPts.some((p) => p[0] === pt[0] && p[1] === pt[1])) {
				mergedPts.push(pt);
			}
		}
		out[existingIdx] = {
			...prev,
			mv: Math.max(prev.mv ?? 0, e.mv ?? 0) || prev.mv || e.mv,
			it: prev.it || e.it ? true : undefined,
			ur: prev.ur || e.ur ? true : undefined,
			n: (prev.n ?? 1) + (e.n ?? 1),
			pts: mergedPts.length > 0 ? mergedPts : undefined
		};
	}
	return out;
}

/**
 * Compact one-line label using name/ref (or endpoint substations / internal path index).
 * When `excludeSubstation` is provided (e.g. inside a substation popup), one occurrence
 * of that substation is omitted from the generated substation-endpoint fallback label.
 */
export function circuitDescription(
	c: CircuitSummary,
	excludeSubstation?: SubstationExclude
): string {
	if (isInternalPath(c)) {
		if (excludeSubstation) {
			if (c.k === 'synthetic_bus_coarse') return 'Internal path (bridged)';
			return c.bc && c.bc > 1 && c.bi ? `Internal path ${c.bi} of ${c.bc}` : 'Internal path';
		}
		return formatInternalPathLabel(c.subs?.[0], c.k, c.bi, c.bc);
	}
	const named = formatNameWithRef(c.name, c.ref);
	if (named) return named;
	if (c.subs && c.subs.length > 0) {
		if (!excludeSubstation) return formatCircuitSubstationsTitle(c.subs);
		const others = excludeOneSubstation(c.subs, excludeSubstation);
		if (others && others.length > 0) return `→ ${formatCircuitSubstationsTitle(others)}`;
	}
	return c.k === 'synthetic_circuit' ? 'Path' : `Circuit #${c.id}`;
}

/**
 * Non-voltage secondary metadata tokens for a circuit/path row (length, cross-grid ID,
 * non-bridging status, and mapped `Circuit` provenance indicator).
 * Voltages are rendered separately via `VoltageTokens` so voltage colors stay consistent.
 */
export function circuitMetaParts(
	c: CircuitSummary,
	showConnectivity = true,
	parentGridId?: string | null,
	hasCouplingBadge = false,
	displayLabel?: string
): string[] {
	const parts: string[] = [];
	if (c.km !== undefined) parts.push(formatCircuitKm(c.km));
	if (showConnectivity && c.g && c.g !== parentGridId) parts.push(c.g);
	if (c.nb && !hasCouplingBadge) {
		parts.push(
			c.nbr === 'tagged_switchable'
				? 'Switchable'
				: c.nbr === 'tagged_open' || c.nbr === 'interior_switch' || c.nbr === 'interior_jumper_no'
					? 'Normally open'
					: 'Disconnected'
		);
	}
	if (showConnectivity && c.k === 'mapped_circuit' && !/^circuit\b/i.test(displayLabel ?? '')) {
		parts.push('Circuit');
	}
	return parts;
}

export function substationNoPathReason(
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
		if (solver.r === 'transition') return 'Not bridged — line/cable transition (pass-through)';
		if (solver.d === 'detailed' && hasCircuits) {
			return 'Not bridged — circuits connect only via shared nodes';
		}
	}
	return hasCircuits ? 'Not bridged — circuits connect only via shared nodes' : null;
}

export function substationStrategyInfo(
	kind?: unknown,
	solver?: SubstationSolverInfo | null
): { label: string; detail: string } {
	const rolePrefix = solver?.r === 'converter' ? 'Converter · ' : '';
	if (solver?.d === 'coarse' || kind === 'synthetic_bus_coarse') {
		return { label: `${rolePrefix}Coarse`, detail: 'Bridged — no internal wiring mapped' };
	}
	const detail =
		solver?.n === 'internal_wiring_with_barriers'
			? 'Solved from mapped internal wiring & barriers'
			: solver?.n === 'barriers_present'
				? 'Solved from mapped switches & barriers'
				: 'Solved from mapped internal wiring';
	return { label: `${rolePrefix}Detailed`, detail };
}

export interface InternalSubstationTie {
	key: string;
	edge: CircuitEdge;
	busAIndex: number;
	busBIndex: number;
	gridA?: string;
	gridB?: string;
}

/**
 * Extract deduplicated internal-to-internal tie/barrier edges (such as a VFT, back-to-back
 * converter, or normally open bus-tie breaker) linking distinct internal buses of the same substation.
 */
export function extractSubstationInternalTies(
	internalPaths: readonly CircuitSummary[]
): InternalSubstationTie[] {
	if (internalPaths.length < 2) return [];
	const idxById = new Map(internalPaths.map((p, idx) => [p.id, idx]));
	const seen = new Set<string>();
	const out: InternalSubstationTie[] = [];

	for (let i = 0; i < internalPaths.length; i++) {
		const busA = internalPaths[i];
		for (const e of busA.edges ?? []) {
			const j = idxById.get(e.id);
			if (j === undefined || j === i) continue;
			const lo = Math.min(i, j);
			const hi = Math.max(i, j);
			const key = `${internalPaths[lo].id}:${internalPaths[hi].id}:${e.lk}:${e.vid ?? 0}`;
			if (seen.has(key)) continue;
			seen.add(key);
			out.push({
				key,
				edge: e,
				busAIndex: lo + 1,
				busBIndex: hi + 1,
				gridA: internalPaths[lo].g,
				gridB: internalPaths[hi].g
			});
		}
	}
	return out;
}

export interface ConnectedSubstationPath {
	circuit: CircuitSummary;
	/** Edge linking the enclosing internal path to this path (carries junction `pts`). */
	edge?: CircuitEdge;
}

function findConnectingEdge(
	internalPath: CircuitSummary,
	circuit: CircuitSummary
): CircuitEdge | undefined {
	const pathMatches = (internalPath.edges ?? []).filter((e) => e.id === circuit.id);
	const pathWithPts = pathMatches.find((e) => e.pts && e.pts.length > 0);
	if (pathWithPts) return pathWithPts;

	const circWithPts = (circuit.edges ?? []).find(
		(e) => e.id === internalPath.id && e.pts && e.pts.length > 0
	);
	if (circWithPts) {
		return {
			...circWithPts,
			id: circuit.id,
			k: circuit.k,
			l: circuit.name ?? circuit.ref ?? circWithPts.l,
			mv: circuit.mv ?? circWithPts.mv,
			dc: circuit.dc ?? circWithPts.dc,
			km: circuit.km ?? circWithPts.km,
			g: circuit.g ?? circWithPts.g,
			bbox: circuit.bbox ?? circWithPts.bbox
		};
	}
	return pathMatches[0] ?? (circuit.edges ?? []).find((e) => e.id === internalPath.id);
}

export function groupSubstationPaths(
	internalPaths: readonly CircuitSummary[],
	circuits: readonly CircuitSummary[]
): Array<{ internalPath: CircuitSummary; circuits: ConnectedSubstationPath[] }> {
	const hasAnyEdges =
		internalPaths.some((p) => (p.edges?.length ?? 0) > 0) ||
		circuits.some((c) => (c.edges?.length ?? 0) > 0);
	const circuitById = new Map(circuits.map((c) => [c.id, c]));

	if (!hasAnyEdges && internalPaths.length === 1) {
		return [
			{
				internalPath: internalPaths[0],
				circuits: sortLineCircuits(circuits).map((circuit) => ({ circuit }))
			}
		];
	}

	return internalPaths.map((internalPath) => {
		const matchedIds = new Set<number>();
		for (const e of internalPath.edges ?? []) {
			if (circuitById.has(e.id)) matchedIds.add(e.id);
		}
		for (const c of circuits) {
			if (c.edges?.some((e) => e.id === internalPath.id)) {
				matchedIds.add(c.id);
			}
		}
		const matched = circuits.filter((c) => matchedIds.has(c.id));
		return {
			internalPath,
			circuits: sortLineCircuits(matched).map((circuit) => ({
				circuit,
				edge: findConnectingEdge(internalPath, circuit)
			}))
		};
	});
}

function bboxSpanKm(bbox: Bbox | undefined): number {
	if (!bbox) return -1;
	const [w, s, e, n] = bbox;
	const midLatRad = (((s + n) / 2) * Math.PI) / 180;
	return Math.hypot((e - w) * 111.32 * Math.cos(midLatRad), (n - s) * 110.57);
}

/** Sort circuits & paths by voltage descending, mapped before inferred, then length descending. */
export function sortLineCircuits(circuits: readonly CircuitSummary[]): CircuitSummary[] {
	return [...circuits].sort((a, b) => {
		const mvDiff = (b.mv ?? -1) - (a.mv ?? -1);
		if (mvDiff !== 0) return mvDiff;
		const mappedDiff = (a.k === 'mapped_circuit' ? 0 : 1) - (b.k === 'mapped_circuit' ? 0 : 1);
		if (mappedDiff !== 0) return mappedDiff;
		const kmDiff = (b.km ?? -1) - (a.km ?? -1);
		if (kmDiff !== 0) return kmDiff;
		const aName = a.name ?? a.ref ?? '';
		const bName = b.name ?? b.ref ?? '';
		if (aName !== bName) return !aName ? 1 : !bName ? -1 : aName.localeCompare(bName);
		return a.id - b.id;
	});
}

/** Sort connection/barrier edges by intertie priority, voltage descending, mapped before inferred, then length descending. */
export function sortCircuitEdges(edges: readonly CircuitEdge[]): CircuitEdge[] {
	return [...edges].sort((a, b) => {
		const itDiff = (a.it ? 0 : 1) - (b.it ? 0 : 1);
		if (itDiff !== 0) return itDiff;
		const mvDiff = (b.mv ?? -1) - (a.mv ?? -1);
		if (mvDiff !== 0) return mvDiff;
		const mappedDiff = (a.k === 'mapped_circuit' ? 0 : 1) - (b.k === 'mapped_circuit' ? 0 : 1);
		if (mappedDiff !== 0) return mappedDiff;
		const lenDiff = (b.km ?? bboxSpanKm(b.bbox)) - (a.km ?? bboxSpanKm(a.bbox));
		return lenDiff !== 0 ? lenDiff : a.id - b.id;
	});
}

export function formatCircuitKm(km: number): string {
	return `${km.toFixed(1)} km`;
}

export function formatCircuitLengthFull(km: number): string {
	return `${km.toFixed(1)} km (${(km * 0.621371).toFixed(1)} mi)`;
}
