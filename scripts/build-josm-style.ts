#!/usr/bin/env node
// Generates a standalone JOSM MapCSS paint style directly from
// src/lib/style/palette.ts so JOSM uses the exact ΩSM (ohmsm.org) voltage
// palette, busbar/bay styling, and multi-circuit way-direction offsets.
//
// Usage:
//   npm run build:josm

import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// palette.ts uses TypeScript ESM `.js` relative imports resolved by Vite;
// map them back to `.ts` when executed directly under Node.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.endsWith('.js') && specifier.startsWith('.')) {
			try {
				return nextResolve(specifier, context);
			} catch {
				return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
			}
		}
		return nextResolve(specifier, context);
	}
});

const {
	GENERATOR_POLYGON_COLORS,
	HVDC_COLORS,
	HVDC_MIN_VOLTS,
	MISSING_VOLTAGE_COLOR,
	VOLTAGE_TIERS
} = await import('../src/lib/style/palette.ts');

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultOut = resolve(__dirname, '../static/ohmsm.mapcss');

const { values } = parseArgs({
	options: {
		out: { type: 'string', default: defaultOut }
	}
});

function buildVoltageColorRules(opts: {
	selector: string;
	subpart?: string;
	vExpr: string;
	dcExpr: string;
	props: (color: string, isHvdc: boolean) => string[];
}): string {
	const { selector, subpart = '', vExpr, dcExpr, props } = opts;
	const lines: string[] = [];

	const emit = (cond: string, color: string, isHvdc = false) => {
		const body = props(color, isHvdc)
			.map((p) => `\t${p}`)
			.join('\n');
		lines.push(`${selector}${cond}${subpart} {\n${body}\n}`);
	};

	const firstMin = VOLTAGE_TIERS[0].minVolts;
	emit(`[${vExpr} < ${firstMin}]`, MISSING_VOLTAGE_COLOR);

	for (let i = 0; i < VOLTAGE_TIERS.length; i++) {
		const tier = VOLTAGE_TIERS[i];
		const next = VOLTAGE_TIERS[i + 1];
		const cond = next
			? `[${vExpr} >= ${tier.minVolts}][${vExpr} < ${next.minVolts}]`
			: `[${vExpr} >= ${tier.minVolts}]`;
		emit(cond, tier.color);
	}

	emit(`[${dcExpr} >= 1][${vExpr} >= ${HVDC_MIN_VOLTS}]`, HVDC_COLORS.dark, true);
	return lines.join('\n');
}

const VOLTAGE_PARSE_PROPS = `
	_v_raw: eval(cond(has_tag_key("voltage"), replace(tag("voltage"), "/", ";"), ""));
	_v_list: eval(split(";", prop("_v_raw")));
	_r0s: eval(cond(count(prop("_v_list")) >= 1, trim(get(prop("_v_list"), 0)), ""));
	_r1s: eval(cond(count(prop("_v_list")) >= 2, trim(get(prop("_v_list"), 1)), ""));
	_r2s: eval(cond(count(prop("_v_list")) >= 3, trim(get(prop("_v_list"), 2)), ""));
	_u0: eval(cond(regexp_test("^[0-9]+$", prop("_r0s")), to_int(prop("_r0s")), 0));
	_r1: eval(cond(regexp_test("^[0-9]+$", prop("_r1s")), to_int(prop("_r1s")), 0));
	_r2: eval(cond(regexp_test("^[0-9]+$", prop("_r2s")), to_int(prop("_r2s")), 0));
	_u1: eval(cond(prop("_r1") >= prop("_u0") && prop("_r1") <= prop("_u0"), 0, prop("_r1")));
	_u2: eval(cond((prop("_r2") >= prop("_u0") && prop("_r2") <= prop("_u0")) || (prop("_r2") >= prop("_u1") && prop("_r2") <= prop("_u1")), 0, prop("_r2")));
	_v1: eval(max(prop("_u0"), max(prop("_u1"), prop("_u2"))));
	_v3: eval(min(prop("_u0"), min(prop("_u1"), prop("_u2"))));
	_v2: eval(prop("_u0") + prop("_u1") + prop("_u2") - prop("_v1") - prop("_v3"));
	_vcount: eval(cond(prop("_v3") > 0, 3, cond(prop("_v2") > 0, 2, cond(prop("_v1") > 0, 1, 0))));
	_is_dc: eval(cond(has_tag_key("frequency") && regexp_test("(^|;)\\\\s*0\\\\s*($|;)", tag("frequency")), 1, 0));`.trim();

const mapcss = `meta {
	title: "ΩSM (ohmsm.org) Power Grid";
	description: "Power lines, multi-circuit direction offsets, busbars, bays, and substations styled to match ohmsm.org";
	version: "1.0.0";
	author: "ohmsm.org";
}

way[power=portal] {
	width: 2;
	color: #ffffff;
	casing-color: #09090b;
	casing-width: 1;
}

way[power=portal] > node {
	symbol-shape: triangle;
	symbol-size: 9;
	symbol-fill-color: #ededed;
	symbol-stroke-color: #09090b;
}

way[power=~/^(line|minor_line|cable|minor_cable)$/],
way[construction:power=~/^(line|minor_line|cable|minor_cable)$/],
way[disused:power=~/^(line|minor_line|cable|minor_cable)$/],
way[power=construction][construction=~/^(line|minor_line|cable|minor_cable)$/],
way[power=disused][disused=~/^(line|minor_line|cable|minor_cable)$/] {
	set ohmsm_line;
	${VOLTAGE_PARSE_PROPS}
	_circuits: eval(cond(has_tag_key("circuits") && regexp_test("^[0-9]+$", trim(tag("circuits"))), to_int(trim(tag("circuits"))), 1));
	_tracks: 1;
	_t2_v: eval(cond(prop("_v2") > 0, prop("_v2"), prop("_v1")));
	_t3_v: eval(cond(prop("_v3") > 0, prop("_v3"), prop("_v1")));
	_is_disused: 0;
	_is_construction: 0;
	width: 3.5;
	linecap: round;
	z-index: 1;
	opacity: 0.95;
	font-size: 13;
	text-color: #f3f4f6;
	text-halo-color: #09090b;
	text-halo-radius: 2;
	text-position: line;
	text: eval(cond(has_tag_key("cables"),
		cond(prop("_v1") >= 1000, concat(round(prop("_v1") / 1000), " kV (", tag("cables"), ")"), concat("(", tag("cables"), ")")),
		cond(prop("_v1") >= 1000, concat(round(prop("_v1") / 1000), " kV"), "")
	));
}

way.ohmsm_line[power=line],
way.ohmsm_line[construction:power=line],
way.ohmsm_line[disused:power=line],
way.ohmsm_line[power=construction][construction=line],
way.ohmsm_line[power=disused][disused=line] {
	_tracks: eval(cond(
		prop("_vcount") >= 3 || (prop("_vcount") <= 1 && prop("_circuits") >= 3), 3,
		cond(prop("_vcount") >= 2 || (prop("_vcount") <= 1 && prop("_circuits") >= 2), 2, 1)
	));
}

way.ohmsm_line[line=busbar],
way.ohmsm_line[line=bay] {
	_tracks: 1;
}

way.ohmsm_line[power=disused],
way.ohmsm_line[disused:power],
way.ohmsm_line[disused=yes] {
	_is_disused: 1;
}

way.ohmsm_line[power=construction],
way.ohmsm_line[construction:power] {
	_is_construction: 1;
}

way.ohmsm_line[power=minor_line],
way.ohmsm_line[construction:power=minor_line],
way.ohmsm_line[disused:power=minor_line],
way.ohmsm_line[power=minor_cable],
way.ohmsm_line[construction:power=minor_cable],
way.ohmsm_line[disused:power=minor_cable] {
	width: 2;
}

way.ohmsm_line[power=~/^(cable|minor_cable)$/],
way.ohmsm_line[construction:power=~/^(cable|minor_cable)$/],
way.ohmsm_line[disused:power=~/^(cable|minor_cable)$/],
way.ohmsm_line[power=construction][construction=~/^(cable|minor_cable)$/],
way.ohmsm_line[power=disused][disused=~/^(cable|minor_cable)$/] {
	dashes: 5, 5;
}

way[line=bay][is_prop_set("_v1", "default")]::ohmsm_casing {
	width: 5.2;
	color: #09090b;
	linecap: none;
	opacity: 0.95;
	z-index: 1.5;
}

way[line=busbar][is_prop_set("_v1", "default")]::ohmsm_casing {
	width: 9.5;
	color: #09090b;
	linecap: none;
	opacity: 0.95;
	z-index: 1.5;
}

way[line=~/^(busbar|bay)$/][prop("_is_disused", "default") >= 1]::ohmsm_casing {
	opacity: 0.45;
}

way.ohmsm_line[line=bay] {
	width: 2.4;
	linecap: none;
	z-index: 2;
	text: "";
}

way.ohmsm_line[line=busbar] {
	width: 6.5;
	linecap: none;
	z-index: 3;
}

way.ohmsm_line[prop("_tracks") >= 2][prop("_tracks") < 3] {
	width: 2.5;
	offset: 3;
}

way.ohmsm_line[prop("_tracks") >= 3] {
	width: 2.5;
	offset: 5.5;
}

${buildVoltageColorRules({
	selector: 'way.ohmsm_line',
	vExpr: 'prop("_v1")',
	dcExpr: 'prop("_is_dc")',
	props: (color, isHvdc) =>
		isHvdc
			? [`color: ${color};`, 'casing-color: #09090b;', 'casing-width: 1;']
			: [`color: ${color};`]
})}

way.ohmsm_line[prop("_is_disused") >= 1] {
	opacity: 0.45;
}

way[prop("_tracks", "default") >= 2][prop("_tracks", "default") < 3]::ohmsm_t2 {
	width: 2.5;
	offset: -3;
	linecap: round;
	z-index: 1;
	opacity: 0.95;
}

way[prop("_tracks", "default") >= 3]::ohmsm_t2 {
	width: 2.5;
	offset: 0;
	linecap: round;
	z-index: 1;
	opacity: 0.95;
}

${buildVoltageColorRules({
	selector: 'way[prop("_tracks", "default") >= 2]',
	subpart: '::ohmsm_t2',
	vExpr: 'prop("_t2_v", "default")',
	dcExpr: 'prop("_is_dc", "default")',
	props: (color, isHvdc) =>
		isHvdc
			? [`color: ${color};`, 'casing-color: #09090b;', 'casing-width: 1;']
			: [`color: ${color};`]
})}

way[prop("_tracks", "default") >= 2][prop("_is_disused", "default") >= 1]::ohmsm_t2 {
	opacity: 0.45;
}

way[prop("_tracks", "default") >= 3]::ohmsm_t3 {
	width: 2.5;
	offset: -5.5;
	linecap: round;
	z-index: 1;
	opacity: 0.95;
}

${buildVoltageColorRules({
	selector: 'way[prop("_tracks", "default") >= 3]',
	subpart: '::ohmsm_t3',
	vExpr: 'prop("_t3_v", "default")',
	dcExpr: 'prop("_is_dc", "default")',
	props: (color, isHvdc) =>
		isHvdc
			? [`color: ${color};`, 'casing-color: #09090b;', 'casing-width: 1;']
			: [`color: ${color};`]
})}

way[prop("_tracks", "default") >= 3][prop("_is_disused", "default") >= 1]::ohmsm_t3 {
	opacity: 0.45;
}

way[prop("_is_construction", "default") >= 1]::ohmsm_construction {
	color: #ffffff;
	width: 2.5;
	dashes: 6, 6;
	opacity: 0.85;
	z-index: 4;
}

way[is_prop_set("_v1", "default")][normally_open=yes]::ohmsm_open,
way[is_prop_set("_v1", "default")][transmission_system=switchable]::ohmsm_open {
	color: #ef4444;
	width: 2;
	dashes: 4, 8;
	opacity: 0.9;
	z-index: 5;
}

node[power=switch][normally_open=yes]::ohmsm_open,
node[power=portal][normally_open=yes]::ohmsm_open,
node[power=insulator][jumper=no]::ohmsm_open,
node[jumper=no]::ohmsm_open {
	symbol-shape: circle;
	symbol-size: 16;
	symbol-stroke-color: #ef4444;
	symbol-stroke-width: 2.5;
	symbol-fill-opacity: 0;
	z-index: 10;
}

area[power=substation],
area[construction:power=substation],
area[disused:power=substation],
area[power=construction][construction=substation],
area[power=disused][disused=substation] {
	set ohmsm_substation;
	${VOLTAGE_PARSE_PROPS}
	width: 2;
	opacity: 0.85;
	fill-opacity: 0.22;
}

${buildVoltageColorRules({
	selector: 'area.ohmsm_substation',
	vExpr: 'prop("_v1")',
	dcExpr: 'prop("_is_dc")',
	props: (color) => [`color: ${color};`, `fill-color: ${color};`]
})}

area.ohmsm_substation[power=construction],
area.ohmsm_substation[construction:power=substation] {
	color: #fcd34d;
	fill-color: #fcd34d;
	opacity: 0.75;
	fill-opacity: 0.16;
}

area.ohmsm_substation[power=disused],
area.ohmsm_substation[disused:power=substation],
area.ohmsm_substation[disused=yes] {
	color: #9ca3af;
	fill-color: #9ca3af;
	opacity: 0.4;
	fill-opacity: 0.12;
}

area[power=plant],
area[construction:power=plant],
area[disused:power=plant] {
	color: #a3a3a3;
	width: 1.5;
	fill-opacity: 0;
}

area[power=disused][disused=plant],
area[disused:power=plant],
area[power=plant][disused=yes] {
	opacity: 0.4;
}

area[power=generator] {
	color: ${GENERATOR_POLYGON_COLORS.outline};
	fill-color: ${GENERATOR_POLYGON_COLORS.fill};
	width: 1.5;
	fill-opacity: 0.25;
}
`;

const outPath = resolve(values.out);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, mapcss);
console.log(`Generated ${outPath} (${mapcss.split('\n').length} lines)`);
