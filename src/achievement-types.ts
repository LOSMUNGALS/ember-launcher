// Shared by the desktop tracker, the launcher pages and the pop-up overlay.
export interface AchievementItem {
  id: string;
  name: string;
  description: string;
  icon?: string;
  iconLocked?: string;
  hidden?: boolean;
  /** Share of all players on Steam who unlocked it, 0–100. */
  percent?: number;
  /** Unix seconds; 0 when Steam reports it unlocked without a time. */
  unlockedAt?: number;
}
export type TierKey = "easy" | "medium" | "hard" | "veryhard" | "brutal" | "unrated";
export interface Tier {
  key: TierKey;
  label: string;
}
/** Difficulty is derived from how many players have the achievement. */
export function difficulty(percent?: number): Tier {
  if (percent === undefined || !Number.isFinite(percent)) return { key: "unrated", label: "Unrated" };
  if (percent >= 50) return { key: "easy", label: "Easy" };
  if (percent >= 20) return { key: "medium", label: "Medium" };
  if (percent >= 5) return { key: "hard", label: "Hard" };
  if (percent >= 1) return { key: "veryhard", label: "Very hard" };
  return { key: "brutal", label: "Brutal" };
}
export const isRare = (percent?: number) => percent !== undefined && percent < 10;
export const percentText = (percent?: number) =>
  percent === undefined
    ? "No data"
    : percent > 0 && percent < 0.1
      ? "<0.1%"
      : percent.toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";

export interface AchievementGameSummary {
  appId: string;
  name: string;
  total: number;
  unlocked: number;
  /** Portrait cover on Steam's CDN. */
  cover?: string;
  everflame?: number;
  lastUnlock?: number;
  rarest?: number;
}
export interface RecentUnlock extends AchievementItem {
  appId: string;
  game: string;
}
export interface AchievementOverview {
  revision: number;
  games: AchievementGameSummary[];
  recent: RecentUnlock[];
  rarest?: RecentUnlock;
  pending: number;
  source: "ready" | "no-steam" | "no-account";
}
export interface AchievementGameDetail extends AchievementGameSummary {
  items: AchievementItem[];
  updated?: string;
  message?: string;
}
export type PopupPosition = "bottom" | "top" | "bottom-right" | "top-right" | "bottom-left" | "top-left";
export const popupPositions: PopupPosition[] = ["bottom", "top", "bottom-left", "bottom-right", "top-left", "top-right"];
export interface AchievementSettings {
  popups: boolean;
  sound: boolean;
  position: PopupPosition;
}
export type AchievementEvent =
  | { kind: "achievement"; appId: string; game: string; item: AchievementItem }
  | { kind: "everflame"; appId: string; game: string; total: number; rarest?: number };
