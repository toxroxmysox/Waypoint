---
paths:
  - 'backend/**'
---

# PocketBase hooks and migrations

Pitfalls that boot clean and pass `pnpm check`.

## Rules

- Migrations: never delete or edit, only append.
- Permissions: collection rules first; server hooks only for logic rules can't express. No realtime subscriptions.

## Hooks

- Register handler-first: `onRecordCreateRequest(fn, 'items')`. Collection-first never fires and logs no error.
- File-level `const`/`Map` are as invisible to a callback as helper functions. Cross-request state goes in `e.app.store()`; `require()` of a CommonJS module works (`digest-core.js`).
- The caller is known only in `*Request` hooks: `e.requestInfo().auth?.id`.
- `record.get()` on an empty date is truthy: use `getString`. For multi-value fields use `getStringSlice`.
- JSON fields arrive as UTF-8 bytes: decode with `toString(bytes)`. `String.fromCharCode` garbles non-ASCII.
- Errors carry `status`, not `code`. Keep a `try` around only the lookup that may fail, so your own throws escape it.
- Set anything the response must include before `e.next()`.
- Check-then-write goes in `runInTransaction`, using `txApp` for every call inside.

## Data model

- Before tightening an invariant (e.g. in `onRecordValidate`), find every writer of the collection, clone and import included.
- New collections get `created`/`updated` only if listed. Sorting on a missing one returns 400, often swallowed by a `catch`.
- Number fields have no empty value: unset reads 0.
- Creating a trip already creates the owner membership and its days (`trips.pb.js`): set `created_by` on the trip and create neither.
- `items.created_by` and `items.assigned_to` are `trip_members` ids (`trips.created_by` is a user id). Active members have `removed_at = ""`.
