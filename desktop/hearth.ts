import { execFile } from "node:child_process";
import { access, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { plainText } from "./steam-dashboard";
import type { FolderListing, GameNews } from "../src/hearth-types";

/** Big enough to read from a couch: every screen behaves like a 1280×720 one. */
export const hearthZoom = (width: number, height: number, user = 1) =>
  Math.max(0.75, Math.min(4, Math.min(width / 1280, height / 720) * Math.max(0.8, Math.min(1.25, user))));

/** One folder for the controller file browser. `extensions` undefined means folders only. */
export async function listFolder(directory: string | undefined, extensions: string[] | undefined, shortcuts: { name: string; path: string }[]): Promise<FolderListing> {
  if (!directory) {
    const drives = process.platform === "win32"
      ? (await Promise.all([..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map(async (letter) => ((await access(letter + ":\\").then(() => true, () => false)) ? { name: `Drive ${letter}:`, path: letter + ":\\" } : undefined)))).filter((drive) => drive !== undefined)
      : [{ name: "Computer", path: "/" }, { name: "Volumes", path: "/Volumes" }];
    const places: { name: string; path: string }[] = [];
    for (const place of shortcuts) if (await stat(place.path).then((info) => info.isDirectory(), () => false)) places.push(place);
    return { path: "", folders: [...places, ...drives], files: [] };
  }
  if (!path.isAbsolute(directory)) throw Error("Choose a full folder path.");
  const current = path.resolve(directory), parent = path.dirname(current), sort = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const entries = await readdir(current, { withFileTypes: true }).catch(() => { throw Error("Windows doesn't allow this folder to be opened."); });
  const visible = entries.filter((entry) => !entry.name.startsWith(".") && !entry.name.startsWith("$"));
  // On a Mac an application is a folder, but people pick it like a file.
  const bundle = (name: string) => Boolean(extensions?.includes("app")) && /\.app$/i.test(name);
  const item = (entry: { name: string }) => ({ name: entry.name, path: path.join(current, entry.name) });
  return {
    path: current, parent: parent === current ? "" : parent,
    folders: visible.filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !bundle(entry.name)).map(item).sort(sort),
    files: extensions ? visible.filter((entry) => bundle(entry.name) || (entry.isFile() && (extensions.includes("*") || extensions.includes(path.extname(entry.name).slice(1).toLowerCase())))).map(item).sort(sort) : [],
  };
}
const imageTypes: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
export const imageExtensions = Object.keys(imageTypes);
export async function readAttachment(file: string, any = false) {
  const type = imageTypes[path.extname(file).slice(1).toLowerCase()] ?? (any ? "application/octet-stream" : undefined);
  if (!type) throw Error("Choose a PNG, JPEG, WebP or GIF image.");
  if ((await stat(file)).size > 10 * 1024 * 1024) throw Error("Use files up to 10 MB each.");
  return { name: path.basename(file), type, data: (await readFile(file)).toString("base64") };
}

/** Official announcements only; Steam's feed also carries third-party articles. */
export function parseNews(raw: any, appId: string, game: string): GameNews[] {
  const rows = raw?.appnews?.newsitems;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 3).flatMap((row: any) => {
    if (typeof row?.title !== "string" || typeof row.contents !== "string" || !Number.isSafeInteger(row.date)) return [];
    const picture = /\{STEAM_CLAN_IMAGE\}(\/[\w/.-]+\.(?:png|jpe?g|gif|webp))/i.exec(row.contents)?.[1];
    const text = plainText(row.contents.replace(/\{STEAM_CLAN_IMAGE\}[^\s"'\]\[]*/g, "").replace(/\[\/?(?:carousel|dynamiclink|hr|strike|noparse|expand)[^\]]*\]/gi, ""));
    return [{
      id: String(row.gid).slice(0, 40), appId, game, title: row.title.slice(0, 200), date: row.date * 1000, text: text.slice(0, 6000),
      image: picture && !picture.includes("..") ? "https://clan.akamai.steamstatic.com/images" + picture : undefined,
    }];
  });
}
export class NewsReader {
  private cache = new Map<string, { at: number; news: GameNews[] }>();
  constructor(private get: (url: string) => Promise<any>, private now = Date.now) {}
  async read(games: { appId: string; name: string }[]): Promise<GameNews[]> {
    const lists = await Promise.all(games.slice(0, 10).map(async ({ appId, name }) => {
      const cached = this.cache.get(appId);
      if (cached && this.now() - cached.at < 1800000) return cached.news;
      try {
        const news = parseNews(await this.get(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${appId}&count=3&maxlength=0&feeds=steam_community_announcements`), appId, name);
        this.cache.set(appId, { at: this.now(), news });
        return news;
      } catch { return cached?.news ?? []; }
    }));
    // One busy game must not crowd out the others: newest per game first.
    const rank = (list: GameNews[]) => [...list].sort((a, b) => b.date - a.date);
    return [...rank(lists.flatMap((list) => rank(list).slice(0, 1))), ...rank(lists.flatMap((list) => rank(list).slice(1)))].slice(0, 16);
  }
}

export type PowerAction = "sleep" | "restart" | "shutdown";
export function powerCommand(action: PowerAction, platform: NodeJS.Platform): [string, string[]] {
  if (platform === "win32") return action === "sleep"
    ? ["powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]]
    : ["shutdown.exe", [action === "restart" ? "/r" : "/s", "/t", "0"]];
  if (platform === "darwin") return action === "sleep" ? ["pmset", ["sleepnow"]] : ["osascript", ["-e", `tell application "System Events" to ${action === "restart" ? "restart" : "shut down"}`]];
  throw Error("Power options are not available on this system.");
}
export const runPower = (action: PowerAction) => new Promise<void>((resolve, reject) => {
  execFile(...powerCommand(action, process.platform), { windowsHide: true }, (error) => (error ? reject(Error("The system refused this power option.")) : resolve()));
});
