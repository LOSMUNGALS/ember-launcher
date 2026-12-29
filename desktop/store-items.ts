import { readFile, writeFile } from "node:fs/promises";
import type { SteamArt } from "../src/steam-art";
import { steamAsset } from "./store-assets";

interface StoreItem extends SteamArt { name: string; game: boolean; at: number }
const DAY = 86400000;
/** Ownership data sometimes has no title; this stand-in must never win over a real one. */
export const realName = (name?: string) => (name && !/^Steam game \d+$/.test(name) ? name : undefined);
/** Titles and artwork addresses from Steam's store, remembered between starts. */
export class StoreItems {
  private items: Record<string, StoreItem> = {};
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private file: string, private get: (url: string) => Promise<any>, private now = () => Date.now()) {}
  async load() { this.items = await readFile(this.file, "utf8").then(JSON.parse).catch(() => ({})); }
  name(id: string) { return this.items[id]?.name || undefined; }
  isGame(id: string) { return this.items[id]?.game === true; }
  /** Steam can move artwork, so answers are checked again after a while. */
  private fresh(id: string) { const item = this.items[id]; return item && this.now() - item.at < (item.cover ? 14 * DAY : DAY); }
  lookup(ids: string[]): Promise<Record<string, SteamArt>> {
    const wanted = [...new Set(ids)].filter((id) => /^\d{1,12}$/.test(id)).slice(0, 1500);
    const work = this.queue.then(async () => {
      const missing = wanted.filter((id) => !this.fresh(id));
      try {
        for (let i = 0; i < missing.length; i += 50) {
          const batch = missing.slice(i, i + 50), query = { ids: batch.map((id) => ({ appid: Number(id) })), context: { language: "english", country_code: "US" }, data_request: { include_assets: true } };
          const raw = await this.get("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(JSON.stringify(query))), rows = raw?.response?.store_items;
          if (!Array.isArray(rows)) break;
          for (const id of batch) {
            const row = rows.find((entry: any) => String(entry?.appid) === id && entry.success === 1);
            this.items[id] = { name: typeof row?.name === "string" ? row.name.slice(0, 200) : "", game: row?.type === 0, at: this.now(), cover: steamAsset(id, raw, ["library_capsule"]), header: steamAsset(id, raw, ["header"]), hero: steamAsset(id, raw, ["library_hero"]) };
          }
        }
      } catch { /* Offline: older answers still help. */ }
      if (missing.length) await writeFile(this.file, JSON.stringify(this.items), { mode: 0o600 }).catch(() => {});
      return Object.fromEntries(wanted.map((id) => { const item = this.items[id]; return [id, { cover: item?.cover, header: item?.header, hero: item?.hero }]; }));
    });
    this.queue = work;
    return work;
  }
}
