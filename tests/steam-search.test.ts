import { test } from "node:test";
import assert from "node:assert/strict";
import { CatalogService } from "../desktop/catalog";
import { StateStore } from "../desktop/state";

const item = (appid: number, name: string) => ({ success: 1, type: 0, appid, name, content_descriptorids: [], platforms: { windows: true } });
function service(answer: (url: string) => any) {
  const store = new StateStore("unused"), asked: string[] = [];
  store.save = async () => {};
  const read = (async (url: string) => {
    asked.push(url);
    return url.includes("GetTagList") ? { response: { tags: [] } } : answer(url);
  }) as any;
  return { catalog: new CatalogService(store, read), asked };
}
const website = (url: string) => url.startsWith("https://store.steampowered.com/search/");

test("search lists games from Valve's API without asking the store website", async () => {
  const { catalog, asked } = service(() => ({ response: { metadata: { total_matching_records: 1 }, store_items: [item(620, "Portal 2")] } }));
  const result = await catalog.search("all", "Portal", 0);
  assert.deepEqual(result.games.map((g) => g.title), ["Portal 2"]);
  assert.equal(result.hasMore, false);
  assert.ok(!asked.some(website));
});
test("a search without matches ends instead of loading unrelated pages", async () => {
  // Steam leaves the list out entirely when nothing matches.
  const { catalog, asked } = service(() => ({ response: { metadata: { total_matching_records: 0 } } }));
  const result = await catalog.search("all", "Mysterious Blocks", 0);
  assert.deepEqual(result.games, []);
  assert.equal(result.hasMore, false);
  assert.ok(!asked.some(website));
});
test("a page holding only unrelated games is the last one", async () => {
  const { catalog } = service(() => ({ response: { metadata: { total_matching_records: 1000 }, store_items: [item(10, "Counter-Strike")] } }));
  assert.equal((await catalog.search("all", "Mysterious Blocks", 0)).hasMore, false);
  assert.equal((await catalog.search("all", "Counter", 0)).hasMore, true);
});
test("the store website is still used when Valve's API does not answer", async () => {
  const { catalog, asked } = service((url) => {
    if (website(url)) return { results_html: '<a data-ds-appid="620"></a>', total_count: 1 };
    if (url.includes("/api/appdetails")) return { 620: { success: true, data: { type: "game", name: "Portal 2", steam_appid: 620, platforms: { windows: true }, content_descriptors: { ids: [] } } } };
    throw Error("unavailable");
  });
  const result = await catalog.search("all", "Portal", 0);
  assert.ok(asked.some(website));
  assert.deepEqual(result.games.map((g) => g.title), ["Portal 2"]);
});
test("a store page opens through Valve's API when the website refuses", async () => {
  const { catalog } = service((url) => {
    if (url.includes("GetItems")) return { response: { store_items: [item(620, "Portal 2")] } };
    throw Error("HTTP 403");
  });
  assert.equal((await catalog.detail("620")).title, "Portal 2");
});
