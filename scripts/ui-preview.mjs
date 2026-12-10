// Captures every page of the launcher with a realistic fixture library so UI
// changes can be reviewed side by side. Uses isolated data and the test-only
// local account service; it never touches your real library.
//   node scripts/ui-preview.mjs artifacts/ui-preview [width] [height]
import { electron } from "./authenticated-electron.mjs";
import { mkdir, writeFile, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const out = path.resolve(process.argv[2] || "artifacts/ui-preview");
const width = Number(process.argv[3] || 1440), height = Number(process.argv[4] || 900);
await mkdir(out, { recursive: true });
await mkdir(".test-data", { recursive: true });
const root = await mkdtemp(path.resolve(".test-data/ui-preview-"));
const now = Date.now(), day = 86400000;
const art = (id, file) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${file}`;
const titles = {
  1145360: ["Hades", "Supergiant Games", ["Action", "Indie", "RPG"], [96, 280000], "2020"],
  367520: ["Hollow Knight", "Team Cherry", ["Action", "Adventure", "Indie"], [97, 330000], "2017"],
  413150: ["Stardew Valley", "ConcernedApe", ["Indie", "RPG", "Simulation"], [98, 600000], "2016"],
  620: ["Portal 2", "Valve", ["Action", "Adventure"], [98, 400000], "2011"],
  632470: ["Disco Elysium", "ZA/UM", ["RPG"], [92, 90000], "2019"],
  753640: ["Outer Wilds", "Mobius Digital", ["Adventure", "Indie"], [95, 70000], "2020"],
  646570: ["Slay the Spire", "Mega Crit", ["Indie", "Strategy"], [97, 120000], "2019"],
  2379780: ["Balatro", "LocalThunk", ["Indie", "Strategy"], [97, 110000], "2024"],
  427520: ["Factorio", "Wube Software", ["Simulation", "Strategy"], [97, 180000], "2020"],
  504230: ["Celeste", "Maddy Makes Games", ["Adventure", "Indie"], [97, 80000], "2018"],
  1086940: ["Baldur's Gate 3", "Larian Studios", ["Adventure", "RPG", "Strategy"], [96, 600000], "2023"],
  105600: ["Terraria", "Re-Logic", ["Action", "Adventure", "Indie"], [97, 1100000], "2011"],
};
const meta = (id) => {
  const [title, dev, genres, [pct, total], year] = titles[id];
  return {
    appId: String(id), title, cover: art(id, "header.jpg"), portrait: art(id, "library_600x900.jpg"), banner: art(id, "library_hero.jpg"),
    screenshots: [], description: `${title} by ${dev}. A fixture description long enough to fill the about panel and wrap across a couple of lines so the layout can be judged.`,
    developers: [dev], publishers: [dev], genres, tags: [], platforms: ["windows"], comingSoon: false,
    releaseDate: year, releaseTimestamp: Date.parse(year + "-06-01"), price: "$19.99",
    reviews: { positive: Math.round(total * pct / 100), total, summary: pct >= 95 ? "Overwhelmingly Positive" : "Very Positive" },
    content: "allowed", updated: new Date().toISOString(), artworkVersion: 1, reviewsChecked: new Date().toISOString(),
  };
};
const owned = [1145360, 367520, 413150, 620, 632470, 753640, 646570, 2379780, 427520];
const installed = new Set([1145360, 413150, 2379780, 646570]);
const played = { 1145360: [5200, 1], 413150: [9100, 3], 2379780: [2300, 0.2], 646570: [4100, 9], 367520: [2600, 40], 620: [900, 200] };
const games = owned.map((id) => ({
  id: "steam-" + id, steamId: String(id), name: titles[id][0], executable: installed.has(id) ? path.join(root, "steam", String(id)) : "",
  args: [], store: "steam", platform: "native", seconds: 0, description: "", added: new Date(now - (id % 30) * day).toISOString(),
  installed: installed.has(id), owned: true, favorite: id === 2379780,
  steam: { playtimeMinutes: played[id]?.[0] || 0, lastPlayed: played[id] ? Math.round((now - played[id][1] * day) / 1000) : undefined, deck: id === 620 || id === 413150 ? "verified" : "playable", deckUpdated: new Date().toISOString(), about: "", aboutUpdated: new Date().toISOString() },
}));
games.push({ id: "local-tool", name: "Launch verification", executable: path.join(process.env.SystemRoot || "C:/Windows", "System32", "ping.exe"), args: ["-n", "3", "127.0.0.1"], store: "local", platform: "native", seconds: 5400, lastPlayed: new Date(now - 2 * day).toISOString(), description: "Harmless system process used as a local game.", added: new Date(now - 5 * day).toISOString(), installed: true });
games.push({ id: "steam-1086940", steamId: "1086940", name: "Baldur's Gate 3", executable: "", args: [], store: "steam", platform: "native", seconds: 0, description: "", added: new Date(now - day).toISOString(), installed: false, owned: false, saved: true });
await writeFile(path.join(root, "library.json"), JSON.stringify({ version: 1, games, settings: { wine: "", prefix: "", graphics: "default" } }));
const catalog = Object.fromEntries(Object.keys(titles).map((id) => [id, meta(Number(id))]));
const pkg = (id, title, version) => ({ id, gameId: id, steamAppId: undefined, title, sourceName: "Studio feed", version, type: "drm-free", platforms: ["windows"], bytes: 2_400_000_000, url: "https://example.invalid/" + id + ".zip", sha256: "0".repeat(64), filename: id + ".zip", install: { method: "zip", executable: "Game.exe" }, authorization: { license: "Publisher licence", distribution: "Distributed by the developer", url: "https://example.com/licence" } });
const job = (p, extra) => ({ id: randomUUID(), package: p, sourceId: "feed", status: "paused", downloaded: 0, total: p.bytes, speed: 0, averageSpeed: 0, created: new Date(now - day).toISOString(), updated: new Date().toISOString(), destination: path.join(root, "downloads"), attempts: 0, priority: 0, verified: false, ...extra });
await writeFile(path.join(root, "ember2.json"), JSON.stringify({
  preferences: { region: "US", concurrency: 2, minimumPositive: 70, minimumReviews: 10, catalogUrl: "" },
  sources: [{ id: "feed", name: "Studio feed", url: "https://example.invalid/feed.json", enabled: true, description: "Verified packages", updated: new Date().toISOString(), lastSuccess: new Date().toISOString(), packages: [pkg("tiny-glade", "Tiny Glade", "1.4"), pkg("dorfromantik", "Dorfromantik", "2.1")] }],
  downloads: [job(pkg("tiny-glade", "Tiny Glade", "1.4"), { downloaded: 1_050_000_000 }), job(pkg("dorfromantik", "Dorfromantik", "2.1"), { status: "completed", downloaded: 2_400_000_000, verified: true, installationState: "downloaded" })],
  catalog, rankings: { ids: [], nextRefresh: now + 3600000, region: "US", source: "Preview" },
  ownership: { steamId: "76561190000000000", updated: new Date().toISOString(), ids: owned.map(String) }, visits: 4,
}));
const env = { ...process.env, EMBER_DATA_DIR: root };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
const errors = [];
try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(w, h); }, [width, height]);
  await page.locator(".v2-app").waitFor();
  const settle = async (ms = 2500) => { await page.waitForTimeout(ms); await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 1500))])); };
  const shot = async (name) => { await settle(); await page.screenshot({ path: path.join(out, name + ".png") }); console.log("captured", name); };
  const nav = (name) => page.locator("nav").getByTitle(name, { exact: true });
  await shot("01-home");
  for (const [i, name] of ["Steam Library", "Library", "All Games", "Coming Soon", "Top Sellers", "Downloads", "Settings"].entries()) {
    await nav(name).click();
    await shot(String(i + 2).padStart(2, "0") + "-" + name.toLowerCase().replace(/ /g, "-"));
  }
  await nav("Library").click();
  await page.locator(".card-open").filter({ hasText: "Hades" }).first().click();
  await shot("09-game-detail");
  await page.mouse.wheel(0, 900);
  await shot("10-game-detail-scrolled");
  await page.locator("nav").getByTitle("Feedback", { exact: true }).click();
  await shot("11-feedback");
  await page.getByRole("button", { name: /Updates/ }).first().click();
  await shot("12-updates");
  await nav("Library").click();
  await page.getByRole("button", { name: "List view" }).click();
  await shot("13-library-list");
  await page.getByRole("button", { name: "Grid view" }).click();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await shot("14-collapsed-filters");
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 640));
  await nav("Home").click();
  await shot("15-small-home");
  await page.locator(".card-open").first().click();
  await shot("16-small-detail");
} finally {
  await app.close();
}
if (errors.length) { console.error("Renderer errors:\n" + errors.join("\n")); process.exitCode = 1; }
