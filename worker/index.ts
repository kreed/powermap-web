// Cloudflare Worker with Static Assets edge router for powermap-web.
// - /*                               -> Static SvelteKit SPA, sprites, power-overlay.json (handled before Worker via run_worker_first)
// - /tiles/power/{z}/{x}/{y}         -> Tiered edge cache (SWR) -> Martin MVT tile backend via Cloudflare Tunnel
// - /tiles/raster/{z}/{x}/{y}[@2x].png -> Tiered edge cache (SWR) -> Martin server-side raster PNGs
// - /tiles/history.pmtiles           -> R2 Range requests (P1b time-lapse archive)

export interface Env {
	ASSETS: Fetcher;
	/** Optional Cloudflare Workers VPC Service binding to private Martin tile server */
	TILE_ORIGIN?: Fetcher;
	/** Fallback origin URL of the Martin tile server when TILE_ORIGIN VPC binding is not configured */
	TILE_ORIGIN_URL?: string;
	/** Optional R2 bucket for P1b power-history.pmtiles */
	HISTORY_BUCKET?: R2Bucket;
}

const VECTOR_TILE_PATH_RE = /^\/tiles\/power\/(\d+)\/(\d+)\/(\d+)(?:\.pbf)?$/;
const RASTER_TILE_PATH_RE = /^\/tiles\/raster\/(\d+)\/(\d+)\/(\d+)(@2x)?\.png$/;

function corsHeaders(extra: Record<string, string> = {}): Headers {
	const headers = new Headers(extra);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
	return headers;
}

const STALE_CACHE_SECONDS = 604800; // Keep tiles in edge cache for 7d to serve stale-while-revalidate / stale-if-error

function isRefreshRequested(request: Request, url: URL): boolean {
	if (url.searchParams.has('fresh')) return true;
	const cc = request.headers.get('Cache-Control')?.toLowerCase() ?? '';
	if (cc.includes('no-cache')) return true;
	const pragma = request.headers.get('Pragma')?.toLowerCase() ?? '';
	return pragma.includes('no-cache');
}

async function fetchOriginTile(
	env: Env,
	upstreamPath: string,
	method: string,
	acceptEncoding: string
): Promise<Response | null> {
	try {
		if (env.TILE_ORIGIN) {
			return await env.TILE_ORIGIN.fetch(`http://ohmsm-martin${upstreamPath}`, {
				method,
				headers: { 'Accept-Encoding': acceptEncoding }
			});
		}
		if (!env.TILE_ORIGIN_URL) {
			return null;
		}
		const originBase = env.TILE_ORIGIN_URL.replace(/\/$/, '');
		return await fetch(`${originBase}${upstreamPath}`, {
			method,
			headers: { 'Accept-Encoding': acceptEncoding },
			cf: { cacheTtl: 0 }
		});
	} catch {
		return null;
	}
}

function buildClientHeaders(
	sourceHeaders: Headers,
	cacheControl: string,
	cacheStatus: string
): Headers {
	const headers = new Headers(sourceHeaders);
	headers.delete('X-Cached-At');
	headers.set('Cache-Control', cacheControl);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Vary', 'Accept-Encoding');
	headers.set('X-Tile-Cache', cacheStatus);
	return headers;
}

function buildCacheableResponse(upstreamRes: Response, cachedAtMs: number): Response {
	const headers = new Headers(upstreamRes.headers);
	headers.set('Cache-Control', `public, s-maxage=${STALE_CACHE_SECONDS}`);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Vary', 'Accept-Encoding');
	headers.set('X-Cached-At', String(cachedAtMs));
	return new Response(upstreamRes.body, {
		status: upstreamRes.status,
		headers
	});
}

async function handleTileRequest(
	request: Request,
	env: Env,
	url: URL,
	ctx: ExecutionContext
): Promise<Response> {
	if (request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: corsHeaders() });
	}
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response('Method Not Allowed', { status: 405 });
	}

	let upstreamPath = url.pathname.replace(/^\/tiles/, '');
	let clientCacheControl =
		'public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=604800';
	let freshTtlSeconds = 21600;
	let allowRefresh = false;

	const vectorMatch = VECTOR_TILE_PATH_RE.exec(url.pathname);
	const rasterMatch = vectorMatch ? null : RASTER_TILE_PATH_RE.exec(url.pathname);
	if (vectorMatch) {
		const z = Number(vectorMatch[1]);
		if (z > 14) {
			return new Response(null, { status: 204, headers: corsHeaders() });
		}
		upstreamPath = `/power/${vectorMatch[1]}/${vectorMatch[2]}/${vectorMatch[3]}`;
		if (z >= 6) {
			clientCacheControl =
				'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800';
			freshTtlSeconds = 3600;
			allowRefresh = true;
		}
	} else if (rasterMatch) {
		const z = Number(rasterMatch[1]);
		if (z > 18) {
			return new Response(null, { status: 204, headers: corsHeaders() });
		}
		const scale = rasterMatch[4] ?? '';
		upstreamPath = `/style/power/${rasterMatch[1]}/${rasterMatch[2]}/${rasterMatch[3]}${scale}.png`;
		if (z >= 6) {
			clientCacheControl =
				'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800';
			freshTtlSeconds = 3600;
			allowRefresh = true;
		}
	} else if (url.pathname.startsWith('/tiles/raster/')) {
		return new Response('Not Found', { status: 404, headers: corsHeaders() });
	}

	const cache = caches.default;
	const cacheKey = new Request(`${url.origin}${url.pathname}`, { method: 'GET' });
	const acceptEncoding = request.headers.get('Accept-Encoding') || 'gzip';
	const refresh = allowRefresh && isRefreshRequested(request, url);

	if (!refresh) {
		const cached = await cache.match(cacheKey);
		if (cached) {
			const cachedAt = Number(cached.headers.get('X-Cached-At') ?? 0);
			const ageSeconds = cachedAt > 0 ? (Date.now() - cachedAt) / 1000 : Number.POSITIVE_INFINITY;
			const isFresh = ageSeconds < freshTtlSeconds;

			if (!isFresh) {
				// True edge stale-while-revalidate & stale-if-error: serve stale immediately and
				// refresh in the background; failed/5xx origin responses leave the stale entry intact.
				ctx.waitUntil(
					(async () => {
						const bgRes = await fetchOriginTile(env, upstreamPath, 'GET', 'gzip');
						if (bgRes?.ok) {
							await cache.put(cacheKey, buildCacheableResponse(bgRes, Date.now()));
						}
					})()
				);
			}

			return new Response(request.method === 'HEAD' ? null : cached.body, {
				status: cached.status,
				headers: buildClientHeaders(cached.headers, clientCacheControl, isFresh ? 'HIT' : 'STALE')
			});
		}
	}

	const upstreamRes = await fetchOriginTile(env, upstreamPath, request.method, acceptEncoding);
	if (!upstreamRes) {
		return new Response('Tile origin unavailable', {
			status: 503,
			headers: corsHeaders({ 'Cache-Control': 'no-store', 'X-Tile-Cache': 'ERROR' })
		});
	}

	if (!upstreamRes.ok) {
		return new Response(upstreamRes.body, {
			status: upstreamRes.status,
			headers: buildClientHeaders(
				upstreamRes.headers,
				'no-store',
				refresh ? 'REFRESH-ERROR' : 'ERROR'
			)
		});
	}

	const now = Date.now();
	if (request.method === 'GET') {
		const cacheable = buildCacheableResponse(upstreamRes.clone(), now);
		ctx.waitUntil(cache.put(cacheKey, cacheable));
	}

	return new Response(upstreamRes.body, {
		status: upstreamRes.status,
		headers: buildClientHeaders(
			upstreamRes.headers,
			clientCacheControl,
			refresh ? 'REFRESH' : 'MISS'
		)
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
	if (request.method === 'HEAD') {
		const head = await env.HISTORY_BUCKET.head('power-history.pmtiles');
		if (!head) {
			return new Response(null, { status: 404, headers: corsHeaders() });
		}
		return new Response(null, {
			status: 200,
			headers: corsHeaders({
				'Accept-Ranges': 'bytes',
				'Content-Type': 'application/vnd.pmtiles',
				'Content-Length': String(head.size),
				'Cache-Control': 'public, max-age=3600, s-maxage=86400',
				ETag: head.httpEtag
			})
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
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === '/api/geo') {
			return handleGeoRequest(request);
		}
		if (url.pathname === '/tiles/history.pmtiles') {
			return handleHistoryPmtiles(request, env);
		}
		if (url.pathname.startsWith('/tiles/power') || url.pathname.startsWith('/tiles/raster/')) {
			return handleTileRequest(request, env, url, ctx);
		}

		return env.ASSETS.fetch(request);
	}
} satisfies ExportedHandler<Env>;
