import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/**
 * #596: serious/critical WCAG 2 A/AA violations fail with one text line each:
 * `<rule id> (<impact>) <target selector> — <help>`. `exclude` maps a rule id to
 * the `#N` of the filed issue that tracks it; a value without `#N` throws, so a
 * rule can't be silenced without an issue behind it.
 */
export async function expectNoA11yViolations(
	page: Page,
	opts: { exclude?: Record<string, string> } = {}
): Promise<void> {
	const exclude = opts.exclude ?? {};
	for (const [rule, issue] of Object.entries(exclude)) {
		if (!/#\d+/.test(issue))
			throw new Error(`a11y exclude "${rule}" needs a filed issue (#N), got "${issue}"`);
	}
	const results = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa'])
		.disableRules(Object.keys(exclude))
		.analyze();
	const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
	if (!bad.length) return;
	const lines = bad.flatMap((v) =>
		v.nodes.map((n) => `${v.id} (${v.impact}) ${n.target.join(' ')} — ${v.help}`)
	);
	throw new Error(`${lines.length} a11y violation(s):\n${lines.join('\n')}`);
}
