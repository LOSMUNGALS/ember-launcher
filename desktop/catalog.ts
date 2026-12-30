import {chartSnapshot,chartSource} from './chart-snapshots';
import {LiveCharts} from './live-charts';
import {reviewSummary,reviewUrl} from './reviews';

import {matchSteamTitle} from './title-match';
import {steamPortrait} from './store-assets';
import {searchSteamApi,steamApiDetail} from './steam-api';
import {matchesSearch} from '../src/library-search';
import { jsonHttps, requestHttps } from "./http";
import { plainText } from "./steam-dashboard";
import type { CatalogGame, Preferences } from "../src/v2types";
import type { Game } from "../src/types";
import type { StateStore } from "./state";
export function rankedRows(html: string) {
  const rows = [
    ...html.matchAll(/<a\b[^>]*class="[^"]*search_result_row[^"]*"[^>]*>/g),
  ];
  const ids: string[] = [],
    positions: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 100); i++) {
    const id = rows[i][0].match(/data-ds-appid="(\d+)"/)?.[1];
    if (id && !positions[id]) {
      ids.push(id);
      positions[id] = i + 1;
    }
  }
  return { ids, positions };
}
export const appId = (id: unknown) => {
  if (typeof id !== "string" || !/^\d{1,12}$/.test(id))
    throw Error("Invalid Steam App ID.");
  return id;
};
export class UnavailableGameError extends Error {}
export async function steamDbIds(kind:'coming'|'top') {
 const url='https://steamdb.info/stats/'+(kind==='coming'?'mostwished':'globaltopsellers')+'/';
 const response=await requestHttps(url,{},AbortSignal.timeout(10000));
 if(response.statusCode!==200){response.resume();throw Error('SteamDB returned HTTP '+response.statusCode);}
 let html='';for await(const chunk of response){html+=chunk.toString();if(html.length>4*1024*1024){response.destroy();throw Error('Ranking page too large');}}
 const body=html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1]||'';
 const ids=[...new Set([...body.matchAll(/data-appid=["'](\d+)["']/g)].map(m=>m[1]))].slice(0,100);
 if(!ids.length)throw Error('SteamDB ranking rows unavailable');return ids;
}
export function parseCatalog(id: string, raw: any, reviews: any): CatalogGame {
  if (raw?.[id]?.success === false) throw new UnavailableGameError("Steam listing unavailable.");
  const d = raw?.[id]?.success && raw[id].data;
  if (d && typeof d.type === "string" && d.type !== "game") throw new UnavailableGameError("Not a Steam game.");
  if (!d || d.type !== "game" || String(d.steam_appid) !== id)
    throw Error("Not an available Steam game.");
  const descriptors = d.content_descriptors?.ids;
  const content = !Array.isArray(descriptors)
    ? "uncertain"
    : descriptors.some((x: number) => [3, 4].includes(x))
      ? "explicit"
      : "allowed";
  const q = reviews?.response?.query_summary||(reviews?.success === 1 ? reviews.query_summary : undefined);
  const valid =
    q &&
    Number.isSafeInteger(q.total_reviews) &&
    Number.isSafeInteger(q.total_positive) &&
    q.total_reviews >= 0 &&
    q.total_positive >= 0 &&
    q.total_positive <= q.total_reviews;
  const releaseDate = String(d.release_date?.date || "To be announced");
  const stamp = Date.parse(releaseDate);
  const image = (u: unknown) =>
    typeof u === "string" &&
    /^https:\/\/(?:[\w-]+\.)*(?:steamstatic\.com|steamcdn-a\.akamaihd\.net)\//.test(
      u,
    )
      ? u
      : "";
  return {
    appId: id,
    isFree: d.is_free === true,
    trailers: (d.movies||[]).map((m:any)=>image(m.mp4?.max || m.mp4?.['480'] || m.webm?.max || m.hls_h264)).filter(Boolean).slice(0,3),
    title: String(d.name).slice(0, 200),
    cover: image(d.header_image),
    banner: image(d.background_raw || d.background || d.header_image),
    screenshots: (d.screenshots || [])
      .slice(0, 12)
      .map((s: any) => image(s.path_full))
      .filter(Boolean),
    description: plainText(d.about_the_game || d.short_description),
    developers: (d.developers || []).map(String).slice(0, 20),
    publishers: (d.publishers || []).map(String).slice(0, 20),
    genres: (d.genres || [])
      .map((g: any) => String(g.description))
      .slice(0, 20),
    tags: [],
    platforms: [
      ...(d.platforms?.windows ? ["windows" as const] : []),
      ...(d.platforms?.mac ? ["mac" as const] : []),
    ],
    comingSoon: d.release_date?.coming_soon === true,
    releaseDate,
    releaseTimestamp: Number.isFinite(stamp) ? stamp : undefined,
    reviews: valid
      ? {
          positive: q.total_positive,
          total: q.total_reviews,
          summary: String(q.review_score_desc || "Not Enough Reviews"),
        }
      : undefined,
    controller: d.controller_support === "full" || d.categories?.some?.((c: any) => c?.id === 28) ? "full" : d.categories?.some?.((c: any) => c?.id === 18) ? "partial" : "none",
    price: d.is_free ? "Free" : d.price_overview?.final_formatted,
    ...(!d.is_free && d.price_overview?.discount_percent > 0 && d.price_overview.initial_formatted ? { percent: Number(d.price_overview.discount_percent), was: String(d.price_overview.initial_formatted).slice(0, 40) } : {}),
    content,
    updated: new Date().toISOString(),
  };
}
export function quality(g: CatalogGame, p: Preferences) {
  const r = g.reviews;
  if (!r || r.total < p.minimumReviews) return true;
  return r.total > 0 && (r.positive / r.total) * 100 >= p.minimumPositive;
}
export function recommendationScore(
  g: CatalogGame,
  library: Game[],
  catalog: Record<string, CatalogGame>,
) {
  let relevance = 0;
  for (const owned of library) {
    const meta = owned.steamId && catalog[owned.steamId];
    if (!meta) continue;
    const minutes = owned.steam?.playtimeMinutes ?? owned.seconds / 60;
    const overlap = g.genres.filter((x) => meta.genres.includes(x)).length;
    const recency = owned.steam?.lastPlayed
      ? Math.max(0, 1 - (Date.now() / 1000 - owned.steam.lastPlayed) / 2592000)
      : 0;
    relevance += overlap * (Math.log1p(minutes) + recency);
  }
  const r = g.reviews;
  return (
    relevance +
    (r && r.total
      ? ((r.positive + 5) / (r.total + 10)) * Math.log1p(r.total)
      : 0)
  );
}
export class CatalogService {
  private charts:LiveCharts;
  private chartEntries=[...chartSnapshot('coming'),...chartSnapshot('top')];
  async chartDetail(id:string,full=false):Promise<CatalogGame> {
    const entry=this.chartEntries.find(g=>g.appId===id);if(!entry)throw Error('Chart entry not found.');
    const old=this.store.data.catalog[id];
    if(!full && entry.portrait && !old?.artworkVersion){const seeded={...entry,...old,portrait:old?.portrait||entry.portrait,artworkVersion:2,updated:new Date().toISOString()};this.store.data.catalog[id]=seeded;return seeded;}
    if(!full&&old?.artworkVersion===2&&Date.now()-Date.parse(old.updated)<86400000){const result={...old,chartRank:entry.chartRank,discoveryList:entry.discoveryList};this.store.data.catalog[id]=result;return result;}
    let steamId=old?.steamAppId||entry.steamAppId;
    let cover=old?.cover||entry.cover;
    try{
      if(!steamId){const found=await this.readJson('https://store.steampowered.com/api/storesearch/?term='+encodeURIComponent(entry.title)+'&l=english&cc='+this.store.data.preferences.region);const match=matchSteamTitle(entry.title,found.items);if(match){steamId=String(match.id);cover=match.tiny_image||cover;}}
      if(steamId){
        const raw=await this.readJson('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json='+encodeURIComponent(JSON.stringify({ids:[{appid:Number(steamId)}],context:{language:'english',country_code:this.store.data.preferences.region},data_request:{include_assets:true}}))).catch(()=>null);
        const portrait=steamPortrait(steamId,raw);
        const meta=full?await this.detail(steamId).catch(()=>this.store.data.catalog[steamId!]):this.store.data.catalog[steamId];
        const result:CatalogGame={...entry,...meta,appId:id,steamAppId:steamId,origin:undefined,chartRank:entry.chartRank,productType:entry.productType,discoveryList:entry.discoveryList,comingSoon:entry.discoveryList==='coming'?(meta?.comingSoon??entry.comingSoon):entry.comingSoon,portrait:portrait||meta?.portrait||entry.portrait,cover:meta?.cover||cover,purchaseUrl:entry.productType==='game'?undefined:`https://store.steampowered.com/app/${steamId}/`,updated:new Date().toISOString(),artworkVersion:portrait?2:undefined};
        this.store.data.catalog[id]=result;return result;
      }
    }catch{/* Preserve verified IDs and bundled artwork on transient failures. */}
    const result={...entry,...old,steamAppId:steamId,cover};this.store.data.catalog[id]=result;return result;
  }
  private reviewPending=new Map<string,Promise<CatalogGame>>();
  private async ensureReviews(game:CatalogGame){
    const id=game.steamAppId||game.appId;if(!/^\d+$/.test(id))return game;
    if(game.reviewsChecked&&Date.now()-Date.parse(game.reviewsChecked)<(game.reviewsUpdated===game.reviewsChecked?21600000:300000))return game;
    const existing=this.reviewPending.get(id);if(existing)return existing;
    const task=(async()=>{const raw=await this.readJson(reviewUrl(id)).catch(()=>undefined),reviews=reviewSummary(raw),checked=new Date().toISOString();const result={...game,reviews:reviews||game.reviews,reviewsChecked:checked,reviewsUpdated:reviews?checked:game.reviewsUpdated,reviewsSource:reviews?'Steam':game.reviewsSource};
      for(const [key,cached] of Object.entries(this.store.data.catalog))if((cached.steamAppId||cached.appId)===id)this.store.data.catalog[key]={...cached,reviews:result.reviews,reviewsChecked:checked,reviewsUpdated:result.reviewsUpdated,reviewsSource:result.reviewsSource};
      this.store.data.catalog[game.appId]=result;await this.store.save();return result;
    })().finally(()=>this.reviewPending.delete(id));this.reviewPending.set(id,task);return task;
  }
  private pending = new Map<string, Promise<CatalogGame>>();
  constructor(private store: StateStore, private readJson:typeof jsonHttps=jsonHttps) {this.charts=new LiveCharts(store,readJson);this.applyCharts();}
  private applyCharts(){
    this.chartEntries=[...this.charts.current('coming').games,...this.charts.current('top').games];
    for(const kind of ['coming','top'] as const){
      const ids=new Set(this.chartEntries.filter(g=>g.discoveryList===kind).map(g=>g.steamAppId||g.appId));
      for(const game of Object.values(this.store.data.catalog))if(game.discoveryList===kind&&!ids.has(game.steamAppId||game.appId))game.discoveryList=undefined;
    }
    for(const entry of this.chartEntries)if(!this.store.data.catalog[entry.appId])this.store.data.catalog[entry.appId]=entry;
    const top=this.charts.current('top'),coming=this.charts.current('coming'),entries=top.games,ranks=this.store.data.rankings;
    ranks.ids=entries.map(g=>g.appId);ranks.positions=Object.fromEntries(entries.map(g=>[g.appId,g.chartRank!]));ranks.source=top.source;ranks.region=top.source.startsWith('Live Steam')?top.region:'Global';ranks.updated=top.updated;ranks.nextRefresh=Math.min(top.nextRefresh,coming.nextRefresh);ranks.error=top.error;
  }
  async refreshCharts(force=false){await Promise.all([this.charts.refresh('coming',force),this.charts.refresh('top',force)]);this.applyCharts();await this.store.save();}
  async detail(id: string, force = false, persist = true): Promise<CatalogGame> {
    appId(id);
    const old = this.store.data.catalog[id];
    if (!force && old && (old.controller !== undefined || Boolean(process.env.EMBER_DATA_DIR)) && (old.artworkVersion === 1 || Boolean(process.env.EMBER_DATA_DIR)) && Date.now() - Date.parse(old.updated) < 86400000)
      return this.ensureReviews(old);
    const active = this.pending.get(id);
    if (active) return active;
    const job = (async () => {
      const region = this.store.data.preferences.region;
      const [raw, reviews, assets] = await Promise.all([
        this.readJson(
          `https://store.steampowered.com/api/appdetails?appids=${id}&cc=${region}&l=english`,
        ).catch(async (refused) => {
          // The store website turned Ember away; Valve's API has the same page.
          const game = await steamApiDetail((address) => this.readJson(address), region, id).catch(() => undefined);
          if (!game) throw refused;
          return { fromApi: game };
        }),
        this.readJson(
          reviewUrl(id),
        ).catch(() => null),
        this.readJson('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json='+encodeURIComponent(JSON.stringify({ids:[{appid:Number(id)}],context:{language:'english',country_code:region},data_request:{include_assets:true}}))).catch(()=>null),
      ]);
      const game: CatalogGame = raw?.fromApi ? { ...raw.fromApi, reviews: reviewSummary(reviews) || raw.fromApi.reviews } : parseCatalog(id, raw, reviews);
      game.reviewsChecked=new Date().toISOString();game.reviewsSource=game.reviews?'Steam':old?.reviewsSource;game.reviewsUpdated=game.reviews?game.reviewsChecked:old?.reviewsUpdated;game.reviews??=old?.reviews;
      game.portrait=steamPortrait(id,assets);game.artworkVersion=1;game.discoveryList=old?.discoveryList;
      this.store.data.catalog[id] = game;
      if(persist)await this.store.save();
      return game;
    })();
    this.pending.set(id, job);
    try {
      return await job;
    } catch (e) {
      // Only refreshed to learn controller support: offline, the saved page still works.
      if (!force && old && old.controller === undefined && old.artworkVersion === 1 && !(e instanceof UnavailableGameError)) return this.ensureReviews(old);
      throw e;
    } finally {
      this.pending.delete(id);
    }
  }
  async search(kind: "all" | "coming" | "top", term = "", page = 0) {
    if (
      !["all", "coming", "top"].includes(kind) ||
      typeof term !== "string" ||
      term.length > 150 ||
      !Number.isInteger(page) ||
      page < 0 ||
      page > 10000
    )
      throw Error("Invalid catalog query.");
    const preferences = this.store.data.preferences;
    if(kind==='coming'&&!preferences.catalogUrl){
      await this.refreshCharts();
      const rows=this.chartEntries.filter(g=>g.discoveryList==='coming'&&g.title.toLowerCase().includes(term.toLowerCase()));
      const games:CatalogGame[]=[];
      for(let i=page*24;i<Math.min(rows.length,(page+1)*24);i+=4)games.push(...await Promise.all(rows.slice(i,Math.min(i+4,(page+1)*24)).map(g=>this.chartDetail(g.appId))));
      const chart=this.charts.current('coming');
      await this.store.save();return {games:games.filter(g=>g.comingSoon),page,hasMore:(page+1)*24<rows.length,source:chart.source+' · '+new Date(chart.updated).toLocaleString()+(chart.error?' · cached list':''),total:rows.length};
    }
    // Steam pads its lists with games that don't match. Those stay hidden, so once
    // a page holds nothing related there is no point in loading the next one.
    const related = (list: CatalogGame[]) => !term.trim() || list.some((game) => matchesSearch(term, game.title));
    // Valve's API gives a whole page of results at once. The store website below
    // stays as the backup for when it doesn't answer.
    if (kind === "all" && !preferences.catalogUrl) {
      const found = await searchSteamApi((address) => this.readJson(address), preferences.region, term, page).catch(() => undefined);
      if (found && (found.games.length || found.total === 0)) {
        const games = found.games.map((game) => {
          const old = this.store.data.catalog[game.appId];
          return (this.store.data.catalog[game.appId] = { ...old, ...game, description: game.description || old?.description || "", trailers: game.trailers?.length ? game.trailers : old?.trailers, genres: game.genres.length ? game.genres : old?.genres || [] });
        });
        await this.store.save();
        return { games: games.filter((game) => quality(game, preferences)), total: found.total, page, hasMore: related(games) && (found.total === undefined ? games.length >= 24 : (page + 1) * 24 < found.total), source: "Steam store" };
      }
    }
    // Optional permitted index accepts the same paging request and returns App IDs,
    // never scripts or download URLs. Full metadata is still verified with Valve.
    const url = preferences.catalogUrl
      ? new URL(preferences.catalogUrl)
      : new URL("https://store.steampowered.com/search/results/");
    const query = {
      term,
      start: String(page * 24),
      count: "24",
      infinite: "1",
      cc: preferences.region,
      l: "english",
      // Steam's results endpoint has historically inferred JSON from
      // `infinite=1`, but explicitly requesting it avoids an HTML response
      // when store behavior or edge routing changes.
      json: "1",
      category1: "998",
      filter:
        kind === "coming" ? "popularwishlist" : kind === "top" ? "topsellers" : "",
      sort_by: "",
      query: "",
    };
    for (const [key, value] of Object.entries(query))
      url.searchParams.set(key, value);
    let response: any;
    let ids: unknown;
    let source = preferences.catalogUrl ? "Configured catalog index" : "Steam public store search";
    try {
      response = await this.readJson(url.href);
      ids = preferences.catalogUrl
        ? response.appIds
        : [
            ...String(response.results_html || "").matchAll(
              /data-ds-appid="(\d+)"/g,
            ),
          ].map((m) => m[1]);
    } catch (error) {
      // Steam sometimes blocks its JSON search endpoint with an access page.
      // Fall back to the regular public store search page; do not attempt to
      // pass or work around a challenge. This keeps normal search usable when
      // only the JSON endpoint is unavailable.
      if (preferences.catalogUrl) throw error;
      const htmlUrl = new URL("https://store.steampowered.com/search/");
      for (const [key, value] of Object.entries(query)) {
        if (key !== "json" && key !== "infinite") htmlUrl.searchParams.set(key, value);
      }
      const htmlResponse = await requestHttps(htmlUrl.href, { Accept: "text/html" }, AbortSignal.timeout(30000));
      if (htmlResponse.statusCode !== 200) {
        htmlResponse.resume();
        throw Error("Steam store search is temporarily unavailable (HTTP " + htmlResponse.statusCode + "). Try again later.");
      }
      let html = "";
      for await (const chunk of htmlResponse) {
        html += chunk.toString();
        if (html.length > 8 * 1024 * 1024) {
          htmlResponse.destroy();
          throw Error("Steam store search response is too large.");
        }
      }
      const parsed = rankedRows(html);
      ids = parsed.ids;
      const totalMatch = html.match(/([\d,]+)\s+results?\s+match your search/i);
      response = { total_count: totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : undefined };
      source = "Steam public store search (page fallback)";
    }
    if (!Array.isArray(ids))
      throw Error("Catalog provider returned no appIds.");
    const unique = [
      ...new Set<string>(
        ids.filter((x: unknown) => typeof x === "string" && /^\d+$/.test(x)),
      ),
    ].slice(0, 24);
    const games: CatalogGame[] = [];
    for (let offset = 0; offset < unique.length; offset += 4) {
      const group = await Promise.allSettled(
        unique.slice(offset, offset + 4).map((id) => this.detail(id)),
      );
      for (const r of group)
        if (
          r.status === "fulfilled" &&
          quality(r.value, preferences) &&
          (kind !== "coming" || r.value.comingSoon)
        )
          {if(kind==='coming'||kind==='top')r.value.discoveryList=kind;games.push(r.value);}
    }
    return {
      games,
      total: Number.isFinite(response.total_count)
        ? response.total_count
        : undefined,
      page,
      hasMore: related(games) && (Number.isFinite(response.total_count)
        ? (page + 1) * 24 < response.total_count
        : unique.length >= 24),
      source: source,
    };
  }
  async refreshRankings(force=false) {
    await this.refreshCharts(force);return this.store.data.rankings;
  }
}
