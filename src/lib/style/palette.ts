// Single source of truth for powermap cartography (shared by MapLibre web & JOSM overlay).

export type VoltageGroup = 'transmission' | 'subtransmission' | 'distribution';

export interface VoltageTier {
	/** Minimum voltage in Volts (inclusive) for step/range styling and JOSM layers */
	minVolts: number;
	/** Exact voltage values (in Volts) mapped to this color in MapLibre match expressions */
	voltages: number[];
	color: string;
	label: string;
	group: VoltageGroup;
	josmMinZoom: number;
	josmWidth: number;
}

export const VOLTAGE_GROUPS: ReadonlyArray<{ id: VoltageGroup; label: string }> = [
	{ id: 'transmission', label: 'Transmission' },
	{ id: 'subtransmission', label: 'Subtransmission' },
	{ id: 'distribution', label: 'Distribution' }
];

export const MISSING_VOLTAGE_COLOR = '#9ca3af';
export const HVDC_COLORS = {
	light: '#18181b',
	dark: '#f8fafc'
} as const;
/** Default HVDC color for dark/satellite overlays (e.g. JOSM imagery). */
export const HVDC_COLOR = HVDC_COLORS.dark;

export const SOLAR_POLYGON_COLORS = {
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
		minVolts: 20000,
		voltages: [35000, 34500, 33000, 25000, 22000, 20000],
		color: '#7e492d',
		label: '20–35 kV',
		group: 'distribution',
		josmMinZoom: 12,
		josmWidth: 2
	},
	{
		minVolts: 40000,
		voltages: [60000, 55000, 50000, 46000, 45000, 44000, 40000],
		color: '#818e38',
		label: '40–60 kV',
		group: 'subtransmission',
		josmMinZoom: 5,
		josmWidth: 2.5
	},
	{
		minVolts: 63000,
		voltages: [72000, 70000, 69000, 66000, 65000, 63000],
		color: '#4eb265',
		label: '63–72 kV',
		group: 'subtransmission',
		josmMinZoom: 5,
		josmWidth: 2.5
	},
	{
		minVolts: 77000,
		voltages: [125000, 120000, 115000, 113000, 110000, 100000, 90000, 88000, 77000],
		color: '#7bafde',
		label: '77–125 kV',
		group: 'subtransmission',
		josmMinZoom: 5,
		josmWidth: 3
	},
	{
		minVolts: 130000,
		voltages: [145000, 144000, 138000, 132000, 130000],
		color: '#1965b0',
		label: '130–145 kV',
		group: 'subtransmission',
		josmMinZoom: 5,
		josmWidth: 3.5
	},
	{
		minVolts: 150000,
		voltages: [187000, 170000, 161000, 154000, 150000],
		color: '#0f8b8d',
		label: '150–187 kV',
		group: 'subtransmission',
		josmMinZoom: 5,
		josmWidth: 3.5
	},
	{
		minVolts: 200000,
		voltages: [240000, 230000, 225000, 220000, 200000],
		color: '#f1932d',
		label: '200–240 kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 4
	},
	{
		minVolts: 275000,
		voltages: [345000, 330000, 315000, 300000, 287000, 275000],
		color: '#c23e61',
		label: '275–345 kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 4.5
	},
	{
		minVolts: 360000,
		voltages: [440000, 420000, 400000, 380000, 360000],
		color: '#931f6d',
		label: '380–440 kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 4.5
	},
	{
		minVolts: 450000,
		voltages: [525000, 500000],
		color: '#563389',
		label: '500–525 kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 5
	},
	{
		minVolts: 660000,
		voltages: [800000, 765000, 750000, 735000],
		color: '#f040d0',
		label: '735–800 kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 5.5
	},
	{
		minVolts: 1000000,
		voltages: [1000000],
		color: '#fb7185',
		label: '1000+ kV',
		group: 'transmission',
		josmMinZoom: 0,
		josmWidth: 6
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
 * Builds a MapLibre `case` + `step` color expression for a given voltage property name.
 * Uses `step` so non-standard voltages (e.g. 135 kV or 500 kV) still map smoothly to their band.
 */
export function voltageColorExpression(
	voltageProperty: string | string[],
	isDarkBg = false,
	dcProperty = 'is_dc'
): unknown[] {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	const valueExpr: unknown[] = ['coalesce', ...props.map((p) => ['get', p]), 0];
	const stepExpr: unknown[] = ['step', valueExpr, MISSING_VOLTAGE_COLOR];
	for (const tier of VOLTAGE_TIERS) {
		stepExpr.push(tier.minVolts, tier.color);
	}
	const hvdcColor = isDarkBg ? HVDC_COLORS.dark : HVDC_COLORS.light;
	return ['case', ['==', ['get', dcProperty], true], hvdcColor, stepExpr];
}
