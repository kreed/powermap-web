import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';
import {
	EARTH_CIRCUMFERENCE_M_PER_PX,
	EQUIPMENT_ICON_SIZE_STOPS,
	OVERHEAD_CASING_IDS,
	OVERHEAD_LINE_IDS
} from './power-layers.js';

export const OVERHEAD_PARALLAX_HEIGHT_M = 8;
export const PARALLAX_LEG_BASE_PX = 36;
export const PORTAL_NODE_HALF_SPAN_PX = 6;

/** Registers procedural parallax leg/truss/dropper/footing canvas images onto `map`. */
export function registerParallaxSprites(map: MapLibreMap): void {
	if (typeof document === 'undefined') return;

	if (!map.hasImage('power:parallax_leg')) {
		const w = 16;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
			ctx.fillRect(4, 0, 8, h);
			const grad = ctx.createLinearGradient(0, 0, 0, h);
			grad.addColorStop(0, '#52525b');
			grad.addColorStop(1, '#27272a');
			ctx.fillStyle = grad;
			ctx.fillRect(6, 0, 4, h);
			map.addImage('power:parallax_leg', ctx.getImageData(0, 0, w, h), { pixelRatio: 2 });
		}
	}

	if (!map.hasImage('power:parallax_tower_leg')) {
		const w = 32;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			const drawTruss = (strokeStyle: string, lineWidth: number) => {
				ctx.strokeStyle = strokeStyle;
				ctx.lineWidth = lineWidth;
				ctx.lineCap = 'round';
				ctx.lineJoin = 'round';
				ctx.beginPath();
				ctx.moveTo(13, 1);
				ctx.lineTo(7, h - 1);
				ctx.moveTo(19, 1);
				ctx.lineTo(25, h - 1);
				ctx.moveTo(13, 4);
				ctx.lineTo(22, 36);
				ctx.moveTo(19, 4);
				ctx.lineTo(10, 36);
				ctx.moveTo(10, 36);
				ctx.lineTo(24, h - 3);
				ctx.moveTo(22, 36);
				ctx.lineTo(8, h - 3);
				ctx.stroke();
			};
			drawTruss('rgba(244, 244, 245, 0.8)', 4.2);
			drawTruss('#3f3f46', 2.0);
			map.addImage('power:parallax_tower_leg', ctx.getImageData(0, 0, w, h), { pixelRatio: 2 });
		}
	}

	if (!map.hasImage('power:parallax_dropper')) {
		const w = 16;
		const h = 72;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(6, 0, 4, h);
			map.addImage('power:parallax_dropper', ctx.getImageData(0, 0, w, h), {
				pixelRatio: 2,
				sdf: true
			});
		}
	}

	if (!map.hasImage('power:parallax_portal_base')) {
		const w = 40;
		const h = 24;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			for (const cx of [8, 32]) {
				ctx.beginPath();
				ctx.arc(cx, 12, 6.4, 0, Math.PI * 2);
				ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
				ctx.fill();
				ctx.beginPath();
				ctx.arc(cx, 12, 4.4, 0, Math.PI * 2);
				ctx.fillStyle = '#3f3f46';
				ctx.fill();
			}
			map.addImage('power:parallax_portal_base', ctx.getImageData(0, 0, w, h), {
				pixelRatio: 2
			});
		}
	}
}

function evaluateLinearStops(stops: ReadonlyArray<readonly [number, number]>, x: number): number {
	if (x <= stops[0][0]) return stops[0][1];
	for (let i = 1; i < stops.length; i++) {
		const [x0, y0] = stops[i - 1];
		const [x1, y1] = stops[i];
		if (x <= x1) {
			return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
		}
	}
	return stops[stops.length - 1][1];
}

function portalNodeLegOffsetExpression(
	radiusPx: number,
	bearingDeg: number,
	sign: -1 | 1
): ExpressionSpecification {
	const bearingNorm = ((bearingDeg % 180) + 180) % 180;
	const phiExpr: ExpressionSpecification = [
		'%',
		['+', ['coalesce', ['get', 'angle'], 0], 360 - bearingNorm],
		180
	];
	const stops: unknown[] = [];
	for (let deg = 0; deg <= 180; deg += 15) {
		const rad = (deg * Math.PI) / 180;
		const ox = Math.round(sign * radiusPx * Math.cos(rad) * 100) / 100;
		const oy = Math.round(sign * radiusPx * Math.sin(rad) * 100) / 100;
		stops.push(deg, ['literal', [ox, oy]]);
	}
	return ['interpolate', ['linear'], phiExpr, ...stops] as ExpressionSpecification;
}

interface ParallaxAppliedState {
	sentinel: unknown;
	groundTranslateY: number;
	shadowOpacity: number;
	spanOpacity: number;
	legSize: number;
	portalLegRadius: number;
	bearingDeg: number;
}

const parallaxStateByMap = new WeakMap<MapLibreMap, Map<string, ParallaxAppliedState>>();

export function updatePowerParallax(map: MapLibreMap, idPrefix = ''): void {
	syncPowerParallax(map, OVERHEAD_LINE_IDS, idPrefix);
}

/**
 * Applies pitch-driven 3D elevation parallax to overhead power lines, portal crossbars, and
 * tower/pole heads while stretching vertical portal legs and tower/pole masts from their
 * ground footings up to the lifted overhead plane.
 */
export function syncPowerParallax(
	map: MapLibreMap,
	overheadLineLayerIds: readonly string[],
	idPrefix = ''
): void {
	const sentinel = map.getLayer(`${idPrefix}line_overhead_shadow`);
	if (!sentinel) return;

	const pitchDeg = map.getPitch();
	const zoom = map.getZoom();
	const zoomFactor = Math.max(0, Math.min(1, (zoom - 14.5) / 1.5));

	let groundTranslateY = 0;
	let shadowOpacity = 0;
	let spanOpacity = 0;

	if (pitchDeg > 0.1 && zoomFactor > 0) {
		const pitchRad = (pitchDeg * Math.PI) / 180;
		const latRad = (map.getCenter().lat * Math.PI) / 180;
		const metersPerPx =
			(EARTH_CIRCUMFERENCE_M_PER_PX * Math.max(0.1, Math.cos(latRad))) / 2 ** zoom;
		const rawLift = (OVERHEAD_PARALLAX_HEIGHT_M / metersPerPx) * Math.tan(pitchRad) * zoomFactor;
		groundTranslateY = -Math.round(Math.min(36, rawLift) * 4) / 4;
		shadowOpacity = Math.round(Math.min(0.28, (pitchDeg / 35) * 0.28) * zoomFactor * 200) / 200;
		spanOpacity =
			Math.round(Math.min(1, Math.max(0, (pitchDeg - 2) / 12)) * zoomFactor * 200) / 200;
	}

	const liftPx = Math.abs(groundTranslateY);
	const legSize = liftPx > 0.5 ? Math.round((liftPx / PARALLAX_LEG_BASE_PX) * 50) / 50 : 0.01;
	const equipSize = evaluateLinearStops(EQUIPMENT_ICON_SIZE_STOPS, zoom);
	const portalLegRadius =
		spanOpacity > 0 && legSize > 0.01
			? Math.round(((PORTAL_NODE_HALF_SPAN_PX * equipSize) / legSize) * 100) / 100
			: 0;
	const bearingDeg =
		spanOpacity > 0 ? Math.round((((map.getBearing() % 180) + 180) % 180) * 2) / 2 : 0;

	let byPrefix = parallaxStateByMap.get(map);
	if (!byPrefix) {
		byPrefix = new Map();
		parallaxStateByMap.set(map, byPrefix);
	}
	const prev = byPrefix.get(idPrefix);
	const next: ParallaxAppliedState = {
		sentinel,
		groundTranslateY,
		shadowOpacity,
		spanOpacity,
		legSize,
		portalLegRadius,
		bearingDeg
	};

	if (
		prev &&
		prev.sentinel === sentinel &&
		prev.groundTranslateY === groundTranslateY &&
		prev.shadowOpacity === shadowOpacity &&
		prev.spanOpacity === spanOpacity &&
		prev.legSize === legSize &&
		prev.portalLegRadius === portalLegRadius &&
		prev.bearingDeg === bearingDeg
	) {
		return;
	}
	if (
		(!prev || prev.sentinel !== sentinel) &&
		groundTranslateY === 0 &&
		shadowOpacity === 0 &&
		spanOpacity === 0 &&
		legSize === 0.01 &&
		portalLegRadius === 0 &&
		bearingDeg === 0
	) {
		byPrefix.set(idPrefix, next);
		return;
	}

	const prevValid = prev && prev.sentinel === sentinel ? prev : null;
	const translateChanged = !prevValid || prevValid.groundTranslateY !== groundTranslateY;
	const spanChanged = !prevValid || prevValid.spanOpacity !== spanOpacity;
	const legSizeChanged = !prevValid || prevValid.legSize !== legSize;
	const shadowChanged = !prevValid || prevValid.shadowOpacity !== shadowOpacity;
	const portalOffsetChanged =
		!prevValid ||
		prevValid.portalLegRadius !== portalLegRadius ||
		prevValid.bearingDeg !== bearingDeg;
	byPrefix.set(idPrefix, next);

	if (translateChanged) {
		const translate: [number, number] = [0, groundTranslateY];
		for (const baseId of [
			...overheadLineLayerIds,
			...OVERHEAD_CASING_IDS,
			'line_portal_casing',
			'line_portal',
			'line_construction'
		]) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'line-translate', translate);
		}
		const labelId = `${idPrefix}line_label`;
		if (map.getLayer(labelId)) map.setPaintProperty(labelId, 'text-translate', translate);
		for (const baseId of ['support_symbols', 'equipment_symbols_overhead'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'icon-translate', translate);
		}
		for (const baseId of ['line_junction_overhead', 'portal_post_top'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'circle-translate', translate);
		}
	}

	if (spanChanged) {
		for (const [baseId, factor] of [
			['portal_post_top', 1],
			['support_base', 0.85]
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setPaintProperty(layerId, 'circle-opacity', spanOpacity * factor);
				map.setPaintProperty(layerId, 'circle-stroke-opacity', spanOpacity * factor);
			}
		}
		const portalNodeBaseId = `${idPrefix}portal_node_base`;
		if (map.getLayer(portalNodeBaseId)) {
			map.setPaintProperty(portalNodeBaseId, 'icon-opacity', spanOpacity);
		}
	}

	if (legSizeChanged || spanChanged) {
		for (const baseId of [
			'portal_post_leg',
			'portal_node_leg_a',
			'portal_node_leg_b',
			'support_mast',
			'equipment_dropper',
			'line_junction_riser'
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (!map.getLayer(layerId)) continue;
			if (legSizeChanged) map.setLayoutProperty(layerId, 'icon-size', legSize);
			if (spanChanged) map.setPaintProperty(layerId, 'icon-opacity', spanOpacity);
		}
	}

	if (portalOffsetChanged && portalLegRadius > 0) {
		for (const [baseId, sign] of [
			['portal_node_leg_a', -1],
			['portal_node_leg_b', 1]
		] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) {
				map.setLayoutProperty(
					layerId,
					'icon-offset',
					portalNodeLegOffsetExpression(portalLegRadius, bearingDeg, sign)
				);
			}
		}
	}

	if (shadowChanged) {
		for (const baseId of ['line_overhead_shadow', 'line_portal_shadow'] as const) {
			const layerId = `${idPrefix}${baseId}`;
			if (map.getLayer(layerId)) map.setPaintProperty(layerId, 'line-opacity', shadowOpacity);
		}
	}
}
