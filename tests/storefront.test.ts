import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Storefront } from "../desktop/storefront";
import { parseStoreItem } from "../desktop/steam-api";
import { parseCatalog } from "../desktop/catalog";
import { plainText } from "../desktop/steam-dashboard";
import { countdown } from "../src/store-types";

const DAY = 86400000, now = Date.UTC(2026, 11, 29);
const tagNames = [[19, "Action"], [122, "RPG"], [1667, "Horror"], [12095, "Sexual Content"]];
const item = (id: number, extra: any = {}) => ({
  appid: id, success: 1, type: 0, name: "Game " + id, tags: [{ tagid: 19, weight: 100 }, { tagid: 122, weight: 60 }], content_descriptorids: [],
  assets: { asset_url_format: `steam/apps/${id}/\${FILENAME}?t=1`, header: "h/header.jpg", main_capsule: "c/capsule_616x353.jpg", library_capsule: "l/library_capsule.jpg", library_hero: "b/library_hero.jpg" },
  release: { steam_release_date: Math.round((now - 400 * DAY) / 1000) }, platforms: { windows: true }, reviews: { summary_filtered: { review_count: 5000, percent_positive: 90, review_score_label: "Very Positive" } },
  best_purchase_option: { formatted_final_price: "$20.00" }, screenshots: { all_ages_screenshots: [1, 2, 3, 4].map((n) => ({ filename: `steam/apps/${id}/s${n}.jpg` })) }, ...extra,
});
const sale = { best_purchase_option: { formatted_final_price: "$5.00", formatted_original_price: "$20.00", discount_pct: 75 } };
async function setup(t: any, answer: (method: string, body: any) => any[]) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ember-front-")), calls: { method: string; body: any }[] = [], state = { down: false, at: now, region: "US" };
  t.after(() => rm(dir, { recursive: true, force: true }));
  const read = async (url: string) => {
    if (state.down) throw Error("offline");
    if (url.includes("GetTagList")) return { response: { tags: tagNames.map(([tagid, name]) => ({ tagid, name })) } };
    if (url.includes("GetGamesByConcurrentPlayers")) return { response: { ranks: [{ appid: 2, concurrent_in_game: 900 }, { appid: 1, concurrent_in_game: 500 }] } };
    const method = url.match(/com\/(\w+\/\w+)/)![1], body = JSON.parse(decodeURIComponent(url.split("input_json=")[1]));
    calls.push({ method, body });
    const store_items = answer(method, body);
    return { response: { metadata: { total_matching_records: 1000 }, store_items } };
  };
  const make = () => new Storefront(path.join(dir, "front.json"), read, () => state.region, () => state.at);
  return { store: make(), make, calls, state };
}
const byIds = (body: any) => body.ids.map((x: any) => item(x.appid));

test("prices show a discount only while there is one", () => {
  const raw = (i: any) => ({ response: { store_items: [i] } }), read = (i: any) => parseStoreItem(i, raw(i), new Map(tagNames as any))!;
  const cut = read(item(5, sale)), full = read(item(5)), free = read(item(5, { is_free: true, ...sale }));
  assert.deepEqual([cut.price, cut.was, cut.percent], ["$5.00", "$20.00", 75]);
  assert.ok("percent" in full && full.percent === undefined, "An ended sale must overwrite the saved one");
  assert.deepEqual([free.price, free.percent], ["Free", undefined]);
  assert.deepEqual(cut.tags, ["Action", "RPG"]); assert.match(cut.capsule!, /capsule_616x353/);
  const page = parseCatalog("7", { 7: { success: true, data: { type: "game", steam_appid: 7, name: "Seven", price_overview: { final_formatted: "$3", initial_formatted: "$6", discount_percent: 50 } } } }, null);
  assert.deepEqual([page.price, page.was, page.percent], ["$3", "$6", 50]);
});
test("browsing pages through a genre, validates requests and asks once", async (t) => {
  const f = await setup(t, (_m, body) => Array.from({ length: body.query.count }, (_, i) => item(body.query.start + i + 1)));
  const [a, b] = await Promise.all([f.store.browse("sale", 122, 1), f.store.browse("sale", 122, 1)]);
  assert.equal(a, b); assert.equal(f.calls.length, 1); assert.equal(a.games.length, 36); assert.equal(a.games[0].appId, "37"); assert.equal(a.hasMore, true);
  const { filters } = f.calls[0].body.query; assert.deepEqual(filters.tagids_must_match, [{ tagids: ["122"] }]); assert.equal(filters.price_filters.min_discount_percent, 20);
  f.state.region = "MX"; await f.store.browse("sale", 122, 1); assert.equal(f.calls[1].body.context.country_code, "MX");
  for (const bad of [["toString", 0, 0], ["popular", -1, 0], ["popular", 0, 1.5]] as any) await assert.rejects(f.store.browse(...(bad as [any, any, any])), /Invalid store request/);
});
test("games without any store picture are left out, and charts keep their order", async (t) => {
  const f = await setup(t, (_m, body) => body.ids.map((x: any) => item(x.appid, x.appid === 9 ? { assets: undefined } : {})).reverse());
  assert.deepEqual((await f.store.items(["3", "9", "x", "1", "3"])).map((g) => g.appId), ["3", "1"]);
  assert.deepEqual((await f.store.played()).map((g) => [g.appId, g.players]), [["2", 900], ["1", 500]]);
});
test("the front page mixes good games, hides adult ones and survives Steam being away", async (t) => {
  const f = await setup(t, (m, body) => m.endsWith("GetItems") ? byIds(body) : body.query.start ? [] : body.query.filters.price_filters?.min_discount_percent ? [item(50, sale), item(51, { ...sale, content_descriptorids: [3] })]
    : [item(1), item(2, { release: { steam_release_date: Math.round((now - 10 * DAY) / 1000) } }), item(3, { reviews: { summary_filtered: { review_count: 9000, percent_positive: 40 } } }), item(4, { tags: [{ tagid: 12095, weight: 9 }] }), item(5, { tags: [{ tagid: 1667, weight: 100 }] })]);
  const front = await f.store.front(), ids = (key: "featured" | "sale" | "fresh") => front[key].map((g) => g.appId);
  assert.deepEqual(ids("sale"), ["50"]); assert.deepEqual(ids("fresh"), ["2"]); assert.ok(ids("featured").includes("50"));
  assert.ok(!ids("featured").some((id) => ["3", "4", "51"].includes(id)), "Badly reviewed or adult games are never featured");
  assert.equal(new Set(front.genres.map((g) => g.art)).size, front.genres.length, "Each genre has its own picture");
  const asked = f.calls.length; await f.store.front(); assert.equal(f.calls.length, asked);
  f.state.at += 2 * 3600000; f.state.down = true;
  const later = await f.make().front(); assert.equal(later.old, true); assert.equal(later.featured.length, front.featured.length);
  f.state.region = "MX"; await assert.rejects(f.make().front(), /offline/, "Another country's prices are not shown");
});
test("similar games share tags, without the game itself", async (t) => {
  const f = await setup(t, (m, body) => m.endsWith("GetItems") ? byIds(body) : [item(1), item(2, { tags: [{ tagid: 1667, weight: 5 }] }), item(3), item(4, { content_descriptorids: [4] })]);
  const { games, tags } = await f.store.similar("1");
  assert.deepEqual(games.map((g) => g.appId), ["3", "2"]); assert.deepEqual(tags, [{ id: 19, name: "Action" }, { id: 122, name: "RPG" }]);
  assert.deepEqual(await f.store.similar("abc"), { tags: [], games: [] });
});
test("release dates read naturally and descriptions keep their headings apart", () => {
  const at = (days: number, releaseDate: string) => countdown({ releaseTimestamp: now + days * DAY, releaseDate } as any, now + 15 * 3600000);
  assert.deepEqual([at(0, "Dec 29, 2026"), at(1, "Dec 30, 2026"), at(12, "Jan 10, 2027"), at(200, "Jul 17, 2027"), at(-1, "Dec 28, 2026"), at(40, "2027"), at(5, "")], ["Out today", "Tomorrow", "In 12 days", "Jul 17, 2027", "Any moment now", "2027", "To be announced"]);
  assert.match(plainText("of Pyre.<h2 class=\"x\">BATTLE OUT OF HELL</h2>As the prince<ul><li>One</li><li>Two</li></ul>"), /Pyre\.\n+BATTLE OUT OF HELL\n+As the prince\n+• One\n+• Two/);
});
