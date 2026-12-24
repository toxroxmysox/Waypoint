---
paths:
  - 'src/**'
---

# SvelteKit frontend

## Patterns

- Forms: SvelteKit form actions with progressive enhancement, not client-side fetch.
- Loading: skeletons, not spinners, where the layout is known.
- Errors in context for validation; toasts for transient confirmations.
- Modals: bottom sheets on mobile, centred modals on tablet and up.

## Pitfalls that pass `pnpm check`

- AppShell renders each page once (#585). Breakpoints move the chrome, never the page: don't add a second copy for a layout.
- Stored calendar days are shown with `formatCalendarDate()`. "Today" is `tripToday(tripTz(trip))`, never `toISOString()`. Tests run in UTC and hide both mistakes.
- Tailwind fails silently: write whole class names (never interpolated), name z-index tokens `--z-index-*`, and pair `hover:` with `active:` because `hover:` does nothing on touch.
- Shallow `replaceState` leaves `page.url` unchanged, and backing out of a shallow entry does not fire `onNavigate`.
- `await tick()` before `requestSubmit()` when a bound input was just set.
- After a form action use `update()`; a reload wipes page state. `load` re-runs on the `?/action` URL, without the original query.
- SvelteKit's CSRF check is off in `vite dev`: test cross-origin POSTs on a build.
- `pattern="[0-9]{6}"` breaks in Svelte (`{6}` is code): write `pattern={'[0-9]{6}'}`.
- Browser-facing file URLs come from `pbFileUrl()`. `pb.files.getURL()` on the server returns an internal URL, broken in production only.
- Parallel PocketBase SDK calls on one collection cancel each other: pass `requestKey: null`.
- Anything `fixed` to the right edge adds `var(--edge-right)`: the iPhone Duo's clock column covers the last 84px of the installed app (`tests/e2e/edge-strip.spec.ts`).
- iOS ignores native drag-and-drop (use `svelte-dnd-action`). Check drag changes with a real finger.
