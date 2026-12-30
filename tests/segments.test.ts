import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile, open } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DownloadManager } from "../desktop/downloads";
import { readPartial, segmentsDone, strongTag } from "../desktop/segments";
import { StateStore } from "../desktop/state";
import type { HttpClient } from "../desktop/http";
import type { GamePackage } from "../src/v2types";

const MB = 1024 * 1024;
const data = randomBytes(72 * MB), sha256 = createHash("sha256").update(data).digest("hex");
const pkg = { id: "big", gameId: "big", title: "Big", sourceName: "Fixture", version: "1", type: "archive", platforms: ["windows"], bytes: data.length,
  url: "https://example.com/big.zip", sha256, filename: "big.zip", install: { method: "zip", executable: "game.exe" },
  authorization: { license: "Fixture", distribution: "Test", url: "https://example.com" } } as GamePackage;
const wait = async (ok: () => boolean, ms = 20000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw Error("Timed out"); await new Promise((r) => setTimeout(r, 5)); } };

interface Behaviour { ranges?: boolean; rate?: number; etag?: () => string | undefined; before?: (n: number, open: number, range: string, res: http.ServerResponse) => boolean; cutAfter?: (n: number) => number | undefined; ignoreEnd?: boolean }
async function setup(t: { after: (f: () => Promise<void>) => void }, b: Behaviour = {}, extra: object = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ember-segments-")), seen: string[] = [];
  let open = 0, peak = 0, sent = 0;
  const server = http.createServer(async (req, res) => {
    const range = req.headers.range || ""; seen.push(range);
    const n = seen.length; open++; peak = Math.max(peak, open); res.on("close", () => { open--; });
    if (b.before?.(n, open, range, res)) return;
    const etag = b.etag?.(), m = range.match(/bytes=(\d+)-(\d*)/);
    const partial = b.ranges !== false && m && (!req.headers["if-range"] || req.headers["if-range"] === etag);
    const start = partial ? Number(m[1]) : 0, end = partial && m[2] && !b.ignoreEnd ? Number(m[2]) + 1 : data.length;
    res.writeHead(partial ? 206 : 200, { "Content-Length": end - start, ...(partial ? { "Content-Range": `bytes ${start}-${end - 1}/${data.length}` } : {}), ...(etag ? { ETag: etag } : {}) });
    const cut = b.cutAfter?.(n), step = b.rate ? b.rate / 50 : MB;
    for (let at = start; at < end && !res.destroyed; at += step) {
      if (cut !== undefined && at - start >= cut) return void res.destroy();
      const part = data.subarray(at, Math.min(end, at + step)); sent += part.length;
      if (!res.write(part) && !res.destroyed) await new Promise<void>((r) => { const go = () => { res.off("drain", go); res.off("close", go); r(); }; res.once("drain", go); res.once("close", go); });
      if (b.rate) await new Promise((r) => setTimeout(r, 20));
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  const client: HttpClient = (_u, headers, signal) => new Promise((resolve, reject) => { http.get({ host: "127.0.0.1", port, headers, signal }, resolve).on("error", reject); });
  const store = new StateStore(path.join(root, "state.json"));
  const make = (s = store) => new DownloadManager(root, s, () => {}, client, { retryDelayMs: 10, ...extra });
  const manager = make(); await manager.initialize();
  t.after(async () => { await manager.shutdown(); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); await rm(root, { recursive: true, force: true }); });
  const start = async () => { const id = await manager.enqueue(pkg, "s", root); return store.data.downloads.find((j) => j.id === id)!; };
  const good = async (job: any, m = manager) => { assert.equal(job.error, undefined); assert.equal(job.verified, true); assert.equal(job.segments, undefined); assert.ok((await readFile(m.file(job))).equals(data)); };
  return { root, store, manager, make, start, good, seen, stats: () => ({ peak, sent }) };
}
const ended = (job: any) => () => ["completed", "failed"].includes(job.status);

test("a large file arrives intact over several connections, faster than over one", async (t) => {
  const times: number[] = [];
  for (const connections of [1, 10]) {
    const f = await setup(t, { rate: 24 * MB }, { connections }), began = Date.now(), job = await f.start();
    await wait(ended(job)); times.push(Date.now() - began); await f.good(job);
    assert.equal(f.stats().peak > 2, connections > 1);
  }
  assert.ok(times[1] < times[0] * 0.6, times.join(" vs "));
});
test("pausing keeps every finished byte and resuming fetches only what is missing", async (t) => {
  const f = await setup(t, { rate: 12 * MB, etag: () => '"a"' }), job = await f.start();
  await wait(() => job.downloaded > 20 * MB);
  await f.manager.control(job.id, "pause");
  const kept = job.downloaded, before = f.stats().sent;
  assert.equal(job.status, "paused"); assert.ok(job.segments!.gaps.length); assert.equal(segmentsDone(job.segments!), kept);
  const saved = new StateStore(path.join(f.root, "state.json")); await saved.load();
  assert.deepEqual(saved.data.downloads[0].segments, job.segments);
  await f.manager.control(job.id, "resume"); await wait(ended(job)); await f.good(job);
  assert.ok(f.stats().sent - before < data.length - kept + 20 * MB);
});
test("after a crash, bytes past the last saved point are not trusted", async (t) => {
  const f = await setup(t), job = await f.start();
  await wait(ended(job)); await f.good(job);
  const part = f.manager.file(job, true), holed = Buffer.from(data.subarray(0, 60 * MB));
  holed.fill(0, 10 * MB, 16 * MB); holed.fill(0, 40 * MB, 50 * MB);
  await rm(f.manager.file(job)); await writeFile(part, holed);
  Object.assign(job, { status: "downloading", verified: false, segments: { reach: 32 * MB, gaps: [[10 * MB, 16 * MB]] } });
  await f.store.save();
  const store = new StateStore(path.join(f.root, "state.json")); await store.load();
  const next = f.make(store); await next.initialize();
  const again = store.data.downloads[0];
  assert.equal(again.downloaded, 26 * MB); assert.equal((await stat(part)).size, 32 * MB);
  await next.resumeRecovered(); await wait(ended(again)); await f.good(again, next); await next.shutdown();
});
test("a partial file saved by an older Ember is picked up where it stopped", async (t) => {
  const f = await setup(t, { rate: 48 * MB }), job = await f.start();
  await f.manager.control(job.id, "pause"); job.segments = undefined;
  await writeFile(f.manager.file(job, true), data.subarray(0, 21 * MB + 7));
  const n = f.seen.length; await f.manager.control(job.id, "resume"); await wait(ended(job)); await f.good(job);
  assert.equal(f.seen[n], `bytes=${21 * MB + 7}-`);
});
test("servers without ranges, with connection limits or with dropped connections still finish", async (t) => {
  const cases: Behaviour[] = [
    { ranges: false },
    { rate: 48 * MB, before: (_n, open, _r, res) => { if (open <= 2) return false; res.writeHead(429).end(); return true; } },
    { cutAfter: (n) => n <= 5 ? 3 * MB : undefined },
    { ignoreEnd: true },
    { etag: () => 'W/"weak"' },
  ];
  await Promise.all(cases.map(async (b, i) => { const f = await setup(t, b), job = await f.start(); await wait(ended(job)); await f.good(job).catch((e) => { throw Error("case " + i + ": " + e.message + " " + job.error); }); }));
});
test("a file replaced on the server is never mixed with the old one", async (t) => {
  let tag = '"old"';
  const f = await setup(t, { rate: 40 * MB, etag: () => tag }), job = await f.start();
  await wait(() => job.downloaded > 20 * MB); await f.manager.control(job.id, "pause");
  tag = '"new"'; const n = f.seen.length;
  const file = await open(f.manager.file(job, true), "r+"); await file.write(Buffer.alloc(MB), 0, MB, 0); await file.close();
  await f.manager.control(job.id, "resume"); await wait(ended(job)); await f.good(job); assert.ok(f.seen.length > n);
});
test("canceling clears the partial file, and pausing at once raises no stray errors", async (t) => {
  const f = await setup(t, { rate: 12 * MB }), job = await f.start();
  for (const ms of [0, 1, 3, 8, 20, 60]) { await new Promise((r) => setTimeout(r, ms)); await f.manager.control(job.id, "pause"); assert.equal(job.status, "paused"); await f.manager.control(job.id, "resume"); }
  await wait(() => job.downloaded > 5 * MB); await f.manager.control(job.id, "cancel");
  assert.equal(job.downloaded, 0); assert.equal(job.segments, undefined);
  await assert.rejects(stat(f.manager.file(job, true)));
});
test("saved gaps are clipped to the file on disk and weak tags are not used", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ember-partial-")), file = path.join(root, "a.part");
  await writeFile(file, Buffer.alloc(100));
  assert.deepEqual(await readPartial(file, { reach: 200, gaps: [[10, 20], [90, 150]] }), { downloaded: 80, segments: { reach: 90, gaps: [[10, 20]] } });
  assert.deepEqual(await readPartial(path.join(root, "none"), { reach: 50, gaps: [[0, 10]] }), { downloaded: 0, segments: undefined });
  assert.equal(strongTag('W/"x"'), undefined); assert.equal(strongTag('"x"'), '"x"');
  await rm(root, { recursive: true, force: true });
});
