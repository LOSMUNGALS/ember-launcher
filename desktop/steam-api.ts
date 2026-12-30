import type { CatalogGame } from "../src/v2types";
import { steamAsset, steamPortrait } from "./store-assets";

// Valve's public Web API answers store questions in one request, without the
// store website, which refuses automated visitors from time to time.
export type Reader = (url: string) => Promise<any>;
const API = "https://api.steampowered.com/", PAGE = 24, CDN = "https://shared.akamai.steamstatic.com/store_item_assets/";
const wanted = { include_assets: true, include_release: true, include_platforms: true, include_reviews: true, include_basic_info: true, include_tag_count: 20, include_screenshots: true, include_trailers: true, include_full_description: true };
// Steam's genre names; the API lists them among a game's tags.
const genres = new Set(["Action", "Adventure", "Casual", "Indie", "Massively Multiplayer", "RPG", "Racing", "Simulation", "Sports", "Strategy", "Early Access", "Free to Play"]);
let tagNames: { language: string; names: Promise<Map<number, string>> } | undefined;

export const ask = async (read: Reader, method: string, body: object) => {
  const answer = await read(API + method + "/v1/?input_json=" + encodeURIComponent(JSON.stringify(body)));
  const response = answer?.response;
  // Without matches Steam sends only the count and leaves the list out.
  if (response && response.store_items === undefined && Number.isSafeInteger(response.metadata?.total_matching_records)) response.store_items = [];
  if (!Array.isArray(response?.store_items)) throw Error("Steam returned an invalid store answer.");
  return answer;
};
export const context = (region: string) => ({ language: "english", country_code: region });
export function tags(read: Reader) {
  tagNames ??= { language: "english", names: read(API + "IStoreService/GetTagList/v1/?language=english").then((r) => new Map<number, string>((r?.response?.tags || []).map((t: any) => [Number(t.tagid), String(t.name)]))) };
  return tagNames.names.catch(() => { tagNames = undefined; return new Map<number, string>(); });
}
const plain = (text: unknown) => String(text || "").replace(/\[img[^\]]*\](?:[^[]*\[\/img\])?/gi, " ").replace(/\[\*\]/g, "\n• ").replace(/\[\/(?:p|h\d|list|olist|li)\]/gi, "\n").replace(/\[[^\]\n]{1,300}\]/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const names = (list: any) => (Array.isArray(list) ? list.map((entry: any) => String(entry?.name || "")).filter(Boolean).slice(0, 20) : []);
const file = (value: unknown, pattern: RegExp) => (typeof value === "string" && pattern.test(value) && !value.includes("..") ? value : undefined);

const discount = (item: any) => {
  const offer = item.best_purchase_option, percent = Number(offer?.discount_pct);
  return !item.is_free && percent > 0 && percent <= 100 && offer.formatted_original_price ? { percent, was: String(offer.formatted_original_price).slice(0, 40) } : { percent: undefined, was: undefined };
};
/** Reads one store entry; anything that is not an available game is left out. */
export function parseStoreItem(item: any, raw: any, tagList: Map<number, string>): CatalogGame | undefined {
  if (item?.success !== 1 || item.type !== 0 || !Number.isSafeInteger(item.appid) || !item.name) return;
  const id = String(item.appid), info = item.basic_info || {}, release = item.release || {}, review = item.reviews?.summary_filtered;
  const stamp = Number(release.steam_release_date) * 1000, dated = Number.isFinite(stamp) && stamp > 0, coming = release.is_coming_soon === true;
  const date = dated && (!coming || release.coming_soon_display === "date_full") ? new Date(stamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : release.custom_release_date_message ? String(release.custom_release_date_message).slice(0, 100) : dated && release.coming_soon_display === "date_year" ? String(new Date(stamp).getUTCFullYear()) : "To be announced";
  const labels = (item.tags || []).map((t: any) => tagList.get(Number(t.tagid))).filter(Boolean) as string[], controllers: unknown[] = item.categories?.controller_categoryids || [];
  const total = Number(review?.review_count), share = Number(review?.percent_positive), now = new Date().toISOString();
  return {
    appId: id, title: String(item.name).slice(0, 200), isFree: item.is_free === true,
    cover: steamAsset(id, raw, ["header"]) || "", capsule: steamAsset(id, raw, ["main_capsule", "header"]), banner: steamAsset(id, raw, ["library_hero", "header"]) || "", portrait: steamPortrait(id, raw), artworkVersion: 1,
    screenshots: (item.screenshots?.all_ages_screenshots || []).flatMap((s: any) => { const f = file(s?.filename, /^steam\/apps\/\d+\/[\w/.-]+\.(?:jpg|png)(?:\?t=\d+)?$/); return f ? [CDN + f.replace(/\.(jpg|png)/, ".1920x1080.$1")] : []; }).slice(0, 12),
    trailers: (item.trailers?.highlights || []).flatMap((t: any) => { const f = file(t?.adaptive_trailers?.find((a: any) => a?.encoding === "hls_h264")?.cdn_path, /^[\w/.-]+\.m3u8$/); return f ? ["https://video.akamai.steamstatic.com/store_trailers/" + f] : []; }).slice(0, 3),
    description: plain(item.full_description_bbcode) || plain(info.short_description),
    developers: names(info.developers), publishers: names(info.publishers), genres: labels.filter((name) => genres.has(name)), tags: labels.filter((name) => name !== "Nudity").slice(0, 12),
    platforms: [...(item.platforms?.windows ? ["windows" as const] : []), ...(item.platforms?.mac ? ["mac" as const] : [])],
    comingSoon: coming, releaseDate: date, releaseTimestamp: dated ? stamp : undefined,
    ...(Number.isSafeInteger(total) && total >= 0 && share >= 0 && share <= 100 ? { reviews: { positive: Math.round((total * share) / 100), total, summary: String(review.review_score_label || "Not Enough Reviews").slice(0, 100) }, reviewsSource: "Steam", reviewsUpdated: now } : {}),
    reviewsChecked: now, price: item.is_free ? "Free" : item.best_purchase_option?.formatted_final_price, ...discount(item),
    controller: controllers.includes(28) ? "full" : controllers.includes(18) ? "partial" : "none",
    content: !Array.isArray(item.content_descriptorids) ? "uncertain" : item.content_descriptorids.some((n: number) => [3, 4].includes(n)) ? "explicit" : "allowed",
    updated: now,
  };
}
/** One page of the store: matches for a search, or popular games without one. */
export async function searchSteamApi(read: Reader, region: string, term: string, page: number) {
  const filters = { type_filters: { include_games: true } }, start = page * PAGE, search = term.trim();
  const [raw, tagList] = await Promise.all([
    search
      ? ask(read, "IStoreQueryService/SearchSuggestions", { query_name: "ember", context: context(region), search_term: search, max_results: Math.min(1000, start + PAGE), filters, data_request: page ? { include_basic_info: false } : wanted })
      : ask(read, "IStoreQueryService/Query", { query_name: "ember", query: { start, count: PAGE, sort: 10, filters }, context: context(region), data_request: wanted }),
    tags(read),
  ]);
  const total = Number(raw.response.metadata?.total_matching_records);
  // Later search pages first learn which games they contain, then load only those.
  const ids = search && page ? raw.response.store_items.slice(start, start + PAGE).map((x: any) => x?.appid).filter(Number.isSafeInteger) : undefined;
  const full = ids ? (ids.length ? await ask(read, "IStoreBrowseService/GetItems", { ids: ids.map((appid: number) => ({ appid })), context: context(region), data_request: wanted }) : { response: { store_items: [] } }) : raw;
  return { games: full.response.store_items.flatMap((item: any) => parseStoreItem(item, full, tagList) || []) as CatalogGame[], total: Number.isSafeInteger(total) ? total : undefined };
}
export async function steamApiDetail(read: Reader, region: string, id: string): Promise<CatalogGame | undefined> {
  const [raw, tagList] = await Promise.all([ask(read, "IStoreBrowseService/GetItems", { ids: [{ appid: Number(id) }], context: context(region), data_request: wanted }), tags(read)]);
  return parseStoreItem(raw.response.store_items.find((x: any) => String(x?.appid) === id), raw, tagList);
}
