import { readFileSync } from 'node:fs';

/**
 * Test helper: loads a CommonJS module from backend/pb_hooks under Vitest.
 * `siblings` are the hook modules it requires, already loaded.
 */
export function loadHookModule(name: string, siblings: Record<string, unknown> = {}) {
	const mod: { exports: unknown } = { exports: {} };
	const requireHook = (path: string) => siblings[path.split('/').pop()!];
	new Function(
		'module',
		'exports',
		'require',
		'__hooks',
		readFileSync(`backend/pb_hooks/${name}`, 'utf8')
	)(mod, mod.exports, requireHook, 'hooks');
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return mod.exports as any;
}
