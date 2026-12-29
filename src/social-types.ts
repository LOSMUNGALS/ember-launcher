export interface PlayingGame { name: string; appId?: string }
export interface Presence { game: PlayingGame | null; away: boolean }
export interface Person { id: number; name: string; role: "user" | "admin"; avatar: number; accent: string }
export type Relation = "self" | "friend" | "incoming" | "outgoing" | "none";
export interface UserRow extends Person { relation: Relation }
export interface Friend extends Person { unread: number; lastMessage: number; presence: Presence | null }
export interface FriendsState { me: Person; friends: Friend[]; incoming: Person[]; outgoing: Person[]; blocked: Person[] }
export interface PlayedGame { name: string; appId?: string; minutes: number; last?: number; total?: number; unlocked?: number; everflame?: number }
export type ProfileSection = { kind: "text"; title: string; text: string } | { kind: "games"; title: string; games: PlayingGame[] };
export type Visibility = "everyone" | "friends" | "private";
export interface Profile extends Person {
  relation: Relation; joined: number; friends: number; banner: number; bio: string; sections: ProfileSection[];
  visibility: Visibility; gamesHidden: boolean; games: PlayedGame[]; /** Minutes played per local day. */ days: Record<string, number>; gamesUpdated: number; presence: Presence | null;
}
export interface GameInvite { name: string; appId: string; lobby?: string; host?: string; server?: string }
export interface FileMeta { name: string; size: number; image?: string; seconds?: number }
export type ChatMessage = { id: number; sender: number; body: string; created: number } & (
  { kind: "text"; meta: object } | { kind: "file" | "voice"; meta: FileMeta } | { kind: "invite"; meta: GameInvite });
export type SocialEvent =
  | { type: "friends" | "reset" } | { type: "request" | "accepted"; from: number; name: string } | { type: "presence"; id: number; presence: Presence | null }
  | { type: "message"; with: number; name?: string; message: ChatMessage } | { type: "deleted"; with: number; id: number } | { type: "typing"; from: number }
  | { type: "open-chat"; id: number };
export interface SocialSettings { ready: boolean; shareGame: boolean; notifyMessages: boolean; inviteTips: boolean; inviteKey: string }
export const inviteKeys = ["Shift+F2", "Shift+F3", "Shift+F4", "Ctrl+Shift+I"];
/** What the player is in right now, as far as Ember can tell. */
export interface CurrentGame { name: string; appId?: string; lobby?: string; host?: string; server?: string }
