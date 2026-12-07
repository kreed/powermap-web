import tag2linkIndex from 'tag2link';

interface Tag2LinkEntry {
	key: string;
	url: string;
	source?: string;
	rank?: string;
}

const RANK_SCORE: Record<string, number> = {
	preferred: 3,
	normal: 2,
	deprecated: 0
};

/**
 * Map of OSM `ref:*` suffixes (e.g. `US:EIA`) -> URL template containing `$1`,
 * sourced from `JOSM/tag2link`. Prefers `preferred` rank and `wikidata:P1630`
 * (official registry formatter URLs, e.g. eia.gov for `ref:US:EIA`).
 */
const REF_URL_TEMPLATES = (() => {
	const map = new Map<string, { url: string; score: number }>();
	for (const entry of tag2linkIndex as Tag2LinkEntry[]) {
		if (!entry.key.startsWith('Key:ref:')) continue;
		const rankScore = RANK_SCORE[entry.rank ?? 'normal'] ?? 1;
		if (rankScore === 0) continue;

		const suffix = entry.key.slice('Key:ref:'.length);
		const sourceBonus = entry.source === 'wikidata:P1630' ? 0.5 : 0;
		const score = rankScore + sourceBonus;
		const existing = map.get(suffix);
		if (!existing || score > existing.score) {
			map.set(suffix, { url: entry.url, score });
		}
	}
	return new Map(Array.from(map.entries(), ([k, v]) => [k, v.url]));
})();

/** Resolve a `ref:<suffix>` value into a clickable URL via `tag2link`, or null if unknown. */
export function resolveRefUrl(suffix: string, value: string): string | null {
	const template = REF_URL_TEMPLATES.get(suffix);
	if (!template) return null;
	return template.replace('$1', encodeURIComponent(value));
}
