<script lang="ts">
interface Props {
	side: 'left' | 'right';
	class?: string;
}

let { side, class: className = 'h-3.5 w-3.5' }: Props = $props();
</script>

<svg viewBox="0 0 14 14" class={className} aria-hidden="true">
	<rect
		x="1.25"
		y="2"
		width="11.5"
		height="10"
		rx="2"
		fill="none"
		stroke="currentColor"
		stroke-width="1.3"
	/>
	<rect x={side === 'left' ? 1.25 : 7} y="2" width="5.75" height="10" rx="1.5" fill="currentColor" />
</svg>
