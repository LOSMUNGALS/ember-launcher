import { httpsUrl, jsonHttps } from "./http";
import type { GamePackage, PackageSource } from "../src/v2types";
import { randomUUID } from "node:crypto";
export const sourceKey = (value: string) => { const u = httpsUrl(value); u.searchParams.delete('utm_source'); return u.href; };
export function configuredSource(name: string, url: string): PackageSource {
  httpsUrl(url);
  if (typeof name !== 'string' || !name.trim() || name.length > 150) throw Error('Source name is required (maximum 150 characters).');
  return {id:randomUUID(), name, url, description:'Configured; catalog has not loaded.', enabled:true, packages:[]};
}
export function importSourceJson(raw: any, origin?: string): PackageSource[] {
  if(raw?.sources || raw?.source_url) {
    const rows = raw.sources ?? [raw];
    if(!Array.isArray(rows) || rows.length > 100) throw Error('Invalid source directory.');
    return rows.map((row:any)=>configuredSource(row.name,row.source_url));
  }
  const feed = parseSourceFeed(raw);
  return [{...configuredSource(feed.name, origin || 'https://local.invalid/'+randomUUID()+'.json'),...feed,localSnapshot:!origin,snapshotOrigin:'Imported JSON file',updated:new Date().toISOString()}];
}
export function relativeTarget(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 500 ||
    value.includes("\\") ||
    value.includes(":") ||
    value.startsWith("/") ||
    value
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /[. ]$/.test(p) ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
      ) ||
    /[\x00-\x1f]/.test(value)
  )
    throw Error("Unsafe relative file path.");
  return value;
}
export function validateFeed(feed: any): {
  name: string;
  description: string;
  packages: GamePackage[];
} {
  if (
    feed?.version !== 1 ||
    typeof feed.name !== "string" ||
    !feed.name.trim() ||
    feed.name.length > 150 ||
    typeof feed.id !== "string" ||
    !/^[\w-]{1,100}$/.test(feed.id) ||
    !Array.isArray(feed.packages) ||
    feed.packages.length > 1000
  )
    throw Error(
      "Source must have version 1, id, name and up to 1000 packages.",
    );
  const ids = new Set<string>();
  const packages = feed.packages.map((p: any) => {
    for (const k of ["id", "gameId", "title", "version", "filename"])
      if (typeof p[k] !== "string" || !p[k] || p[k].length > 200)
        throw Error("Missing or invalid package " + k);
    if (!/^[\w-]+$/.test(p.id) || !/^([\w-]+)$/.test(p.gameId) || ids.has(p.id))
      throw Error("Duplicate or invalid package identity.");
    ids.add(p.id);
    if (p.steamAppId !== undefined && !/^\d+$/.test(p.steamAppId))
      throw Error("Invalid Steam App ID.");
    if (
      !["archive", "installer", "drm-free", "multiplayer"].includes(p.type) ||
      !Array.isArray(p.platforms) ||
      !p.platforms.length ||
      p.platforms.some((x: string) => !["windows", "mac"].includes(x))
    )
      throw Error("Invalid package type or platforms.");
    if (
      !Number.isSafeInteger(p.bytes) ||
      p.bytes <= 0 ||
      p.bytes > 1024 ** 4 ||
      typeof p.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(p.sha256)
    )
      throw Error("Exact positive byte size and SHA-256 are required.");
    httpsUrl(p.url);
    relativeTarget(p.filename);
    if (p.filename.includes("/"))
      throw Error("Filename must not contain directories.");
    if (!p.install || !["zip", "installer"].includes(p.install.method))
      throw Error("Supported installation methods: zip, installer.");
    if (p.install.method === "zip") {
      if (!/\.zip$/i.test(p.filename))
        throw Error("Archives must be ZIP files.");
      relativeTarget(p.install.executable);
    } else if (!/\.(exe|msi|pkg|dmg)$/i.test(p.filename))
      throw Error("Unsupported native installer extension.");
    if (
      !p.authorization ||
      typeof p.authorization.license !== "string" ||
      !p.authorization.license.trim() ||
      typeof p.authorization.distribution !== "string" ||
      !p.authorization.distribution.trim()
    )
      throw Error("License and distribution authorization metadata required.");
    httpsUrl(p.authorization.url);
    return {
      id: p.id,
      gameId: p.gameId,
      steamAppId: p.steamAppId,
      title: p.title,
      sourceName: feed.name,
      version: p.version,
      type: p.type,
      platforms: p.platforms,
      bytes: p.bytes,
      url: p.url,
      sha256: p.sha256.toLowerCase(),
      filename: p.filename,
      install: { method: p.install.method, executable: p.install.executable },
      authorization: {
        license: p.authorization.license.slice(0, 1000),
        distribution: p.authorization.distribution.slice(0, 2000),
        url: p.authorization.url,
      },
    } as GamePackage;
  });
  return {
    name: feed.name,
    description: String(feed.description || "").slice(0, 2000),
    packages,
  };
}
export async function loadSource(url: string): Promise<PackageSource> {
  httpsUrl(url);
  const feed = parseSourceFeed(await jsonHttps(url, undefined, 32 * 1024 * 1024));
  return {
    id: randomUUID(),
    url,
    enabled: true,
    updated: new Date().toISOString(),
    ...feed,
  };
}

export function parseSourceFeed(raw: any): {name: string; description: string; packages: GamePackage[]} {
  // Only verified Ember package feeds are accepted: exact size, SHA-256 and declared distribution rights.
  if (raw?.version === 1) return validateFeed(raw);
  throw Error("Expected an Ember package feed (version 1) with exact sizes, SHA-256 hashes and license metadata.");
}

export async function refreshSource(source: PackageSource,loader:typeof loadSource=loadSource) {
  if(source.localSnapshot) return source;
  const lastAttempt=new Date().toISOString();
  try {
    const feed = await loader(source.url);
    return {...source,...feed,id:source.id,enabled:source.enabled,snapshotOrigin:undefined,fallbackUrl:undefined,resolvedUrl:source.url,error:undefined,lastAttempt,lastSuccess:new Date().toISOString()};
  } catch (error) {
    return {...source,lastAttempt,error:String(error)+(source.packages.length?' Previously loaded catalog retained.':' Import a full catalog JSON file to load releases.')};
  }
}
