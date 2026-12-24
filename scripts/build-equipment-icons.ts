#!/usr/bin/env node
// Generates subtle, monochrome symbolic equipment SVGs in icons/ using a single
// unified dark-graphite ink + soft translucent light halo palette that reads
// cleanly across light streets, satellite imagery, and dark basemaps.

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '../icons');

const GEAR_INK = '#27272a';
const SUPPORT_INK = '#3f3f46';
const HALO = '#f4f4f5';
const HALO_OPACITY = '0.85';

interface IconDef {
	name: string;
	width: number;
	height: number;
	render: () => string;
}

const STROKE_ATTRS = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

function wrapSvg(width: number, height: number, body: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${body}\n</svg>\n`;
}

function stroked(paths: string, ink: string, inkWidth: number, haloWidth: number): string {
	return [
		`  <g ${STROKE_ATTRS} stroke="${HALO}" stroke-opacity="${HALO_OPACITY}" stroke-width="${haloWidth}">${paths}</g>`,
		`  <g ${STROKE_ATTRS} stroke="${ink}" stroke-width="${inkWidth}">${paths}</g>`
	].join('\n');
}

const ICONS: readonly IconDef[] = [
	// Group 1 — Structural line supports (bare, plan-view, softer graphite)
	{
		name: 'tower',
		width: 14,
		height: 14,
		render: () =>
			stroked(
				'<rect x="3.25" y="3.25" width="7.5" height="7.5"/><path d="M3.25 3.25L10.75 10.75M10.75 3.25L3.25 10.75"/>',
				SUPPORT_INK,
				1.35,
				2.7
			)
	},
	{
		name: 'pole',
		width: 14,
		height: 14,
		render: () =>
			`  <circle cx="7" cy="7" r="4.2" fill="${HALO}" fill-opacity="${HALO_OPACITY}"/>\n  <circle cx="7" cy="7" r="3.1" fill="${SUPPORT_INK}"/>`
	},
	{
		name: 'portal',
		width: 20,
		height: 12,
		render: () =>
			[
				`  <g opacity="${HALO_OPACITY}">`,
				`    <path d="M4 6H16" ${STROKE_ATTRS} stroke="${HALO}" stroke-width="3.2"/>`,
				`    <circle cx="4" cy="6" r="3.2" fill="${HALO}"/>`,
				`    <circle cx="16" cy="6" r="3.2" fill="${HALO}"/>`,
				'  </g>',
				`  <path d="M4 6H16" ${STROKE_ATTRS} stroke="${SUPPORT_INK}" stroke-width="1.7"/>`,
				`  <circle cx="4" cy="6" r="2.2" fill="${SUPPORT_INK}"/>`,
				`  <circle cx="16" cy="6" r="2.2" fill="${SUPPORT_INK}"/>`
			].join('\n')
	},

	// Group 2 — Active electrical gear (unframed monochrome schematic symbols)
	{
		name: 'transformer',
		width: 22,
		height: 22,
		render: () =>
			stroked(
				'<circle cx="8" cy="11" r="4.6"/><circle cx="14" cy="11" r="4.6"/>',
				GEAR_INK,
				1.8,
				3.4
			)
	},
	{
		name: 'switch',
		width: 22,
		height: 22,
		render: () => {
			const lines = '<path d="M2.5 11H6.5M15.5 11H19.5M6.5 11L14.5 5.5"/>';
			return [
				`  <g opacity="${HALO_OPACITY}">`,
				`    <g ${STROKE_ATTRS} stroke="${HALO}" stroke-width="3.4">${lines}</g>`,
				`    <circle cx="6.5" cy="11" r="2.4" fill="${HALO}"/>`,
				`    <circle cx="15.5" cy="11" r="2.4" fill="${HALO}"/>`,
				'  </g>',
				`  <g ${STROKE_ATTRS} stroke="${GEAR_INK}" stroke-width="1.8">${lines}</g>`,
				`  <circle cx="6.5" cy="11" r="1.5" fill="${GEAR_INK}"/>`,
				`  <circle cx="15.5" cy="11" r="1.5" fill="${GEAR_INK}"/>`
			].join('\n');
		}
	},
	{
		name: 'disconnector',
		width: 22,
		height: 22,
		render: () => {
			const lines = '<path d="M2.5 11H6.5L14 5.5M15.5 7.2V14.8M15.5 11H19.5"/>';
			return [
				`  <g opacity="${HALO_OPACITY}">`,
				`    <g ${STROKE_ATTRS} stroke="${HALO}" stroke-width="3.4">${lines}</g>`,
				`    <circle cx="6.5" cy="11" r="2.3" fill="${HALO}"/>`,
				'  </g>',
				`  <g ${STROKE_ATTRS} stroke="${GEAR_INK}" stroke-width="1.8">${lines}</g>`,
				`  <circle cx="6.5" cy="11" r="1.45" fill="${GEAR_INK}"/>`
			].join('\n');
		}
	},
	{
		name: 'circuit_breaker',
		width: 20,
		height: 20,
		render: () =>
			stroked(
				'<path d="M2 10H5.5M14.5 10H18"/><rect x="5.5" y="5.5" width="9" height="9" rx="1.2"/>',
				GEAR_INK,
				1.8,
				3.3
			)
	},
	{
		name: 'converter',
		width: 22,
		height: 22,
		render: () => {
			const outer = '<rect x="2.5" y="2.5" width="17" height="17" rx="2.2"/>';
			const inner =
				'<path d="M18.5 3.5L3.5 18.5M5.2 8Q6.6 5.4 8 8T10.8 8M11.6 13.8H16.8M11.6 16.4H16.8"/>';
			return [
				`  <g ${STROKE_ATTRS} stroke="${HALO}" stroke-opacity="${HALO_OPACITY}" stroke-width="3.0">${outer}${inner}</g>`,
				`  <g ${STROKE_ATTRS} stroke="${GEAR_INK}" stroke-width="1.65">${outer}</g>`,
				`  <g ${STROKE_ATTRS} stroke="${GEAR_INK}" stroke-width="1.5">${inner}</g>`
			].join('\n');
		}
	},
	{
		name: 'compensator_capacitor',
		width: 22,
		height: 22,
		render: () =>
			stroked('<path d="M2.5 11H8.5M13.5 11H19.5M8.5 5V17M13.5 5V17"/>', GEAR_INK, 1.9, 3.4)
	},
	{
		name: 'compensator_reactor',
		width: 22,
		height: 22,
		render: () =>
			stroked(
				'<path d="M2.5 11H4.5A2.15 3.4 0 0 1 8.8 11A2.15 3.4 0 0 1 13.2 11A2.15 3.4 0 0 1 17.5 11H19.5"/>',
				GEAR_INK,
				1.8,
				3.4
			)
	},
	{
		name: 'compensator_active',
		width: 22,
		height: 22,
		render: () =>
			stroked(
				'<path d="M2.5 11H8.5M13.5 11H19.5M8.5 5.5V16.5M13.5 5.5V16.5M5.5 16.5L16.5 5.5M13 5.5H16.5V9"/>',
				GEAR_INK,
				1.75,
				3.3
			)
	}
];

for (const icon of ICONS) {
	const path = resolve(iconsDir, `${icon.name}.svg`);
	writeFileSync(path, wrapSvg(icon.width, icon.height, icon.render()));
}

console.log(`Generated ${ICONS.length} equipment SVGs in ${iconsDir}`);
