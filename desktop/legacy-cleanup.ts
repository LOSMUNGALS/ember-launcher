import { constants } from "node:fs";
import { copyFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import type { Game } from "../src/types";
import type { V2State } from "../src/v2types";

/** Restore only source and download records from the untouched backup made by the first 2.0 launch. */
export async function restoreLegacyDownloads(data: V2State, backupFile: string): Promise<boolean> {
  let old: any;
  try { old = JSON.parse(await readFile(backupFile, "utf8")); } catch { return false; }
  if (!Array.isArray(old?.sources) || !Array.isArray(old?.downloads)) return false;
  let changed = false;
  const sourceKeys = new Set(data.sources.map(s => `${s.name.trim().toLowerCase()}\n${String(s.url).trim().toLowerCase()}`));
  for (const source of old.sources) {
    if (!source || typeof source.name !== "string" || typeof source.url !== "string" || !Array.isArray(source.packages)) continue;
    const key = `${source.name.trim().toLowerCase()}\n${source.url.trim().toLowerCase()}`;
    if (sourceKeys.has(key)) continue;
    data.sources.push(source); sourceKeys.add(key); changed = true;
  }
  const downloadIds = new Set(data.downloads.map(j => j.id));
  for (const job of old.downloads) {
    if (!job || typeof job.id !== "string" || !job.package || downloadIds.has(job.id)) continue;
    if (!job.package.transport && job.status !== "external") continue;
    data.downloads.push(job); downloadIds.add(job.id); changed = true;
  }
  if (typeof old.preferences?.torrentNatTraversal === "boolean" && data.preferences.torrentNatTraversal === undefined) {
    data.preferences.torrentNatTraversal = old.preferences.torrentNatTraversal; changed = true;
  }
  return changed;
}

const hasHistory = (g: Game) =>
  g.seconds > 0 || Boolean(g.lastPlayed || g.favorite || g.playStatus || g.customArtwork || g.collections?.length);

// Bookmarks for catalog-only titles that were never used have nothing left to
// show or launch. Anything installed, played or organized stays, without the
// link to a listing that no longer exists.
export function purgeLegacyLibrary(games: Game[]): Game[] {
  return games
    .filter((g) => !(g.catalogId?.startsWith("feed-") && !g.executable && !g.installed && !hasHistory(g)))
    .map((g) => (g.catalogId?.startsWith("feed-") ? { ...g, catalogId: undefined } : g));
}

/** Keeps one untouched copy of the data from before 2.0. Later starts leave it alone. */
export async function backupBeforeUpgrade(files: string[]) {
  for (const file of files)
    await copyFile(file, file + ".before-2.0", constants.COPYFILE_EXCL).catch((e) => {
      if (!["ENOENT", "EEXIST"].includes(e.code)) console.error("Could not back up " + file, e);
    });
}
