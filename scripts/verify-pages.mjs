// Opens All Games, Coming Soon, Top Sellers, Library, game pages and Settings the way a player does.
// Parts are independent and can run at the same time: store, charts, library, game, settings, small, hearth.
// Uses throwaway data; lists and artwork come from Steam, so it needs a connection.
import { electron } from "./authenticated-electron.mjs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const parts = process.argv.slice(2), out = path.resolve(process.env.EMBER_TEST_SHOTS || "artifacts/pages"), base = path.resolve(process.env.EMBER_TEST_ROOT || ".test-data");
await mkdir(out, { recursive: true }); await mkdir(base, { recursive: true });
const now = Date.now(), stamp = new Date(now).toISOString(), art = (id, f) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${f}`;
const titles = { 1145360: ["Hades", 90, "RPG"], 367520: ["Hollow Knight", 45, "Adventure"], 413150: ["Stardew Valley", 210, "Simulation"], 646570: ["Slay the Spire", 120, "Strategy"], 620: ["Portal 2", 14, "Adventure"], 632470: ["Disco Elysium", 31, "RPG"], 753640: ["Outer Wilds", 22, "Adventure"], 427520: ["Factorio", 340, "Strategy"], 504230: ["Celeste", 9, "Adventure"], 105600: ["Terraria", 0, "Action"], 1091500: ["Cyberpunk 2077", 5.7, "RPG"], 292030: ["The Witcher 3: Wild Hunt", 88, "RPG"], 1174180: ["Red Dead Redemption 2", 0, "Action"], 294100: ["RimWorld", 12, "Simulation"] };
const ids = ["1145360", "367520", "413150", ...Object.keys(titles).filter((id) => !["1145360", "367520", "413150"].includes(id))], old = new Date(now - 3 * 864e5).toISOString(), ping = path.join(process.env.SystemRoot || "C:/Windows", "System32", "ping.exe");
const catalog = Object.fromEntries(ids.map((id, i) => [id, { appId: id, title: titles[id][0], cover: art(id, "header.jpg"), banner: art(id, "library_hero.jpg"), portrait: art(id, "library_600x900.jpg"), screenshots: [], description: "A fixture.", developers: ["Fixture"], publishers: [], genres: [titles[id][2]], tags: [], platforms: ["windows"], comingSoon: false, releaseDate: String(2012 + i), releaseTimestamp: Date.UTC(2012 + i, 5, 1), reviews: { positive: 950 - i, total: 1000, summary: "Very Positive" }, controller: "full", content: "allowed", artworkVersion: 1, updated: old, reviewsChecked: stamp, reviewsUpdated: stamp }]));
const games = ids.map((id, i) => ({ id: "steam-" + id, steamId: id, name: titles[id][0], executable: "", args: [], store: "steam", platform: "native", seconds: 0, description: "", added: new Date(now - i * 864e5).toISOString(), installed: false, owned: true, favorite: i === 1, collections: i < 3 ? ["Cozy nights"] : [], steam: { playtimeMinutes: titles[id][1] * 60, lastPlayed: titles[id][1] ? Math.round(now / 1000) - i * 90000 : 0, deck: "verified", achievementTotal: i ? 0 : 49, achievementUnlocked: i ? 0 : 31 } }));
// Three are really installed; one game has nothing but its name.
for (const i of [0, 1, 2]) Object.assign(games[i], { store: "local", executable: ping, args: ["-n", "4", "127.0.0.1"], installed: true, seconds: titles[ids[i]][1] * 3600, lastPlayed: new Date(now - i * 9e7).toISOString() });
games.push({ id: "local-mine", name: "My Own Little Game", executable: ping, args: [], store: "local", platform: "native", seconds: 600, description: "", added: stamp, installed: true, owned: true });
async function start(size = [1560, 960], extra = {}) {
  const root = await mkdtemp(path.join(base, "pages-")), steam = path.join(root, "Steam"); await mkdir(path.join(steam, "steamapps"), { recursive: true });
  await writeFile(path.join(root, "library.json"), JSON.stringify({ version: 1, steamRoots: [steam], games, settings: { wine: "", prefix: "", graphics: "default" } }));
  await writeFile(path.join(root, "ember2.json"), JSON.stringify({ preferences: { region: "US", concurrency: 2, minimumPositive: 70, minimumReviews: 10, catalogUrl: "", hearthSounds: false, ...extra }, sources: [], downloads: [], catalog, rankings: { ids: [], nextRefresh: 0, region: "US", source: "Fixture" }, ownership: { ids }, visits: 0 }));
  const env = { ...process.env, EMBER_DATA_DIR: root, EMBER_HEARTH_WINDOWED: "1" }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: ["."], env }), page = await app.firstWindow(), failures = []; page.on("pageerror", (e) => failures.push(e.message)); page.setDefaultTimeout(15000);
  await page.locator(".v2-app").waitFor(); await app.evaluate(({ BrowserWindow }, s) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(...s); }, size);
  const main = (f, arg) => page.evaluate(`(${f})(document.querySelector('.v2-main'),${JSON.stringify(arg ?? null)})`);
  return { app, page, root, main, go: (name) => page.locator("nav").getByTitle(name, { exact: true }).click(), scroll: (y) => main("(m,y)=>m.scrollTo({top:y})", y), top: () => main("m=>m.scrollTop"),
    shot: async (name, wait = 1500) => { await page.waitForTimeout(wait); await page.screenshot({ path: path.join(out, name + ".png") }); },
    fits: async (where) => assert.ok((await main("m=>m.scrollWidth-m.clientWidth")) <= 0, where + " is wider than the window"),
    /** Every picture on the page loaded, or its tile shows the name instead. */
    pictures: async (where, box) => { await main("async m=>{for(let y=0;y<m.scrollHeight;y+=600){m.scrollTo({top:y});await new Promise(r=>setTimeout(r,120))}}"); await page.waitForTimeout(2500); const bad = await page.evaluate((box) => [...document.querySelectorAll(box)].filter((e) => { const i = e.querySelector("img"); return i ? !(i.complete && i.naturalWidth) && i.getBoundingClientRect().left < innerWidth : !e.textContent.trim(); }).length, box); assert.equal(bad, 0, where + ": " + bad + " empty pictures"); await main("m=>m.scrollTo({top:0})"); },
    saved: async () => JSON.parse(await readFile(path.join(root, "ember2.json"), "utf8")).preferences,
    finish: async () => { await app.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); assert.deepEqual(failures, []); } };
}
const tab = (page, name) => page.getByRole("tab", { name, exact: true });
const run = {
  async store() {
    const t = await start(), { page } = t;
    await t.go("All Games"); await page.locator(".spotlight").waitFor(); await t.shot("store-front", 2500); await t.fits("All Games");
    assert.equal(await page.locator(".spot-list button").count(), 6); assert.ok(await page.locator(".genre-tiles button").count() >= 10);
    const first = await page.locator(".spot-copy h2").innerText(); await page.locator(".spot-list button").nth(2).click(); assert.notEqual(await page.locator(".spot-copy h2").innerText(), first);
    assert.equal(await page.locator(".spotlight .price.have").count(), 0, "Owned games are not advertised");
    await t.pictures("All Games", ".capsule-art,.genre-tiles button,.charts-art,.spot-thumb");
    await t.scroll(560); await t.shot("store-sale"); await t.scroll(1250); await t.shot("store-lists");
    await page.locator(".genre-tiles button", { hasText: "Horror" }).click(); await page.locator(".game-collection .v2-card:not(.waiting)").first().waitFor(); assert.match(await page.locator(".browse-head").innerText(), /Popular · Horror[\s\S]*games/); await t.shot("store-genre", 2500); await t.fits("Genre");
    const count = () => page.locator(".game-collection .v2-card:not(.waiting)").count(), before = await count(); await t.scroll(99999); await page.waitForFunction((n) => document.querySelectorAll(".v2-card:not(.waiting)").length > n, before);
    // A game opens at once and Back returns to the same place.
    await page.locator(".v2-card .card-open").nth(20).scrollIntoViewIfNeeded(); const at = await t.top(), name = await page.locator(".v2-card strong").nth(20).innerText(); await page.locator(".v2-card .card-open").nth(20).click(); await page.locator(".game-page h1", { hasText: name }).waitFor({ state: "attached" });
    await page.getByRole("button", { name: "Back", exact: true }).click(); await page.waitForTimeout(400); assert.ok(Math.abs(await t.top() - at) < 40, "Back keeps the place"); assert.match(await page.locator(".browse-head").innerText(), /Horror/);
    await tab(page, "On sale").click(); await page.locator(".card-cut").first().waitFor(); await tab(page, "Best reviewed").click(); await page.waitForTimeout(1800); await page.getByLabel("Genre", { exact: true }).selectOption("0"); await page.waitForTimeout(1500); await t.shot("store-rated");
    await page.getByLabel("Search games").fill("portal"); await page.locator(".v2-card strong", { hasText: "Portal 2" }).first().waitFor(); assert.match(await page.locator(".browse-head h2").innerText(), /Results for "portal"/); await t.shot("store-search", 2000);
    await page.getByLabel("Search games").fill("zzqqxxyy"); await page.getByText("No games found").waitFor(); await tab(page, "Discover").click(); await page.locator(".spotlight").waitFor(); assert.equal(await page.getByLabel("Search games").inputValue(), "");
    await t.finish();
  },
  async charts() {
    const t = await start(), { page } = t;
    await t.go("Top Sellers"); await page.locator(".podium").waitFor(); await t.shot("top-sellers", 3500); await t.fits("Top Sellers"); assert.ok(await page.locator(".chart-list li").count() > 40); await t.pictures("Top Sellers", ".charts-art,.podium button");
    await t.scroll(700); await t.shot("top-sellers-list"); await tab(page, "Most played now").click(); await page.locator(".podium .players").first().waitFor(); await t.scroll(0); await t.shot("most-played", 2500); assert.match(await page.locator(".podium").innerText(), /[\d,.]+ playing/);
    await t.go("Coming Soon"); await page.locator(".soon-lead article").first().waitFor(); await t.shot("coming-soon", 3500); await t.fits("Coming Soon"); assert.equal(await page.locator(".soon-lead article").count(), 5); await t.pictures("Coming Soon", ".soon .capsule-art,.soon-lead article");
    await tab(page, "By date").click(); await page.locator(".soon time").first().waitFor(); await t.shot("coming-soon-dates", 2000); assert.ok(await page.locator(".store .section-heading h2").count() >= 3);
    const heart = page.locator(".soon .save-heart").first(); await page.locator(".soon").first().hover(); await heart.click(); await page.locator(".soon .save-heart.toggled").first().waitFor();
    await t.finish();
  },
  async library() {
    const t = await start(), { page } = t;
    assert.equal(await page.locator("nav").getByTitle("Steam Library", { exact: true }).count(), 0); await t.go("Library"); await page.locator(".jump-back").waitFor(); await t.shot("library", 2500); await t.fits("Library");
    const cards = page.locator(".game-collection .v2-card"); assert.equal(await cards.count(), 15); assert.equal(await page.locator(".jump-back article").count(), 3); assert.match(await page.locator(".library").innerText(), /Ready to play\s*4[\s\S]*Not installed\s*11/);
    await page.getByRole("button", { name: "Steam", exact: true }).click(); assert.equal(await cards.count(), 11); await page.getByRole("button", { name: "Connect Steam" }).waitFor(); await page.getByRole("button", { name: "Added by me" }).click(); assert.equal(await cards.count(), 4); await page.getByRole("button", { name: "Everything" }).click();
    await page.getByRole("tab", { name: /^Favorites/ }).click(); assert.equal(await cards.count(), 1); await page.getByRole("tab", { name: /^All/ }).click(); await page.getByLabel("Collection").selectOption("Cozy nights"); assert.equal(await cards.count(), 3); await page.getByLabel("Collection").selectOption("all");
    await page.getByRole("button", { name: "Filters" }).click(); await page.getByLabel("Genre", { exact: true }).selectOption("RPG"); const rpgs = await cards.count(); assert.ok(rpgs >= 4 && rpgs < 15); await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByLabel("Sort").selectOption("played"); assert.equal(await page.locator(".v2-card strong").first().innerText(), "Stardew Valley"); await page.getByLabel("Cover size").selectOption("204"); await t.shot("library-large"); await page.getByRole("button", { name: "List view" }).click(); await t.shot("library-list"); await t.fits("Library list");
    await page.getByLabel("Search games").fill("hades"); await page.waitForTimeout(600); assert.equal(await cards.count(), 1); await page.getByLabel("Search games").fill("nothing like this"); await page.getByText("No games here").waitFor();
    await t.finish();
  },
  async game() {
    const t = await start(), { page } = t;
    // An installed game, an owned one, one from the store, and one that is only a name.
    await t.go("Library"); await page.locator(".card-open", { hasText: "Hades" }).first().click(); await page.locator(".media-strip button").nth(2).waitFor(); await t.shot("game-installed", 3500); await t.fits("Game page"); await page.locator(".game-bar").getByRole("button", { name: "Play", exact: true }).waitFor(); assert.match(await page.locator(".game-stats").innerText(), /Playtime\s*90 h[\s\S]*31 of 49/);
    await page.locator(".media-strip button").nth(3).click(); await page.locator(".media-picture").click(); const dialog = page.getByRole("dialog", { name: "Screenshot gallery" }); await dialog.waitFor(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
    await page.locator(".store-shelf", { hasText: "More like this" }).waitFor(); assert.ok(await page.locator(".store-shelf .capsule").count() >= 6); await t.scroll(620); await t.shot("game-middle"); await t.scroll(99999); await t.shot("game-bottom", 2000);
    await page.locator(".game-bar").getByRole("button", { name: "Play", exact: true }).click(); await page.locator(".game-bar").getByRole("button", { name: "Running" }).waitFor(); await page.getByRole("button", { name: "Add to favorites" }).click(); await page.getByRole("button", { name: "Remove from favorites" }).waitFor();
    await t.go("Library"); await page.locator(".card-open", { hasText: "Cyberpunk 2077" }).first().click(); await page.locator(".game-bar").getByRole("button", { name: "Install in Steam" }).waitFor(); await page.locator(".tags button").nth(2).waitFor(); await t.shot("game-owned", 3500); await t.scroll(500); assert.ok(await page.locator(".game-bar").evaluate((e) => e.getBoundingClientRect().top < 70), "The bar stays in reach");
    const tagName = await page.locator(".tags button").first().innerText(); await page.locator(".tags button").first().click(); await page.locator(".browse-head h2", { hasText: tagName }).waitFor();
    await t.go("All Games"); await page.locator(".charts-list button").first().click(); await page.locator(".game-page .media-stage").waitFor(); await t.shot("game-store", 3500); await page.getByRole("button", { name: "Save to library" }).click(); await page.getByRole("button", { name: "Saved" }).waitFor();
    await t.go("Library"); await page.locator(".card-open", { hasText: "My Own Little Game" }).first().click(); await page.locator(".game-page h1", { hasText: "My Own Little Game" }).waitFor(); await t.shot("game-plain"); await t.fits("Plain game page"); await page.getByRole("button", { name: "Edit details" }).waitFor();
    await t.finish();
  },
  async settings() {
    const t = await start(), { page } = t;
    await t.go("Settings"); await page.getByRole("switch", { name: "Reduce motion" }).waitFor(); await t.shot("settings-general"); await t.fits("Settings");
    await page.getByRole("switch", { name: "Reduce motion" }).click(); await page.waitForFunction(() => document.documentElement.dataset.motion === "reduced"); await page.getByLabel("Games to show").selectOption("85"); await page.getByLabel("Country").selectOption("MX"); await page.waitForTimeout(800); let saved = await t.saved(); assert.deepEqual([saved.reduceMotion, saved.minimumPositive, saved.region], [true, 85, "MX"]);
    for (const [name, look] of [["Steam", "Connect Steam"], ["Downloads", "Downloads at the same time"], ["Achievements", "Where they appear"], ["Friends", "Invite shortcut"], ["Backups", "Your library"], ["About", "Check for updates"]]) { await page.locator(".settings-tabs").getByRole("tab", { name }).click(); await page.getByText(look, { exact: true }).first().waitFor(); await t.shot("settings-" + name.toLowerCase(), 700); await t.fits("Settings " + name); }
    await page.locator(".settings-tabs").getByRole("tab", { name: "Downloads" }).click(); await page.locator(".segmented").getByRole("button", { name: "4" }).click(); await page.getByRole("switch", { name: /Continue unfinished/ }).click(); await page.getByRole("switch", { name: "Tell me when a download finishes" }).click();
    await page.locator(".settings-tabs").getByRole("tab", { name: "Achievements" }).click(); await page.getByRole("radio", { name: "Top right" }).click(); await page.waitForTimeout(800); saved = await t.saved(); assert.deepEqual([saved.concurrency, saved.resumeDownloads, saved.notifyDownloads, saved.achievementPosition, saved.minimumPositive], [4, false, true, "top-right", 85]);
    await t.finish();
  },
  async small() {
    const t = await start([1000, 680]), { page } = t;
    for (const name of ["All Games", "Coming Soon", "Top Sellers", "Library", "Settings"]) { await t.go(name); await page.waitForTimeout(2600); await t.shot("small-" + name.toLowerCase().replace(" ", "-"), 0); await t.fits(name); }
    await t.go("Library"); await page.locator(".card-open", { hasText: "Hades" }).first().click(); await t.shot("small-game", 3000); await t.fits("Small game page");
    await t.finish();
  },
  async hearth() {
    const t = await start([1280, 720], { hearthOnStart: true }), { page } = t; await page.locator(".v2-app.hearth").waitFor(); await page.waitForTimeout(2600);
    const go = async (name) => { await page.evaluate(() => dispatchEvent(new CustomEvent("hearth-menu", { cancelable: true }))); await page.locator(".hearth-guide").getByRole("button", { name, exact: true }).click(); };
    for (const name of ["All Games", "Coming Soon", "Top Sellers", "Library", "Settings"]) { await go(name); await page.waitForTimeout(2800); await t.shot("hearth-" + name.toLowerCase().replace(" ", "-"), 0); await t.fits("Hearth " + name); }
    await go("Library"); await page.locator(".card-open").first().click(); await t.shot("hearth-game", 3000); await t.fits("Hearth game");
    await t.finish();
  },
};
const chosen = parts.length ? parts : Object.keys(run);
for (const part of chosen) { await run[part](); console.log("PASS " + part); }
