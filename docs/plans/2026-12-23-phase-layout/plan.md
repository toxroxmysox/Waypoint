# Phase layout module: plan

Record: [grill.md](grill.md) · #541 · #616 already merged.

1. **Module, no behaviour change.**
   - `backend/pb_hooks/phase-layout.js`: pure rule on plain values (tile, validation messages, date-change merges, adjacent phase, day → phases).
   - `backend/pb_hooks/phase-store.js`: record glue (read, save, re-bucket, move contents). Split out because the pure module takes no records.
   - Callers: phases.pb.js (create/update/delete), trips.pb.js (create, date change, first dating), scenarios.pb.js (pick).
   - App copy `phase-tiling.ts` gains the matching functions; `cascade.ts` uses them.
   - `phase-layout.test.ts`: one case list, both copies.
   - `test-tiling.mjs` passes unchanged.
2. **Ideas move on delete + confirmation.**
   - Delete hook moves items, ideas, checklists in one transaction; #196 block gone.
   - Phases page action stops moving items.
   - Inline two-step confirm in the phase list says what moves where.
   - "Does this change move dates" written once (preview, commit, undo).
   - Harness delete cases; rewrite `phase-delete-block.spec.ts`; 375px screenshot; CLAUDE.md hook-helper line.
