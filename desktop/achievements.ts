import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { renameWithRetry } from "./atomic-rename";
import { steamPortrait } from "./store-assets";
import { realName } from "./store-items";
import { achievementIcon, parseSchema, parseUnlocks, type StatsSchema } from "./steam-stats";
import type { AchievementEvent, AchievementGameDetail, AchievementGameSummary, AchievementItem, AchievementOverview, RecentUnlock } from "../src/achievement-types";

const DAY = 86400000;
interface CatalogEntry {
  name: string;
  items: AchievementItem[];
  /** When Steam's public list was last loaded; missing means local data only. */
  updated?: string;
  /** Steam has a stats file for it here, so it counts as one of the player's games. */
  played?: boolean;
  /** Cover address; empty when Steam lists none. */
  cover?: string;
}
interface AccountProgress {
  unlocked: Record<string, Record<string, number>>;
  everflames: Record<string, number>;
}
export interface TrackerOptions {
  /** Steam folders to look for appcache/stats in, best first. */
  roots: () => string[];
  /** The Steam account whose progress is shown (32-bit id). */
  account: () => Promise<string | undefined>;
  /** Library games, so titles that were never started are listed too. */
  games: () => { appId: string; name: string }[];
  /** Titles learned from the store, for games known only by number. */
  nameOf?: (appId: string) => string | undefined;
  /** Steam Web API access when the user connected an account. */
  credentials: () => Promise<{ steamId: string; key: string } | undefined>;
  get: (url: string) => Promise<any>;
  onEvents: (events: AchievementEvent[]) => void;
  changed: () => void;
  now?: () => number;
}

/** Steam-linked games installed from any source still use Steam's achievement IDs. */
export function achievementGames(games: { steamId?: string; name: string }[]) {
  return games.flatMap((game) =>
    game.steamId && /^\d{1,12}$/.test(game.steamId)
      ? [{ appId: game.steamId, name: game.name }]
      : [],
  );
}

/** Validates Steam's public achievement list (no API key needed). */
export function parsePublicAchievements(raw: any, appId: string): AchievementItem[] {
  const response = raw?.response;
  if (!response || typeof response !== "object") throw Error("Steam returned no achievement data.");
  const rows = response.achievements ?? [];
  if (!Array.isArray(rows)) throw Error("Steam returned invalid achievement data.");
  const seen = new Set<string>(), items: AchievementItem[] = [];
  for (const row of rows.slice(0, 15000)) {
    const id = row?.internal_name;
    if (typeof id !== "string" || !id || id.length > 200 || seen.has(id) || row.archived === true) continue;
    seen.add(id);
    const percent = Number(row.player_percent_unlocked);
    items.push({
      id,
      name: String(row.localized_name || id).slice(0, 300),
      description: String(row.localized_desc || "").slice(0, 1500),
      icon: achievementIcon(appId, row.icon),
      iconLocked: achievementIcon(appId, row.icon_gray),
      hidden: row.hidden === true,
      percent: row.player_percent_unlocked !== undefined && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : undefined,
    });
  }
  return items;
}

export class AchievementTracker {
  private catalog: Record<string, CatalogEntry> = {};
  private accounts: Record<string, AccountProgress> = {};
  private account?: string;
  private folder?: string;
  private stamps = new Map<string, string>();
  private schemas = new Map<string, { stamp: string; schema: StatsSchema }>();
  private loading = new Map<string, Promise<void>>();
  private work: Promise<unknown> = Promise.resolve();
  private saving: Promise<unknown> = Promise.resolve();
  private dirtyCatalog = false;
  private pending = 0;
  private revision = 0;
  private readonly started: number;
  private readonly now: () => number;

  constructor(private directory: string, private options: TrackerOptions) {
    this.now = options.now ?? Date.now;
    this.started = Math.floor(this.now() / 1000);
  }
  get currentRevision() { return this.revision; }

  async load() {
    const read = async (name: string) => {
      try {
        const value = JSON.parse(await readFile(path.join(this.directory, name), "utf8"));
        return value && typeof value === "object" ? value : {};
      } catch {
        return {}; // Everything here can be rebuilt from Steam.
      }
    };
    for (const [id, entry] of Object.entries<any>((await read("achievement-catalog.json")).games || {}))
      // Lists cached only from browsing store pages are dropped after a month.
      if (/^\d+$/.test(id) && Array.isArray(entry?.items) && (entry.played || this.now() - Date.parse(entry.updated) < 30 * DAY)) this.catalog[id] = entry;
    for (const [id, entry] of Object.entries<any>((await read("achievement-progress.json")).accounts || {}))
      if (/^\d+$/.test(id) && entry?.unlocked && entry?.everflames) this.accounts[id] = entry;
  }
  private save(catalog = false) {
    this.dirtyCatalog ||= catalog;
    const job = this.saving.catch(() => {}).then(async () => {
      await mkdir(this.directory, { recursive: true });
      const write = async (name: string, value: unknown) => {
        const file = path.join(this.directory, name);
        await writeFile(file + ".tmp", JSON.stringify(value), { mode: 0o600 });
        await renameWithRetry(file + ".tmp", file);
      };
      await write("achievement-progress.json", { version: 1, accounts: this.accounts });
      if (this.dirtyCatalog) {
        this.dirtyCatalog = false;
        await write("achievement-catalog.json", { version: 1, games: this.catalog });
      }
    });
    this.saving = job;
    return job;
  }
  private touch() {
    this.revision++;
    this.options.changed();
  }
  private progress(): AccountProgress | undefined {
    return this.account ? (this.accounts[this.account] ??= { unlocked: {}, everflames: {} }) : undefined;
  }
  /** Serializes scans so one unlock can never be reported twice. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const result = this.work.catch(() => {}).then(job);
    this.work = result;
    return result;
  }

  /** Reads every stats file Steam changed since the previous scan. */
  scan() {
    return this.exclusive(async () => {
      const account = await this.options.account();
      if (account !== this.account) {
        this.account = account;
        this.stamps.clear();
        this.touch();
      }
      if (!account) return;
      let files: string[] | undefined;
      for (const root of this.options.roots()) {
        const folder = path.join(root, "appcache", "stats");
        files = await readdir(folder).catch(() => undefined);
        if (files) { this.folder = folder; break; }
      }
      if (!files || !this.folder) { this.folder = undefined; return; }
      const pattern = new RegExp(`^UserGameStats_${account}_(\\d+)\\.bin$`);
      let touched = false;
      for (const file of files) {
        const appId = pattern.exec(file)?.[1];
        if (!appId) continue;
        const full = path.join(this.folder, file);
        const info = await stat(full).catch(() => undefined);
        const stamp = info && `${info.mtimeMs}:${info.size}`;
        if (!stamp || this.stamps.get(file) === stamp) continue;
        try {
          const schema = await this.schema(appId);
          if (!schema) continue;
          const unlocks = parseUnlocks(await readFile(full), schema.bits);
          this.stamps.set(file, stamp);
          if (this.mergeLocal(appId, schema)) touched = true;
          if (await this.ingest(appId, unlocks)) touched = true;
        } catch {
          // Steam may be mid-write. The unchanged stamp makes the next scan retry.
        }
      }
      if (touched) { await this.save(true); this.touch(); }
    });
  }
  private async schema(appId: string) {
    const file = path.join(this.folder!, `UserGameStatsSchema_${appId}.bin`);
    const info = await stat(file).catch(() => undefined);
    if (!info) return;
    const stamp = `${info.mtimeMs}:${info.size}`, cached = this.schemas.get(appId);
    if (cached?.stamp === stamp) return cached.schema;
    const schema = parseSchema(await readFile(file), appId);
    this.schemas.set(appId, { stamp, schema });
    return schema;
  }
  /** Fills in what the public list lacks, such as hidden descriptions. */
  private mergeLocal(appId: string, schema: StatsSchema) {
    const entry = this.catalog[appId];
    if (!entry) {
      this.catalog[appId] = { name: schema.name, items: schema.items.map((item) => ({ ...item })), played: true };
      return true;
    }
    let changed = !entry.played;
    entry.played = true;
    if (!entry.name && schema.name) { entry.name = schema.name; changed = true; }
    if (!entry.updated && entry.items.length !== schema.items.length) { entry.items = schema.items.map((item) => ({ ...item })); changed = true; }
    const local = new Map(schema.items.map((item) => [item.id, item]));
    for (const item of entry.items) {
      const description = local.get(item.id)?.description;
      if (!item.description && description) { item.description = description; changed = true; }
    }
    return changed;
  }
  private complete(appId: string) {
    const items = this.catalog[appId]?.items, known = this.progress()?.unlocked[appId];
    return Boolean(items?.length && known && items.every((item) => known[item.id] !== undefined));
  }
  /** Records unlocks and reports the ones earned while Ember has been open. */
  private async ingest(appId: string, unlocks: Map<string, number>): Promise<boolean> {
    const progress = this.progress();
    if (!progress) return false;
    const known = (progress.unlocked[appId] ??= {});
    const fresh = [...unlocks].filter(([id]) => known[id] === undefined);
    for (const [id, time] of fresh) known[id] = time;
    const live = fresh.filter(([, time]) => time >= this.started).sort((a, b) => a[1] - b[1]);
    if (live.length) {
      const entry = this.catalog[appId];
      const missing = live.some(([id]) => entry?.items.find((item) => item.id === id)?.percent === undefined);
      // Never award an Everflame from an outdated list: a new DLC may have added more.
      if (missing || this.complete(appId)) await this.refresh(appId, missing ? 0 : 3600000).catch(() => {});
    }
    const events: AchievementEvent[] = [], game = this.name(appId);
    for (const [id] of live) {
      const item = this.catalog[appId]?.items.find((entry) => entry.id === id);
      if (item) events.push({ kind: "achievement", appId, game, item: { ...item, unlockedAt: known[id] } });
    }
    const awarded = this.award(appId, live.length > 0);
    if (awarded && events.length) {
      const items = this.catalog[appId].items;
      events.push({ kind: "everflame", appId, game, total: items.length, rarest: lowest(items) });
    }
    if (events.length) this.options.onEvents(events);
    return fresh.length > 0 || awarded;
  }
  /** An Everflame, once earned, is kept even if the game adds achievements later. */
  private award(appId: string, live = false) {
    const progress = this.progress();
    if (!progress || progress.everflames[appId] !== undefined || !this.complete(appId)) return false;
    if (!live && !this.catalog[appId].updated) return false;
    progress.everflames[appId] = Math.max(0, ...Object.values(progress.unlocked[appId]));
    return true;
  }
  /** The title Steam itself uses, if this game has been seen. */
  nameOf(appId: string) { return this.catalog[appId]?.name || undefined; }
  private name(appId: string) {
    return realName(this.options.games().find((game) => game.appId === appId)?.name) || this.catalog[appId]?.name || this.options.nameOf?.(appId) || "Steam game " + appId;
  }

  /** Loads the public list with global percentages unless it is recent enough. */
  private refresh(appId: string, maxAge: number): Promise<void> {
    const entry = this.catalog[appId];
    if (entry?.updated && this.now() - Date.parse(entry.updated) < maxAge) return Promise.resolve();
    const active = this.loading.get(appId);
    if (active) return active;
    const job = (async () => {
      const items = parsePublicAchievements(await this.options.get(`https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid=${appId}&language=english`), appId);
      const old = this.catalog[appId], descriptions = new Map(old?.items.map((item) => [item.id, item.description]));
      const local = this.schemas.get(appId)?.schema.items;
      // An empty answer must not wipe out a list Steam itself stored locally.
      const next = items.length || !local?.length ? items : old?.items ?? local;
      for (const item of next) item.description ||= descriptions.get(item.id) || "";
      this.catalog[appId] = { name: old?.name || "", items: next, updated: new Date(this.now()).toISOString(), played: old?.played, cover: old?.cover };
      this.dirtyCatalog = true;
    })().finally(() => this.loading.delete(appId));
    this.loading.set(appId, job);
    return job;
  }
  /** Registers every known game in the background, gently and at most weekly. */
  async registerAll(pause = 150) {
    const ids = [...new Set([...Object.keys(this.catalog).filter((id) => this.catalog[id].played), ...this.options.games().map((game) => game.appId)])]
      .filter((id) => /^\d+$/.test(id))
      .filter((id) => !(this.now() - Date.parse(this.catalog[id]?.updated || "") < 7 * DAY));
    if (!ids.length || this.pending) return;
    this.pending = ids.length;
    this.touch();
    let failures = 0, done = 0;
    try {
      await Promise.all(Array.from({ length: 3 }, async () => {
        for (let id; failures < 8 && (id = ids.shift()); ) {
          try { await this.refresh(id, 7 * DAY); failures = 0; } catch { failures++; }
          this.award(id);
          this.pending--;
          if (++done % 25 === 0) { await this.save(true); this.touch(); }
          await new Promise((resolve) => setTimeout(resolve, pause));
        }
      }));
      if (failures < 8) await this.loadCovers().catch(() => {});
    } finally {
      this.pending = 0;
      await this.save(true);
      this.touch();
    }
  }
  /** Newer games keep artwork at hashed addresses that only the store knows. */
  private async loadCovers() {
    const ids = Object.keys(this.catalog).filter((id) => this.catalog[id].items.length && this.catalog[id].cover === undefined);
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const query = { ids: batch.map((id) => ({ appid: Number(id) })), context: { language: "english", country_code: "US" }, data_request: { include_assets: true } };
      const raw = await this.options.get("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(JSON.stringify(query)));
      for (const id of batch) this.catalog[id].cover = steamPortrait(id, raw) || "";
    }
  }
  /** Asks Steam directly for one game. Needs the user's own Web API key. */
  async syncOnline(appId: string) {
    const credentials = await this.options.credentials();
    if (!credentials || !/^\d+$/.test(appId)) return false;
    const query = new URLSearchParams({ appid: appId, steamid: credentials.steamId, key: credentials.key });
    const raw = await this.options.get("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?" + query);
    const rows = raw?.playerstats?.success === true ? raw.playerstats.achievements : undefined;
    if (!Array.isArray(rows)) return false;
    const unlocks = new Map<string, number>();
    for (const row of rows)
      if (typeof row?.apiname === "string" && row.apiname.length <= 200 && row.achieved === 1)
        unlocks.set(row.apiname, Number.isSafeInteger(row.unlocktime) && row.unlocktime > 0 ? row.unlocktime : 0);
    await this.exclusive(async () => {
      // The answer belongs to the account it was requested for.
      if (this.account !== String(BigInt(credentials.steamId) - 76561197960265728n)) return;
      if (await this.ingest(appId, unlocks)) { await this.save(true); this.touch(); }
    });
    return true;
  }

  private summary(appId: string): AchievementGameSummary {
    const entry = this.catalog[appId], progress = this.progress(), known = progress?.unlocked[appId] || {};
    const times = entry.items.map((item) => known[item.id]).filter((time) => time !== undefined);
    return {
      appId, name: this.name(appId), total: entry.items.length, unlocked: times.length,
      cover: entry.cover || undefined, everflame: progress?.everflames[appId], lastUnlock: Math.max(0, ...times) || undefined, rarest: lowest(entry.items),
    };
  }
  overview(): AchievementOverview {
    const names = new Map(this.options.games().map((game) => [game.appId, game.name]));
    const games: AchievementGameSummary[] = [], unlocked: RecentUnlock[] = [], progress = this.progress();
    for (const [appId, entry] of Object.entries(this.catalog)) {
      // Games merely viewed on a store page are not part of the player's totals.
      if (!entry.items.length || !(entry.played || names.has(appId))) continue;
      const summary = this.summary(appId), known = progress?.unlocked[appId] || {};
      summary.name = realName(names.get(appId)) || summary.name;
      games.push(summary);
      for (const item of entry.items)
        if (known[item.id] !== undefined) unlocked.push({ ...item, unlockedAt: known[item.id], appId, game: summary.name });
    }
    const rarest = unlocked.reduce<RecentUnlock | undefined>((best, item) => item.percent !== undefined && (best?.percent === undefined || item.percent < best.percent) ? item : best, undefined);
    return {
      revision: this.revision, games, pending: this.pending, rarest,
      recent: unlocked.sort((a, b) => b.unlockedAt! - a.unlockedAt!).slice(0, 12),
      source: !this.account ? "no-account" : this.folder ? "ready" : "no-steam",
    };
  }
  async detail(appId: string, force = false): Promise<AchievementGameDetail> {
    if (!/^\d+$/.test(appId)) throw Error("Invalid Steam App ID.");
    let message: string | undefined;
    const before = this.catalog[appId]?.updated;
    await this.refresh(appId, force ? 0 : DAY).catch(() => {
      message = "Steam couldn't be reached. Showing the last saved achievements.";
    });
    if (force) await this.syncOnline(appId).catch(() => {});
    if (this.catalog[appId]?.updated !== before) { this.award(appId); await this.save(true); this.touch(); }
    const entry = (this.catalog[appId] ??= { name: "", items: [] }), known = this.progress()?.unlocked[appId] || {};
    return { ...this.summary(appId), updated: entry.updated, message, items: entry.items.map((item) => ({ ...item, unlockedAt: known[item.id] })) };
  }
}
function lowest(items: AchievementItem[]) {
  const values = items.map((item) => item.percent).filter((value): value is number => value !== undefined);
  return values.length ? Math.min(...values) : undefined;
}
