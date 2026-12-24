# Waypoint -- Domain Context

Waypoint is a collaborative trip-planning PWA. An owner creates a trip and invites members, the group builds the itinerary together, and afterwards the trip is closed out, archived publicly and exported.

Terms are authoritative: use them in code, issues and conversation. "Avoid" lists synonyms not to use. "(not built)" marks a decided term with no code yet. Reasons live in `docs/adr/`.

## Trip structure

**Trip** — Top-level aggregate: slug, dates, members and a derived lifecycle: `planning` (before start), `active` (in range), `wrap-up` (ended, not archived), `closed` (archived). No stored status; the only lifecycle flag is `archived`. A **forming** trip has no dates yet. Avoid: journey, vacation, trip status field.

**Phase** — A named, contiguous span of a trip. Phases tile the trip: every Day belongs to one, with no gaps or overlap, except that two adjacent phases share their boundary day. A trip always has at least one; adding splits a span, deleting merges it into a neighbour. No phase colours. Avoid: leg, segment, section.

**Day** — A calendar date in a trip. Belongs to one Phase, or two on a Travel Day. Avoid: date.

**Travel Day** — The boundary day shared by two adjacent phases, with a parking lot per phase. Derived (`day.phases.length > 1`), not stored. Avoid: transition day, boundary day.

**Level Header** — The shared masthead at trip, phase and day level: name, place, span as days · nights, notes, and chips that step one level down. Avoid: masthead, page header.

**Trip Notes / Phase Notes** — Free text on a Trip or a Phase; siblings of Day notes, same editor and editors. Avoid: description.

**Phase Overview** — The Phases sub-tab: a card per phase with its Level Header and swipe launcher; phase restructuring sits below under "Edit phases". Avoid: phases index.

**Phase Detail** — One phase's page: Level Header, Arrival / Staying / Departure rows, its days, and its Parking Lot with a swipe quiz and "Do this → day" on each idea. Avoid: phase page.

**Arrival / Departure** — The transportation and flight items on a phase's first (Arrival, shown as **In**) or last (Departure, **Out**) day. Derived. On a Travel Day one train is both. Avoid: transfer, inbound, outbound.

**Forecast** (not built) — Predicted high/low, condition and rain chance for a Day at its phase's place, inside the forecast window. Never for past days. Avoid: weather.

**Typical** (not built) — The usual high/low for a place on a date, from past years, shown beyond the forecast window and never drawn as a forecast. Avoid: average, climate.

## Items

**Item** — A plan entry within a phase: lodging, transportation, flight, activity, meal or note. Has a type, optional anchor times and a status. May span days through an end date. Avoid: event, plan, entry, booking.

**Item Type** — lodging (overnight stay), transportation (movement, can bridge phases), flight (air travel, AeroDataBox), activity, meal, note. Avoid: category.

**Item Status** — unplanned (an option; phase required) → planned (committed; phase and day) → done (we did it) or considered (we didn't, whether it was skipped or never planned). Avoid: state.

**Idea** — An unplanned Item. It goes on a day by being **planned** ("Do this → day"), never "promoted". Avoid: parked item, backlog item, wishlist item.

**Parking Lot** — A phase's Ideas: a filtered view, not a structure. Avoid: backlog, wishlist.

**Anchor Time** — Optional start and/or end time on an item; without one it is untimed. Avoid: scheduled time.

**Time Slot** — Display grouping computed from the anchor time: Morning (before noon), Afternoon (noon–5pm), Evening (5pm on). Never stored. Untimed items have no slot; the timeline weaves them by Sort Order. Avoid: time block, period, Anytime group.

**Sort Order** — Integer for drag-ordering untimed items in a day. Not user-facing. Avoid: rank, priority.

**Multi-day Item** — An item whose end date differs from its day's date, shown on every spanned day. Whether it is drawn as a Span is a display question: a red-eye is multi-day but drawn as a card. Avoid: spanning item.

**Ongoing** — Derived Trip Mode state: now falls between an item's start and end. Avoid: in progress, active.

**Booking Readiness** — A `booked` flag on items that require booking (pre-set for lodging, flight, transportation), separate from status. The **To book** pill = planned, requires booking, not booked, so never on an Idea. Avoid: booked status.

**Assignment** — Who is going on an item, never who books, pays for or organises it. Three states: going (`assigned_to`), not going (`not_going`, shown struck through), no answer. UI label "Going". "I'm going" / not going are one tap and self-only (not viewers); organizers can assign others as going on the item form, which clears a not-going. Shown as avatar bubbles when the trip has more than one member (ADR-0011). Avoid: responsible member, booker, item owner.

**Rating** — The group's verdict on a done item: Recommend, Don't recommend or unrated. One per item, last write wins, set in Closeout by travelers and organizers. "Didn't do" is the `considered` status, not a rating. Avoid: review, score.

**Item Cost** — The planning estimate on an item (`cost_estimate_usd`, "Cost"). Not a payment: payer, real amount and split live on an Expense. Avoid: actual cost, price, paid_by.

## Cards and timeline

**Item Card** — Any list rendering of an Item. Each is one of four Card Shapes. The field-to-slot contract is `docs/CARD_CONTENT_SPEC.md`; the catalogue is `docs/CARD_SYSTEM.md`. Avoid: tile.

**Card Shape** — **Card** (full anatomy, the unit of a working list), **Hero** (enlarged, for the one item that is the moment), **Row** (headline, time-and-place line, one trailing value; for references), **Span** (context rather than a step, such as a multi-day stay; lighter, never dragged). Lifecycle state changes how a shape is marked, never its layout. Avoid: tile, banner.

**Day Card** — The card for one Day on the overview and Phase Detail: date, tonight's stay, the day's items, what's left to book. Not an Item Card. Avoid: day tile.

**Timeline Rail** — The day timeline's left gutter: the only place times are printed, with a type icon as each item's node (dashed when untimed), gap labels for 60+ free minutes, and Time Slot dividers. The whole card is the drag handle (long-press on touch). Avoid: spine, time column.

## Group input

**Vote** — One member's preference on one target: Love (+2), Like (+1), Flexible (0), Pass (-2; stored `dislike`). Scores are never shown as numbers. Items, goals and scenarios each have their own votes and never roll up into each other. Tap-to-vote pills show only on unplanned ideas; planned cards show none. Avoid: rating, like.

**Swipe-Quiz** — A card stack that walks a member through a phase's items they haven't voted on, one Vote per card. Avoid: swipe deck.

**Trip Goal** — A trip-level aspiration too loose to be an item ("try paella"). No phase, place or time. Items can link to it; its status is derived from the best-off linked item (done > planned > unplanned > considered), or set by hand when none. Not reviewed at closeout. Always "goal". Avoid: wish, bucket list item.

**Suggestion** — Retired (ADR-0029): travelers add items directly; viewers can't. The `suggestions` table keeps its name and holds comments plus old rows nothing reads.

## Forming trips

**Availability** — On a forming trip each member paints the days they are **available** or **maybe**; blank means no answer, and there is no "no". A day is green only when every active member is available. It surfaces agreement rather than ranking, and freezes at Promotion (ADR-0023). Avoid: date poll, yes/maybe/no.

**Poll** — The forming trip's share link. It opens on the calendar; a **Respondent** gives only a name and becomes a name-only Placeholder Member. Seeing the rest of the trip takes email verification, which claims the placeholder. Avoid: survey.

**Scenario** — A pitch for a forming trip: title and optionally dates, budget per person, a phase sketch and Core Ideas. Only its **Scenario Creator** edits it; others fork it. Members vote and add pros/cons; an owner or co-owner picks. Stored field names: `champion` = Scenario Creator, `keystones` = Core Ideas. Avoid: champion, option, proposal.

**Core Idea** — An Idea a Scenario is built around. Attached, not copied; flagged as chosen if that Scenario wins. Avoid: keystone, anchor.

**Promotion** — A forming trip getting its dates, one way only (ADR-0022): seeds the days and first phase. By setting dates, picking an Availability window or picking a Scenario. Avoid: using it for planning an Idea.

**Decision Record** — The immutable snapshot made when a Scenario wins: all scenarios, votes, pros/cons, who chose and when ("How we decided").

## People

**Trip Member** — A user or placeholder on a trip, with a role. Avoid: participant.

**Role** — owner, co_owner, traveler, viewer. Avoid: access level.

**Organizer** — An owner or co-owner. "Owner" alone means only the owner. Avoid: admin, manager.

**Placeholder Member** — A member with no user account: a display name and optional email. Claimable unless departed. Shown as "offline member". Avoid: ghost, stub.

**Departed Member** — A removed member whose row is kept so their records (above all expenses and settlements) keep a name. Access severed, shown with a tombstone avatar, never claimable; deleted only if nothing references it (ADR-0008, ADR-0013). Avoid: ex-member.

**Avatar** — A user-level picture shown wherever a member appears, falling back to initials. Visible only to co-travelers, and co-membership never exposes email (ADR-0006). Avoid: photo.

**Invite** — An email-bound, single-use invitation with a code, role and 7-day expiry; the only path that can grant co_owner. Avoid: invite link.

**Join Link** — A reusable per-trip link, at most one live per role (traveler, viewer), rotatable and revocable, expiring (default 30 days, capped at trip end), dead once the trip closes. No join-link path grants a role above the link's, except an owner-targeted email match. Avoid: invite link.

**Claim** — A new user taking over a Placeholder Member: automatically on email match (inherits its role), or by picking a name-only one (role capped to the link's). Avoid: merge.

**Onboarding** — A member's first five minutes: one role-aware welcome card on the overview, shown once per user and replayable from Settings. Avoid: tour, wizard.

## Money

**Expense** — Who paid, how much, how it splits: the authoritative payment record. Avoid: charge, payment.

**Estimated Dollars** (not built) — The dollar figure filled in for an expense entered only in another currency, from that date's public rate, until a member enters the real amount (ADR-0028). Avoid: converted amount.

**Paid Moment** — Recording an Expense from an Item ("Log payment") when money leaves an account. An item is paid if it has a linked expense; there is no paid flag, and it is independent of booking (ADR-0014). Never nag, never block. Avoid: paid flag.

**Settlement** — A payment between members to settle debts. Avoid: reimbursement.

**Debt Simplification** — Reducing pairwise debts to a minimal set of transfers.

**Budget** — A per-category limit, per day or total, and **per person** or **whole group**. Unanswered counts as whole group until an organizer confirms. "Spent" counts expenses only, never Item Cost.

**Money Unit** — A self-declared group of members who pool money; solo is a unit of one. Settle-up collapses to units, splitting stays per person, and the summary scopes to your unit. A unit may override its budget (ADR-0015). Avoid: household, group.

## Documents and memories

**Document** — An uploaded PDF or image attached to one Item or to the Trip. Not encrypted; trip membership protects it. Added by file picker or paste; available offline in Trip Mode. Text codes live on the item's `confirmation_codes`, not here (ADR-0016). Avoid: attachment, file.

**Trip Documents** — The read-only view of every Document in a trip, grouped by item type plus trip-level. Avoid: files tab.

**Vault** — Retired encrypted text store, replaced by Trip Documents and `confirmation_codes` (ADR-0005).

**Memory** — One member's photo and/or short thought for one day, at most one of each. Edited only by its author, seen by all members, never public (ADR-0007). Avoid: journal entry, post.

**Note Before Bed** — The optional end-of-day Trip Mode prompt to capture a Memory. Avoid: nightly journal.

## Records

**Closeout** — End-of-trip review: mark planned items done or considered and rate them. Organizers may also curate unused ideas as "what we considered" public recommendations. Publishing is a yes/no organizer choice. Avoid: post-trip.

**Public Archive** — Read-only, token-gated view of a closed trip with personal data stripped: done items, optional budget summary and considered ideas; no memories or goals. Visible only from `archive_publish_at`; reopening clears it. The closed trip's home is the read-only **Record** view. Avoid: shared link.

## Modes and navigation

**Planning Mode** — The default UI for building the itinerary (moss accent).

**Trip Mode** — The live UI while a trip is active (clay accent): now, today, quick actions. An active trip opens on Now. Avoid: live view.

**Stage Slot** (not built) — The rightmost bottom-nav slot, following the trip's stage: planning → Ideas, active → mode switch, wrap-up → Closeout, closed → Memories. Today a floating pill switches modes; see `nav-tabs.ts` for the current tabs.

**Appearance** (not built) — A member's System / Light / Dark preference. Never call it a mode. Avoid: theme mode.

**Now** — The Trip Mode home tab (`/now`), with **Today** (default) and Next 3 Days. Today reads top to bottom: faded earlier items, the Focus, what's ahead; plus stay banners, memories, tomorrow's preview, checklists and contacts. Read-only except Skip (organizers), planning an idea, and ticking tasks. Avoid: now card.

**Today** — The default sub-tab of Now. Not a separate view. Avoid: today page.

**Focus** — The emphasised block atop Now: Hero cards for what's ongoing (one each when several, the viewer's first), else a free-time countdown, an end-of-day summary after 8pm, "nothing else planned", or "no itinerary for today". Multi-day stays never become the Focus. Avoid: hero card.

**Light Replanning** — Changes scoped to the current day during an active trip (quick add, plan an idea onto today, reorder, skip, swap), done inside Trip Mode. Any other day belongs to Planning Mode. Avoid: quick edit.

## Lists

**Checklist** — A named container of Tasks attached to one Item, Phase or Trip. Not an Item. Shown as "List" in the product. Avoid: sub-items.

**Task** — A checkable line with an optional assignee. Avoid: todo, checklist item.

**Smart List** — A list projected from Items: **booking** (checking a row sets `booked`) and read-only **flights**. Avoid: auto-list.

## Offline

**Outbox** (not built) — Changes on this device not yet on the server: a new expense, a memory, a task tick. Shown as "Saved changes" (ADR-0027). Offline reading is the cached page (ADR-0010). Avoid: queue, drafts.

**Saved Change** (not built) — One Outbox entry: Saved, Syncing or Failed. Failed ones wait for Retry or Discard and are never dropped. Avoid: pending write.

## AI (MCP connector)

**Connection** — One user's link between their AI assistant and Waypoint, acting as that user with their role. Personal; reaches every trip of theirs with AI Access on. Never sees emails or photos (ADR-0024). Avoid: integration, grant.

**AI Access** — Two trip settings, both on by default, set by organizers: **AI can read this trip** and **AI can make changes** (needs read). With read off, only the trip's name and dates are visible to the AI. Affects the AI only. Avoid: AI mode.

**Intended Changes** — The preview of what Claude will write, including any Cascade, held 15 minutes until the member says yes (the MCP contract says `propose_changes`, `proposal_id`). Avoid: draft.

**AI Change** — One committed write through a Connection: before → after and the member's own words. Private to that member, listed for 30 days and revertible (ADR-0025). Avoid: agent action.

**Cascade** — What a change to dates or phases does to the rest: phases re-tile, days are added or pruned, items move. The same from the app, a Promotion or Claude. Avoid: side effects.

**Can't-list** — What Claude never does for a member: touch members or invites, change AI settings, write emails, tokens or owner fields, delete what it didn't create, upload files (ADR-0025). Avoid: blocklist.

## Messages and external

**Notification** — In-app alert (comment added, member joined). No push.

**Digest** — The trip's email update: what changed plus reminders; each member can turn it off per trip. Avoid: newsletter.

**Glance** — The token-gated numbers feed for the home-server dashboard tile. External only. Avoid: using it for in-app summaries.

**Design Tokens** — The CSS custom properties in `layout.css`; reference in `docs/design-system.md`.

## Capabilities

The full model is `docs/CAPABILITY_MAP.md`. Core: **Ideation** (scenarios, availability, goals), **Itinerary** (trips, phases, days, items; sub: Logistics), **Group Input** (votes, comments, swipe), **People & Membership**, **Money**, **Documents**, **Trip Execution** (Now, offline, light replanning), **Records & Archive** (closeout, archive, memory). Enabling: **Platform** (auth, PWA, navigation, tokens, clock, notifications) and **Integrations** (Places, AeroDataBox, email, map links). A **Saved Reference** (a public external link) is a data type, not a capability.

## Collection ownership

| Capability          | Collections                                                           |
| ------------------- | --------------------------------------------------------------------- |
| Platform            | users, notifications                                                  |
| Itinerary           | trips, phases, days, items, checklists, tasks (checklist_items inert) |
| People & Membership | trip_members, pending_invites, join_tokens                            |
| Group Input         | votes, goal_votes, suggestions, suggestion_votes                      |
| Ideation            | trip_goals                                                            |
| Money               | expenses, settlements, trip_budgets                                   |
| Documents           | documents                                                             |
| Records & Archive   | memories                                                              |
