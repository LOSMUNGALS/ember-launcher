// Downloads a real, freely licensed file (Blender) in the app, quits halfway and finishes after a restart.
import { electron } from "./authenticated-electron.mjs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = path.resolve(process.env.EMBER_TEST_ROOT || ".test-data"), shots = path.resolve(process.env.EMBER_TEST_SHOTS || "artifacts");
await mkdir(base, { recursive: true }); await mkdir(shots, { recursive: true });
const root = await mkdtemp(path.join(base, "speed-"));
const pkg = { id: "blender", gameId: "blender", title: "Blender 4.2", sourceName: "Free software", version: "4.2.0", type: "archive", platforms: ["windows"], bytes: 383542405,
  url: "https://download.blender.org/release/Blender4.2/blender-4.2.0-windows-x64.zip", sha256: "b6e72874f8cb5c4ed77f9b03d7f1fde851b9455a7ff02a1e1119c876318ebc65",
  filename: "blender.zip", install: { method: "zip", executable: "blender-4.2.0-windows-x64/blender.exe" },
  authorization: { license: "GPL-3.0-or-later", distribution: "Free to redistribute", url: "https://www.blender.org/about/license/" } };
const now = new Date().toISOString();
await writeFile(path.join(root, "ember2.json"), JSON.stringify({
  preferences: { region: "US", concurrency: 2, minimumPositive: 70, minimumReviews: 10, catalogUrl: "", resumeDownloads: true },
  sources: [{ id: "free", name: "Free software", url: "https://example.com/feed.json", enabled: true, description: "Freely licensed", updated: now, packages: [pkg] }],
  downloads: [{ id: randomUUID(), package: pkg, sourceId: "free", status: "paused", downloaded: 0, total: pkg.bytes, speed: 0, averageSpeed: 0, created: now, updated: now, destination: root, attempts: 0, priority: 0, verified: false }],
  catalog: {}, ownership: { ids: [] }, visits: 0 }));
const saved = async () => JSON.parse(await readFile(path.join(root, "ember2.json"), "utf8")).downloads[0];
const failures = [];
async function open() {
  const app = await electron.launch({ args: ["."], env: { ...process.env, EMBER_DATA_DIR: root } }), page = await app.firstWindow();
  page.on("pageerror", (e) => failures.push(e.message));
  await page.locator(".v2-app").waitFor(); await page.getByTitle("Downloads", { exact: true }).click();
  return { app, page, job: () => page.evaluate(async () => (await window.ember2.call("snapshot")).state.downloads[0]) };
}
const until = async (job, ok) => { for (let i = 0; i < 400; i++) { const j = await job(); if (ok(j)) return j; assert.notEqual(j.status, "failed", j.error); await new Promise((r) => setTimeout(r, 250)); } throw Error("Timed out"); };
let run = await open();
try {
  const began = Date.now();
  await run.page.getByRole("button", { name: "Resume all", exact: true }).click();
  const half = await until(run.job, (j) => j.downloaded > pkg.bytes * 0.4);
  console.log(`${(half.downloaded / 1e6 / ((Date.now() - began) / 1000)).toFixed(1)} MB/s in the app (shown: ${(half.averageSpeed / 1e6).toFixed(1)})`);
  await run.page.screenshot({ path: path.join(shots, "download-speed.png") });
  await run.app.close();
  const stopped = await saved();
  assert.equal(stopped.status, "paused"); assert.ok(stopped.downloaded >= half.downloaded, "Quitting must not lose progress");
  run = await open();
  const done = await until(run.job, (j) => j.status === "completed");
  assert.equal(done.verified, true); assert.equal(done.segments, undefined);
  assert.deepEqual(failures, []);
  console.log("PASS quit at " + (stopped.downloaded / 1e6).toFixed(0) + " MB, reopened, finished, checksum OK");
} finally { await run.app.close().catch(() => {}); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
