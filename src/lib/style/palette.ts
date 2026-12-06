// Single source of truth for powermap cartography (shared by MapLibre web & JOSM overlay).

export interface VoltageTier {
	/** Minimum voltage in Volts (inclusive) for step/range styling and JOSM layers */
	minVolts: number;
	/** Exact voltage values (in Volts) mapped to this color in MapLibre match expressions */
	voltages: number[];
	color: string;
	label: string;
	josmMinZoom: number;
	josmWidth: number;
}

export const MISSING_VOLTAGE_COLOR = '#9ca3af';
export const UNKNOWN_VOLTAGE_COLOR = '#9ca3af';
export const HVDC_COLOR = '#00e5ff';

export const VOLTAGE_TIERS: VoltageTier[] = [
	{
		minVolts: 20000,
		voltages: [35000, 34500, 33000, 25000, 22000, 20000],
		color: '#7e492d',
		label: '20–35 kV',
		josmMinZoom: 9,
		josmWidth: 2
	},
	{
		minVolts: 45000,
		voltages: [60000, 55000, 50000, 46000],
		color: '#818e38',
		label: '46–60 kV',
		josmMinZoom: 6,
		josmWidth: 2.5
	},
	{
		minVolts: 63000,
		voltages: [72000, 70000, 69000, 66000, 65000, 63000],
		color: '#4eb265',
		label: '63–72 kV',
		josmMinZoom: 6,
		josmWidth: 2.5
	},
	{
		minVolts: 77000,
		voltages: [125000, 120000, 115000, 113000, 110000, 100000, 90000, 77000],
		color: '#7bafde',
		label: '77–125 kV',
		josmMinZoom: 5,
		josmWidth: 3
	},
	{
		minVolts: 130000,
		voltages: [161000, 154000, 150000, 144000, 138000, 132000, 130000],
		color: '#1965b0',
		label: '130–161 kV',
		josmMinZoom: 4,
		josmWidth: 3.5
	},
	{
		minVolts: 170000,
		voltages: [220000, 187000, 170000],
		color: '#cd4938',
		label: '170–220 kV',
		josmMinZoom: 3,
		josmWidth: 3.5
	},
	{
		minVolts: 225000,
		voltages: [240000, 230000, 225000],
		color: '#f1932d',
		label: '225–240 kV',
		josmMinZoom: 3,
		josmWidth: 4
	},
	{
		minVolts: 275000,
		voltages: [287000, 275000],
		color: '#e8601c',
		label: '275–287 kV',
		josmMinZoom: 3,
		josmWidth: 4
	},
	{
		minVolts: 300000,
		voltages: [345000, 330000, 315000, 300000],
		color: '#c23e61',
		label: '300–345 kV',
		josmMinZoom: 0,
		josmWidth: 4.5
	},
	{
		minVolts: 350000,
		voltages: [380000, 360000, 350000],
		color: '#cb87a1',
		label: '350–380 kV',
		josmMinZoom: 0,
		josmWidth: 4.5
	},
	{
		minVolts: 400000,
		voltages: [440000, 420000, 400000],
		color: '#a1a442',
		label: '400–440 kV',
		josmMinZoom: 0,
		josmWidth: 4.5
	},
	{
		minVolts: 450000,
		voltages: [525000, 500000, 450000],
		color: '#563389',
		label: '450–525 kV',
		josmMinZoom: 0,
		josmWidth: 5
	},
	{
		minVolts: 660000,
		voltages: [735000, 660000],
		color: '#d659b7',
		label: '660–735 kV',
		josmMinZoom: 0,
		josmWidth: 5
	},
	{
		minVolts: 750000,
		voltages: [765000, 750000],
		color: '#c640d9',
		label: '750–765 kV',
		josmMinZoom: 0,
		josmWidth: 5.5
	},
	{
		minVolts: 800000,
		voltages: [800000],
		color: '#882e72',
		label: '800 kV',
		josmMinZoom: 0,
		josmWidth: 5.5
	},
	{
		minVolts: 1000000,
		voltages: [1000000],
		color: '#d07b87',
		label: '1000+ kV',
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

export const SUBSTATION_FILL_COLORS: Record<string, { fill: string; outline: string }> = {
	transmission: { fill: '#c73030', outline: '#c73030' },
	distribution: { fill: '#6e97b8', outline: '#6e97b8' },
	minor_distribution: { fill: '#7a7a85', outline: '#b8b8c4' },
	converter: { fill: '#4e01b5', outline: '#8b5cf6' },
	generation: { fill: '#2979ff', outline: '#2979ff' },
	traction: { fill: '#a8b596', outline: '#a8b596' },
	industrial: { fill: '#eab308', outline: '#eab308' }
};

/**
 * Builds a MapLibre `case` + `step` color expression for a given voltage property name.
 * Uses `step` so non-standard voltages (e.g. 135 kV or 500 kV) still map smoothly to their band.
 */
export function voltageColorExpression(voltageProperty: string | string[]): unknown[] {
	const props = Array.isArray(voltageProperty) ? voltageProperty : [voltageProperty];
	const valueExpr: unknown[] = ['coalesce', ...props.map((p) => ['get', p]), 0];
	const stepExpr: unknown[] = ['step', valueExpr, MISSING_VOLTAGE_COLOR];
	for (const tier of VOLTAGE_TIERS) {
		stepExpr.push(tier.minVolts, tier.color);
	}
	return ['case', ['==', ['get', 'is_dc'], true], HVDC_COLOR, stepExpr];
}
