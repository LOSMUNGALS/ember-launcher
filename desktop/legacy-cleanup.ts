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
  data.downloads = data.downloads.filter((j: any) => !j?.package?.transport && j.status !== "external");
  for (const id of Object.keys(data.catalog)) if (id.startsWith("feed-")) delete data.catalog[id];
  delete (data as any).defaultSourcesVersion;
  delete (data.preferences as any).torrentNatTraversal;
  const after = JSON.stringify([data.sources.length, data.downloads.length, Object.keys(data.catalog).length, (data as any).defaultSourcesVersion, (data.preferences as any).torrentNatTraversal]);
  return before !== after;
}

// Bookmarks for catalog-only titles that were never installed have nothing left
// to show or launch. Installed games keep working exactly as before.
export function purgeLegacyLibrary(games: Game[]): Game[] {
  return games.filter((g) => !(g.catalogId?.startsWith("feed-") && !g.executable && !g.installed));
}
