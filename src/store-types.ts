import type { CatalogGame } from "./v2types";

export type StoreList = "popular" | "sellers" | "rated" | "new" | "sale" | "free";
export const storeLists: [StoreList, string][] = [["popular", "Popular"], ["sellers", "Top sellers"], ["rated", "Best reviewed"], ["sale", "On sale"], ["free", "Free to play"], ["new", "Newest"]];
/** Steam's tag numbers for the kinds of games people look for most. */
export const storeGenres: [number, string][] = [
  [19, "Action"], [21, "Adventure"], [122, "RPG"], [9, "Strategy"], [599, "Simulation"], [1667, "Horror"], [1662, "Survival"], [1695, "Open World"], [1685, "Co-op"], [1663, "FPS"], [1716, "Roguelike"], [699, "Racing"], [701, "Sports"], [1664, "Puzzle"], [1625, "Platformer"],
  [1742, "Story Rich"], [1743, "Fighting"], [97376, "Cozy"], [4328, "City Builder"], [29482, "Souls-like"], [1687, "Stealth"], [492, "Indie"], [597, "Casual"], [128, "Massively Multiplayer"], [3859, "Multiplayer"], [4085, "Anime"], [21978, "VR"],
];
export interface StoreFront {
  featured: CatalogGame[]; sale: CatalogGame[]; fresh: CatalogGame[]; rated: CatalogGame[]; free: CatalogGame[]; played: CatalogGame[];
  genres: { id: number; name: string; art: string }[];
  updated: number; region: string;
  /** Steam didn't answer; this is the last list that loaded. */
  old?: boolean;
}
export interface StoreTag { id: number; name: string }
export interface SimilarGames { tags: StoreTag[]; games: CatalogGame[] }
export interface StorePage { games: CatalogGame[]; page: number; hasMore: boolean; total?: number }
/** The release day, when Steam names one. */
export const exactDate = (m: CatalogGame) => (m.releaseTimestamp && /\d{1,2}\b.*\b\d{4}/.test(m.releaseDate) && /[a-z]{3}/i.test(m.releaseDate) ? m.releaseTimestamp : undefined);
export function countdown(m: CatalogGame, now = Date.now()) {
  const at = exactDate(m);
  if (!at) return m.releaseDate || "To be announced";
  const today = new Date(now), days = Math.round((Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), new Date(at).getUTCDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  return days < 0 ? "Any moment now" : days === 0 ? "Out today" : days === 1 ? "Tomorrow" : days <= 60 ? `In ${days} days` : m.releaseDate;
}
