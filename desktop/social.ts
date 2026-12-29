import type { ChatMessage, CurrentGame, GameInvite, PlayedGame, Presence, SocialEvent } from "../src/social-types";
import { randomUUID } from "node:crypto";
import { realName } from "./store-items";

interface Cursor { boot: string; seq: number }
export interface SocialOptions {
  /** Changes with the signed-in account; undefined while logged out. */
  identity: () => string | undefined;
  request: (action: string, body: unknown, options?: { timeout?: number; signal?: AbortSignal }) => Promise<any>;
  presence: () => Presence;
  onEvent: (event: SocialEvent) => void;
  wait?: (ms: number) => Promise<void>;
}
/** Keeps one request open to the account service and passes on whatever happens. */
export class SocialClient {
  private cursor?: Cursor;
  private identity?: string;
  private abort?: AbortController;
  private stopped = false;
  private sent = "";
  /** The session being logged out; it must not come back online. */
  private left?: string;
  private readonly device = randomUUID();
  constructor(private options: SocialOptions) {}
  async run() {
    const wait = this.options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.()));
    let delay = 2000;
    while (!this.stopped) {
      const identity = this.options.identity();
      if (identity !== this.identity) { this.identity = identity; this.cursor = undefined; }
      if (!identity || identity === this.left) { await wait(500); continue; }
      const presence = this.options.presence(), abort = new AbortController();
      this.abort = abort;
      this.sent = JSON.stringify(presence);
      try {
        const answer = await this.options.request("poll", { cursor: this.cursor, device: this.device, ...presence }, { timeout: 45000, signal: abort.signal });
        if (this.options.identity() !== identity) continue;
        this.cursor = { boot: String(answer.boot), seq: Number(answer.seq) };
        delay = 2000;
        if (answer.reset) this.options.onEvent({ type: "reset" });
        for (const event of answer.events || []) this.options.onEvent(event);
      } catch {
        // A new game or status interrupts the wait on purpose; anything else backs off.
        if (abort.signal.aborted) continue;
        await wait(delay);
        delay = Math.min(60000, delay * 2);
      }
    }
  }
  /** Tells friends right away when the game or away status changed. */
  refresh() { if (this.identity && JSON.stringify(this.options.presence()) !== this.sent) this.abort?.abort(); }
  async stop() {
    this.stopped = true;
    await this.leave();
  }
  /** Friends see the player go offline at once. Call before the session ends; never throws. */
  async leave() {
    const identity = this.identity;
    if (!identity) return;
    this.left = identity;
    this.abort?.abort();
    try { await this.options.request("poll", { leave: true, device: this.device }, { timeout: 1500 }); } catch { /* The server notices by itself soon after. */ }
  }
}

/** Reads the player's own lobby from Steam's official player summary. */
export function currentLobby(raw: any, appId: string): Pick<CurrentGame, "lobby" | "host" | "server"> {
  const player = raw?.response?.players?.[0];
  if (!player || String(player.gameid) !== appId) return {};
  if (/^\d{15,20}$/.test(player.lobbysteamid || "") && player.lobbysteamid !== "0" && /^7656119\d{10}$/.test(player.steamid || "")) return { lobby: player.lobbysteamid, host: player.steamid };
  if (/^(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}$/.test(player.gameserverip || "") && !player.gameserverip.startsWith("0.0.0.0")) return { server: player.gameserverip };
  return {};
}
/** Steam's own join links, rebuilt from checked parts and never taken from a message. */
export function joinLink(invite: GameInvite): string {
  if (!/^\d{1,12}$/.test(invite?.appId || "")) throw Error("This invite is not valid.");
  if (invite.lobby && invite.host && /^\d{15,20}$/.test(invite.lobby) && /^7656119\d{10}$/.test(invite.host)) return `steam://joinlobby/${invite.appId}/${invite.lobby}/${invite.host}`;
  if (invite.server && /^(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}$/.test(invite.server)) return "steam://connect/" + invite.server;
  return "steam://rungameid/" + invite.appId;
}
export interface StatsInput {
  library: { appId?: string; name: string; minutes: number; last?: number; hidden?: boolean }[];
  playtimes: Record<string, { minutes?: number; lastPlayed?: number }>;
  achievements: { appId: string; name: string; total: number; unlocked: number; everflame?: number; lastUnlock?: number }[];
  names: Record<string, string>;
  hidden: Set<string>;
}
/** Everything the player has actually played, most played first. Hidden games stay private. */
export function playedGames({ library, playtimes, achievements, names, hidden }: StatsInput): PlayedGame[] {
  const games = new Map<string, PlayedGame>();
  const merge = (key: string, value: Partial<PlayedGame> & { name: string }) => {
    const old = games.get(key);
    games.set(key, { ...old, ...value, name: realName(old?.name) || realName(value.name) || realName(names[key]) || old?.name || value.name, minutes: Math.max(old?.minutes ?? 0, value.minutes ?? 0), ...(old?.last || value.last ? { last: Math.max(old?.last ?? 0, value.last ?? 0) } : {}) });
  };
  for (const g of library) if (!g.hidden) merge(g.appId || "local:" + g.name.toLowerCase(), { name: g.name, appId: g.appId, minutes: Math.round(g.minutes), last: g.last });
  for (const g of achievements) if (!hidden.has(g.appId) && (g.unlocked || games.has(g.appId))) merge(g.appId, { name: g.name, appId: g.appId, total: g.total, unlocked: g.unlocked, last: g.lastUnlock, ...(g.everflame !== undefined ? { everflame: g.everflame } : {}) });
  for (const [appId, time] of Object.entries(playtimes)) if (!hidden.has(appId) && (games.has(appId) || names[appId])) merge(appId, { name: names[appId] || "", appId, minutes: time.minutes, last: time.lastPlayed });
  return [...games.values()].filter((g) => g.name && (g.minutes > 0 || g.unlocked)).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name)).slice(0, 3000);
}
export function describeMessage(message: ChatMessage): string {
  return message.kind === "text" ? message.body.slice(0, 140) : message.kind === "voice" ? "Sent a voice message" : message.kind === "invite" ? "Invited you to play " + message.meta.name : "Sent " + message.meta.name;
}

/** How long the player played each day. Steam doesn't tell, so Ember counts while it runs. */
export class DayLog {
  constructor(public days: Record<string, number> = {}) {}
  add(seconds: number, at = new Date()) {
    const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    this.days[key] = Math.min(86400, (this.days[key] || 0) + seconds);
    const old = Object.keys(this.days).sort().slice(0, -400);
    for (const day of old) delete this.days[day];
  }
  minutes() { return Object.fromEntries(Object.entries(this.days).map(([day, seconds]) => [day, Math.round(seconds / 60)]).filter(([, minutes]) => minutes)); }
}
