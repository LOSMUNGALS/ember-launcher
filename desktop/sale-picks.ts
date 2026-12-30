import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { EmberEvent, SalePick, SalePicks } from "../src/event-data/types";
import type { Game } from "../src/types";
import { steamAsset } from "./store-assets";

type Reader = (url: string) => Promise<any>;
type Tags = Map<number, number>;
export interface Played { appId: string; name: string; weight: number; tags: Tags }
export interface Candidate extends Omit<SalePick, "because"> { tags: Tags; popularity: number }
const API = "https://api.steampowered.com/", HOUR = 3600000, WANTED = 100;

/** How much each game says about what someone likes: hours count, recent ones more. */
export function playedGames(games: Game[], now: number): Omit<Played, "tags">[] {
  const best = new Map<string, Omit<Played, "tags">>();
  for (const game of games) {
    const appId = game.steamId || game.catalogId;
    // Hidden games must never show up as a reason on screen.
    if (game.hidden || !appId || !/^\d{1,12}$/.test(appId)) continue;
    const hours = Math.max((game.steam?.playtimeMinutes || 0) / 60, game.seconds / 3600);
    if (hours < 0.5) continue;
    const last = Math.max((game.steam?.lastPlayed || 0) * 1000, Date.parse(game.lastPlayed || "") || 0);
    const recent = last ? Math.exp(-Math.max(0, now - last) / (180 * 24 * HOUR)) : 0;
    const weight = Math.log2(1 + hours) * (0.6 + 0.6 * recent) * (game.favorite ? 1.3 : 1);
    if (!best.has(appId) || best.get(appId)!.weight < weight) best.set(appId, { appId, name: game.name, weight });
  }
  return [...best.values()].sort((a, b) => b.weight - a.weight).slice(0, 45);
}
export const readTags = (item: any): Tags => {
  const rows = (Array.isArray(item?.tags) ? item.tags : []).filter((t: any) => Number.isSafeInteger(t?.tagid) && t.weight > 0), top = Math.max(1, ...rows.map((t: any) => t.weight));
  return new Map(rows.map((t: any) => [t.tagid, t.weight / top]));
};
/** One store entry as a candidate, or nothing if it isn't a real deal in this sale. */
export function saleCandidate(item: any, raw: any, ends: number, mac: boolean): Candidate | undefined {
  if (item?.success !== 1 || item.type !== 0 || !Number.isSafeInteger(item.appid) || !item.name || item.release?.is_coming_soon) return;
  if (!(mac ? item.platforms?.mac : item.platforms?.windows)) return;
  if ((item.content_descriptorids || []).some((n: number) => n === 3 || n === 4)) return;
  const offer = item.best_purchase_option, percent = Number(offer?.discount_pct), review = item.reviews?.summary_filtered;
  if (!(percent >= 10) || !offer.formatted_final_price || !offer.formatted_original_price) return;
  // Only discounts that end with the sale belong to it.
  if (!(offer.active_discounts || []).some((d: any) => Math.abs(Number(d?.discount_end_date) * 1000 - ends) <= 2 * HOUR)) return;
  const id = String(item.appid), reviews = Number(review?.review_count) || 0;
  return {
    appId: id, title: String(item.name).slice(0, 200), image: steamAsset(id, raw, ["header", "main_capsule"]) || "", percent,
    price: String(offer.formatted_final_price).slice(0, 40), was: String(offer.formatted_original_price).slice(0, 40), cents: Number(offer.final_price_in_cents) || 0,
    positive: Number(review?.percent_positive) || 0, reviews, popularity: Math.log10(1 + reviews), tags: readTags(item),
  };
}
const length = (tags: Tags) => Math.sqrt([...tags.values()].reduce((sum, v) => sum + v * v, 0)) || 1;
export const alike = (a: Tags, b: Tags) => { let sum = 0; for (const [tag, v] of a) sum += v * (b.get(tag) || 0); return sum / (length(a) * length(b)); };
/** Sequels and editions share their first words; a few of each series is enough. */
const series = (title: string) => title.toLowerCase().replace(/[™®©:’'.\-–—]/g, " ").replace(/\b(the|a|tom|clancy|s)\b/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");

export function rankSale(candidates: Candidate[], played: Played[], minimumPositive = 70, wanted = WANTED): SalePick[] {
  const pool = [...new Map(candidates.map((c) => [c.appId, c])).values()].filter((c) => c.reviews >= 200 && c.positive >= Math.max(70, minimumPositive));
  // Tags nearly every game has, like Singleplayer, say little about taste.
  const seen = new Map<number, number>();
  for (const c of pool) for (const tag of c.tags.keys()) seen.set(tag, (seen.get(tag) || 0) + 1);
  const rare = (tags: Tags): Tags => new Map([...tags].map(([tag, v]) => [tag, v * Math.log(1 + pool.length / (1 + (seen.get(tag) || 0)))]));
  const history = played.filter((g) => g.tags.size).map((g) => ({ ...g, tags: rare(g.tags) })), heaviest = Math.max(1e-6, ...history.map((g) => g.weight));
  const taste: Tags = new Map();
  for (const g of history) { const size = length(g.tags); for (const [tag, v] of g.tags) taste.set(tag, (taste.get(tag) || 0) + (v / size) * g.weight); }
  const scored = pool.map((c) => {
    const tags = rare(c.tags);
    let near = 0, because: string | undefined;
    for (const g of history) {
      const same = alike(tags, g.tags), pull = same * (g.weight / heaviest) ** 0.35;
      if (pull > near) { near = pull; because = same >= 0.3 ? g.name : undefined; }
    }
    // Few reviews make a high score less certain.
    const liked = (c.positive / 100) * (1 - 1 / Math.sqrt(1 + c.reviews / 40)), good = Math.max(0, (liked - 0.6) / 0.4) * 0.7 + Math.min(1, c.popularity / 5.5) * 0.3;
    const score = history.length ? 0.4 * alike(tags, taste) + 0.25 * near + 0.3 * good + 0.05 * (c.percent / 100) : 0.85 * good + 0.15 * (c.percent / 100);
    return { c, because, score };
  }).sort((a, b) => b.score - a.score || b.c.reviews - a.c.reviews);
  const count = new Map<string, number>(), picks: SalePick[] = [];
  for (const { c, because } of scored) {
    const key = series(c.title), n = count.get(key) || 0;
    if (n >= 3) continue;
    count.set(key, n + 1);
    const { tags: _tags, popularity: _popularity, ...pick } = c;
    picks.push({ ...pick, because });
    if (picks.length >= wanted) break;
  }
  return picks;
}

/** Builds each player's own list from Steam's public store data and keeps it for a few hours. */
export class SalePicker {
  private saved?: { key: string; result: SalePicks };
  private working?: { key: string; job: Promise<SalePicks> };
  constructor(private file: string, private read: Reader, private now = () => Date.now()) {}
  async picks(event: EmberEvent, options: { games: Game[]; owned: string[]; region: string; minimumPositive: number; mac: boolean }): Promise<SalePicks> {
    const played = playedGames(options.games, this.now());
    // Another player, region or favorite game means another list; an hour more of play doesn't.
    const key = createHash("sha256").update(JSON.stringify([event.id, options.region, options.minimumPositive, options.mac, played.slice(0, 12).map((g) => g.appId).sort()])).digest("hex");
    this.saved ??= await readFile(this.file, "utf8").then(JSON.parse).catch(() => undefined);
    const saved = this.saved?.key === key && Array.isArray(this.saved.result?.picks) ? this.saved.result : undefined;
    const mine = new Set([...options.owned, ...options.games.flatMap((g) => (g.owned || g.installed || g.store === "steam" ? [g.steamId, g.catalogId] : [])).filter(Boolean) as string[]]);
    // A game bought since then drops out right away.
    const without = (result: SalePicks) => ({ ...result, picks: result.picks.filter((p) => !mine.has(p.appId)).slice(0, WANTED) });
    if (saved && this.now() - saved.updated < 6 * HOUR) return without(saved);
    if (this.working?.key !== key) {
      const job = this.build(event, played, mine, options).then(async (result) => {
        this.saved = { key, result };
        await writeFile(this.file, JSON.stringify(this.saved), { mode: 0o600 }).catch(() => {});
        return result;
      }).finally(() => { if (this.working?.job === job) this.working = undefined; });
      this.working = { key, job };
    }
    try { return without(await this.working!.job); } catch (error) {
      if (saved) return { ...without(saved), old: true };
      throw error;
    }
  }
  private async ask(method: string, body: object) {
    const raw = await this.read(API + method + "/v1/?input_json=" + encodeURIComponent(JSON.stringify(body)));
    if (!raw?.response || (raw.response.store_items !== undefined && !Array.isArray(raw.response.store_items))) throw Error("Steam returned an invalid store answer.");
    return raw;
  }
  private async build(event: EmberEvent, history: Omit<Played, "tags">[], mine: Set<string>, options: { region: string; minimumPositive: number; mac: boolean }): Promise<SalePicks> {
    const context = { language: "english", country_code: options.region }, ends = Date.parse(event.ends);
    let played: Played[] = [];
    if (history.length) {
      const raw = await this.ask("IStoreBrowseService/GetItems", { ids: history.map((g) => ({ appid: Number(g.appId) })), context, data_request: { include_tag_count: 20 } });
      const items = new Map<string, any>((raw.response.store_items || []).filter((i: any) => i?.success === 1 && i.type === 0).map((i: any) => [String(i.appid), i]));
      played = history.flatMap((g) => (items.has(g.appId) ? [{ ...g, tags: readTags(items.get(g.appId)) }] : []));
    }
    const favorites = new Map<number, number>();
    for (const g of played) for (const [tag, v] of g.tags) favorites.set(tag, (favorites.get(tag) || 0) + v * g.weight);
    const query = (start: number, count: number, tags: number[]) => ({
      query_name: "ember", context, query: { start, count, sort: 10, filters: { type_filters: { include_games: true }, price_filters: { min_discount_percent: 10, exclude_free_items: true }, ...(tags.length ? { tagids_must_match: tags.map((tag) => ({ tagids: [String(tag)] })) } : {}) } },
      data_request: { include_assets: true, include_tag_count: 20, include_reviews: true, include_platforms: true, include_release: true },
    });
    // The sale's most popular games, plus the most popular ones of each kind this player likes.
    const wanted = [query(0, 200, []), query(200, 200, []), ...[...favorites].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tag]) => query(0, 150, [tag]))];
    if (!played.length) wanted.push(query(400, 200, []));
    const found: Candidate[] = [];
    let failed: unknown;
    for (let i = 0; i < wanted.length; i += 3)
      for (const answer of await Promise.allSettled(wanted.slice(i, i + 3).map((body) => this.ask("IStoreQueryService/Query", body))))
        if (answer.status === "rejected") failed = answer.reason;
        else for (const item of answer.value.response.store_items || []) { const c = saleCandidate(item, answer.value, ends, options.mac); if (c && !mine.has(c.appId)) found.push(c); }
    // Some spare games replace the ones bought before the next refresh.
    const picks = rankSale(found, played, options.minimumPositive, WANTED + 20);
    if (!picks.length) throw failed || Error("Steam has no sale games to show right now.");
    return { picks, basedOn: played.slice(0, 5).map((g) => g.name), updated: this.now(), region: options.region };
  }
}
