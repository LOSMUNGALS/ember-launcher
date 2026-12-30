import { readFile, writeFile } from "node:fs/promises";
import type { CatalogGame } from "../src/v2types";
import { storeGenres, type SimilarGames, type StoreFront, type StoreList, type StorePage } from "../src/store-types";
import { alike, readTags } from "./sale-picks";
import { ask, context, parseStoreItem, tags, type Reader } from "./steam-api";

const MINUTE = 60000, DAY = 86400000, PAGE = 36;
const wanted = { include_assets: true, include_release: true, include_platforms: true, include_reviews: true, include_basic_info: true, include_tag_count: 20, include_screenshots: true };
const orders: Record<StoreList, { sort: number; price?: object }> = {
  popular: { sort: 10 }, sellers: { sort: 12 }, rated: { sort: 21 }, new: { sort: 40 }, free: { sort: 10, price: { only_free_items: true } },
  sale: { sort: 12, price: { min_discount_percent: 20, exclude_free_items: true } },
};
const liked = (g: CatalogGame, share: number, least: number) => Boolean(g.reviews && g.reviews.total >= least && g.reviews.positive / g.reviews.total >= share);

/** The lists behind All Games, Top Sellers and a game's own page, straight from Steam's public API. */
export class Storefront {
  private fronts = new Map<string, StoreFront>();
  private working = new Map<string, Promise<any>>();
  private kept = new Map<string, { at: number; value: any }>();
  constructor(private file: string, private read: Reader, private region: () => string, private now = () => Date.now()) {}

  /** Repeated questions share one answer for a while. */
  private once<T>(key: string, age: number, job: () => Promise<T>): Promise<T> {
    key = this.region() + ":" + key;
    const old = this.kept.get(key);
    if (old && this.now() - old.at < age) return Promise.resolve(old.value);
    let work = this.working.get(key);
    if (!work) {
      work = job().then((value) => {
        if (this.kept.size > 300) this.kept.delete(this.kept.keys().next().value!);
        this.kept.set(key, { at: this.now(), value });
        return value;
      }).finally(() => this.working.delete(key));
      this.working.set(key, work);
    }
    return work;
  }
  private async games(raw: any) {
    const names = await tags(this.read);
    return (raw.response.store_items as any[]).flatMap((item) => { const game = parseStoreItem(item, raw, names); return game && (game.cover || game.portrait) ? [game] : []; });
  }
  private query(list: StoreList, start: number, count: number, tagIds: number[] = []) {
    const { sort, price } = orders[list];
    return ask(this.read, "IStoreQueryService/Query", {
      query_name: "ember", context: context(this.region()), data_request: wanted,
      query: { start, count, sort, filters: { released_only: true, type_filters: { include_games: true }, ...(price ? { price_filters: price } : {}), ...(tagIds.length ? { tagids_must_match: tagIds.map((id) => ({ tagids: [String(id)] })) } : {}) } },
    });
  }
  async browse(list: StoreList, tag = 0, page = 0): Promise<StorePage> {
    if (!Object.hasOwn(orders, list) || !Number.isSafeInteger(tag) || tag < 0 || !Number.isSafeInteger(page) || page < 0 || page > 5000) throw Error("Invalid store request.");
    return this.once(["browse", list, tag, page].join(), 20 * MINUTE, async () => {
      const raw = await this.query(list, page * PAGE, PAGE, tag ? [tag] : []), total = Number(raw.response.metadata?.total_matching_records);
      return { games: await this.games(raw), page, hasMore: Number.isFinite(total) ? (page + 1) * PAGE < total : raw.response.store_items.length === PAGE, total: Number.isFinite(total) ? total : undefined };
    });
  }
  /** Current details for games known only by their number, in the order asked. */
  async items(ids: string[]): Promise<CatalogGame[]> {
    const list = [...new Set(ids)].filter((id) => /^\d{1,12}$/.test(id)).slice(0, 200);
    if (!list.length) return [];
    return this.once("items," + list.join(), 20 * MINUTE, async () => {
      const parts = await Promise.all(Array.from({ length: Math.ceil(list.length / 50) }, (_, i) => ask(this.read, "IStoreBrowseService/GetItems", { ids: list.slice(i * 50, i * 50 + 50).map((id) => ({ appid: Number(id) })), context: context(this.region()), data_request: wanted }).then((raw) => this.games(raw))));
      const found = new Map(parts.flat().map((g) => [g.appId, g]));
      return list.flatMap((id) => found.get(id) || []);
    });
  }
  /** Most played on Steam right now. */
  async played(): Promise<CatalogGame[]> {
    return this.once("played", 10 * MINUTE, async () => {
      const raw = await this.read("https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/");
      const rows = (Array.isArray(raw?.response?.ranks) ? raw.response.ranks : []).filter((r: any) => Number.isSafeInteger(r?.appid) && r.concurrent_in_game >= 0).slice(0, 100);
      if (!rows.length) throw Error("Steam didn't send its player counts.");
      const players = new Map<string, number>(rows.map((r: any) => [String(r.appid), Number(r.concurrent_in_game)]));
      return (await this.items([...players.keys()])).map((g) => ({ ...g, players: players.get(g.appId) }));
    });
  }
  /** Games that share the most with this one, and what players call this one. */
  async similar(id: string): Promise<SimilarGames> {
    if (!/^\d{1,12}$/.test(id)) return { tags: [], games: [] };
    return this.once("similar," + id, 6 * 60 * MINUTE, async () => {
      const [raw, names] = await Promise.all([ask(this.read, "IStoreBrowseService/GetItems", { ids: [{ appid: Number(id) }], context: context(this.region()), data_request: { include_tag_count: 20 } }), tags(this.read)]);
      const own = readTags(raw.response.store_items.find((x: any) => String(x?.appid) === id)), top = [...own].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
      const labels = top.flatMap((id) => { const name = names.get(id); return name && !/nudity|nsfw|sexual|hentai/i.test(name) ? [{ id, name }] : []; }).slice(0, 12);
      if (!top.length) return { tags: labels, games: [] };
      const pools = await Promise.all([top.slice(0, 4), top.slice(0, 2), top.slice(1, 3)].map((list) => this.query("popular", 0, 100, list).catch(() => undefined)));
      const scores = new Map<string, number>(), games: CatalogGame[] = [];
      for (const pool of pools) if (pool) {
        for (const item of pool.response.store_items) scores.set(String(item?.appid), alike(own, readTags(item)));
        games.push(...await this.games(pool));
      }
      const unique = [...new Map(games.map((g) => [g.appId, g])).values()].filter((g) => g.appId !== id && g.content !== "explicit" && liked(g, 0.7, 50));
      // Between two close matches, the one more people know comes first.
      const score = (g: CatalogGame) => scores.get(g.appId)! + 0.09 * Math.log10(g.reviews!.total);
      return { tags: labels, games: unique.sort((a, b) => score(b) - score(a)).slice(0, 16) };
    });
  }
  /** Everything on the first page of All Games. */
  async front(): Promise<StoreFront> {
    const region = this.region();
    if (!this.fronts.has(region)) {
      const saved: StoreFront | undefined = await readFile(this.file, "utf8").then(JSON.parse).catch(() => undefined);
      if (saved?.region === region && Array.isArray(saved.featured) && saved.featured.length) this.fronts.set(region, saved);
    }
    const saved = this.fronts.get(region);
    if (saved && this.now() - saved.updated < 60 * MINUTE) return saved;
    try {
      return await this.once("front", 0, async () => {
        const front = await this.build(region);
        this.fronts.set(region, front);
        await writeFile(this.file, JSON.stringify(front), { mode: 0o600 }).catch(() => {});
        return front;
      });
    } catch (error) {
      if (saved) return { ...saved, old: true };
      throw error;
    }
  }
  private async build(region: string): Promise<StoreFront> {
    // Ember refuses answers over 4 MB, so long lists are asked for in parts.
    const load = async (list: StoreList, start: number, count: number) => (await Promise.all(Array.from({ length: Math.ceil(count / 100) }, (_, i) => this.query(list, start + i * 100, Math.min(100, count - i * 100)).then((raw) => this.games(raw))))).flat();
    const [popular, more, sale, rated, free, played] = await Promise.all([load("popular", 0, 200), load("popular", 200, 200).catch(() => []), load("sale", 0, 60).catch(() => []), load("rated", 0, 60).catch(() => []), load("free", 0, 40).catch(() => []), this.played().catch(() => [])]);
    // The first page is seen by everyone, so adults-only games stay in the full lists.
    const clean = (list: CatalogGame[]) => list.filter((g) => g.content !== "explicit" && !g.tags.some((t) => /sexual content|hentai|nsfw/i.test(t))), pool = clean([...popular, ...more]);
    if (!pool.length) throw Error("Steam has no games to show right now.");
    const recent = (g: CatalogGame, days: number) => Boolean(g.releaseTimestamp && this.now() - g.releaseTimestamp < days * DAY);
    const fresh = pool.filter((g) => recent(g, 75) && liked(g, 0.6, 20)), deals = clean(sale).filter((g) => liked(g, 0.7, 200));
    const strong = (g: CatalogGame) => liked(g, 0.78, 300) && g.screenshots.length >= 4 && Boolean(g.banner);
    // New games, good deals and favorites take turns at the top.
    const lanes = [fresh.filter((g) => strong(g) && g.reviews!.total >= 1000), deals.filter(strong), pool.filter((g) => strong(g) && !g.isFree)], featured = new Map<string, CatalogGame>();
    for (let i = 0; i < 40 && featured.size < 18; i++) for (const lane of lanes) { const g = lane[i]; if (g && featured.size < 18) featured.set(g.appId, g); }
    const used = new Set<string>();
    const genres = storeGenres.slice(0, 15).flatMap(([id, name]) => {
      const game = pool.find((g) => g.tags.slice(0, 6).includes(name) && !used.has(g.appId) && g.banner && liked(g, 0.75, 1000)) || pool.find((g) => g.tags.includes(name) && !used.has(g.appId) && g.banner);
      if (!game) return [];
      used.add(game.appId);
      return [{ id, name, art: game.banner }];
    });
    return { featured: [...featured.values()], sale: deals.slice(0, 24), fresh: fresh.slice(0, 20), rated: clean(rated).slice(0, 20), free: clean(free).filter((g) => liked(g, 0.65, 500)).slice(0, 20), played: clean(played).slice(0, 20), genres, updated: this.now(), region };
  }
}
