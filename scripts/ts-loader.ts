import { registerHooks } from 'node:module';

// src/lib uses TypeScript ESM `.js` relative imports resolved by Vite;
// map them back to `.ts` when executed directly under Node.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.endsWith('.js') && specifier.startsWith('.')) {
			try {
				return nextResolve(specifier, context);
			} catch {
				return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
			}
		}
		return nextResolve(specifier, context);
	}
});
