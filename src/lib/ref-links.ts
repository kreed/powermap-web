import refUrlTemplates from 'virtual:tag2link-refs';

/** Resolve a `ref:<suffix>` value into a clickable URL via `tag2link`, or null if unknown. */
export function resolveRefUrl(suffix: string, value: string): string | null {
	const template = refUrlTemplates[suffix];
	if (!template) return null;
	return template.replace('$1', encodeURIComponent(value));
}
