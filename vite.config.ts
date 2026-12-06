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
		proxy: {
			// By default, proxy /tiles/* to https://power.kreed.org so local dev works out of the box.
			// Set DEV_MARTIN_URL=http://localhost:3000 to develop against a local Martin instance.
			'/tiles': process.env.DEV_MARTIN_URL
				? {
						target: process.env.DEV_MARTIN_URL,
						changeOrigin: true,
						rewrite: (path) => path.replace(/^\/tiles/, '')
					}
				: {
						target: 'https://power.kreed.org',
						changeOrigin: true
					}
		}
	}
});
