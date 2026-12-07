import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);

function tag2linkRefsPlugin(): Plugin {
	const virtualId = 'virtual:tag2link-refs';
	const resolvedId = `\0${virtualId}`;
	const rankScore: Record<string, number> = { preferred: 3, normal: 2, deprecated: 0 };

	return {
		name: 'tag2link-refs',
		resolveId(id) {
			return id === virtualId ? resolvedId : undefined;
		},
		load(id) {
			if (id !== resolvedId) return undefined;
			const raw = readFileSync(require.resolve('tag2link/index.json'), 'utf8');
			const entries = JSON.parse(raw) as {
				key: string;
				url: string;
				source?: string;
				rank?: string;
			}[];
			const best = new Map<string, { url: string; score: number }>();
			for (const entry of entries) {
				if (!entry.key.startsWith('Key:ref:')) continue;
				const score =
					(rankScore[entry.rank ?? 'normal'] ?? 1) + (entry.source === 'wikidata:P1630' ? 0.5 : 0);
				if (score < 1) continue;
				const suffix = entry.key.slice('Key:ref:'.length);
				const prev = best.get(suffix);
				if (!prev || score > prev.score) {
					best.set(suffix, { url: entry.url, score });
				}
			}
			const templates = Object.fromEntries(
				Array.from(best.entries())
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([k, v]) => [k, v.url])
			);
			return `export default ${JSON.stringify(templates)};`;
		}
	};
}

export default defineConfig({
	envPrefix: ['VITE_', 'PUBLIC_'],
	plugins: [
		tag2linkRefsPlugin(),
		tailwindcss(),
		sveltekit({
			alias: {
				$lib: 'src/lib'
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: 'index.html'
			})
		})
	],
	build: {
		rolldownOptions: {
			output: {
				codeSplitting: {
					groups: [
						{
							name: 'maplibre',
							test: /node_modules\/maplibre-gl\//
						}
					]
				}
			}
		}
	},
	server: {
		port: 5173,
		allowedHosts: ['.ts.net'],
		proxy: {
			// By default, proxy /tiles/* to https://ohmsm.org so local dev works out of the box.
			// Set DEV_TILES_URL=http://localhost:3000 to develop against a local tile server.
			'/tiles': process.env.DEV_TILES_URL
				? {
						target: process.env.DEV_TILES_URL,
						changeOrigin: true,
						rewrite: (path) => path.replace(/^\/tiles/, '')
					}
				: {
						target: 'https://ohmsm.org',
						changeOrigin: true
					},
			'/api/geo': {
				target: 'https://ohmsm.org',
				changeOrigin: true
			}
		}
	}
});
