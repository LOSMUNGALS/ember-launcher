import assert from "node:assert/strict";
import test from "node:test";
import { DayLog, SocialClient, currentLobby, describeMessage, joinLink, playedGames } from "../desktop/social";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StoreItems } from "../desktop/store-items";
import { accentVars, contrast } from "../src/profile-colors";

const host = "76561198000000000", lobby = "109775241234567890";
test("join links are rebuilt from checked parts only", () => {
  assert.equal(joinLink({ name: "G", appId: "1966720", lobby, host }), `steam://joinlobby/1966720/${lobby}/${host}`);
  assert.equal(joinLink({ name: "G", appId: "440", server: "1.2.3.4:27015" }), "steam://connect/1.2.3.4:27015");
  assert.equal(joinLink({ name: "G", appId: "440", server: "evil/../x", lobby: "1/../..", host }), "steam://rungameid/440");
  assert.throws(() => joinLink({ name: "G", appId: "1 & calc" }));
});
test("a lobby only counts for the game that is running", () => {
  const raw = (player: object) => ({ response: { players: [{ steamid: host, gameid: "440", ...player }] } });
  assert.deepEqual(currentLobby(raw({ lobbysteamid: lobby }), "440"), { lobby, host });
  assert.deepEqual(currentLobby(raw({ lobbysteamid: lobby }), "570"), {});
  assert.deepEqual(currentLobby(raw({ lobbysteamid: "0", gameserverip: "1.2.3.4:27015" }), "440"), { server: "1.2.3.4:27015" });
  assert.deepEqual(currentLobby(raw({ gameserverip: "0.0.0.0:0" }), "440"), {});
  assert.deepEqual(currentLobby(undefined, "440"), {});
});
test("played games merge every source and leave hidden games out", () => {
  const games = playedGames({
    library: [{ appId: "620", name: "Portal 2", minutes: 100 }, { appId: "10", name: "Secret", minutes: 50, hidden: true }, { name: "Local", minutes: 5 }, { appId: "440", name: "Never", minutes: 0 }],
    playtimes: { 620: { minutes: 120, lastPlayed: 9 }, 10: { minutes: 60 }, 570: { minutes: 30 }, 7: { minutes: 999 } }, names: { 570: "Dota 2", 10: "Secret" },
    achievements: [{ appId: "620", name: "Portal 2", total: 51, unlocked: 51, everflame: 5 }, { appId: "10", name: "Secret", total: 5, unlocked: 1 }], hidden: new Set(["10"]),
  });
  assert.deepEqual(games.map((g) => [g.name, g.minutes]), [["Portal 2", 120], ["Dota 2", 30], ["Local", 5]]);
  assert.equal(games[0].everflame, 5);
});
test("days add up, are capped and old ones are dropped", () => {
  const log = new DayLog();
  log.add(90, new Date(2026, 11, 29, 12)); log.add(90, new Date(2026, 11, 29, 13)); log.add(10, new Date(2026, 11, 28));
  assert.deepEqual(log.minutes(), { "2026-12-29": 3 });
  for (let i = 0; i < 450; i++) log.add(60, new Date(2024, 0, 1 + i));
  assert.equal(Object.keys(log.days).length, 400); assert.ok(log.days["2026-12-29"]);
});
test("the client passes events on, restarts for a new account and backs off when offline", async () => {
  let identity: string | undefined = "a", calls: any[] = [], waits: number[] = [], events: string[] = [];
  const client: SocialClient = new SocialClient({
    identity: () => identity, presence: () => ({ game: null, away: false }), onEvent: (e) => events.push(e.type), wait: async (ms) => { waits.push(ms); },
    request: async (_action, body: any) => {
      calls.push(body);
      if (body.leave) return {};
      if (calls.length === 1) return { boot: "x", seq: 3, events: [], reset: true };
      if (calls.length === 2) return { boot: "x", seq: 4, events: [{ type: "friends" }] };
      if (calls.length < 5) throw Error("offline");
      if (calls.length === 5) { identity = "b"; return { boot: "x", seq: 9, events: [{ type: "message" }] }; }
      void client.stop();
      return { boot: "x", seq: 1, events: [] };
    },
  });
  await client.run();
  assert.deepEqual(events, ["reset", "friends"], "Events that arrive after switching accounts are dropped");
  assert.deepEqual(calls[1].cursor, { boot: "x", seq: 3 }); assert.deepEqual(waits, [2000, 4000]); assert.equal(calls[5].cursor, undefined);
});
test("every profile color stays readable, and messages are described", () => {
  for (const color of ["#000000", "#ffffff", "#1a0033", "#ff7b3a", "#0000ff", "#777777"]) {
    const vars = accentVars(color);
    assert.ok(contrast(vars["--accent"], "#1c1a18") >= 4.5, color); assert.ok(contrast(vars["--accent"], vars["--accent-ink"]) >= 4.5, color);
  }
  assert.deepEqual(accentVars("red"), {});
  assert.equal(describeMessage({ id: 1, sender: 1, body: "", created: 1, kind: "invite", meta: { name: "Hades", appId: "1" } }), "Invited you to play Hades");
});

test("store answers give real addresses and names, are remembered, and refreshed later", async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), "ember-items-")), "items.json"), asked: number[][] = [];
  let now = 1e12, online = true;
  const get = async (url: string) => {
    if (!online) throw Error("offline");
    const ids = JSON.parse(new URL(url).searchParams.get("input_json")!).ids.map((entry: any) => entry.appid);
    asked.push(ids);
    return { response: { store_items: [{ appid: 3527290, success: 1, type: 0, name: "PEAK", assets: { asset_url_format: "steam/apps/3527290/${FILENAME}?t=1", library_capsule: "480bd8/library_600x900.jpg", header: "../evil.jpg" } }] } };
  };
  const store = new StoreItems(file, get, () => now);
  const found = await store.lookup(["3527290", "7", "nope"]);
  assert.equal(found["3527290"].cover, "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3527290/480bd8/library_600x900.jpg?t=1");
  assert.equal(found["3527290"].header, undefined); assert.deepEqual(found["7"], { cover: undefined, header: undefined, hero: undefined }); assert.equal(found.nope, undefined);
  await store.lookup(["3527290", "7"]); assert.equal(asked.length, 1);
  now += 2 * 86400000; await store.lookup(["3527290", "7"]); assert.deepEqual(asked[1], [7], "Games without a picture are asked about again sooner");
  const later = new StoreItems(file, get, () => now + 30 * 86400000); await later.load(); online = false;
  assert.ok((await later.lookup(["3527290"]))["3527290"].cover, "Old answers still work offline"); assert.equal(later.name("3527290"), "PEAK");
});
test("a real title always beats a numbered stand-in", () => {
  const input = { library: [{ appId: "253230", name: "Steam game 253230", minutes: 10 }], playtimes: {}, hidden: new Set<string>(), achievements: [{ appId: "253230", name: "Steam game 253230", total: 46, unlocked: 46 }] };
  assert.equal(playedGames({ ...input, names: { 253230: "A Hat in Time" } })[0].name, "A Hat in Time");
  assert.equal(playedGames({ ...input, names: {} })[0].name, "Steam game 253230");
});

test("logging out goes offline at once, never throws, and stays offline", async () => {
  let bodies: any[] = [], ticks = 0;
  const client: SocialClient = new SocialClient({
    identity: () => "a", presence: () => ({ game: null, away: false }), onEvent: () => {}, wait: async () => { if (++ticks > 5) void client.stop(); await new Promise((r) => setImmediate(r)); },
    request: async (_action, body: any, options) => { bodies.push(body); if (body.leave) throw Error("offline"); return new Promise((_, reject) => options!.signal!.addEventListener("abort", () => reject(Error("aborted")))); },
  });
  const running = client.run();
  await new Promise((r) => setImmediate(r));
  await client.leave(); await running;
  assert.equal(bodies.filter((b) => !b.leave).length, 1, "No new connection for the account that logged out");
  assert.ok(bodies[0].device && bodies.every((b) => b.device === bodies[0].device));
});
