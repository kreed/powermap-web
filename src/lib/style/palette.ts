// Single source of truth for powermap cartography (shared by web map and raster overlay).

export type VoltageGroup = 'transmission' | 'subtransmission' | 'distribution';

export interface VoltageTier {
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
