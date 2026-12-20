#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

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
const templatePath = resolve(__dirname, '../src/lib/style/ohmsm.mapcss');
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

	emit(`[${vExpr} < ${VOLTAGE_TIERS[0].minVolts}]`, MISSING_VOLTAGE_COLOR);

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

const lineColorProps = (color: string, isHvdc: boolean) =>
	isHvdc
		? [`color: ${color};`, 'casing-color: #09090b;', 'casing-width: 1;']
		: [`color: ${color};`];

const replacements: Record<string, string> = {
	TRACK1_VOLTAGE_COLORS: buildVoltageColorRules({
		selector: 'way.ohmsm_line',
		vExpr: 'prop("_v1")',
		dcExpr: 'prop("_is_dc")',
		props: lineColorProps
	}),
	TRACK2_VOLTAGE_COLORS: buildVoltageColorRules({
		selector: 'way[prop("_tracks", "default") >= 2]',
		subpart: '::ohmsm_t2',
		vExpr: 'prop("_t2_v", "default")',
		dcExpr: 'prop("_is_dc", "default")',
		props: lineColorProps
	}),
	TRACK3_VOLTAGE_COLORS: buildVoltageColorRules({
		selector: 'way[prop("_tracks", "default") >= 3]',
		subpart: '::ohmsm_t3',
		vExpr: 'prop("_t3_v", "default")',
		dcExpr: 'prop("_is_dc", "default")',
		props: lineColorProps
	}),
	TRACK4_VOLTAGE_COLORS: buildVoltageColorRules({
		selector: 'way[prop("_tracks", "default") >= 4]',
		subpart: '::ohmsm_t4',
		vExpr: 'prop("_t4_v", "default")',
		dcExpr: 'prop("_is_dc", "default")',
		props: lineColorProps
	}),
	SUBSTATION_VOLTAGE_COLORS: buildVoltageColorRules({
		selector: 'area.ohmsm_substation',
		vExpr: 'prop("_v1")',
		dcExpr: 'prop("_is_dc")',
		props: (color) => [`color: ${color};`, `fill-color: ${color};`]
	}),
	GENERATOR_OUTLINE_COLOR: GENERATOR_POLYGON_COLORS.outline,
	GENERATOR_FILL_COLOR: GENERATOR_POLYGON_COLORS.fill
};

const template = readFileSync(templatePath, 'utf8');
const mapcss = template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
	if (!(key in replacements)) {
		throw new Error(`Unknown template placeholder: ${match}`);
	}
	return replacements[key];
});

const outPath = resolve(values.out);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, mapcss);
console.log(`Generated ${outPath} (${mapcss.split('\n').length} lines)`);
