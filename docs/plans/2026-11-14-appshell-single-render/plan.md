# Plan: AppShell single render (#585)

Grill record: [grill.md](grill.md).

1. `AppShell.svelte`: render `children()` once. One grid; rails and bottom nav are fixed chrome shown or hidden by breakpoint. Immersive branch unchanged.
2. Tiers: `md-desktop` 900 → 820px; new `wide` 600px only widens the content column. 1280 unchanged. Move literal `900px` media queries with it.
3. Day rail (`DragDropTimeline`): publish drop zones only at ≥1280, by `matchMedia` instead of the old desktop-copy check.
4. Tests: drop visibility scoping that only existed for the second copy; keep it where a CSS-hidden rail matches.
5. Docs: remove the dual-render warnings.
6. Proof: full e2e on a clean PB; before/after screenshots at 375, 457, 669, 951, 1280, and 819/820.

Not in this PR: the large-title collapse. No page has a large title yet; build it with #584, its first user.
