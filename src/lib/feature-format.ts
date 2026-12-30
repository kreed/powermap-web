import {
	type CircuitSummary,
	formatCircuitLengthFull,
	formatCircuitSubstations,
	formatInternalPathLabel,
	isInternalPath,
	nonBridgingReasonLabel,
	parseRefsObj,
	type SubstationExclude
} from '#lib/circuits.js';
import { type GridSeamSummary, seamElementKindLabel, seamReasonLabel } from '#lib/grids.js';
import type { InspectedFeature, SubstationRef } from '#lib/map-inspector.js';
import { formatNameWithRef, josmRemoteUrl, osmUrl, prettyTag } from '#lib/osm.js';
import { resolveRefUrl } from '#lib/ref-links.js';

export { formatNameWithRef };

export interface FeatureRow {
	label: string;
	value: string;
	links?: { label: string; href: string }[];
	appendLinks?: boolean;
}

export interface FeatureLink {
	label: string;
	href: string;
	primary?: boolean;
}

const COMPENSATOR_LABELS: Record<string, string> = {
	filter: 'Harmonic filter',
	static_var: 'Static VAR compensator',
	statcom: 'STATCOM',
	sssc: 'SSSC',
	mscdn: 'MSCDN'
};

const REF_FALLBACK_KINDS = new Set([
	'substation',
	'line',
	'minor_line',
	'cable',
	'minor_cable',
	'plant'
]);

function prettyCompensator(raw: unknown): string {
	return String(raw)
		.split(';')
		.map((part) => {
			const trimmed = part.trim();
			const lower = trimmed.toLowerCase();
			return !trimmed || lower === 'yes' ? '' : (COMPENSATOR_LABELS[lower] ?? prettyTag(trimmed));
		})
		.filter(Boolean)
		.join('; ');
}

function wikipediaUrl(raw: string): string | null {
	const [lang, ...rest] = raw.trim().split(':');
	const page = rest.join(':').trim();
	return lang && page
		? `https://${encodeURIComponent(lang)}.wikipedia.org/wiki/${encodeURIComponent(page)}`
		: null;
}

function wikidataUrl(qid: string): string {
	return `https://www.wikidata.org/wiki/${encodeURIComponent(qid)}`;
}

function websiteUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

function pushCommonRows(
	list: FeatureRow[],
	f: {
		isDc?: boolean;
		freq?: unknown;
		cables?: unknown;
		operator?: unknown;
		operatorWikidata?: unknown;
		ref?: unknown;
		refs?: unknown;
		startDate?: unknown;
	}
): void {
	if (f.isDc) list.push({ label: 'Frequency', value: 'DC (0 Hz)' });
	else if (f.freq) list.push({ label: 'Frequency', value: `${f.freq} Hz` });
	if (f.cables) list.push({ label: 'Cables', value: String(f.cables) });
	const operator = f.operator ? String(f.operator).trim() : '';
	if (operator) {
		const qid = f.operatorWikidata ? String(f.operatorWikidata).trim() : '';
		list.push(
			qid && !operator.includes(';') && !qid.includes(';')
				? {
						label: 'Operator',
						value: operator,
						links: [{ label: operator, href: wikidataUrl(qid) }]
					}
				: { label: 'Operator', value: operator }
		);
	}
	if (f.ref) list.push({ label: 'Ref', value: String(f.ref) });
	const refs = parseRefsObj(f.refs);
	if (refs) {
		for (const [suffix, val] of Object.entries(refs).sort(([a], [b]) => a.localeCompare(b))) {
			const links = val
				.split(';')
				.map((s) => s.trim())
				.filter(Boolean)
				.map((id) => {
					const href = resolveRefUrl(suffix, id);
					return href ? { label: id, href } : null;
				})
				.filter((x): x is { label: string; href: string } => x !== null);
			list.push(
				links.length > 0
					? { label: `Ref (${suffix})`, value: val, links }
					: { label: `Ref (${suffix})`, value: val }
			);
		}
	}
	if (f.startDate) list.push({ label: 'Start date', value: String(f.startDate) });
}

function pushStatusRows(list: FeatureRow[], construction?: boolean, disused?: boolean): void {
	if (construction) list.push({ label: 'Status', value: 'Under construction' });
	if (disused) list.push({ label: 'Status', value: 'Disused' });
}

/** Candidate strings to remove (at most one occurrence) when shortening inter-substation labels. */
export function substationExcludeCandidates(name?: unknown, ref?: unknown): SubstationExclude {
	const candidates: string[] = [];
	if (typeof name === 'string' && name.trim()) candidates.push(name.trim());
	if (typeof ref === 'string' && ref.trim()) candidates.push(ref.trim());
	if (typeof name !== 'string' || !name.trim()) candidates.push('Substation');
	return candidates;
}

export function circuitFeatureTitle(c: CircuitSummary, subRef?: SubstationRef): string {
	if (isInternalPath(c)) {
		return formatInternalPathLabel(subRef?.name ?? c.subs?.[0], c.k, c.bi, c.bc);
	}
	const named = formatNameWithRef(c.name, c.ref);
	if (named) return named;
	if (c.subs && c.subs.length > 0) return formatCircuitSubstations(c.subs);
	return c.k === 'synthetic_circuit' ? 'Path' : 'Power circuit';
}

export function featureTitle(feature: InspectedFeature): string {
	if (feature.kind === 'data_viewer') return feature.data.title;
	if (feature.kind === 'seam') return feature.seam.label || 'Grid overlap seam';
	if (feature.kind === 'circuit')
		return circuitFeatureTitle(feature.circuit, feature.substationRef);

	const p = feature.props;
	const kind = typeof p.kind === 'string' ? p.kind : '';
	const labeled = REF_FALLBACK_KINDS.has(kind)
		? formatNameWithRef(p.name, p.ref)
		: formatNameWithRef(p.name, p.name ? p.ref : undefined);
	if (labeled) return labeled;
	if (p.compensator) {
		const comp = prettyCompensator(p.compensator);
		if (comp) return comp;
	}
	return p.line_subtype ? prettyTag(p.line_subtype) : prettyTag(p.kind, 'power');
}

export function featureRows(feature: InspectedFeature, showConnectivity: boolean): FeatureRow[] {
	if (feature.kind === 'data_viewer') return feature.data.rows;

	if (feature.kind === 'seam') {
		const s: GridSeamSummary = feature.seam;
		const list: FeatureRow[] = [{ label: 'Type', value: 'Grid overlap seam' }];
		if (s.seedA && s.seedB)
			list.push({ label: 'Colliding seeds', value: `${s.seedA} ↔ ${s.seedB}` });
		if (s.elementKind) list.push({ label: 'Suspect', value: seamElementKindLabel(s.elementKind) });
		if (s.reason) list.push({ label: 'Reason', value: seamReasonLabel(s.reason) });
		if (s.circuitId) {
			list.push({
				label: s.circuitId > 0 ? 'Circuit' : 'Path',
				value: s.circuitId > 0 ? `OSM relation #${s.circuitId}` : 'Inferred path'
			});
		}
		return list;
	}

	if (feature.kind === 'circuit') {
		const c = feature.circuit;
		const list: FeatureRow[] = [];
		// Omit redundant `Type: Path` for inferred paths (already indicated in header/subtitle)
		if (c.k === 'mapped_circuit') list.push({ label: 'Type', value: 'Power circuit' });
		pushCommonRows(list, {
			isDc: c.dc,
			freq: c.freq,
			cables: c.cables,
			operator: c.op,
			operatorWikidata: c.op_wd,
			ref: c.ref,
			refs: c.refs,
			startDate: c.start
		});
		if (c.km !== undefined && c.km > 0) {
			list.push({ label: 'Length', value: formatCircuitLengthFull(c.km) });
		}
		if (c.subs && c.subs.length > 0 && !isInternalPath(c)) {
			list.push({
				label: c.subs.length === 1 ? 'Substation' : 'Substations',
				value: formatCircuitSubstations(c.subs)
			});
		}
		if (c.nb) {
			const label = nonBridgingReasonLabel(c.nbr);
			list.push(
				showConnectivity && c.nbnid
					? {
							label: 'Grid status',
							value: label,
							links: [{ label: `node #${c.nbnid}`, href: osmUrl('N', c.nbnid) }],
							appendLinks: true
						}
					: { label: 'Grid status', value: label }
			);
		}
		pushStatusRows(list, c.const, c.disused);
		return list;
	}

	const p = feature.props;
	const list: FeatureRow[] = [];
	if (p.kind) list.push({ label: 'Type', value: prettyTag(p.kind) });
	if (p.line_subtype) list.push({ label: 'Line type', value: prettyTag(p.line_subtype) });
	if (p.line_management) {
		const lm = String(p.line_management).trim().toLowerCase();
		list.push({
			label: 'Line management',
			value: lm === 'cross' ? 'Crossing (non-connecting)' : prettyTag(p.line_management)
		});
	}
	if (p.substation) list.push({ label: 'Substation', value: prettyTag(p.substation) });
	if (p.transformer && String(p.transformer).toLowerCase() !== 'yes') {
		list.push({ label: 'Transformer', value: prettyTag(p.transformer) });
	}
	if (p.switch && String(p.switch).toLowerCase() !== 'yes') {
		list.push({ label: 'Switch', value: prettyTag(p.switch) });
	}
	if (p.compensator) {
		const comp = prettyCompensator(p.compensator);
		if (comp) list.push({ label: 'Compensator', value: comp });
	}
	if (p.rating) list.push({ label: 'Rating', value: String(p.rating) });
	if (p.fuel) list.push({ label: 'Fuel', value: prettyTag(p.fuel) });
	if (p.capacity_pretty) list.push({ label: 'Capacity', value: String(p.capacity_pretty) });
	if (p.circuits) list.push({ label: 'Circuits', value: String(p.circuits) });
	pushCommonRows(list, {
		isDc: p.is_dc === true,
		freq: p.frequency,
		cables: p.cables,
		operator: p.operator,
		operatorWikidata: p.operator_wikidata,
		ref: p.ref,
		refs: p.refs,
		startDate: p.start_date
	});
	if (p.location) list.push({ label: 'Location', value: prettyTag(p.location) });
	if (typeof p.transmission_system === 'string' && p.transmission_system.trim()) {
		list.push({ label: 'Transmission system', value: prettyTag(p.transmission_system) });
	}
	if (typeof p.jumper === 'string' && p.jumper.trim()) {
		list.push({ label: 'Jumper', value: prettyTag(p.jumper) });
	} else if (
		p.normally_open === true &&
		(p.kind === 'tower' || p.kind === 'pole' || p.kind === 'portal' || p.kind === 'insulator')
	) {
		list.push({ label: 'Jumper', value: 'No' });
	} else if (p.normally_open === true) {
		list.push({ label: 'Status', value: 'Normally open' });
	}
	pushStatusRows(list, p.construction === true, p.disused === true);
	return list;
}

function appendExternalLinks(
	links: FeatureLink[],
	wp: unknown,
	wd: unknown,
	web: unknown
): FeatureLink[] {
	if (wp) {
		const href = wikipediaUrl(String(wp));
		if (href) links.push({ label: 'Wikipedia', href });
	}
	if (wd) links.push({ label: 'Wikidata', href: wikidataUrl(String(wd)) });
	if (web) {
		const href = websiteUrl(String(web));
		if (href) links.push({ label: 'Website', href });
	}
	return links;
}

export function featureLinks(feature: InspectedFeature): FeatureLink[] {
	const links: FeatureLink[] = [];
	if (feature.kind === 'data_viewer') {
		const dv = feature.data;
		if (dv.osm) {
			links.push({
				label: `OSM #${dv.osm.id}`,
				href: osmUrl(dv.osm.type, dv.osm.id),
				primary: true
			});
		}
		if (dv.url) {
			const href = websiteUrl(dv.url);
			if (href) links.push({ label: 'Link', href });
		}
		return links;
	}
	if (feature.kind === 'seam') {
		const s = feature.seam;
		const targetId =
			s.osmId && s.osmId > 0 ? s.osmId : s.circuitId && s.circuitId > 0 ? s.circuitId : undefined;
		const targetType = s.osmId && s.osmId > 0 ? (s.osmType ?? 'W') : targetId ? 'R' : undefined;
		if (targetId && targetType) {
			links.push({ label: `OSM #${targetId}`, href: osmUrl(targetType, targetId), primary: true });
		}
		links.push({ label: 'Edit in JOSM', href: josmRemoteUrl(s.bbox, targetType, targetId) });
		return links;
	}
	if (feature.kind === 'circuit') {
		const c = feature.circuit;
		if (c.k === 'mapped_circuit' && c.id > 0) {
			links.push({ label: `OSM #${c.id}`, href: osmUrl('R', c.id), primary: true });
		}
		return appendExternalLinks(links, c.wp, c.wd, c.web);
	}
	const p = feature.props;
	if (typeof p.osm_id === 'number' && p.osm_id > 0) {
		links.push({ label: `OSM #${p.osm_id}`, href: osmUrl(p.osm_type, p.osm_id), primary: true });
	}
	return appendExternalLinks(links, p.wikipedia, p.wikidata, p.website);
}
