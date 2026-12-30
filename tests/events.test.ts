import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { events, homeTurn, isLive, liveEvents, timeLeft } from "../src/event-data";
import { awardCategories, awardGames, awardGroups } from "../src/event-data/tga2026";
import { homeSelection } from "../src/home";
import { initialState } from "../desktop/state";
import { SalePicker, playedGames, rankSale, saleCandidate, type Candidate } from "../desktop/sale-picks";
import type { EmberEvent } from "../src/event-data/types";
import type { Game } from "../src/types";

const sale = events.find((e) => e.id === "winter-sale-2026")!, during = Date.parse("2026-12-29T12:00:00Z");
const game = (id: string, extra: Partial<Game> = {}): Game => ({ id: "steam-" + id, steamId: id, name: "Game " + id, executable: "", args: [], installed: true, store: "steam", platform: "native", seconds: 0, description: "", added: "2026-01-01", ...extra });
const played = (id: string, hours: number, extra: Partial<Game> = {}) => game(id, { owned: true, steam: { playtimeMinutes: hours * 60, lastPlayed: during / 1000 } as Game["steam"], ...extra });

test("every event has its picture, a valid time span and its own id", () => {
  assert.equal(new Set(events.map((e) => e.id)).size, events.length);
  for (const event of events) {
    assert.ok(Date.parse(event.starts) < Date.parse(event.ends), event.id);
    assert.ok(existsSync(path.resolve("public", event.image)), event.image);
  }
});
test("events appear when they start and disappear when they end", () => {
  assert.equal(isLive(sale, Date.parse(sale.starts) - 1), false);
  assert.equal(isLive(sale, Date.parse(sale.starts)), true);
  assert.equal(isLive(sale, Date.parse(sale.ends)), false);
  assert.equal(liveEvents(Date.parse("2028-01-01")).length, 0);
  assert.equal(timeLeft(sale, Date.parse(sale.ends) - (5 * 24 + 23) * 3600000), "5d 23h");
  assert.equal(timeLeft(sale, Date.parse(sale.ends) - 90 * 60000), "1h 30m");
  assert.equal(timeLeft(sale, Date.parse(sale.ends) + 5), "0m");
});
test("every award has one winner, and each nominee leads somewhere", () => {
  assert.equal(awardCategories.length, 31);
  const used = new Set<string>();
  for (const category of awardCategories) {
    assert.ok(awardGroups.some(([id]) => id === category.group), category.name);
    assert.equal(category.nominees.filter((n) => n.won).length, 1, category.name);
    assert.ok([5, 6].includes(category.nominees.length), category.name);
    for (const nominee of category.nominees) {
      assert.ok(nominee.game || nominee.name, category.name);
      if (nominee.game) { used.add(nominee.game); assert.ok(Object.hasOwn(awardGames, nominee.game), nominee.game); }
    }
  }
  assert.deepEqual(Object.keys(awardGames).filter((key) => !used.has(key)), []);
  for (const [key, entry] of Object.entries(awardGames)) {
    if (entry.steam) assert.match(entry.steam, /^\d+$/, key);
    else { assert.match(entry.site!, /^https:\/\//, key); assert.ok(entry.about && entry.released && entry.on && entry.art!.every((url) => url.startsWith("https://")), key); }
  }
  const wins = (key: string) => awardCategories.filter((c) => c.nominees.some((n) => n.won && n.game === key)).length;
  assert.equal(wins("grand-theft-auto-vi"), 8);
});
test("the Home banner moves on every time Ember opens, with events in between", () => {
  const live = [{ id: "a" }, { id: "b" }] as EmberEvent[], order = (visits: number, list: EmberEvent[]) => { const { show } = homeTurn(visits, list); return typeof show === "string" ? show : show.id; };
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => order(n, live)), ["play", "a", "new", "b", "play"]);
  assert.deepEqual([1, 2, 3, 4].map((n) => order(n, live.slice(0, 1))), ["play", "a", "new", "play"]);
  // Without events it works as it always has.
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => order(n, [])), ["new", "play", "new", "play", "new"]);
  const p = initialState().preferences, recent = game("1", { lastPlayed: "2026-12-01" });
  assert.equal(homeSelection([recent], {}, p, 2, [], live).heroEvent?.id, "a");
  assert.equal(homeSelection([recent], {}, p, 1, [], live).heroGame?.id, "steam-1");
  assert.equal(homeSelection([recent], {}, p, 1, [], live).heroEvent, undefined);
});
test("taste comes from real play time, never from hidden or untouched games", () => {
  const list = playedGames([played("1", 100), played("2", 10), played("3", 0.1), played("4", 500, { hidden: true }), game("5", { steamId: "x" })], during);
  assert.deepEqual(list.map((g) => g.appId), ["1", "2"]);
  const old = playedGames([played("1", 100, { steam: { playtimeMinutes: 6000, lastPlayed: 1 } as Game["steam"] }), played("2", 100)], during);
  assert.equal(old[0].appId, "2", "Recent games count more");
});
const item = (appid: number, name: string, tags: number[], extra: any = {}) => ({
  success: 1, type: 0, appid, name, platforms: { windows: true }, content_descriptorids: [], tags: tags.map((tagid, i) => ({ tagid, weight: 100 - i })),
  reviews: { summary_filtered: { review_count: 5000, percent_positive: 90 } }, assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=1`, header: "abc/header.jpg" },
  best_purchase_option: { discount_pct: 50, formatted_final_price: "$10.00", formatted_original_price: "$20.00", final_price_in_cents: "1000", active_discounts: [{ discount_end_date: Date.parse(sale.ends) / 1000 }] }, ...extra,
});
const candidate = (entry: any) => saleCandidate(entry, { response: { store_items: [entry] } }, Date.parse(sale.ends), false);
test("only real deals of this sale are considered", () => {
  const good = candidate(item(10, "Good", [1]))!;
  assert.deepEqual([good.percent, good.price, good.was, good.cents], [50, "$10.00", "$20.00", 1000]);
  assert.match(good.image, /^https:\/\/shared\.akamai\.steamstatic\.com\/store_item_assets\/steam\/apps\/10\//);
  const offer = item(10, "Good", [1]).best_purchase_option;
  for (const [why, extra] of Object.entries({
    "another discount": { best_purchase_option: { ...offer, active_discounts: [{ discount_end_date: Date.parse(sale.ends) / 1000 + 9 * 86400 }] } }, "full price": { best_purchase_option: { ...offer, discount_pct: undefined } },
    "adults only": { content_descriptorids: [3] }, "not out yet": { release: { is_coming_soon: true } }, "not for Windows": { platforms: { mac: true } }, "not a game": { type: 4 },
  })) assert.equal(candidate(item(11, why, [1], extra)), undefined, why);
});
test("picks follow what someone plays, without flooding the list with one series", () => {
  const farm = [100, 101], shooter = [200, 201], pool = [
    ...Array.from({ length: 20 }, (_, i) => candidate(item(1000 + i, `Farm${i} Days`, farm))), ...Array.from({ length: 20 }, (_, i) => candidate(item(2000 + i, `Gun${i} Zone`, shooter))),
    ...Array.from({ length: 6 }, (_, i) => candidate(item(3000 + i, `Harvest Valley ${i}`, farm))), candidate(item(4000, "Disliked Farm", farm, { reviews: { summary_filtered: { review_count: 5000, percent_positive: 50 } } })), candidate(item(4001, "Unknown Farm", farm, { reviews: { summary_filtered: { review_count: 5, percent_positive: 100 } } })),
  ] as Candidate[];
  const farmer = [{ appId: "1", name: "Stardew", weight: 5, tags: new Map([[100, 1], [101, 0.9]]) }], picks = rankSale(pool, farmer);
  assert.ok(picks.slice(0, 15).every((p) => /Farm|Harvest/.test(p.title)));
  assert.equal(picks[0].because, "Stardew");
  assert.equal(picks.filter((p) => p.title.startsWith("Harvest Valley")).length, 3);
  assert.ok(!picks.some((p) => /Disliked|Unknown/.test(p.title)));
  assert.ok(rankSale(pool, [{ appId: "2", name: "Doom", weight: 5, tags: new Map([[200, 1], [201, 0.9]]) }]).slice(0, 15).every((p) => p.title.startsWith("Gun")));
  assert.equal(rankSale(pool, [])[0].because, undefined, "Works without any history");
});
test("the list is saved, drops games bought since, and survives Steam being away", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ember-sale-")), file = path.join(dir, "picks.json");
  try {
    let asked = 0, away = false, now = during;
    const read = async (url: string) => {
      asked++;
      if (away) throw Error("offline");
      return { response: { store_items: url.includes("GetItems") ? [item(1, "Played", [100])] : Array.from({ length: 30 }, (_, i) => item(1000 + i, `Farm${i} Days`, [100])) } };
    };
    const options = { games: [played("1", 50)], owned: ["1000"], region: "US", minimumPositive: 70, mac: false }, picker = new SalePicker(file, read, () => now);
    const [first, same] = await Promise.all([picker.picks(sale, options), picker.picks(sale, options)]);
    assert.deepEqual(first.picks.map((p) => p.appId), same.picks.map((p) => p.appId));
    assert.equal(first.picks.length, 29); assert.ok(!first.picks.some((p) => p.appId === "1000")); assert.deepEqual(first.basedOn, ["Game 1"]);
    const before = asked;
    const again = await new SalePicker(file, read, () => now).picks(sale, { ...options, owned: ["1000", "1001"] });
    assert.equal(asked, before, "A saved list needs no connection"); assert.ok(!again.picks.some((p) => p.appId === "1001"));
    now += 7 * 3600000; away = true;
    const old = await new SalePicker(file, read, () => now).picks(sale, options);
    assert.equal(old.old, true); assert.equal(old.picks.length, 29);
    await assert.rejects(new SalePicker(file, read, () => now).picks(sale, { ...options, region: "GB" }), "Another region's prices are never shown instead");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
