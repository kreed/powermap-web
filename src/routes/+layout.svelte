<script lang="ts">
import '../app.css';
import { History, Info, Map as MapIcon, Monitor, Moon, Pencil, Sun, Zap } from '@lucide/svelte';
import { ModeWatcher, setMode, userPrefersMode } from 'mode-watcher';
import { page } from '$app/state';

let { children } = $props();

const themeOptions = [
	{ id: 'light', label: 'Light theme', icon: Sun },
	{ id: 'dark', label: 'Dark theme', icon: Moon },
	{ id: 'system', label: 'System theme', icon: Monitor }
] as const;
</script>

<ModeWatcher defaultMode="system" />

<div
	class="flex h-screen w-screen flex-col overflow-hidden bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
>
	<header
		class="z-20 flex h-11 shrink-0 items-center justify-between border-b border-neutral-200 bg-white/90 px-4 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/90"
	>
		<a
			href="/"
			aria-label="ohmsm"
			title="ohmsm: OpenStreetMap electric grid"
			class="flex items-center gap-2 font-semibold tracking-tight text-neutral-950 dark:text-neutral-100"
		>
			<Zap class="h-4 w-4 text-amber-500 dark:text-amber-400" aria-hidden="true" />
			<span aria-hidden="true">ΩSM</span>
			<span class="hidden text-xs font-normal text-neutral-500 sm:inline dark:text-neutral-400">
				OpenStreetMap electric grid
			</span>
		</a>

		<div class="flex items-center gap-2">
			<nav class="flex items-center gap-1 text-sm">
				<a
					href="/"
					class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname ===
					'/'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<MapIcon class="h-3.5 w-3.5" />
					Map
				</a>
				{#if import.meta.env.DEV}
					<a
						href="/history"
						class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname ===
						'/history'
							? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
							: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
					>
						<History class="h-3.5 w-3.5" />
						History
					</a>
				{/if}
				<a
					href="/edit"
					class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname ===
					'/edit'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<Pencil class="h-3.5 w-3.5" />
					Edit
				</a>
				<a
					href="/about"
					class="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors {page.url.pathname ===
					'/about'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<Info class="h-3.5 w-3.5" />
					About
				</a>
			</nav>

			<fieldset
				aria-label="Theme"
				class="flex items-center rounded-md border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900"
			>
				{#each themeOptions as opt}
					{@const Icon = opt.icon}
					<button
						type="button"
						onclick={() => setMode(opt.id)}
						aria-label={opt.label}
						aria-pressed={userPrefersMode.current === opt.id}
						title={opt.label}
						class="rounded p-1 transition-colors {userPrefersMode.current === opt.id
							? 'bg-white text-neutral-950 shadow-xs dark:bg-neutral-700 dark:text-white'
							: 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
					>
						<Icon class="h-3.5 w-3.5" />
					</button>
				{/each}
			</fieldset>
		</div>
	</header>

	<main class="relative min-h-0 flex-1">
		{@render children()}
	</main>
</div>
