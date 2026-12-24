import type { RecordModel } from 'pocketbase';

export type MemberRole = 'owner' | 'co_owner' | 'traveler' | 'viewer';

export interface TripMember extends RecordModel {
	trip: string;
	user: string;
	placeholder_name: string;
	/** #450: HIDDEN field (0074) — never present on a REST read. Owners/co-owners get it from GET /api/members/placeholder-emails. */
	placeholder_email?: string;
	display_name: string;
	role: MemberRole;
	joined_at: string;
	/** #133: empty = active member; non-empty = Departed Member tombstone. */
	removed_at: string;
	/** #272: true = this member opted out of digest emails for this trip (default false = digests ON). */
	digest_opt_out?: boolean;
	/** Set by the M2c auto-merge hook when a placeholder is claimable. */
	claimable_by?: string;
}

export type InviteRole = 'co_owner' | 'traveler' | 'viewer';

export interface PendingInvite extends RecordModel {
	trip: string;
	email: string;
	role: InviteRole;
	invited_by: string;
	code: string;
	expires_at: string;
}

// #118 — shared Join Link. Role is capped at traveler (never co_owner/owner).
export type JoinLinkRole = 'traveler' | 'viewer';

export interface JoinToken extends RecordModel {
	trip: string;
	role: JoinLinkRole;
	token: string;
	expires_at: string;
	revoked: boolean;
	created_by: string;
}

export type NotificationType =
	| 'suggestion_added'
	| 'comment_added'
	| 'member_joined'
	// #249/#250 — contribution-loop review outcomes, to the author only.
	| 'suggestion_approved'
	| 'suggestion_rejected';

export interface Notification {
	id: string;
	trip: string;
	type: NotificationType;
	body: string;
	link: string;
	read_at: string | null;
	created: string;
}

export interface Comment {
	id: string;
	trip: string;
	author: string;
	target_type: 'comment';
	target_item: string;
	comment_text: string;
	status: 'approved';
	created: string;
	expand?: { author?: TripMember };
	author_name?: string;
	author_role?: string;
	author_avatar?: string;
}

export type VoteValue = 'love' | 'like' | 'flexible' | 'dislike';

export interface Vote {
	id: string;
	trip: string;
	item: string;
	member: string;
	value: VoteValue;
	created: string;
}

// #77 — a vote on a Trip Goal. Parallels `Vote` (ADR-0004: separate collection,
// not polymorphic). No `trip` field — trip is reachable via `goal`. Shares
// `VoteValue` + voting.ts grouping/scoring with item votes.
export interface GoalVote {
	id: string;
	goal: string;
	member: string;
	value: VoteValue;
	created: string;
}
