import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	envPrefix: ['VITE_', 'PUBLIC_'],
	plugins: [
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
