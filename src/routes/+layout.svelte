<script lang="ts">
import '../app.css';
import {
	Check,
	History,
	Info,
	Map as MapIcon,
	Monitor,
	Moon,
	Pencil,
	Sun,
	Zap
} from '@lucide/svelte';
import { ModeWatcher, setMode, userPrefersMode } from 'mode-watcher';
import { page } from '$app/state';

let { children } = $props();

const themeOptions = [
	{ id: 'light', label: 'Light', icon: Sun },
	{ id: 'dark', label: 'Dark', icon: Moon },
	{ id: 'system', label: 'System', icon: Monitor }
] as const;

let themeMenuOpen = $state(false);
let themeMenuRef: HTMLDivElement | undefined;

const activeTheme = $derived(
	themeOptions.find((opt) => opt.id === userPrefersMode.current) ?? themeOptions[2]
);

function selectTheme(id: (typeof themeOptions)[number]['id']) {
	setMode(id);
	themeMenuOpen = false;
}

function handleWindowClick(e: MouseEvent) {
	if (themeMenuOpen && themeMenuRef && !themeMenuRef.contains(e.target as Node)) {
		themeMenuOpen = false;
	}
}

function handleWindowKeydown(e: KeyboardEvent) {
	if (themeMenuOpen && e.key === 'Escape') {
		themeMenuOpen = false;
	}
}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<ModeWatcher defaultMode="system" />

<div
	class="flex h-dvh w-full flex-col overflow-hidden bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
>
	<header
		class="z-30 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-neutral-200 bg-white/90 px-2.5 backdrop-blur sm:px-4 dark:border-neutral-800 dark:bg-neutral-950/90"
	>
		<a
			href="/"
			aria-label="ohmsm"
			title="ohmsm: OpenStreetMap electric grid"
			class="flex shrink-0 items-center gap-1.5 font-semibold tracking-tight text-neutral-950 sm:gap-2 dark:text-neutral-100"
		>
			<Zap class="h-4 w-4 text-amber-500 dark:text-amber-400" aria-hidden="true" />
			<span aria-hidden="true">ΩSM</span>
			<span class="hidden text-xs font-normal text-neutral-500 sm:inline dark:text-neutral-400">
				OpenStreetMap electric grid
			</span>
		</a>

		<div class="flex items-center gap-1 sm:gap-2">
			<nav class="flex items-center gap-0.5 text-sm sm:gap-1">
				<a
					href="/"
					class="flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors sm:px-2.5 sm:py-1 {page
						.url.pathname === '/'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<MapIcon class="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
					Map
				</a>
				<a
					href="/history"
					class="flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors sm:px-2.5 sm:py-1 {page
						.url.pathname === '/history'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<History class="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
					History
				</a>
				<a
					href="/edit"
					class="flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors sm:px-2.5 sm:py-1 {page
						.url.pathname === '/edit'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<Pencil class="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
					Edit
				</a>
				<a
					href="/about"
					class="flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors sm:px-2.5 sm:py-1 {page
						.url.pathname === '/about'
						? 'bg-neutral-200 text-neutral-950 dark:bg-neutral-800 dark:text-white'
						: 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
				>
					<Info class="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
					About
				</a>
			</nav>

			<div bind:this={themeMenuRef} class="relative">
				<button
					type="button"
					onclick={() => (themeMenuOpen = !themeMenuOpen)}
					aria-label="Theme: {activeTheme.label}"
					aria-haspopup="menu"
					aria-expanded={themeMenuOpen}
					title="Theme ({activeTheme.label})"
					class="flex h-8 w-8 items-center justify-center rounded-md border border-neutral-200 bg-neutral-100 text-neutral-700 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
				>
					<activeTheme.icon class="h-4 w-4" aria-hidden="true" />
				</button>

				{#if themeMenuOpen}
					<div
						role="menu"
						aria-label="Select theme"
						class="absolute right-0 mt-1.5 w-32 rounded-lg border border-neutral-200 bg-white/95 p-1 text-xs shadow-lg backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-950/95 dark:shadow-2xl"
					>
						{#each themeOptions as opt}
							{@const Icon = opt.icon}
							{@const isSelected = userPrefersMode.current === opt.id}
							<button
								type="button"
								role="menuitemradio"
								aria-checked={isSelected}
								onclick={() => selectTheme(opt.id)}
								class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors {isSelected
									? 'bg-neutral-100 font-medium text-neutral-950 dark:bg-neutral-800 dark:text-white'
									: 'text-neutral-600 hover:bg-neutral-100/70 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-200'}"
							>
								<span class="flex items-center gap-2">
									<Icon class="h-3.5 w-3.5" aria-hidden="true" />
									{opt.label}
								</span>
								{#if isSelected}
									<Check class="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</header>

	<main class="relative min-h-0 flex-1">
		{@render children()}
	</main>
</div>
