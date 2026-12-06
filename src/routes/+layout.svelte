<script lang="ts">
import '../app.css';
import { Info, Map as MapIcon, Zap } from '@lucide/svelte';
import { ModeWatcher } from 'mode-watcher';
import { page } from '$app/state';

let { children } = $props();
</script>

<ModeWatcher defaultMode="dark" />

<div class="flex h-screen w-screen flex-col overflow-hidden bg-neutral-950 text-neutral-100">
	<header
		class="z-20 flex h-11 shrink-0 items-center justify-between border-b border-neutral-800 bg-neutral-950/90 px-4 backdrop-blur"
	>
		<a
			href="/"
			aria-label="ohmsm"
			title="ohmsm — OpenStreetMap High Voltage"
			class="flex items-center gap-2 font-semibold tracking-tight text-neutral-100"
		>
			<Zap class="h-4 w-4 text-amber-400" aria-hidden="true" />
			<span aria-hidden="true">ΩSM</span>
			<span class="hidden text-xs font-normal text-neutral-400 sm:inline">
				OpenStreetMap High Voltage
			</span>
		</a>

		<nav class="flex items-center gap-1 text-sm">
			<a
				href="/"
				class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname === '/'
					? 'bg-neutral-800 text-white'
					: 'text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200'}"
			>
				<MapIcon class="h-3.5 w-3.5" />
				Map
			</a>
			<a
				href="/about"
				class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname === '/about'
					? 'bg-neutral-800 text-white'
					: 'text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200'}"
			>
				<Info class="h-3.5 w-3.5" />
				About
			</a>
		</nav>
	</header>

	<main class="relative min-h-0 flex-1">
		{@render children()}
	</main>
</div>
