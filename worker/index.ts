// Cloudflare Worker with Static Assets edge router for powermap-web.
// - /*                     -> Static SvelteKit SPA, sprites, josm-power-overlay.json (handled before Worker via run_worker_first)
// - /tiles/power/{z}/{x}/{y} -> Tiered edge cache (SWR) -> Martin tile backend via Cloudflare Tunnel
// - /tiles/history.pmtiles   -> R2 Range requests (P1b time-lapse archive)

export interface Env {
	ASSETS: Fetcher;
	/** Origin URL of the Martin tile server (e.g. https://origin.ohmsm.org) */
	TILE_ORIGIN_URL: string;
	/** Optional R2 bucket for P1b power-history.pmtiles */
	HISTORY_BUCKET?: R2Bucket;
}

const TILE_PATH_RE = /^\/tiles\/power\/(\d+)\/(\d+)\/(\d+)(?:\.pbf)?$/;

function corsHeaders(extra: Record<string, string> = {}): Headers {
	const headers = new Headers(extra);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
	return headers;
}

async function handleTileRequest(request: Request, env: Env, url: URL): Promise<Response> {
	if (request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: corsHeaders() });
	}
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response('Method Not Allowed', { status: 405 });
	}

	const originBase = env.TILE_ORIGIN_URL.replace(/\/$/, '');
	let upstreamPath = url.pathname.replace(/^\/tiles/, '');
	let cacheControl = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
	let edgeTtl = 3600;

	const match = TILE_PATH_RE.exec(url.pathname);
	if (match) {
		const z = Number(match[1]);
		if (z > 14) {
			return new Response(null, { status: 204, headers: corsHeaders() });
		}
		upstreamPath = `/power/${match[1]}/${match[2]}/${match[3]}`;
		if (z >= 6) {
			cacheControl = 'public, max-age=60, s-maxage=60, stale-while-revalidate=3600';
			edgeTtl = 60;
		}
	}

	const upstreamUrl = `${originBase}${upstreamPath}`;
	const upstreamRes = await fetch(upstreamUrl, {
		method: request.method,
		headers: {
			'Accept-Encoding': request.headers.get('Accept-Encoding') || 'gzip'
		},
		cf: {
			cacheEverything: true,
			cacheTtlByStatus: {
				'200-204': edgeTtl,
				'404': 30,
				'500-599': 0
			}
		}
	});

	const headers = new Headers(upstreamRes.headers);
	headers.set('Cache-Control', upstreamRes.ok ? cacheControl : 'no-store');
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Vary', 'Accept-Encoding');
	return new Response(upstreamRes.body, {
		status: upstreamRes.status,
		headers
	});
}

function handleGeoRequest(request: Request): Response {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response('Method Not Allowed', { status: 405 });
	}
	const cf = (request as Request & { cf?: IncomingRequestCfProperties }).cf;
	const payload = {
		country: typeof cf?.country === 'string' ? cf.country : null,
		latitude: cf?.latitude ?? null,
		longitude: cf?.longitude ?? null
	};
	return new Response(JSON.stringify(payload), {
		status: 200,
		headers: corsHeaders({
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'no-store'
		})
	});
}

async function handleHistoryPmtiles(request: Request, env: Env): Promise<Response> {
	if (!env.HISTORY_BUCKET) {
		return new Response('History archive not configured', { status: 404 });
	}
	if (request.method === 'OPTIONS') {
		return new Response(null, {
			status: 204,
			headers: corsHeaders({ 'Access-Control-Allow-Headers': 'Range' })
		});
	}

	const rangeHeader = request.headers.get('Range');
	const obj = await env.HISTORY_BUCKET.get('power-history.pmtiles', {
		range: request.headers
	});
	if (!obj) {
		return new Response('Not Found', { status: 404 });
	}

	const headers = corsHeaders({
		'Accept-Ranges': 'bytes',
		'Content-Type': 'application/vnd.pmtiles',
		'Cache-Control': 'public, max-age=3600, s-maxage=86400',
		ETag: obj.httpEtag
	});

	if (rangeHeader && obj.range && 'offset' in obj.range && 'length' in obj.range) {
		const start = obj.range.offset;
		const end = start + obj.range.length - 1;
		headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
		headers.set('Content-Length', String(obj.range.length));
		return new Response(obj.body, { status: 206, headers });
	}

	headers.set('Content-Length', String(obj.size));
	return new Response(obj.body, { status: 200, headers });
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === '/api/geo') {
			return handleGeoRequest(request);
		}
		if (url.pathname === '/tiles/history.pmtiles') {
			return handleHistoryPmtiles(request, env);
		}
		if (url.pathname.startsWith('/tiles/power')) {
			return handleTileRequest(request, env, url);
		}

		return env.ASSETS.fetch(request);
	}
} satisfies ExportedHandler<Env>;
