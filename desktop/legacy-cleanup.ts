import { constants } from "node:fs";
import { copyFile } from "node:fs/promises";
import type { Game } from "../src/types";
import type { V2State } from "../src/v2types";

// Ember 1.1 and earlier bundled third-party community catalogs and downloaded
// their entries by torrent or through file-host windows. Those catalogs and
// transports no longer exist. These helpers remove what older versions left in
// a user's data so nothing points at the old listings. Files the user already
// downloaded stay on disk, and installed games stay in the library.

const legacySource = (source: any) =>
  String(source?.id || "").startsWith("default-") ||
  source?.bundledRevision !== undefined ||
  (Array.isArray(source?.packages) && source.packages.some((p: any) => p?.transport));

export function purgeLegacyState(data: V2State): boolean {
  const before = JSON.stringify([data.sources.length, data.downloads.length, Object.keys(data.catalog).length, (data as any).defaultSourcesVersion, (data.preferences as any).torrentNatTraversal]);
  data.sources = data.sources.filter((s) => !legacySource(s));
  data.downloads = data.downloads.flatMap((j: any) => {
    if (!j?.package?.transport && j.status !== "external") return [j];
    // An installed game still needs its record, because that is how Uninstall finds the folder.
    if (!j?.installedGameId) return [];
    const { transport: _transport, ...pkg } = j.package;
    return [{ ...j, status: "completed", total: Math.max(1, j.total), package: { ...pkg, authorization: pkg.authorization || { license: "Not recorded", distribution: "Installed with an earlier Ember version" } } }];
  });
  for (const id of Object.keys(data.catalog)) if (id.startsWith("feed-")) delete data.catalog[id];
  delete (data as any).defaultSourcesVersion;
  delete (data.preferences as any).torrentNatTraversal;
  const after = JSON.stringify([data.sources.length, data.downloads.length, Object.keys(data.catalog).length, (data as any).defaultSourcesVersion, (data.preferences as any).torrentNatTraversal]);
  return before !== after;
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
