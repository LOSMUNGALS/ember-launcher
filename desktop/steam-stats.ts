import type { AchievementItem } from "../src/achievement-types";

// Steam keeps two small binary KeyValues files per game in appcache/stats:
//   UserGameStatsSchema_<app>.bin        names, descriptions and icons
//   UserGameStats_<account>_<app>.bin    the signed-in player's unlock bits
// Ember only ever reads them.
type Node = { [key: string]: Node | string | number };

export function parseBinaryKv(bytes: Buffer): Node {
  if (bytes.length > 32 * 1024 * 1024) throw Error("Steam stats file exceeds limit.");
  let cursor = 0;
  const need = (size: number) => {
    if (cursor + size > bytes.length) throw Error("Truncated Steam stats file.");
  };
  const text = () => {
    const end = bytes.indexOf(0, cursor);
    if (end < 0) throw Error("Truncated Steam stats file.");
    const value = bytes.toString("utf8", cursor, end);
    cursor = end + 1;
    return value;
  };
  const object = (depth: number): Node => {
    if (depth > 24) throw Error("Steam stats nesting exceeds limit.");
    const result: Node = Object.create(null);
    while (cursor < bytes.length) {
      const type = bytes[cursor++];
      if (type === 8) return result;
      const key = text();
      if (type === 0) result[key] = object(depth + 1);
      else if (type === 1) result[key] = text();
      else if (type === 2 || type === 4 || type === 6) { need(4); result[key] = bytes.readInt32LE(cursor); cursor += 4; }
      else if (type === 3) { need(4); result[key] = bytes.readFloatLE(cursor); cursor += 4; }
      else if (type === 7 || type === 10) { need(8); result[key] = Number(bytes.readBigInt64LE(cursor)); cursor += 8; }
      else throw Error("Unsupported Steam stats value.");
    }
    if (depth) throw Error("Truncated Steam stats file.");
    return result;
  };
  return object(0);
}

const child = (value: unknown, key: string): any =>
  value && typeof value === "object" ? (value as Node)[key] : undefined;
const english = (value: unknown): string =>
  typeof value === "string" ? value : String(child(value, "english") ?? "");

/** Builds a Steam CDN address from a bare icon file name; anything else is dropped. */
export function achievementIcon(appId: string, file: unknown): string | undefined {
  return typeof file === "string" && /^\d+$/.test(appId) && /^[\w-]{1,160}\.(?:jpe?g|png)$/i.test(file)
    ? `https://shared.akamai.steamstatic.com/community_assets/images/apps/${appId}/${file}`
    : undefined;
}

export interface StatsSchema {
  name: string;
  items: AchievementItem[];
  /** Where each achievement's bit lives in the player's stats file. */
  bits: { id: string; stat: string; bit: number }[];
}
export function parseSchema(bytes: Buffer, appId: string): StatsSchema {
  const root = child(parseBinaryKv(bytes), appId);
  const items: AchievementItem[] = [], bits: StatsSchema["bits"] = [], seen = new Set<string>();
  for (const [stat, value] of Object.entries(child(root, "stats") || {}))
    for (const [key, entry] of Object.entries(child(value, "bits") || {})) {
      const id = child(entry, "name"), bit = Number(child(entry, "bit") ?? key), display = child(entry, "display");
      if (typeof id !== "string" || !id || id.length > 200 || seen.has(id) || !Number.isInteger(bit) || bit < 0 || bit > 31) continue;
      seen.add(id);
      bits.push({ id, stat, bit });
      items.push({
        id,
        name: (english(child(display, "name")) || id).slice(0, 300),
        description: english(child(display, "desc")).slice(0, 1500),
        icon: achievementIcon(appId, child(display, "icon")),
        iconLocked: achievementIcon(appId, child(display, "icon_gray")),
        hidden: String(child(display, "hidden") ?? "0") === "1",
      });
    }
  return { name: String(child(root, "gamename") ?? "").slice(0, 200), items, bits };
}
/** Achievement id → unlock time in Unix seconds (0 when Steam stored none). */
export function parseUnlocks(bytes: Buffer, bits: StatsSchema["bits"]): Map<string, number> {
  const cache = child(parseBinaryKv(bytes), "cache"), result = new Map<string, number>();
  for (const { id, stat, bit } of bits) {
    const entry = child(cache, stat), data = child(entry, "data");
    if (typeof data !== "number" || !((data >>> bit) & 1)) continue;
    const time = child(child(entry, "AchievementTimes"), String(bit));
    result.set(id, typeof time === "number" && time > 0 ? time : 0);
  }
  return result;
}
