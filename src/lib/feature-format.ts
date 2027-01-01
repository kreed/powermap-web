import {
	type CircuitSummary,
	circuitVoltages,
	formatCircuitKm,
	formatCircuitLengthFull,
	formatCircuitSubstations,
	formatCircuitSubstationsTitle,
	formatInternalPathLabel,
	isInternalPath,
	parseRefsObj,
	type SubstationExclude
} from '#lib/circuits.js';
import type { InspectedFeature, SubstationRef } from '#lib/map-inspector.js';
import { formatNameWithRef, osmUrl, prettyTag } from '#lib/osm.js';
import { resolveRefUrl } from '#lib/ref-links.js';
import { extractFeatureVoltages, formatCapacity } from '#lib/style/palette.js';

export { formatNameWithRef };

export interface FeatureSpecItem {
	text: string;
	title?: string;
	href?: string;
}

export interface FeatureHeaderInfo {
	eyebrow: string | null;
	title: string;
	voltages: number[];
	isDc: boolean;
	specs: FeatureSpecItem[];
}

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

const LINE_KIND_LABELS: Record<string, string> = {
	line: 'Power line',
	minor_line: 'Minor line',
	cable: 'Power cable',
	minor_cable: 'Minor cable'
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

function pushElectricalSpecs(
	specs: FeatureSpecItem[],
	f: {
		isDc?: boolean;
		freq?: unknown;
		cables?: unknown;
		circuits?: unknown;
		operator?: unknown;
		operatorWikidata?: unknown;
	}
): void {
	if (f.isDc) specs.push({ text: 'DC' });
	else if (f.freq) specs.push({ text: `${f.freq} Hz` });

	if (f.cables) {
		const c = String(f.cables).trim();
		if (c) specs.push({ text: `${c} ${c === '1' ? 'cable' : 'cables'}` });
	}
	if (f.circuits) {
		const c = String(f.circuits).trim();
		if (c && c !== '1') specs.push({ text: `${c} circuits` });
	}
	const operator = f.operator ? String(f.operator).trim() : '';
	if (operator) {
		const qid = f.operatorWikidata ? String(f.operatorWikidata).trim() : '';
		specs.push(
			qid && !operator.includes(';') && !qid.includes(';')
				? { text: operator, href: wikidataUrl(qid) }
				: { text: operator }
		);
	}
}

function pushRefAndDateRows(
	list: FeatureRow[],
	f: {
		ref?: unknown;
		includePlainRef?: boolean;
		refs?: unknown;
		startDate?: unknown;
	}
): void {
	if (f.includePlainRef && f.ref) {
		list.push({ label: 'Ref', value: String(f.ref) });
	}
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

/** Descriptive category phrase for an OSM power feature (e.g. 'Transmission substation', 'Power line'). */
function osmFeatureCategory(p: Record<string, unknown>): string {
	const kind = typeof p.kind === 'string' ? p.kind : '';
	if (kind === 'substation') {
		const sub = typeof p.substation === 'string' ? p.substation.trim() : '';
		if (sub && sub.toLowerCase() !== 'yes') {
			const first = prettyTag(sub.split(';')[0]);
			if (first) return `${first} substation`;
		}
		return 'Substation';
	}
	if (p.line_subtype) return prettyTag(p.line_subtype);
	if (kind in LINE_KIND_LABELS) return LINE_KIND_LABELS[kind];
	if (kind === 'plant') return 'Power plant';
	if (kind === 'transformer') {
		const tr = typeof p.transformer === 'string' ? p.transformer.trim().toLowerCase() : '';
		if (tr === 'variable_frequency') return 'Variable-frequency transformer';
		if (tr && tr !== 'yes' && tr !== 'main') return `${prettyTag(tr)} transformer`;
		return 'Transformer';
	}
	if (kind === 'switch') {
		const sw = typeof p.switch === 'string' ? p.switch.trim().toLowerCase() : '';
		if (sw && sw !== 'yes') return `${prettyTag(sw)} switch`;
		return 'Switch';
	}
	if (p.compensator) {
		const comp = prettyCompensator(p.compensator);
		if (comp) return comp;
	}
	return prettyTag(kind, 'power');
}

export function circuitFeatureTitle(c: CircuitSummary, subRef?: SubstationRef): string {
	if (isInternalPath(c)) {
		return formatInternalPathLabel(subRef?.name ?? c.subs?.[0], c.k, c.bi, c.bc);
	}
	const named = formatNameWithRef(c.name, c.ref);
	if (named) return named;
	if (c.subs && c.subs.length > 0) return formatCircuitSubstationsTitle(c.subs);
	return c.k === 'synthetic_circuit' ? 'Path' : 'Circuit';
}

export function featureHeader(
	feature: InspectedFeature,
	showConnectivity: boolean
): FeatureHeaderInfo {
	if (feature.kind === 'data_viewer') {
		return {
			eyebrow: feature.data.datasetName || null,
			title: feature.data.title,
			voltages: [],
			isDc: false,
			specs: feature.data.subtitle ? [{ text: feature.data.subtitle }] : []
		};
	}

	if (feature.kind === 'circuit') {
		const c = feature.circuit;
		const specs: FeatureSpecItem[] = [];
		pushElectricalSpecs(specs, {
			isDc: c.dc,
			freq: c.freq,
			cables: c.cables,
			operator: c.op,
			operatorWikidata: c.op_wd
		});
		if (c.km !== undefined && c.km > 0) {
			specs.push({
				text: formatCircuitKm(c.km),
				title: formatCircuitLengthFull(c.km)
			});
		}

		if (isInternalPath(c)) {
			return {
				eyebrow: 'Internal path',
				title: formatInternalPathLabel(feature.substationRef?.name ?? c.subs?.[0], c.k, c.bi, c.bc),
				voltages: circuitVoltages(c),
				isDc: c.dc === true,
				specs
			};
		}

		const fallbackKind = !showConnectivity && c.k === 'mapped_circuit' ? 'Circuit' : 'Path';
		const named =
			formatNameWithRef(c.name, c.ref) ??
			(c.subs && c.subs.length > 0 ? formatCircuitSubstationsTitle(c.subs) : null);

		return {
			eyebrow: named ? fallbackKind : null,
			title: named ?? fallbackKind,
			voltages: circuitVoltages(c),
			isDc: c.dc === true,
			specs
		};
	}

	const p = feature.props;
	const kind = typeof p.kind === 'string' ? p.kind : '';
	const category = osmFeatureCategory(p);
	const named = REF_FALLBACK_KINDS.has(kind)
		? formatNameWithRef(p.name, p.ref)
		: formatNameWithRef(p.name, p.name ? p.ref : undefined);

	const specs: FeatureSpecItem[] = [];
	const capWatts = Number(p.capacity);
	if (Number.isFinite(capWatts) && capWatts > 0) {
		specs.push({ text: formatCapacity(capWatts) });
	}
	if (p.fuel) {
		const fuels = String(p.fuel)
			.split(';')
			.map((s) => prettyTag(s))
			.filter(Boolean)
			.join('; ');
		if (fuels) specs.push({ text: fuels });
	}
	pushElectricalSpecs(specs, {
		isDc: p.is_dc === true,
		freq: p.frequency,
		cables: p.cables,
		circuits: p.circuits,
		operator: p.operator,
		operatorWikidata: p.operator_wikidata
	});
	const ts = typeof p.transmission_system === 'string' ? p.transmission_system.trim() : '';
	if (ts.toLowerCase() === 'switchable') {
		specs.push({ text: 'Switchable' });
	}

	return {
		eyebrow: named ? category : null,
		title: named ?? category,
		voltages: extractFeatureVoltages(p),
		isDc: p.is_dc === true,
		specs
	};
}

export function featureRows(feature: InspectedFeature, showConnectivity: boolean): FeatureRow[] {
	if (feature.kind === 'data_viewer') return feature.data.rows;

	if (feature.kind === 'circuit') {
		const c = feature.circuit;
		const list: FeatureRow[] = [];
		pushRefAndDateRows(list, {
			refs: c.refs,
			startDate: c.start
		});
		if (!showConnectivity && c.subs && c.subs.length > 0 && !isInternalPath(c)) {
			const single = c.subs.length === 1 && !/^\d+ (?:unnamed )?substations$/i.test(c.subs[0]);
			list.push({
				label: single ? 'Substation' : 'Substations',
				value: formatCircuitSubstations(c.subs)
			});
		}
		pushStatusRows(list, c.const, c.disused);
		return list;
	}

	const p = feature.props;
	const kind = typeof p.kind === 'string' ? p.kind : '';
	const list: FeatureRow[] = [];

	if (kind === 'substation' && typeof p.substation === 'string' && p.substation.includes(';')) {
		const roles = p.substation
			.split(';')
			.map((s) => prettyTag(s))
			.filter(Boolean)
			.join('; ');
		if (roles) list.push({ label: 'Roles', value: roles });
	}
	if (p.line_management) {
		const lm = String(p.line_management).trim().toLowerCase();
		list.push({
			label: 'Line management',
			value: lm === 'cross' ? 'Crossing (non-connecting)' : prettyTag(p.line_management)
		});
	}
	if (p.rating) list.push({ label: 'Rating', value: String(p.rating) });
	if (p.location) list.push({ label: 'Location', value: prettyTag(p.location) });
	if (
		typeof p.transmission_system === 'string' &&
		p.transmission_system.trim() &&
		p.transmission_system.trim().toLowerCase() !== 'switchable'
	) {
		list.push({ label: 'Transmission system', value: prettyTag(p.transmission_system) });
	}
	if (typeof p.jumper === 'string' && p.jumper.trim()) {
		list.push({ label: 'Jumper', value: prettyTag(p.jumper) });
	} else if (
		p.normally_open === true &&
		(kind === 'tower' || kind === 'pole' || kind === 'portal' || kind === 'insulator')
	) {
		list.push({ label: 'Jumper', value: 'No' });
	} else if (p.normally_open === true) {
		list.push({ label: 'Status', value: 'Normally open' });
	}

	pushRefAndDateRows(list, {
		ref: p.ref,
		includePlainRef: !REF_FALLBACK_KINDS.has(kind) && !p.name,
		refs: p.refs,
		startDate: p.start_date
	});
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

export function featureLinks(feature: InspectedFeature, showConnectivity = false): FeatureLink[] {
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
	if (feature.kind === 'circuit') {
		const c = feature.circuit;
		// When Grid connectivity is active, mapped circuit OSM links live inside ProvenanceBlock.
		if (!showConnectivity && c.k === 'mapped_circuit' && c.id > 0) {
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
