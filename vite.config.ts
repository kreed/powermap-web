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
			// In local dev, forward /tiles/power/* to local Martin on :3000
			'/tiles': {
				target: process.env.DEV_MARTIN_URL || 'http://localhost:3000',
				changeOrigin: true,
				rewrite: (path) => path.replace(/^\/tiles/, '')
			}
		}
	}
});
