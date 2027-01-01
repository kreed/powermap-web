// Single source of truth for powermap cartography (shared by web map and raster overlay).

import type { ExpressionSpecification } from 'maplibre-gl';

type VoltageGroup = 'transmission' | 'subtransmission' | 'distribution';

interface VoltageTier {
	/** Minimum voltage in Volts (inclusive) for step/range styling */
	minVolts: number;
	color: string;
	label: string;
	group: VoltageGroup;
}

export const VOLTAGE_GROUPS: ReadonlyArray<{ id: VoltageGroup; label: string }> = [
	{ id: 'transmission', label: 'Transmission' },
	{ id: 'subtransmission', label: 'Subtransmission' },
	{ id: 'distribution', label: 'Distribution' }
];

export const MISSING_VOLTAGE_COLOR = '#9ca3af';
/** Minimum voltage (40 kV) styled as HVDC, avoiding low-voltage DC traction/solar/electrode lines. */
export const HVDC_MIN_VOLTS = 40_000;
export const HVDC_COLORS = {
	light: '#18181b',
	dark: '#f8fafc'
} as const;

export const GENERATOR_POLYGON_COLORS = {
	fill: '#818cf8',
	outline: '#6366f1'
} as const;

export const MAP_THEME_COLORS = {
	light: {
		label: '#374151',
		halo: '#ffffff',
		disused: '#6b7280',
		construction: '#b45309',
		plantOutline: '#525252'
	},
	dark: {
		label: '#f3f4f6',
		halo: '#09090b',
		disused: '#9ca3af',
		construction: '#fcd34d',
		plantOutline: '#a3a3a3'
	}
} as const;

export const EQUIPMENT_KINDS: ReadonlyArray<{ kind: string; minzoom: number }> = [
	{ kind: 'tower', minzoom: 13 },
	{ kind: 'converter', minzoom: 13 },
	{ kind: 'pole', minzoom: 14 },
	{ kind: 'portal', minzoom: 14 },
	{ kind: 'switch', minzoom: 14 },
	{ kind: 'transformer', minzoom: 14 },
	{ kind: 'compensator', minzoom: 14 }
];

export const VOLTAGE_TIERS: VoltageTier[] = [
	{
		minVolts: 1,
		color: '#c9a679',
		label: '< 20 kV',
		group: 'distribution'
	},
	{
		minVolts: 20000,
		color: '#7e492d',
		label: '20–35 kV',
		group: 'distribution'
	},
	{
		minVolts: 40000,
		color: '#818e38',
		label: '40–60 kV',
		group: 'subtransmission'
	},
	{
		minVolts: 63000,
		color: '#4eb265',
		label: '63–72 kV',
		group: 'subtransmission'
	},
	{
		minVolts: 77000,
		color: '#7bafde',
		label: '77–125 kV',
		group: 'subtransmission'
	},
	{
		minVolts: 130000,
		color: '#1965b0',
		label: '130–145 kV',
		group: 'subtransmission'
	},
	{
		minVolts: 150000,
		color: '#0f8b8d',
		label: '150–187 kV',
		group: 'subtransmission'
	},
	{
		minVolts: 200000,
		color: '#f1932d',
		label: '200–240 kV',
		group: 'transmission'
	},
	{
		minVolts: 275000,
		color: '#c23e61',
		label: '275–345 kV',
		group: 'transmission'
	},
	{
		minVolts: 360000,
		color: '#931f6d',
		label: '380–440 kV',
		group: 'transmission'
	},
	{
		minVolts: 450000,
		color: '#563389',
		label: '500–525 kV',
		group: 'transmission'
	},
	{
		minVolts: 660000,
		color: '#f040d0',
		label: '735–800 kV',
		group: 'transmission'
	},
	{
		minVolts: 1000000,
		color: '#fb7185',
		label: '1000+ kV',
		group: 'transmission'
	}
];

export const FUEL_ICONS = [
	'battery',
	'coal',
	'diesel',
	'gas',
	'hydro',
	'nuclear',
	'solar',
	'wind'
] as const;

/**
 * Builds a MapLibre `case` + `step` color expression from a numeric voltage expression.
 * Uses `step` so non-standard voltages (e.g. 135 kV or 500 kV) still map smoothly to their band.
 */
export function voltageColorFromExpr(
	valueExpr: readonly unknown[],
	isDarkBg = false,
	dcProperty: string | string[] = 'is_dc'
): unknown[] {
	const stepExpr: unknown[] = ['step', valueExpr, MISSING_VOLTAGE_COLOR];
	for (const tier of VOLTAGE_TIERS) {
		stepExpr.push(tier.minVolts, tier.color);
	}
	const hvdcColor = isDarkBg ? HVDC_COLORS.dark : HVDC_COLORS.light;
	const dcExpr = Array.isArray(dcProperty)
		? ['coalesce', ...dcProperty.map((p) => ['get', p]), false]
		: ['get', dcProperty];
	const isHvdc: unknown[] = ['all', ['==', dcExpr, true], ['>=', valueExpr, HVDC_MIN_VOLTS]];
	return ['case', isHvdc, hvdcColor, stepExpr];
}

/**
 * Builds a MapLibre `case` + `step` color expression for a given voltage property name.
 */
export function voltageColorExpression(
	voltageProperty: string | string[],
	isDarkBg = false,
	dcProperty: string | string[] = 'is_dc'
): unknown[] {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	return voltageColorFromExpr(
		['coalesce', ...props.map((p) => ['get', p]), 0],
		isDarkBg,
		dcProperty
	);
}

/**
 * Resolves the map palette color for a numeric voltage in Volts (plus optional DC flag),
 * matching `voltageColorFromExpr` / `VOLTAGE_TIERS`.
 */
function voltageColor(maxVolts: number | undefined | null, isDc = false, isDarkBg = false): string {
	const v = typeof maxVolts === 'number' && Number.isFinite(maxVolts) ? maxVolts : 0;
	if (isDc && v >= HVDC_MIN_VOLTS) {
		return isDarkBg ? HVDC_COLORS.dark : HVDC_COLORS.light;
	}
	if (v < VOLTAGE_TIERS[0].minVolts) {
		return MISSING_VOLTAGE_COLOR;
	}
	let color = MISSING_VOLTAGE_COLOR;
	for (const tier of VOLTAGE_TIERS) {
		if (v >= tier.minVolts) {
			color = tier.color;
		} else {
			break;
		}
	}
	return color;
}

function parseHexRgb(hex: string): [number, number, number] {
	const n = Number.parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance([r, g, b]: readonly [number, number, number]): number {
	const linear = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(lumA: number, lumB: number): number {
	const hi = Math.max(lumA, lumB);
	const lo = Math.min(lumA, lumB);
	return (hi + 0.05) / (lo + 0.05);
}

function toHexRgb([r, g, b]: readonly [number, number, number]): string {
	const h = (n: number) => Math.round(n).toString(16).padStart(2, '0');
	return `#${h(r)}${h(g)}${h(b)}`;
}

const POPUP_BG_LUM = {
	light: relativeLuminance([255, 255, 255]),
	dark: relativeLuminance([10, 10, 10])
} as const;

const MIN_TEXT_CONTRAST = 4.5;

/**
 * Returns the map voltage color adjusted by the minimal lightness blend needed
 * to stay legible (WCAG AA 4.5:1) as text on the light or dark popup surface.
 */
export function voltageTextColor(
	maxVolts: number | undefined | null,
	isDc = false,
	isDarkBg = false
): string {
	const base = voltageColor(maxVolts, isDc, isDarkBg);
	const rgb = parseHexRgb(base);
	const bgLum = isDarkBg ? POPUP_BG_LUM.dark : POPUP_BG_LUM.light;
	if (contrastRatio(relativeLuminance(rgb), bgLum) >= MIN_TEXT_CONTRAST) {
		return base;
	}
	const target = isDarkBg ? 255 : 0;
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 12; i++) {
		const mid = (lo + hi) / 2;
		const blended: [number, number, number] = [
			rgb[0] + (target - rgb[0]) * mid,
			rgb[1] + (target - rgb[1]) * mid,
			rgb[2] + (target - rgb[2]) * mid
		];
		if (contrastRatio(relativeLuminance(blended), bgLum) >= MIN_TEXT_CONTRAST) {
			hi = mid;
		} else {
			lo = mid;
		}
	}
	return toHexRgb([
		rgb[0] + (target - rgb[0]) * hi,
		rgb[1] + (target - rgb[1]) * hi,
		rgb[2] + (target - rgb[2]) * hi
	]);
}

export interface ColoredVoltageToken {
	text: string;
	color?: string;
}

/** Formats a single voltage in Volts (`230000` -> `230 kV`, `13800` -> `13.8 kV`, `400` -> `400 V`). */
export function formatVoltage(volts: number): string {
	if (volts >= 1000) {
		return `${Number((volts / 1000).toFixed(1))} kV`;
	}
	return `${Math.round(volts)} V`;
}

/** Formats a list of numeric voltages in Volts joined with `'; '`. */
export function formatVoltages(voltages: readonly number[]): string {
	return voltages
		.filter((v) => Number.isFinite(v) && v > 0)
		.map(formatVoltage)
		.join('; ');
}

/** Formats capacity in Watts (`200_000_000` -> `200 MW`, `1_050_000_000` -> `1.05 GW`). */
export function formatCapacity(watts: number): string {
	if (!Number.isFinite(watts) || watts <= 0) return '';
	if (watts >= 1e9) return `${Number((watts / 1e9).toFixed(2))} GW`;
	if (watts >= 1e6) return `${Number((watts / 1e6).toFixed(2))} MW`;
	if (watts >= 1e3) return `${Number((watts / 1e3).toFixed(1))} kW`;
	return `${Math.round(watts)} W`;
}

/** Collects positive finite integer voltages from `max_voltage` and `voltage2..4` in wire order. */
export function extractFeatureVoltages(props: Record<string, unknown>): number[] {
	const out: number[] = [];
	const seen = new Set<number>();
	for (const key of ['max_voltage', 'voltage2', 'voltage3', 'voltage4'] as const) {
		const raw = props[key];
		const v = typeof raw === 'number' ? raw : Number(raw);
		if (Number.isFinite(v) && v > 0 && !seen.has(v)) {
			seen.add(v);
			out.push(v);
		}
	}
	return out;
}

/** Pairs numeric voltages (in Volts) with contrast-adjusted text colors. */
export function coloredVoltageTokens(
	voltages: readonly number[],
	isDarkBg = false,
	isDc = false
): ColoredVoltageToken[] {
	return voltages
		.filter((v) => Number.isFinite(v) && v > 0)
		.map((v) => ({
			text: formatVoltage(v),
			color: voltageTextColor(v, isDc, isDarkBg)
		}));
}

export function zoomLinear(...stops: unknown[]): ExpressionSpecification {
	return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

function oneDecimalUnitExpr(valExpr: unknown[], unit: 'kV' | 'kW'): ExpressionSpecification {
	return [
		'let',
		'tenths',
		['round', ['/', valExpr, 100]],
		[
			'let',
			'q',
			['floor', ['/', ['var', 'tenths'], 10]],
			'r',
			['%', ['var', 'tenths'], 10],
			[
				'case',
				['==', ['var', 'r'], 0],
				['concat', ['var', 'q'], ` ${unit}`],
				['concat', ['var', 'q'], '.', ['var', 'r'], ` ${unit}`]
			]
		]
	] as unknown as ExpressionSpecification;
}

function singleVoltageLabelExpr(valExpr: ExpressionSpecification): ExpressionSpecification {
	return [
		'let',
		'v',
		valExpr,
		[
			'case',
			['>=', ['var', 'v'], 1000],
			oneDecimalUnitExpr(['var', 'v'], 'kV'),
			['concat', ['round', ['var', 'v']], ' V']
		]
	] as unknown as ExpressionSpecification;
}

/** MapLibre v8 integer-arithmetic voltage formatter (`max_voltage`, `voltage2..4` -> `"230 kV; 115 kV"`). */
export function voltageLabelExpression(): ExpressionSpecification {
	return [
		'case',
		['has', 'max_voltage'],
		[
			'concat',
			singleVoltageLabelExpr(['get', 'max_voltage'] as ExpressionSpecification),
			[
				'case',
				['has', 'voltage2'],
				['concat', '; ', singleVoltageLabelExpr(['get', 'voltage2'] as ExpressionSpecification)],
				''
			],
			[
				'case',
				['has', 'voltage3'],
				['concat', '; ', singleVoltageLabelExpr(['get', 'voltage3'] as ExpressionSpecification)],
				''
			],
			[
				'case',
				['has', 'voltage4'],
				['concat', '; ', singleVoltageLabelExpr(['get', 'voltage4'] as ExpressionSpecification)],
				''
			]
		],
		''
	] as ExpressionSpecification;
}

function capacityTwoDecimalUnitExpr(step: number, unit: 'GW' | 'MW'): ExpressionSpecification {
	return [
		'let',
		'scaled',
		['round', ['/', ['var', 'c'], step]],
		[
			'let',
			'q',
			['floor', ['/', ['var', 'scaled'], 100]],
			'rem',
			['%', ['var', 'scaled'], 100],
			[
				'let',
				'd1',
				['floor', ['/', ['var', 'rem'], 10]],
				'd2',
				['%', ['var', 'rem'], 10],
				[
					'case',
					['==', ['var', 'rem'], 0],
					['concat', ['var', 'q'], ' ', unit],
					['==', ['var', 'd2'], 0],
					['concat', ['var', 'q'], '.', ['var', 'd1'], ' ', unit],
					['concat', ['var', 'q'], '.', ['var', 'd1'], ['var', 'd2'], ' ', unit]
				]
			]
		]
	] as unknown as ExpressionSpecification;
}

/** MapLibre v8 integer-arithmetic capacity formatter (`capacity` in Watts -> `GW`/`MW`/`kW`/`W`). */
export function capacityLabelExpression(prop = 'capacity'): ExpressionSpecification {
	return [
		'case',
		['has', prop],
		[
			'let',
			'c',
			['get', prop],
			[
				'case',
				['>=', ['var', 'c'], 1_000_000_000],
				capacityTwoDecimalUnitExpr(10_000_000, 'GW'),
				['>=', ['var', 'c'], 1_000_000],
				capacityTwoDecimalUnitExpr(10_000, 'MW'),
				['>=', ['var', 'c'], 1000],
				oneDecimalUnitExpr(['var', 'c'], 'kW'),
				['concat', ['round', ['var', 'c']], ' W']
			]
		],
		''
	] as unknown as ExpressionSpecification;
}
