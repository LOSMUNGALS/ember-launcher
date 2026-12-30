import {SaveVersions} from './save-versions';
import {displayZoom,changeZoom} from './display-zoom';
import {diagnosticReport} from './diagnostics';
import {cloudGames,restoreCloud,cloudKey} from './cloud-library';
import {AccountClient} from './accounts';
import {LauncherUpdates} from './launcher-updates';
import {updaterDriver} from './updater-module';
import {AnnouncementRead} from './announcement-read';
import {downloadedInstallDirectory,uninstallDownloaded} from './download-uninstall';
import {detectedExecutables,installationRecords,executableStamp} from './detect-install';
import {communityKey,communityTitle} from '../src/community-title';
import {matchesSearch} from '../src/library-search';
import {communityCatalog} from './community-catalog';
import {renameWithRetry} from './atomic-rename';
import {guardAgainstLateData} from './crash-guard';
import {backupBeforeUpgrade,purgeLegacyLibrary,restoreLegacyDownloads} from './legacy-cleanup';
import { packageMatches } from "../src/package-matching";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  session,
  protocol,
  net,
  nativeImage,
  safeStorage,
  screen,
  Notification,
  globalShortcut,
  powerMonitor,
  Tray,
  Menu,
} from "electron";
import { pathToFileURL } from "node:url";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { hearthZoom, imageExtensions, listFolder, NewsReader, readAttachment, runPower } from "./hearth";
import type { HearthPrompt } from "../src/hearth-types";
import { DayLog, SocialClient, currentLobby, describeMessage, joinLink, playedGames } from "./social";
import { StoreItems, realName } from "./store-items";
import { SalePicker } from "./sale-picks";
import { Storefront } from "./storefront";
import { events, isLive } from "../src/event-data";
import { awardGames } from "../src/event-data/tga2026";
import { InviteWindow } from "./invite-window";
import { inviteKeys, type CurrentGame, type SocialEvent, type SocialSettings } from "../src/social-types";
import { AchievementTracker, achievementGames } from "./achievements";
import { AchievementOverlay, popupCard } from "./achievement-overlay";
import { difficulty, popupPositions, type AchievementEvent, type AchievementSettings } from "../src/achievement-types";
import { launchResult, STARTUP_GRACE_MS } from './launch-result';
import {launchHealth} from './launch-health';
import {folderInventory,verifiedFolderCopy,managedMoveSource,retargetMoveMarker} from './storage';
import { mkdir, readFile, writeFile, rm, stat, realpath } from "node:fs/promises";
import { LibraryStore, validateGame } from "./library";
import { StateStore } from "./state";
import { CatalogService, appId, UnavailableGameError } from "./catalog";
import { ownedGames } from "./ownership";
import { httpsUrl } from "./http";
import { loadSource, sourceKey, importSourceJson, refreshSource, bundledSources, upgradeBundledSources, BUNDLED_CATALOG_VERSION } from "./sources";
import { DownloadManager } from "./downloads";
import { HostDownloads } from "./host-downloads";
import { torrentDirectory } from "./torrents";
import { extractZip, nativePackage, uninstallManaged } from "./installations";
import { launchPlan, checkTarget, windowsExecutable } from "./platform";
import { nativeMacTarget } from "./mac";
import { scanSteam } from "./steam";
import { artworkFile, importSteamArtwork, bannerColor } from "./artwork";
import { isPlayableEntry } from "./steam-types";
import {
  steamAccounts,
  readLocalDashboard,
  publicDashboard,
  steamJson,
  parseVdf,
  localPlaytimes,
} from "./steam-dashboard";
import type { Game } from "../src/types";
import type { V2Action, Preferences } from "../src/v2types";
protocol.registerSchemesAsPrivileged([
  { scheme: "ember-art", privileges: { standard: true, secure: true, corsEnabled: true } },
]);
if (process.env.EMBER_DATA_DIR)
  app.setPath("userData", path.resolve(process.env.EMBER_DATA_DIR));
let win: BrowserWindow, downloads: DownloadManager, hostDownloads: HostDownloads;
let quitting = false;
guardAgainstLateData((title, detail) => dialog.showErrorBox(title, detail));
let closeOverlay = () => {};
let stopSocial: () => Promise<void> = async () => {};
let tray: Tray | undefined;
const running = new Map<string, number>();
let observeChanges=()=>{};
const changed = () => {
  observeChanges();
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send("changed");
};
if (!app.requestSingleInstanceLock()) app.quit();
else
  void app
    .whenReady()
    .then(async () => {
      const root = app.getPath("userData"),
        art = path.join(root, "artwork");
      const library = new LibraryStore(path.join(root, "library.json")),
        state = new StateStore(path.join(root, "ember2.json"));
      await backupBeforeUpgrade([library.file, state.file]);
      await library.load();
      await state.load();
      let restoredSources = await restoreLegacyDownloads(state.data, state.file + ".before-2.0");
      if (!process.env.EMBER_DATA_DIR) {
        const supplied = await bundledSources(path.join(__dirname, "catalogs"));
        const upgraded = upgradeBundledSources(state.data.sources, supplied, state.data.defaultSourcesVersion || 0);
        restoredSources ||= JSON.stringify(upgraded) !== JSON.stringify(state.data.sources) || state.data.defaultSourcesVersion !== BUNDLED_CATALOG_VERSION;
        state.data.sources = upgraded;
        state.data.defaultSourcesVersion = BUNDLED_CATALOG_VERSION;
      }
      if (state.migrated || restoredSources) await state.save();
      const accounts = new AccountClient(root,{available:()=>safeStorage.isEncryptionAvailable()&&(process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text'),encrypt:value=>safeStorage.encryptString(value),decrypt:value=>safeStorage.decryptString(value)});
      await accounts.load();
      const announcementRead=new AnnouncementRead(path.join(root,'announcement-read.json'));
      await announcementRead.load();
      await library.mutate((d) => {
        for (const g of d.games) {
          if (["epic", "gog"].includes(g.store)) g.store = "local";
          g.installed ??= Boolean(g.executable);
          g.owned =
            g.store === "steam"
              ? state.data.ownership.ids.includes(g.steamId!)
              : true;
        }
        d.settings = { wine: "", prefix: "", graphics: "default" };
        d.games = purgeLegacyLibrary(d.games.filter(isPlayableEntry));
      });
      const catalog = new CatalogService(state);
      let busy = false,
        updating = false,
        message = "",
        scanning = false,
        installing = false;
      const saveVersions=new SaveVersions(path.join(root,'save-backups'));
      const storageLocks=new Set<string>();
      const report = (e: unknown) => {
        message = String(e);
        changed();
      };
      downloads = new DownloadManager(
        path.join(root, "packages"),
        state,
        changed,
      );
      await downloads.initialize();
      hostDownloads = new HostDownloads(state, changed);
      const notified=new Map(state.data.downloads.map(j=>[j.id,j.status]));
      observeChanges=()=>{for(const job of state.data.downloads){const old=notified.get(job.id);notified.set(job.id,job.status);if(old&&old!==job.status&&accounts.user&&Notification.isSupported()&&((job.status==='completed'&&state.data.preferences.notifyDownloads)||(job.status==='failed'&&state.data.preferences.notifyErrors))){try{new Notification({title:'Ember',body:job.status==='completed'?'A download has finished. Open Downloads to install it.':'A download needs attention. Open Downloads for details.'}).show()}catch{}}}};

      const updaterSupported=app.isPackaged&&process.platform==='win32'&&!process.env.PORTABLE_EXECUTABLE_FILE;
      const updateDriver=updaterSupported?updaterDriver(await import('electron-updater')):undefined;
      const launcherUpdates=new LauncherUpdates(updateDriver,app.getVersion(),changed,{
        prepare:async()=>{
          if(running.size||installing)throw Error('Close running games and finish game installation before updating Ember.');
          updating=true;
          await downloads.pauseForUpdate();await hostDownloads.pauseForUpdate();await state.save();
        },
        finish:async()=>{
          await hostDownloads.shutdown();await library.mutate(()=>{});await state.save();
          quitting=true;
        },
        recover:()=>{updating=false;quitting=false;},
        testRefresh:async()=>{
          await library.mutate(()=>{});await state.save();updating=false;
          setImmediate(()=>{if(win&&!win.isDestroyed())win.webContents.reloadIgnoringCache();});
        },
      },updaterSupported?undefined:'Automatic updates require the installed Windows version of Ember. Source and portable builds are updated manually.');
      if(!app.isPackaged&&process.env.EMBER_PREVIEW_UPDATE==='1')launcherUpdates.previewTest();
      const describeRelease=async()=>{
        const status=launcherUpdates.status(),release=status.release;if(status.testOnly||!release||!accounts.user)return;
        try{const result=await accounts.request('launcher-release?version='+encodeURIComponent(release.version));launcherUpdates.describe(result.release,release.version);}catch{/* GitHub notes remain available when the account service is offline. */}
      };
      state.data.visits++;
      await state.save();
      protocol.handle("ember-art", async (request) => {
        const file = artworkFile(request.url, art);
        if (!file || request.method !== "GET")
          return new Response("Not found", { status: 404 });
        try {
          const response=await net.fetch(pathToFileURL(file).href);
          const headers=new Headers(response.headers);
          headers.set('Access-Control-Allow-Origin','*');
          return new Response(response.body,{status:response.status,headers});
        } catch {
          return new Response("Not found", { status: 404 });
        }
      });
      // Only Ember's own window may ask for anything, and only for the microphone.
      session.defaultSession.setPermissionRequestHandler((contents, permission, allow, details) =>
        allow(Boolean(win && !win.isDestroyed()) && contents === win.webContents && permission === "media" && (details as Electron.MediaAccessPermissionRequest).mediaTypes?.join() === "audio"),
      );
      session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
        Boolean(win && !win.isDestroyed()) && contents === win.webContents && permission === "media" && details.mediaType === "audio",
      );
      const defaultSteam =
        process.platform === "win32"
          ? path.join(
              process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)",
              "Steam",
            )
          : path.join(os.homedir(), "Library/Application Support/Steam");
      const find = (id: string) => {
        const g = library.data.games.find((g) => g.id === id);
        if (!g) throw Error("Game not found.");
        return g;
      };
      const nativeTarget = async (file: string) => {
        await checkTarget(file);
        if (process.platform === "darwin") {
          if (!(await nativeMacTarget(file)))
            throw Error(
              "Choose a native macOS application. Windows games are not supported.",
            );
        } else if (
          process.platform !== "win32" ||
          !/\.exe$/i.test(file) ||
          (await stat(file)).isDirectory() ||
          !(await windowsExecutable(file))
        )
          throw Error("Choose a Windows .exe file.");
      };
      // Windows' own dialogs can't be used with a controller, so Hearth mode asks
      // the same questions inside Ember and waits for the answer here.
      let hearth = false;
      const prompts = new Map<string, { answer: (value: unknown) => void; extensions?: string[]; browse: boolean }>();
      const ask = (prompt: HearthPrompt extends infer P ? (P extends HearthPrompt ? Omit<P, "id"> : never) : never, extensions?: string[]) =>
        new Promise<unknown>((resolve) => {
          const id = randomUUID();
          prompts.set(id, { answer: resolve, extensions, browse: prompt.kind === "browse" });
          win.webContents.send("ember-prompt", { ...prompt, id });
        });
      const answerPrompt = (id: string, value: unknown) => {
        const prompt = prompts.get(id);
        prompts.delete(id);
        prompt?.answer(value);
      };
      const cancelPrompts = () => { for (const id of [...prompts.keys()]) answerPrompt(id, undefined); };
      const confirm = async (title: string, detail: string, action = "Continue") =>
        hearth
          ? (await ask({ kind: "confirm", title, detail, action })) === true
          : (
              await dialog.showMessageBox(win, {
                type: "question",
                message: title,
                detail,
                buttons: ["Cancel", action],
                defaultId: 0,
                cancelId: 0,
              })
            ).response === 1;
      const showOpen = async (options: Electron.OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }> => {
        if (!hearth) return dialog.showOpenDialog(win, options);
        const files = options.properties?.includes("openFile"), extensions = files ? (options.filters?.flatMap((filter) => filter.extensions) ?? ["*"]) : undefined;
        const chosen = await ask({ kind: "browse", title: options.title || "Choose a file", folder: !files, start: options.defaultPath }, extensions);
        return typeof chosen === "string" && path.isAbsolute(chosen) ? { canceled: false, filePaths: [chosen] } : { canceled: true, filePaths: [] };
      };
      const news = new NewsReader(steamJson);
      async function scan() {
        if (scanning) return;
        scanning = true;
        try {
          const all = new Map<string, Game>();
          const roots = library.data.steamRoots?.length
            ? library.data.steamRoots
            : [defaultSteam];
          let read = 0;
          for (const folder of roots) {
            try {
              const games = await scanSteam(folder);
              read++;
              await importSteamArtwork(folder, games, art, (b) =>
                bannerColor(
                  nativeImage
                    .createFromBuffer(b)
                    .resize({ width: 32, height: 32 })
                    .toBitmap(),
                ),
              );
              for (const g of games) all.set(g.id, g);
            } catch (e) {
              if (roots.length === 1) throw e;
            }
          }
          if (!read) return;
          await library.mutate((d) => {
            for (const g of d.games.filter((g) => g.store === "steam")) {
              g.installed = all.has(g.id);
              if (!g.installed) g.executable = "";
            }
            for (const fresh of all.values()) {
              const old = d.games.find((g) => g.id === fresh.id);
              if (old)
                Object.assign(old, {
                  ...fresh,
                  seconds: old.seconds,
                  added: old.added,
                  steam: old.steam,
                  saved: old.saved,
                  owned: state.data.ownership.ids.includes(fresh.steamId!),
                });
              else
                d.games.push({
                  ...fresh,
                  owned: state.data.ownership.ids.includes(fresh.steamId!),
                });
            }
          });
          changed();
        } finally {
          scanning = false;
        }
      }
      async function sync(force = false) {
        if (busy) return;
        busy = true;
        message = "Refreshing Steam playtime, achievements and metadata…";
        changed();
        try {
          // Steam caches artwork for owned games even when their files are not installed.
          // Modern capsules can live beneath hashed folders and have no fixed CDN URL.
          const artworkGames = structuredClone(
            library.data.games.filter((g) => g.steamId),
          );
          for (const folder of new Set([
            ...(library.data.steamRoots || []),
            defaultSteam,
          ])) {
            await importSteamArtwork(folder, artworkGames, art, (b) =>
              bannerColor(
                nativeImage
                  .createFromBuffer(b)
                  .resize({ width: 32, height: 32 })
                  .toBitmap(),
              ),
            );
          }
          await library.mutate((d) => {
            for (const artwork of artworkGames) {
              const target = d.games.find((g) => g.id === artwork.id);
              if (!target) continue;
              for (const key of [
                "artwork",
                "hero",
                "logo",
                "themeColor",
              ] as const)
                if (artwork[key]) target[key] = artwork[key];
            }
          });
          changed();
          const games = library.data.games.filter(
            (g) => g.steamId,
          );
          const roots = library.data.steamRoots?.length
            ? library.data.steamRoots
            : [defaultSteam];
          const local = new Map<string, Partial<NonNullable<Game["steam"]>>>();
          for (const folder of roots) {
            const accounts = await steamAccounts(folder);
            const chosen = state.data.ownership.steamId
              ? String(
                  BigInt(state.data.ownership.steamId) - 76561197960265728n,
                )
              : accounts.length === 1
                ? accounts[0]
                : undefined;
            if (chosen && accounts.includes(chosen)) {
              for (const [id, info] of await readLocalDashboard(
                folder,
                chosen,
                games.map((g) => g.steamId!),
              ))
                local.set(id, info);
            }
          }
          let index = 0;
          await Promise.all(
            Array.from({ length: 3 }, async () => {
              for (;;) {
                const g = games[index++];
                if (!g) break;
                const previous = { ...g.steam, ...local.get(g.steamId!) };
                const stats = await publicDashboard(
                  g.steamId!,
                  previous,
                  force,
                );
                await gameDetail(g.steamId!, force).catch(() => undefined);
                await library.mutate((d) => {
                  const found = d.games.find((x) => x.id === g.id);
                  if (found) {
                    const online = found.steam;
                    found.steam = stats;
                    if (online?.achievementUpdated) for (const key of ["achievements", "achievementTotal", "achievementUnlocked", "achievementUpdated", "achievementMessage"] as const) (found.steam as any)[key] = online[key];
                  }
                });
                changed();
              }
            }),
          );
          message =
            "Steam refresh complete. Unavailable fields retain their last cached values.";
        } finally {
          busy = false;
          changed();
        }
      }
      async function connect(steamId: string, key: string) {
        const owned = await ownedGames(steamId, key);
        if (!safeStorage.isEncryptionAvailable())
          throw Error(
            "OS credential encryption is unavailable. API key was not stored.",
          );
        await writeFile(
          path.join(root, "steam-key.bin"),
          safeStorage.encryptString(key),
          { mode: 0o600 },
        );
        state.data.ownership = {
          steamId,
          updated: new Date().toISOString(),
          ids: owned.map((g) => g.id),
        };
        await state.save();
        await library.mutate((d) => {
          for (const g of d.games) if (g.store === "steam") g.owned = false;
          for (const row of owned) {
            let g = d.games.find((g) => g.steamId === row.id);
            if (!g) {
              g = {
                id: "steam-" + row.id,
                steamId: row.id,
                name: row.name,
                executable: "",
                args: [],
                store: "steam",
                platform: "native",
                seconds: 0,
                description: "",
                added: new Date().toISOString(),
                installed: false,
              };
              d.games.push(g);
            }
            g.owned = true;
            g.steam = {
              ...(g.steam?.accountId === String(BigInt(steamId) - 76561197960265728n) ? g.steam : {}),
              playtimeMinutes: row.minutes,
              lastPlayed: row.lastPlayed,
              accountId: String(BigInt(steamId) - 76561197960265728n),
            };
          }
        });
        changed();
      }
      async function steamNative(id: string, installed?: Game) {
        const meta = await catalog.detail(id);
        if (!nativePackage(meta.platforms, process.platform))
          throw Error(
            process.platform === "darwin"
              ? "This game has no confirmed native Mac version. Windows compatibility layers are not supported."
              : "No native Windows version is listed.",
          );
        if (
          process.platform === "darwin" &&
          installed &&
          !(await nativeMacTarget(installed.executable))
        )
          throw Error(
            "No native Mac executable was found in this installation. Install the Mac version in Steam first.",
          );
      }
      async function add(file?: string, name?: string, steamId?: string, catalogId?:string) {
        if (!file) {
          const result = await showOpen({
            title: "Choose a native game",
            properties: ["openFile"],
            filters:
              process.platform === "win32"
                ? [{ name: "Windows game", extensions: ["exe"] }]
                : undefined,
          });
          if (result.canceled) return;
          file = result.filePaths[0];
        }
        await nativeTarget(file);
        const existing = library.data.games.find(
          (g) => g.executable === file || (steamId && g.steamId === steamId) || (catalogId&&g.catalogId===catalogId),
        );
        if (existing) {
          await library.mutate((d) => {
            const target = d.games.find((g) => g.id === existing.id)!;
            Object.assign(target, {
              executable: file,
              installed: true,
              platform: "native",
              store: "local",
            });
          });
          changed();
          return find(existing.id);
        }
        const g: Game = {
          id: steamId ? "steam-" + steamId : randomUUID(),
          steamId,
          catalogId,
          name: name || path.basename(file, path.extname(file)),
          executable: file,
          args: [],
          store: "local",
          platform: "native",
          seconds: 0,
          description: "",
          added: new Date().toISOString(),
          installed: true,
          owned: true,
        };
        await library.mutate((d) => d.games.push(g));
        changed();
        return g;
      }
      const steamFolders = () => [...new Set([
        ...(library.data.steamRoots || []),
        // Isolated test data must not fall back to the real Steam installation.
        ...(process.env.EMBER_DATA_DIR && library.data.steamRoots?.length ? [] : [defaultSteam]),
      ])];
      const steamCredentials = async () => {
        const steamId = state.data.ownership.steamId;
        if (!steamId) return;
        try {
          return { steamId, key: safeStorage.decryptString(await readFile(path.join(root, "steam-key.bin"))) };
        } catch {
          return;
        }
      };
      // The connected account wins; otherwise use whoever is signed in to Steam.
      const steamAccount = async () => {
        const short = (id: string) => String(BigInt(id) - 76561197960265728n);
        if (state.data.ownership.steamId) return short(state.data.ownership.steamId);
        for (const folder of steamFolders()) {
          try {
            const users = Object.entries<any>(parseVdf(await readFile(path.join(folder, "config", "loginusers.vdf"), "utf8")).users || {}).filter(([id]) => /^7656119\d{10}$/.test(id));
            const current = users.find(([, user]) => user?.mostrecent === "1") || (users.length === 1 ? users[0] : undefined);
            if (current) return short(current[0]);
          } catch { /* Try the next folder. */ }
          const folders = await steamAccounts(folder);
          if (folders.length === 1) return folders[0];
        }
      };
      const achievementSettings = (): AchievementSettings => ({
        popups: state.data.preferences.achievementPopups !== false,
        sound: state.data.preferences.achievementSound !== false,
        position: state.data.preferences.achievementPosition || "bottom",
      });
      const overlay = new AchievementOverlay(__dirname, () => ({ ...achievementSettings(), reduceMotion: state.data.preferences.reduceMotion === true }));
      closeOverlay = () => overlay.close();
      const heroArt = (id: string) => library.data.games.find((g) => g.steamId === id)?.hero || `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`;
      const showAchievements = (events: AchievementEvent[]) =>
        overlay.show(events.map((event) => popupCard(event, event.kind === "everflame" ? heroArt(event.appId) : undefined)));
      const store = new StoreItems(path.join(root, "store-items.json"), steamJson);
      await store.load();
      const sale = new SalePicker(path.join(root, "sale-picks.json"), steamJson);
      const storefront = new Storefront(path.join(root, "storefront.json"), steamJson, () => state.data.preferences.region);
      const achievements = new AchievementTracker(root, {
        nameOf: (id) => store.name(id),
        roots: steamFolders,
        account: steamAccount,
        games: () => achievementGames(library.data.games),
        credentials: steamCredentials,
        get: steamJson,
        changed,
        onEvents: (events) => { if (accounts.user && !quitting && achievementSettings().popups) showAchievements(events); },
      });
      await achievements.load();
      // Automated checks can pretend to be in a game, but only with throwaway data.
      const pretend: CurrentGame | undefined = process.env.EMBER_DATA_DIR && process.env.EMBER_FAKE_GAME ? JSON.parse(process.env.EMBER_FAKE_GAME) : undefined;
      const runningSteamApp = () => new Promise<string | undefined>((resolve) => {
        if (process.env.EMBER_DATA_DIR) return resolve(pretend?.appId);
        if (process.platform !== "win32") return resolve(undefined);
        execFile("reg.exe", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "RunningAppID"], { windowsHide: true, timeout: 3000 }, (error, output) => {
          const id = error ? 0 : parseInt(/0x([0-9a-f]+)/i.exec(output)?.[1] || "0", 16);
          resolve(id ? String(id) : undefined);
        });
      });
      let current: CurrentGame | undefined, greeted = "", lobbyAt = 0;
      const dayFile = path.join(root, "play-days.json"), dayLog = new DayLog(await readFile(dayFile, "utf8").then(JSON.parse).catch(() => ({})));
      let tickAt = Date.now(), daysSaved = Date.now(), daysQueue: Promise<unknown> = Promise.resolve();
      const saveDays = () => {
        daysSaved = Date.now();
        const job = daysQueue.then(async () => { await writeFile(dayFile + ".tmp", JSON.stringify(dayLog.days), { mode: 0o600 }); await renameWithRetry(dayFile + ".tmp", dayFile); });
        daysQueue = job.catch(() => {});
        return job;
      };
      const hiddenApps = () => new Set(library.data.games.flatMap((g) => (g.hidden && g.steamId ? [g.steamId] : [])));
      const appName = (id: string) => realName(library.data.games.find((g) => g.steamId === id)?.name) || achievements.nameOf(id) || state.data.catalog[id]?.title || store.name(id);
      /** Gives titles to games that ownership data only knows by number. */
      const nameUnknown = async () => {
        const nameless = library.data.games.filter((g) => g.store === "steam" && g.steamId && !realName(g.name));
        await store.lookup([...nameless.map((g) => g.steamId!), ...achievements.overview().games.filter((g) => !realName(g.name)).map((g) => g.appId)]);
        if (!nameless.some((g) => store.name(g.steamId!))) return;
        await library.mutate((d) => { for (const g of d.games) if (g.store === "steam" && g.steamId && !realName(g.name)) g.name = store.name(g.steamId) || g.name; });
        changed();
      };
      // Someone else logging in on this computer has to be asked again.
      const socialKey = () => accounts.url + ":" + accounts.user?.id;
      const socialSettings = (): SocialSettings => ({
        ready: Boolean(accounts.user) && Boolean(state.data.preferences.socialReadyFor?.includes(socialKey())), shareGame: state.data.preferences.shareGame !== false, notifyMessages: state.data.preferences.notifyMessages !== false,
        inviteTips: state.data.preferences.inviteTips !== false, inviteKey: inviteKeys.includes(state.data.preferences.inviteKey || "") ? state.data.preferences.inviteKey! : inviteKeys[0],
      });
      const socialRequest = async (action: string, body: unknown, options?: { timeout?: number; signal?: AbortSignal }) => {
        if (!accounts.user) throw Error("Log in to Ember to continue.");
        return accounts.request("social/" + action, body, options);
      };
      let shared = "", sharedAt = 0, sharing: Promise<unknown> | undefined;
      const shareGames = (force = false) => {
        const identity = accounts.sessionIdentity();
        if (!accounts.user || !socialSettings().ready || (!force && Date.now() - sharedAt < 600000)) return Promise.resolve();
        return (sharing ??= (async () => {
          sharedAt = Date.now();
          let playtimes: ReturnType<typeof localPlaytimes> = {};
          const account = await steamAccount();
          for (const folder of account ? steamFolders() : []) {
            const text = await readFile(path.join(folder, "userdata", account!, "config", "localconfig.vdf"), "utf8").catch(() => undefined);
            if (text) { try { playtimes = localPlaytimes(text); } catch { /* Steam may be writing it. */ } break; }
          }
          await nameUnknown().catch(() => {});
          await store.lookup(Object.keys(playtimes).filter((id) => playtimes[id].minutes && !appName(id)));
          const games = playedGames({
            library: library.data.games.map((g) => ({ appId: g.store === "steam" ? g.steamId : undefined, name: g.name, hidden: g.hidden, minutes: g.store === "steam" ? g.steam?.playtimeMinutes ?? 0 : g.seconds / 60, last: g.store === "steam" ? g.steam?.lastPlayed : g.lastPlayed ? Math.round(Date.parse(g.lastPlayed) / 1000) : undefined })),
            playtimes, achievements: achievements.overview().games, hidden: hiddenApps(), names: Object.fromEntries(Object.keys(playtimes).map((id) => [id, (appName(id) !== store.name(id) || store.isGame(id) ? appName(id) : "") || ""])),
          });
          const days = dayLog.minutes(), next = identity + JSON.stringify([games, days]);
          if (next !== shared && identity === accounts.sessionIdentity()) { await socialRequest("stats", { games, days }); shared = next; }
        })().finally(() => { sharing = undefined; }));
      };
      const socialEvent = (event: SocialEvent) => {
        if (win && !win.isDestroyed()) win.webContents.send("ember-social", event);
        if (event.type === "request" || event.type === "accepted") notify(event.type === "request" ? event.name + " wants to be friends" : event.name + " accepted your friend request", "Open Friends in Ember.");
        if (event.type !== "message" || event.message.sender === accounts.user?.id) return;
        const name = event.name || "A friend";
        if (event.message.kind === "invite" && !win.isFocused()) overlay.show([{ kind: "achievement", heading: "Game invite", title: name + " invited you to play", subtitle: event.message.meta.name + " · open Ember to join", tier: "medium", tierLabel: "" }]);
        notify(name, describeMessage(event.message), event.with);
      };
      const notify = (title: string, body: string, chat?: number) => {
        if (win.isDestroyed() || win.isFocused() || !socialSettings().notifyMessages || !Notification.isSupported()) return;
        const notice = new Notification({ title, body, icon: path.join(__dirname, "ui/launcher.png") });
        notice.on("click", () => { if (win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (chat) win.webContents.send("ember-social", { type: "open-chat", id: chat }); });
        notice.show();
      };
      const social = new SocialClient({
        identity: () => (accounts.user ? accounts.sessionIdentity() : undefined),
        request: socialRequest,
        presence: () => ({ game: current && socialSettings().shareGame && !(current.appId && hiddenApps().has(current.appId)) ? { name: current.name, ...(current.appId ? { appId: current.appId } : {}) } : null, away: powerMonitor.getSystemIdleTime() > 600 }),
        onEvent: socialEvent,
      });
      stopSocial = async () => { await Promise.all([social.stop(), saveDays().catch(() => {})]); };
      const portraits = new Map<string, string>();
      const portrait = async (person: { id: number; avatar: number }) => {
        if (!person.avatar) return;
        const key = person.id + ":" + person.avatar;
        if (!portraits.has(key)) portraits.set(key, (await socialRequest("image", { id: person.id, kind: "avatar" })).data || "");
        return portraits.get(key) || undefined;
      };
      const sendInvite = async (id: number) => {
        await checkLobby(true);
        if (!current?.appId) throw Error("Start a Steam game before inviting friends.");
        return socialRequest("send", { id, kind: "invite", invite: current });
      };
      const invites = new InviteWindow(__dirname, {
        invite: sendInvite,
        state: async () => {
          void checkLobby().catch(() => {});
          const { friends } = await socialRequest("friends", {});
          return {
            game: current, joinable: Boolean(current?.lobby || current?.server), connected: Boolean(await steamCredentials()) || Boolean(pretend),
            friends: await Promise.all(friends.filter((f: any) => f.presence).map(async (f: any) => ({ id: f.id, name: f.name, away: f.presence.away, game: f.presence.game?.name, same: Boolean(current?.appId && f.presence.game?.appId === current.appId), image: await portrait(f).catch(() => undefined) }))),
          };
        },
      });
      /** Learns which lobby the player is in, using their own connected Steam account. */
      const checkLobby = async (force = false) => {
        const appId = current?.appId;
        if (!appId || Date.now() - lobbyAt < (force ? 2000 : 9000)) return;
        lobbyAt = Date.now();
        const credentials = pretend ? undefined : await steamCredentials();
        const found = pretend ? { lobby: pretend.lobby, host: pretend.host } : credentials ? currentLobby(await steamJson("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?" + new URLSearchParams({ key: credentials.key, steamids: credentials.steamId })).catch(() => undefined), appId) : {};
        if (current?.appId !== appId) return;
        current = { name: current.name, appId, ...found };
        const lobby = current.lobby || current.server;
        if (!lobby) { greeted = ""; return; }
        if (greeted === lobby || !socialSettings().inviteTips || invites.open) return;
        greeted = lobby;
        const { friends } = await socialRequest("friends", {});
        if (friends.some((f: any) => f.presence)) overlay.show([{ kind: "achievement", heading: "You’re in a lobby", title: `Press ${socialSettings().inviteKey} to invite friends`, subtitle: current.name, tier: "medium", tierLabel: "", quiet: true }]);
      };
      let shortcut = "";
      const watchGame = async () => {
        const appId = await runningSteamApp(), localId = [...running.keys()].at(-1), localGame = localId ? library.data.games.find((g) => g.id === localId) : undefined;
        const name = appId ? pretend?.name || appName(appId) || "a game" : localGame && !localGame.hidden ? localGame.name : undefined;
        if (name !== current?.name || appId !== current?.appId) { current = name ? { name, ...(appId ? { appId } : {}) } : undefined; lobbyAt = 0; greeted = ""; if (!current) invites.close(); }
        // A gap longer than a few checks means the computer slept.
        const elapsed = Date.now() - tickAt;
        tickAt = Date.now();
        if (current && elapsed < 30000 && !(appId && hiddenApps().has(appId))) { dayLog.add(elapsed / 1000); if (Date.now() - daysSaved > 60000) await saveDays().catch(() => {}); }
        // The hotkey only exists while a game runs, so it never gets in other programs' way.
        const wanted = current?.appId && accounts.user ? socialSettings().inviteKey : "";
        if (wanted !== shortcut) {
          if (shortcut) globalShortcut.unregister(shortcut);
          shortcut = wanted && globalShortcut.register(wanted, () => invites.toggle()) ? wanted : "";
        }
        social.refresh();
        if (current?.appId && accounts.user) await checkLobby();
      };
      async function launch(id: string) {
        if(storageLocks.has(id))throw Error('Wait for this game to finish moving.');
        await accounts.require(true);
        if(updating)throw Error('Wait for the launcher update to finish.');
        const g = find(id);
        if (!g.installed) throw Error("Install this game first.");
        if (running.has(id)) throw Error("This game is already running.");
        if (g.store === "steam") {
          await steamNative(g.steamId!, g);
          await shell.openExternal("steam://rungameid/" + appId(g.steamId!));
          await library.mutate((d) => {
            const found = d.games.find((x) => x.id === id);
            if (found) found.lastLaunchRequested = new Date().toISOString();
          });
          message =
            "Launch requested from Steam. Steam records playtime; Ember does not infer a running session from this request.";
          changed();
          return;
        }
        await nativeTarget(g.executable);
        const plan = launchPlan(g, library.data.settings, process.platform);
        await new Promise<void>((resolve, reject) => {
          const child = spawn(plan.command, plan.args, {
            cwd: path.dirname(g.executable),
            shell: false,
            stdio: "ignore",
          });
          let startupTimer: ReturnType<typeof setTimeout> | undefined;
          child.once("error", (error) => {
            clearTimeout(startupTimer);
            running.delete(id);
            reject(new Error(`Could not start ${g.name}: ${error.message}`));
          });
          child.once("spawn", () => {
            running.set(id, Date.now());
            startupTimer = setTimeout(() => {
              if (running.has(id)) void library.mutate(d=>{const g=d.games.find(g=>g.id===id);if(g)g.lastLaunchRequested=new Date().toISOString();}).then(changed).catch(report);
            }, STARTUP_GRACE_MS);
            changed();
            resolve();
          });
          child.once("close", (code, signal) => {
            clearTimeout(startupTimer);
            const start = running.get(id);
            running.delete(id);
            const result = launchResult(g.name, start ? Date.now() - start : 0, code, signal);
            if (start && result.recordPlaytime)
              void library
                .mutate((d) => {
                  const found = d.games.find((x) => x.id === id);
                  if (found) {
                    found.seconds += Math.max(
                      0,
                      Math.floor((Date.now() - start) / 1000),
                    );
                    found.lastPlayed = new Date().toISOString();
                  }
                })
                .then(changed)
                .catch(report);
            if (start && result.message){report(result.message);void library.mutate(d=>{const game=d.games.find(g=>g.id===id);if(game)game.lastLaunchError=result.message}).then(changed).catch(report);}
            changed();
          });
        });
      }
      async function installPackage(id: string) {
        if (installing) throw Error("Another installer is active.");
        const job = state.data.downloads.find((j) => j.id === id);
        if (!job) throw Error("Download not found.");
        if (job.installedGameId)
          throw Error("This package is already registered.");
        if (!nativePackage(job.package.platforms, process.platform))
          throw Error("Package is not native to this platform.");
        await downloads.verify(job);
        if (
          !(await confirm(
            "Install " + job.package.title + "?",
            `Source: ${job.package.sourceName}\nLicense: ${job.package.authorization.license}\nDistribution: ${job.package.authorization.distribution}\n${job.package.authorization.url}\nSHA-256 verified. Only install software from publishers you trust.`,
          ))
        )
          return;
        installing = true;
        try {
          if (job.package.install.method === "zip") {
            job.status = "extracting";
            job.installationState='extracting';job.installationError=undefined;
            await state.save();
            changed();
            const installed = await extractZip(
              downloads.file(job),
              job.destination,
              job.package.install.executable!,
              nativeTarget,
            );
            job.status = "completed";
            const game = await add(
              installed.executable,
              job.package.title,
              job.package.steamAppId,
            );
            if (game) {
              await library.mutate((d) => {
                const g = d.games.find((g) => g.id === game.id)!;
                g.managed = {
                  directory: installed.directory,
                  jobId: job.id,
                  method: "zip",
                };
              });
              job.installedGameId = game.id;
            }
          } else {
            const file = downloads.file(job);
            if (
              !(
                process.platform === "darwin"
                  ? /\.(pkg|dmg)$/i
                  : /\.(exe|msi)$/i
              ).test(file)
            )
              throw Error(
                "Installer extension is not supported on this platform.",
              );
            job.status = "installing";
            job.installationState='installing';job.installationError=undefined;
            await state.save();
            changed();
            const error = await shell.openPath(file);
            if (error) throw Error(error);
            await dialog.showMessageBox(win, {
              message:
                "Finish the native installer, then select the installed game.",
              detail:
                "Ember cannot infer whether an external installer completed successfully.",
              buttons: ["Choose installed game"],
            });
            const game = await add(
              undefined,
              job.package.title,
              job.package.steamAppId,
            );
            if (game) job.installedGameId = game.id;
            job.status = "completed";
          }
        } catch (e) {
          job.status = "completed";
          job.installationState='needs-attention';job.installationError="Installation failed: "+String(e);
          throw e;
        } finally {
          installing = false;
          if(job.installedGameId){job.installationState='ready';job.installationError=undefined;job.error=undefined}
          else if(job.installationState!=='needs-attention'){job.installationState='needs-attention';job.installationError='Installation has not been confirmed. Locate the installed game or retry installation.'}
          await state.save();
          changed();
        }
      }
      async function gameDetail(id: string, force = false) {
        try {
          const result = await catalog.detail(id, force);
          await library.mutate(d => { for (const g of d.games) if (g.steamId === id) g.unavailable = false; });
          return result;
        } catch (e) {
          if (e instanceof UnavailableGameError) {
            await library.mutate(d => { for (const g of d.games) if (g.steamId === id) g.unavailable = true; });
            delete state.data.catalog[id];
            await state.save(); changed(); return null;
          }
          throw e;
        }
      }
      let sourceSync: Promise<void> | undefined;
      const stableInstalls=new Map<string,string>();
      let detecting=false;
      async function detectInstallation(id?:string,manual=false){
        if(detecting)return;detecting=true;
        try{
          const records=await installationRecords();
          for(const job of state.data.downloads.filter(j=>j.status==='completed'&&!j.installedGameId&&(!id||j.id===id))){
            const catalogId=job.package.steamAppId;
            const meta=catalogId?state.data.catalog[catalogId]:undefined;
            const title=meta?.title||communityTitle(job.package.title);
            const roots=[job.destination,...records.filter(r=>communityKey(r.name)===communityKey(title)).map(r=>r.directory)];
            const candidates=await detectedExecutables(roots,title);
            let file=candidates.length===1?candidates[0]:undefined;
            if(file&&!manual){const stamp=await executableStamp(file).catch(()=>undefined);const previous=stableInstalls.get(file);if(stamp)stableInstalls.set(file,stamp);if(!stamp||previous!==stamp)continue;}
            if(!file&&manual){const choice=await showOpen({title:'Select the installed game executable (not Setup)',properties:['openFile'],defaultPath:roots[0],filters:[{name:'Game executable',extensions:process.platform==='win32'?['exe']:['app']}]});if(!choice.canceled)file=choice.filePaths[0];}
            if(!file)continue;
            try{const g=await add(file,title,catalogId&&/^\d+$/.test(catalogId)?catalogId:undefined);if(g){job.installedGameId=g.id;job.installationState='ready';job.installationError=undefined;await state.save();changed();}}catch(e){if(manual)throw e;}
          }
        }finally{detecting=false;}
      }
      function syncSources(): Promise<void> {
        if(sourceSync) return sourceSync;
        sourceSync = (async()=>{
        const pending = state.data.sources.filter(s=>s.enabled&&!s.localSnapshot).map(s=>structuredClone(s));
        const worker = async()=>{ for (let source; (source=pending.shift());) {
          const updated = await refreshSource(source);
          const target = state.data.sources.find(s => s.id === source.id);
          if (target && target.url === source.url && target.updated === source.updated) Object.assign(target, updated, {enabled:target.enabled});
          await state.save(); changed();
        }};
        await Promise.all([worker(),worker()]);
        })().finally(()=>{sourceSync=undefined});
        return sourceSync;
      }
      async function action(type: V2Action, p: any = {}) {
        if(type==='displaySettings')return {reduceMotion:state.data.preferences.reduceMotion===true,highContrast:state.data.preferences.highContrast===true,notifyDownloads:state.data.preferences.notifyDownloads===true,notifyErrors:state.data.preferences.notifyErrors===true,announcementBadge:state.data.preferences.announcementBadge!==false,...hearthState()};
        if(type==='accountStatus') { if(accounts.user)await accounts.require().catch(()=>{});else{const restored=await accounts.restore();if(restored.user)await downloads.resumeRecovered()}return accounts.status(); }
        if(type==='accountLogin'){const status=await accounts.login(p);await downloads.resumeRecovered();return status;}
        if(type==='accountRegister') return accounts.request('register',p);
        if(type==='accountForgotPassword') return accounts.request('forgot-password',p);
        if(type==='accountLogout'){await social.leave();return accounts.logout();}
        if(type==='accountConfigure') return accounts.configure(String(p.url));
        // These work on the login screen too, so Ember can start in Hearth mode.
        if(type==='hearthMode'){
          for(const key of ['on','onStart','sounds'] as const)if(p[key]!==undefined&&typeof p[key]!=='boolean')throw Error('Invalid Hearth mode setting.');
          if(p.onStart!==undefined)state.data.preferences.hearthOnStart=p.onStart;
          if(p.sounds!==undefined)state.data.preferences.hearthSounds=p.sounds;
          if(p.onStart!==undefined||p.sounds!==undefined)await state.save();
          if(p.on!==undefined)setHearth(p.on);
          return hearthState();
        }
        if(type==='hearthPower'){
          if(p.action==='minimize'){win.minimize();return;}
          if(p.action==='quit'){setImmediate(()=>app.quit());return;}
          if(!['sleep','restart','shutdown'].includes(p.action))throw Error('Unknown power option.');
          if(p.action!=='sleep'&&(running.size||installing))throw Error('Close the running game or installer first.');
          // Isolated test runs must never touch the computer's power state.
          if(process.env.EMBER_DATA_DIR)return {simulated:p.action};
          if(p.action!=='sleep')await downloads.pauseForUpdate();
          return runPower(p.action);
        }
        if(type==='social'){
          if(!/^[a-zA-Z]{2,20}$/.test(String(p.action))||p.action==='poll'||p.action==='stats')throw Error('Unknown social action.');
          if(p.action==='send'&&p.body?.kind==='invite')return sendInvite(Number(p.body.id));
          return socialRequest(p.action,p.body||{});
        }
        if(type==='socialSettings'){
          if(p.ready!==undefined){if(p.ready!==true||!accounts.user)throw Error('Invalid social setting.');state.data.preferences.socialReadyFor=[...new Set([...(state.data.preferences.socialReadyFor||[]),socialKey()])].slice(-20);}
          for(const [key,saved] of [['shareGame','shareGame'],['notifyMessages','notifyMessages'],['inviteTips','inviteTips']] as const)
            if(p[key]!==undefined){if(typeof p[key]!=='boolean')throw Error('Invalid social setting.');state.data.preferences[saved]=p[key];}
          if(p.inviteKey!==undefined){if(!inviteKeys.includes(p.inviteKey))throw Error('Choose a listed shortcut.');state.data.preferences.inviteKey=p.inviteKey;}
          if(Object.keys(p).length){await state.save();void watchGame().catch(()=>{});}
          return socialSettings();
        }
        if(type==='steamArt'){if(!Array.isArray(p.ids)||p.ids.length>500)throw Error('Invalid games.');return store.lookup(p.ids.map(String));}
        if(type==='currentGame')return current;
        if(type==='shareGames')return shareGames(true);
        await accounts.require();
        if(type==='openInvites'){if(!current?.appId)throw Error('Start a Steam game before inviting friends.');return invites.show();}
        if(type==='joinInvite'){
          const link=joinLink(p.invite);
          if(process.env.EMBER_DATA_DIR)return {link};
          await shell.openExternal(link);return {link};
        }
        if(type==='saveChatFile'){
          const file=await socialRequest('file',{id:Number(p.id)}),name=path.basename(String(file.name));
          let target:string|undefined;
          if(hearth){const folder=await showOpen({title:'Choose where to save '+name,properties:['openDirectory']});if(!folder.canceled)target=path.join(folder.filePaths[0],name);}
          else{const choice=await dialog.showSaveDialog(win,{title:'Save file',defaultPath:path.join(app.getPath('downloads'),name)});if(!choice.canceled)target=choice.filePath;}
          if(!target)return {};
          if(hearth&&await stat(target).then(()=>true,()=>false)&&!await confirm('Replace this file?',name+' already exists there.','Replace'))return {};
          await writeFile(target,Buffer.from(file.data,'base64'));return {saved:target};
        }
        if(type==='launcherUpdateStatus'){await describeRelease();return launcherUpdates.status();}
        if(type==='previewLauncherUpdate'){
          await accounts.require(true);if(accounts.user?.role!=='admin')throw Error('Administrator access required.');
          return launcherUpdates.previewTest();
        }
        if(type==='checkLauncherUpdate'){await launcherUpdates.check();await describeRelease();return launcherUpdates.status();}
        if(type==='installLauncherUpdate')return launcherUpdates.install();
        if(type==='announcementStatus'||type==='readAnnouncements'){
          const key=JSON.stringify([accounts.url,accounts.user!.id]);
          const {latest}=await accounts.request('updates/latest');
          if(type==='readAnnouncements')await announcementRead.mark(key,Math.min(Number(p.through),latest));
          return announcementRead.status(key,latest);
        }
        if(updating&&type!=='snapshot')throw Error('Ember is preparing a launcher update. Please wait.');
        if(type==='updates')return accounts.updates(p.before);
        if(type==='publishUpdate')return accounts.publish(p);
        if(type==='feedbackList')return accounts.request('feedback?'+new URLSearchParams({query:String(p.query||''),label:String(p.label||''),...(p.before?{before:String(p.before)}:{})}));
        if(type==='feedbackThread')return accounts.request('feedback/thread?'+new URLSearchParams({id:String(p.id),...(p.before?{before:String(p.before)}:{})}));
        if(type==='feedbackImage')return accounts.request('feedback/image?id='+encodeURIComponent(p.id));
        if(type==='createFeedback')return accounts.request('feedback',p);
        if(type==='replyFeedback')return accounts.request('feedback/reply',p);
        if(type==='moderateFeedback')return accounts.request('feedback/moderate',p);
        switch (type) {
          case 'saveProtection': {
            const game=find(p.id),key=cloudKey(game),sessionIdentity=accounts.sessionIdentity();
            const assertSession=()=>{if(sessionIdentity!==accounts.sessionIdentity()||!accounts.user)throw Error('Account changed. Try again after logging in.');};
            const saveRequest=async(body?:unknown)=>{assertSession();const result=await accounts.request('saves?key='+encodeURIComponent(key),body);assertSession();return result;};
            if(p.mode==='list')return {versions:await saveVersions.list(key)};
            if(p.mode==='cloudStatus'){const r=await saveRequest();return {revision:r.revision,updated:r.updated,message:r.revision?'Cloud save is available.':'No cloud save yet.'}}
            if(running.has(game.id)||storageLocks.has(game.id)||installing)throw Error('Close the game and finish other installation/save operations first.');
            storageLocks.add(game.id);installing=true;
            try{
              if(p.mode==='download'){
                const r=await saveRequest();if(!r.payload)throw Error('No cloud save exists.');if(r.payload.key!==key)throw Error('Cloud save identity does not match.');
                const local=await saveVersions.importCloud(r.payload);return {message:'Cloud revision '+r.revision+' saved as a local backup. Choose Restore this version to apply it.',...local};
              }
              if(!['backup','upload','restore'].includes(p.mode))throw Error('Choose a save operation.');
              const selected=await showOpen({title:(p.mode==='restore'?'Choose the current save folder to replace for ':'Choose the save-data folder for ')+game.name,properties:['openDirectory']});assertSession();if(selected.canceled)return {message:'Canceled.'};
              if(p.mode==='restore'){
                if(!await confirm('Restore this save version?',game.name+'\nCurrent saves will be backed up first. Close the game before continuing.'))return {message:'Canceled.'};
                assertSession();const result=await saveVersions.restore(String(p.version),key,game.name,selected.filePaths[0]);return {message:'Save version restored. Previous saves are preserved in the backup list and at '+result.rollback,...result};
              }
              if(p.mode==='upload'&&!await confirm(p.expectedRevision?'Replace cloud revision '+p.expectedRevision+'?':'Upload saves to your account?',game.name+'\nOnly select this game’s save folder. A new remote revision will block this upload.'))return {message:'Canceled.'};
              assertSession();const local=await saveVersions.snapshot(key,game.name,selected.filePaths[0]);
              if(p.mode==='upload'){const previous=await saveRequest();if(previous.revision!==p.expectedRevision)throw Error('Cloud save conflict: refresh cloud status and choose which version to keep. Local backup preserved.');if(previous.payload)await saveVersions.importCloud(previous.payload);const payload=await saveVersions.payload(local.id,key);const r=await saveRequest({expectedRevision:p.expectedRevision,payload});return {message:'Uploaded cloud revision '+r.revision+'. Refresh cloud status before uploading again.',...local}}
              return {message:'Created a new verified save version.',...local};
            }finally{storageLocks.delete(game.id);installing=false;changed()}
          }
          case 'diagnostics':return diagnosticReport(state.data,app.getVersion());
          case 'personalization': {
            const keys=['reduceMotion','highContrast','notifyDownloads','notifyErrors','announcementBadge'] as const;
            if(keys.some(key=>typeof p[key]!=='boolean'))throw Error('Invalid personalization settings.');
            for(const key of keys)state.data.preferences[key]=p[key];
            await state.save();return action('displaySettings');
          }
          case 'cloudLibrary': {
 await accounts.require(true);
 const originalSession=accounts.sessionIdentity();
 if(!['upload','restore'].includes(p.mode))throw Error('Choose backup or restore.');
 if(!await confirm(p.mode==='upload'?'Replace this account’s cloud backup?':'Merge cloud preferences?',p.mode==='upload'?'It will be replaced with this computer’s library preferences.':'Matching games will use cloud favorites, collections and play status.',p.mode==='upload'?'Back up':'Restore'))return {message:'Canceled.'};
 if(originalSession!==accounts.sessionIdentity()||!accounts.user)throw Error('Account changed. Try again.');
 const identity=accounts.sessionIdentity();
 const result=await accounts.request('library',p.mode==='upload'?{entries:cloudGames(library.data.games)}:undefined);
 if(identity!==accounts.sessionIdentity())throw Error('Account changed. Try again.');
 if(p.mode==='restore')await library.mutate(d=>{if(identity!==accounts.sessionIdentity())throw Error('Account changed. Try again.');restoreCloud(d.games,result.entries)});
 return {message:result.updated?(p.mode==='upload'?'Backed up ':'Restored ')+result.entries.length+' games. Backup date: '+new Date(result.updated).toLocaleString():'No cloud backup exists yet.'};
 }
 case 'rememberSearch': {
            const query=String(p.query||'').trim().slice(0,150);if(query){state.data.recentSearches=[query,...(state.data.recentSearches||[]).filter(q=>q.toLowerCase()!==query.toLowerCase())].slice(0,12);await state.save()}return;
          }
          case 'organizeGame': {
            const game=find(p.id),collections=Array.isArray(p.collections)?p.collections.map(String).map((c:string)=>c.trim()).filter(Boolean):game.collections||[];
            if(collections.length>20||collections.some((c:string)=>c.length>50)||p.playStatus&&!['backlog','playing','finished'].includes(p.playStatus))throw Error('Use up to 20 collections with names up to 50 characters.');
            await library.mutate(d=>{const g=d.games.find(g=>g.id===game.id)!;g.collections=[...new Set<string>(collections)];if(typeof p.favorite==='boolean')g.favorite=p.favorite;if(typeof p.hidden==='boolean')g.hidden=p.hidden;if(p.playStatus)g.playStatus=p.playStatus});return;
          }
          case 'gameArtwork': {
            const game=find(p.id);if(!['choose','reset'].includes(p.action))throw Error('Choose a cover action.');
            if(p.action==='reset'){await library.mutate(d=>{d.games.find(g=>g.id===game.id)!.customArtwork=undefined});return}
            const choice=await showOpen({title:'Choose a game cover',properties:['openFile'],filters:[{name:'Cover image',extensions:['png','jpg','jpeg','webp']}]});if(choice.canceled)return;
            const file=choice.filePaths[0];if((await stat(file)).size>20*1024*1024)throw Error('Use an image smaller than 20 MB.');const image=nativeImage.createFromPath(file);if(image.isEmpty())throw Error('The image could not be read.');const size=image.getSize(),scale=Math.min(1,2000/Math.max(size.width,size.height));const bytes=(scale<1?image.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale))}):image).toPNG();const name='custom-'+randomUUID()+'.png';await mkdir(art,{recursive:true});await writeFile(path.join(art,name),bytes,{mode:0o600});await library.mutate(d=>{d.games.find(g=>g.id===game.id)!.customArtwork='ember-art://library/'+name});return;
          }
          case 'storage': {
            const rows=[];for(const game of library.data.games.filter(g=>g.installed)){
              const directory=game.managed?.directory||(game.executable.toLowerCase().endsWith('.app')?game.executable:path.dirname(game.executable));
              try{if(!path.isAbsolute(directory)||directory===path.parse(directory).root)throw Error('Storage location is unavailable.');const inventory=await folderInventory(directory);const disk=await (await import('node:fs/promises')).statfs(directory);rows.push({id:game.id,name:game.name,directory,bytes:inventory.bytes,free:disk.bavail*disk.bsize,movable:game.managed?.method==='zip',store:game.store})}catch(e){rows.push({id:game.id,name:game.name,directory,error:String(e),movable:false,store:game.store})}
            }return {games:rows};
          }
          case 'backupSaves': {
            const game=find(p.id);if(running.has(game.id)||storageLocks.has(game.id)||installing)throw Error('Close the game and finish installation/save operations first.');
            storageLocks.add(game.id);installing=true;
            try{const selected=await showOpen({title:'Choose the save-data folder for '+game.name,properties:['openDirectory']});if(selected.canceled)return;
            const backup=await saveVersions.snapshot(cloudKey(game),game.name,selected.filePaths[0]);const directory=path.join(backup.directory,'files');shell.showItemInFolder(directory);return {directory,version:backup.id};
            }finally{storageLocks.delete(game.id);installing=false;changed()}
          }
          case 'moveGame': {
            const game=find(p.id);if(running.has(game.id)||storageLocks.has(game.id)||installing)throw Error('Close the game and wait for other installation operations first.');if(game.managed?.method!=='zip')throw Error('Only Ember-managed archive installations can move here. Use the original installer for this game.');
            const source=await managedMoveSource(game.managed.directory,game.executable),choice=await showOpen({title:'Choose the destination drive or folder for '+game.name,properties:['openDirectory','createDirectory']});if(choice.canceled)return;
            const target=path.join(await realpath(choice.filePaths[0]),path.basename(source.actual));if(!await confirm('Move '+game.name+'?',source.actual+'\n→ '+target+'\nThe copy is verified before Ember updates the library and removes the original.'))return;
            storageLocks.add(game.id);installing=true;
            try{await verifiedFolderCopy(source.actual,target);await retargetMoveMarker(target,target);const executable=path.join(target,source.relative);await nativeTarget(executable);await library.mutate(d=>{const g=d.games.find(g=>g.id===game.id)!;g.executable=executable;g.managed={...g.managed!,directory:target};g.lastLaunchError=undefined});
              try{await uninstallManaged(source.actual)}catch{return {warning:'Game moved successfully. The old folder was retained because cleanup could not be verified.',directory:target}}return {directory:target};
            }finally{storageLocks.delete(game.id);installing=false;changed()}
          }
          case "snapshot": {
            const sourcesRevision = JSON.stringify(state.data.sources.map(s=>[s.id,s.url,s.updated,s.enabled,s.error,s.packages.length,s.lastAttempt,s.lastSuccess]));
            return {
              state: {...state.data, sources:p.sourcesRevision===sourcesRevision ? undefined : state.data.sources},
              sourcesRevision,
              socialReady: socialSettings().ready,
              games: library.data.games.filter(g => isPlayableEntry(g) && !g.unavailable),
              platform: process.platform,
              running: [...running.keys()],
              dataPath: root,
              busy,
              message,
              launcherUpdate:launcherUpdates.status(),
              achievementsRevision: achievements.currentRevision,
              ...hearthState(),
            };
          }
          case "detectInstall":
            return detectInstallation(p.id,true);
          case "importSteam": {
            const r = await showOpen({
              title: "Choose Steam folder containing steamapps",
              properties: ["openDirectory"],
              defaultPath: defaultSteam,
            });
            if (r.canceled) return;
            await scanSteam(r.filePaths[0]);
            await library.mutate((d) => {
              d.steamRoots = [
                ...new Set([...(d.steamRoots || []), r.filePaths[0]]),
              ];
            });
            await scan();
            void sync().catch(report);
            return;
          }
          case "syncSteam": {
            if (state.data.ownership.steamId) {
              try {
                const key = safeStorage.decryptString(
                  await readFile(path.join(root, "steam-key.bin")),
                );
                await connect(state.data.ownership.steamId, key);
              } catch (e) {
                state.data.ownership.error = String(e);
                await state.save();
              }
            }
            await scan();
            await sync(true);
            return;
          }
          case "connectSteam":
            await connect(String(p.steamId), String(p.key));
            void sync().catch(report);
            return;
          case "disconnectSteam":
            state.data.ownership = { ids: [] };
            await state.save();
            await rm(path.join(root, "steam-key.bin"), { force: true });
            await library.mutate((d) => {
              for (const g of d.games.filter((g) => g.store === "steam")) {
                g.owned = false;
                g.steam = undefined;
              }
            });
            return;
          case "catalog": {
            const page = Number.isInteger(p.page) && p.page >= 0 && p.page <= 10000 ? p.page : 0;
            const community = p.kind === "all"
              ? communityCatalog(state.data.sources).filter((game) => matchesSearch(String(p.term || ""), game.title))
              : [];
            let result;
            try {
              result = await catalog.search(p.kind, p.term, page);
            } catch (error) {
              if (p.kind !== "all" || !community.length) throw error;
              result = { games: [], total: 0, page, hasMore: false, source: "Ember download catalogs · Steam store unavailable" };
            }
            if (p.kind !== "all") return result;
            const start = page * 24;
            const steamKeys = new Set(result.games.map((game) => communityKey(game.title)));
            const sourceGames = community.slice(start, start + 24).filter((game) => !steamKeys.has(communityKey(game.title)));
            return {
              ...result,
              games: [...result.games, ...sourceGames],
              hasMore: result.hasMore || start + 24 < community.length,
              source: result.games.length ? result.source + " · Ember download catalogs" : result.source,
            };
          }
          case "detail":
            if (typeof p.id === "string" && p.id.startsWith("feed-")) {
              const meta = communityCatalog(state.data.sources).find((game) => game.appId === p.id);
              if (!meta) throw Error("This community catalog entry is no longer available. Refresh All Games.");
              const saved = state.data.catalog[p.id];
              const detail = { ...saved, ...meta, updated: saved?.updated || meta.updated };
              state.data.catalog[p.id] = detail;
              await state.save();
              return detail;
            }
            if(String(p.id).startsWith('chart-'))return catalog.chartDetail(p.id,true);
            return gameDetail(appId(p.id));
          case "achievements":
            return achievements.detail(appId(p.id), p.force === true);
          case "salePicks": {
            const event = events.find((e) => e.id === p.id && e.page === "sale");
            if (!event || !isLive(event, Date.now())) throw Error("This event has ended.");
            const { region, minimumPositive } = state.data.preferences;
            return sale.picks(event, { games: library.data.games, owned: state.data.ownership.ids, region, minimumPositive, mac: process.platform === "darwin" });
          }
          case "storefront":
            if (p.view === "front") return storefront.front();
            if (p.view === "browse") return storefront.browse(p.list, p.tag, p.page);
            if (p.view === "items") return storefront.items((Array.isArray(p.ids) ? p.ids : []).map(String));
            if (p.view === "played") return storefront.played();
            if (p.view === "similar") return storefront.similar(appId(p.id));
            throw Error("Invalid store request.");
          case "steamHint": {
            // Whoever is signed in to Steam here, so nobody has to look up a 17-digit number.
            const account = await steamAccount();
            return { steamId: account && /^\d{1,10}$/.test(account) ? String(BigInt(account) + 76561197960265728n) : undefined };
          }
          case "steamKeyPage":
            if (!process.env.EMBER_DATA_DIR) await shell.openExternal("https://steamcommunity.com/dev/apikey");
            return;
          case "eventLink": {
            // Only the addresses that ship with Ember can be opened.
            const site = Object.hasOwn(awardGames, String(p.id)) ? awardGames[String(p.id)].site : undefined;
            if (!site || !/^https:\/\//.test(site)) throw Error("This game has no official site.");
            if (process.env.EMBER_DATA_DIR) return { link: site };
            await shell.openExternal(site);
            return { link: site };
          }
          case "gameNews": {
            const wanted = new Set((Array.isArray(p.ids) ? p.ids : []).slice(0, 10).map(appId));
            const mine = library.data.games.flatMap((g) => (g.steamId && wanted.delete(g.steamId) ? [{ appId: g.steamId, name: g.name }] : []));
            return news.read([...mine, ...([...wanted] as string[]).map((id) => ({ appId: id, name: state.data.catalog[id]?.title || "Steam" }))]);
          }
          case "hearthFiles": {
            const prompt = prompts.get(String(p.prompt));
            // Folders are only readable while Ember itself has asked for one.
            if (!prompt?.browse) throw Error("No file is being chosen.");
            return listFolder(p.path ? String(p.path) : undefined, prompt.extensions, [...(["desktop", "documents", "downloads"] as const).map((name) => ({ name: name[0].toUpperCase() + name.slice(1), path: app.getPath(name) })), { name: "Steam", path: defaultSteam }, { name: "Program Files", path: process.env.ProgramFiles || "/Applications" }]);
          }
          case "hearthImage": {
            const any = p.any === true, choice = await showOpen(any ? { title: "Choose a file", properties: ["openFile"] } : { title: "Choose an image", properties: ["openFile"], filters: [{ name: "Images", extensions: imageExtensions }] });
            return choice.canceled ? undefined : readAttachment(choice.filePaths[0], any);
          }
          case "achievementOverview":
            return achievements.overview();
          case "achievementSettings": {
            if (p.popups !== undefined) {
              if (typeof p.popups !== "boolean" || typeof p.sound !== "boolean" || !popupPositions.includes(p.position)) throw Error("Invalid achievement settings.");
              Object.assign(state.data.preferences, { achievementPopups: p.popups, achievementSound: p.sound, achievementPosition: p.position });
              await state.save();
            }
            return achievementSettings();
          }
          case "achievementTest": {
            if (overlay.busy) throw Error("Wait for the current pop-up to finish.");
            const { recent, games } = achievements.overview(), id = recent[0]?.appId || "620", name = recent[0]?.game || "Portal 2";
            const game = games.find((g) => g.appId === id), percent = ({ easy: 73.9, medium: 31.4, hard: 11.2, veryhard: 2.6, brutal: 0.3 } as Record<string, number>)[p.kind];
            if (p.kind !== "everflame" && percent === undefined) throw Error("Unknown pop-up.");
            showAchievements([percent === undefined
              ? { kind: "everflame", appId: id, game: name, total: game?.total || 51, rarest: game?.rarest }
              : { kind: "achievement", appId: id, game: name, item: { id: "preview", name: difficulty(percent).label + " achievement", description: "What you did to earn it shows here.", percent } }]);
            return;
          }
          case "rankings": {
            if (p.refresh || !state.data.rankings.ids.length || Date.now() >= state.data.rankings.nextRefresh)
              await catalog.refreshRankings(Boolean(p.refresh));
            const ids = state.data.rankings.ids.slice(
              p.offset || 0,
              (p.offset || 0) + 20,
            );
            await Promise.allSettled(ids.map(async id=>{const m=id.startsWith('chart-')?await catalog.chartDetail(id):await catalog.detail(id);m.discoveryList='top';return m;}));
            await state.save();return state.data.rankings;
          }
          case "saveGame": {
            if (typeof p.id === "string" && p.id.startsWith("feed-")) {
              const meta = communityCatalog(state.data.sources).find((game) => game.appId === p.id);
              if (!meta) throw Error("This community catalog entry is no longer available.");
              await library.mutate((d) => {
                const existing = d.games.find((game) => game.catalogId === meta.appId);
                if (existing) existing.saved = !existing.saved;
                else d.games.push({
                  id: "community-" + meta.appId.slice(5), catalogId: meta.appId, name: meta.title,
                  executable: "", args: [], store: "local", platform: "native", seconds: 0,
                  description: meta.description, added: new Date().toISOString(), saved: true,
                  installed: false, owned: false,
                });
              });
              state.data.catalog[meta.appId] = meta;
              await state.save();
              return;
            }
            if(String(p.id).startsWith('chart-')){
              const m=await catalog.chartDetail(p.id);
              if(!m.origin)return action('saveGame',{id:m.steamAppId||m.appId});
              await library.mutate(d=>{const g=d.games.find(g=>g.catalogId===m.appId);if(g)g.saved=!g.saved;else d.games.push({id:'steam-'+m.appId,catalogId:m.appId,name:m.title,executable:'',args:[],store:'local',platform:'native',seconds:0,description:m.description,added:new Date().toISOString(),saved:true,installed:false,owned:false});});return;
            }
            const id = appId(p.id);
            const existing = library.data.games.find(g => g.store === "steam" && g.steamId === id);
            if (existing?.saved) {
              await library.mutate(d => { const g = d.games.find(g => g.id === existing.id); if (g) g.saved = false; });
              return;
            }
            const meta = await catalog.detail(appId(p.id));
            if (meta.content !== "allowed")
              throw Error("This content is excluded from discovery.");
            await library.mutate((d) => {
              const g = d.games.find(
                (g) => g.steamId === meta.appId && g.store === "steam",
              );
              if (g) g.saved = !g.saved;
              else
                d.games.push({
                  id: "steam-" + meta.appId,
                  steamId: meta.appId,
                  name: meta.title,
                  executable: "",
                  args: [],
                  store: "steam",
                  platform: "native",
                  seconds: 0,
                  description: meta.description.slice(0, 10000),
                  added: new Date().toISOString(),
                  owned: false,
                  installed: false,
                  saved: true,
                });
            });
            return;
          }
          case "removeGame": {
            if(storageLocks.has(p.id))throw Error('Wait for this game move to finish.');
            if (running.has(p.id)) throw Error("Close the game first.");
            await library.mutate((d) => {
              d.games = d.games.filter((g) => g.id !== p.id);
            });
            return;
          }
          case "launch": {
            try{await launch(p.id);await library.mutate(d=>{const g=d.games.find(g=>g.id===p.id);if(g)g.lastLaunchError=undefined})}
            catch(e){if(!running.has(p.id))await library.mutate(d=>{const g=d.games.find(g=>g.id===p.id);if(g)g.lastLaunchError=String(e).slice(0,1500)});throw e}
            return;
          }
          case "repairGame": {
            const game=find(p.id);
            if(storageLocks.has(game.id))throw Error('Wait for this game move to finish.');
            if(!['diagnose','choose','rescan'].includes(p.action))throw Error('Choose a valid repair action.');
            if(p.action==='diagnose')return launchHealth(game,nativeTarget);
            if(game.store==='steam'&&p.action==='choose')throw Error('Steam manages this executable. Use Rescan installation or Steam’s file verification.');
            if(running.has(game.id))throw Error('Close this game before changing its executable.');
            let executable:string|undefined;
            if(p.action==='rescan'){
              if(game.store==='steam'){await scan();return launchHealth(find(game.id),nativeTarget)}
              const records=await installationRecords();
              const roots=[...(game.executable?[path.dirname(game.executable)]:[]),...(game.managed?[game.managed.directory]:[]),...state.data.downloads.filter(j=>j.installedGameId===game.id).map(j=>j.destination),...records.filter(r=>communityKey(r.name)===communityKey(game.name)).map(r=>r.directory)];
              const matches=await detectedExecutables(roots,game.name);
              if(matches.length!==1)throw Error(matches.length?'Several executables found. Choose the game executable.':'No game executable found. Choose its installed executable manually.');
              executable=matches[0];
            }else{
              const selected=await showOpen({title:'Choose the installed game executable (not its installer)',properties:process.platform==='darwin'?['openFile','openDirectory']:['openFile'],filters:process.platform==='win32'?[{name:'Windows game',extensions:['exe']}]:undefined});
              if(!selected.canceled)executable=selected.filePaths[0];
            }
            if(executable){
              await nativeTarget(executable);
              await library.mutate(d=>{const g=d.games.find(g=>g.id===game.id)!;g.executable=executable!;g.installed=true;g.lastLaunchError=undefined});
              for(const job of state.data.downloads.filter(j=>j.installedGameId===game.id)){job.installationState='ready';job.installationError=undefined}
              await state.save();
            }
            return launchHealth(find(game.id),nativeTarget);
          }
          case "installSteam": {
            const id = appId(p.id);
            if (!state.data.ownership.ids.includes(id))
              throw Error(
                "Verify ownership first, or view the Steam store to obtain the game.",
              );
            await steamNative(id);
            return shell.openExternal("steam://install/" + id);
          }
          case "store":
            if (typeof p.id === "string" && p.id.startsWith("feed-")) {
              const url = communityCatalog(state.data.sources).find((game) => game.appId === p.id)?.purchaseUrl;
              if (!url) throw Error("This game has no official store page configured.");
              return shell.openExternal(httpsUrl(url).href);
            }
            return shell.openExternal(
              "https://store.steampowered.com/app/" + appId(p.id) + "/",
            );
          case "addGame":
            return add();
          case "updateGame": {
            const old = find(p.id);
            const updated = {
              ...old,
              name: p.name,
              description: p.description,
              args: p.args,
            };
            validateGame(updated);
            await library.mutate((d) => {
              d.games[d.games.findIndex((g) => g.id === old.id)] = updated;
            });
            return;
          }
          case "preferences": {
            const v = p as Preferences;
            if (
              !/^[A-Z]{2}$/.test(v.region) ||
              !Number.isInteger(v.concurrency) ||
              v.concurrency < 1 ||
              v.concurrency > 4 ||
              !Number.isFinite(v.minimumPositive) ||
              v.minimumPositive < 0 ||
              v.minimumPositive > 100 ||
              !Number.isInteger(v.minimumReviews) ||
              v.minimumReviews < 0 ||
              v.minimumReviews > 1000000 ||
              typeof v.catalogUrl !== "string"
            )
              throw Error("Invalid preferences.");
            if (v.catalogUrl) httpsUrl(v.catalogUrl);
            if (v.region !== state.data.preferences.region) {
              state.data.catalog = {};
              state.data.rankings.nextRefresh = 0;
            }
            state.data.preferences = {
              ...state.data.preferences,
              resumeDownloads:v.resumeDownloads!==false,
              region: v.region,
              concurrency: v.concurrency,
              minimumPositive: v.minimumPositive,
              minimumReviews: v.minimumReviews,
              catalogUrl: v.catalogUrl,
            };
            await state.save();
            downloads.pump();
            return;
          }
          case "addSource": {
            const source = await loadSource(p.url);
            if (state.data.sources.some((s) => sourceKey(s.url) === sourceKey(source.url)))
              throw Error("Source is already registered.");
            state.data.sources.push(source);
            await state.save();
            return;
          }
          case "importSourceFile": {
            const selected = await showOpen({title:'Import source catalogs',properties:['openFile','multiSelections'],filters:[{name:'JSON catalogs',extensions:['json']}]});
            if(selected.canceled) return;
            const imported = [];
            for(const file of selected.filePaths) {
              if((await stat(file)).size > 32*1024*1024) throw Error('Catalog exceeds 32 MB.');
              const raw = JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
              const existing = state.data.sources.find(s=>s.name === raw.name);
              imported.push(...importSourceJson(raw, existing?.url));
            }
            for(const source of imported) {
              const previous = state.data.sources.find(s=>sourceKey(s.url)===sourceKey(source.url) || s.name===source.name);
              if(previous) Object.assign(previous, source, {id:previous.id,enabled:previous.enabled,error:undefined});
              else state.data.sources.push(source);
            }
            await state.save(); changed(); return;
          }
          case "syncSources":
            await syncSources(); return;
          case "openDownload": {
            const job = state.data.downloads.find(j => j.id === p.id);
            if (!job) throw Error("Download not found.");
            if (job.package.transport === "host") {
              if (job.status === "completed" && job.outputPath) return shell.showItemInFolder(job.outputPath);
              return hostDownloads.open(job);
            }
            if (job.package.transport === "torrent") return shell.openPath(torrentDirectory(job));
            return shell.showItemInFolder(downloads.file(job));
          }
          case "source": {
            const s = state.data.sources.find((s) => s.id === p.id);
            if (!s) throw Error("Source not found.");
            if (p.action === "update") {
              httpsUrl(p.url);
              if (state.data.sources.some(x => x.id !== s.id && x.url === p.url)) throw Error("Source is already registered.");
              s.url = p.url; s.fallbackUrl = undefined; s.packages = []; s.resolvedUrl = undefined; s.localSnapshot = false; s.snapshotOrigin = undefined; s.updated = undefined;
              Object.assign(s, await refreshSource(s));
            }
            else if (p.action === "remove")
              state.data.sources = state.data.sources.filter(
                (s) => s.id !== p.id,
              );
            else if (p.action === "toggle") s.enabled = !s.enabled;
            else if (p.action === "refresh") {
              try {
                Object.assign(s, await refreshSource(s), {
                  id: s.id,
                  enabled: s.enabled,

                });
              } catch (e) {
                s.error = String(e);
              }
            } else throw Error("Invalid source action.");
            await state.save();
            return;
          }
          case "download": {
            const source = state.data.sources.find(
                (s) => s.id === p.sourceId && s.enabled,
              ),
              original = source?.packages.find((g) => g.id === p.packageId);
            const pkg = original && structuredClone(original);
            if (!source || !pkg)
              throw Error("Enabled source package not found.");
            if (!nativePackage(pkg.platforms, process.platform))
              throw Error("Package is not native to this platform.");
            if (p.appId) {
              const meta = await catalog.detail(appId(p.appId));
              if (!packageMatches(pkg, meta.origin?undefined:meta.appId, meta.title)) throw Error("Package does not match this game.");
              pkg.steamAppId = meta.appId;
            }
            const r = await showOpen({
              title: "Choose download folder",
              properties: ["openDirectory", "createDirectory"],
            });
            if (!r.canceled)
              return downloads.enqueue(pkg, source.id, r.filePaths[0]);
            return;
          }
          case "downloadControl": {
            const hostJob = state.data.downloads.find(j => j.id === p.id && j.package.transport === "host");
            if (hostJob) return hostDownloads.control(hostJob, p.action);
            if (p.action === "pauseAll") {
              await Promise.all(
                state.data.downloads
                  .filter((j) =>
                    [
                      "queued",
                      "connecting",
                      "downloading",
                      "verifying",
                    ].includes(j.status),
                  )
                  .map((j) => j.package.transport === "host" ? hostDownloads.control(j, "pause") : downloads.control(j.id, "pause")),
              );
              return;
            }
            if (p.action === "resumeAll") {
              for (const j of state.data.downloads.filter(
                (j) => j.status === "paused",
              ))
                await (j.package.transport === "host" ? hostDownloads.control(j, "resume") : downloads.control(j.id, "resume"));
              return;
            }
            if (["cancel", "remove"].includes(p.action)) {
              const job = state.data.downloads.find((j) => j.id === p.id);
              if (
                job && job.package.transport !== "host" &&
                job.downloaded > 0 &&
                job.status !== "completed" &&
                !(await confirm(
                  "Delete partial download?",
                  job.package.title +
                    " — " +
                    job.downloaded +
                    " downloaded bytes will be removed.",
                ))
              )
                return;
            }
            return downloads.control(p.id, p.action);
          }
          case "installPackage":
            return installPackage(p.id);
          case "uninstall": {
            const g = find(p.id);
            if(storageLocks.has(g.id))throw Error('Wait for the game move to finish.');
            if (running.has(g.id)) throw Error("Close the game first.");
            if (g.store === "steam")
              return shell.openExternal(
                "steam://uninstall/" + appId(g.steamId!),
              );
            if (!g.managed) {
              const job=state.data.downloads.find(j=>j.installedGameId===g.id);
              if(!job)throw Error('Use the operating system to uninstall this manually added game.');
              let directory:string;
              try{directory=await downloadedInstallDirectory(job.destination,job.id,g.executable);}
              catch{
                if(await confirm('Open the system uninstaller?', 'This game was installed outside its Ember download folder. Remove it using the operating system uninstaller. Ember will not delete that folder.')){
                  if(process.platform==='win32')await shell.openExternal('ms-settings:appsfeatures');else shell.showItemInFolder(g.executable);
                }
                return;
              }
              if(!await confirm('Uninstall '+g.name+'?',directory+'\nThis deletes the game and all downloaded files in this Ember folder. Saves inside it will also be removed.'))return;
              await uninstallDownloaded(job.destination,job.id,g.executable);
              await library.mutate(d=>{const target=d.games.find(x=>x.id===g.id)!;target.installed=false;target.executable='';target.managed=undefined;});
              job.installedGameId=undefined;job.status='canceled';await state.save();return;
            }
            const managed = {...g.managed};
            if (
              await confirm(
                "Uninstall " + g.name + "?",
                g.managed.directory +
                  "\nAll files inside this managed folder will be deleted.",
              )
            ) {
              await uninstallManaged(managed.directory);
              await library.mutate((d) => {
                const target = d.games.find((x) => x.id === g.id)!;
                target.installed = false;
                target.executable = "";
                target.managed = undefined;
              });
              const job = state.data.downloads.find(
                (j) => j.id === managed.jobId,
              );
              if (job) job.installedGameId = undefined;
              await state.save();
            }
            return;
          }
          case "reveal": {
            const g = find(p.id);
            if (g.installed) shell.showItemInFolder(g.executable);
            return;
          }
          case "offlineInstaller": {
            const r = await showOpen({
              title: "Choose a native installer",
              properties: ["openFile"],
              filters: [
                {
                  name: "Native installer",
                  extensions:
                    process.platform === "darwin"
                      ? ["pkg", "dmg"]
                      : ["exe", "msi"],
                },
              ],
            });
            if (r.canceled) return;
            const file = r.filePaths[0];
            if (
              !(
                process.platform === "darwin"
                  ? /\.(pkg|dmg)$/i
                  : /\.(exe|msi)$/i
              ).test(file)
            )
              throw Error("Unsupported native installer.");
            if (await confirm("Run this installer?", file)) {
              const error = await shell.openPath(file);
              if (error) throw Error(error);
            }
            return;
          }
          default:
            throw Error("Unsupported action.");
        }
      }
      ipcMain.handle("ember2", async (event, type, p) => {
        if (
          !win || win.isDestroyed() || event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame
        )
          throw Error("Untrusted sender.");
        try {
          return await action(type, p);
        } finally {
          if (!['displaySettings','diagnostics','snapshot','accountStatus','updates','announcementStatus','launcherUpdateStatus','checkLauncherUpdate','feedbackList','feedbackThread','feedbackImage','achievements','achievementOverview','achievementSettings','achievementTest','gameNews','hearthFiles','hearthImage','social','socialSettings','saveChatFile','currentGame','joinInvite','openInvites','shareGames','steamArt','salePicks','eventLink','storefront','steamHint','steamKeyPage'].includes(type)) changed();
        }
      });
      ipcMain.handle("ember-prompt-reply", (event, id, value) => {
        if (win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame) answerPrompt(String(id), value);
      });
      const hearthState = () => ({ hearth, hearthOnStart: state.data.preferences.hearthOnStart === true, hearthSounds: state.data.preferences.hearthSounds !== false });
      let fitWindow = () => {}, maximizeAfter = false;
      function setHearth(on: boolean) {
        if (hearth === on || !win || win.isDestroyed()) return;
        hearth = on;
        if (!on) cancelPrompts();
        // Automated checks use a normal window so they don't take over the screen.
        if (!process.env.EMBER_HEARTH_WINDOWED) {
          // Windows keeps the small size of a maximized window in full screen, so it is restored first.
          if (on && win.isMaximized()) { maximizeAfter = true; win.unmaximize(); }
          win.setFullScreen(on);
        }
        if (on) { win.show(); win.focus(); }
        fitWindow();
        changed();
      }
      function createWindow() {
        hearth = false;
        win = new BrowserWindow({
          width: 1400,
          height: 920,
          minWidth: 720,
          minHeight: 540,
          backgroundColor: "#151b1d",
          title: "Ember",
          icon: path.join(__dirname, "ui/launcher.png"),
          autoHideMenuBar: true,
          webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            // Hearth mode's start-up and interface sounds follow controller input.
            autoplayPolicy: "no-user-gesture-required",
          },
        });
        const fitDisplay=()=>{
          if(win.isDestroyed()||win.webContents.isDestroyed())return;
          if(hearth){const {width,height}=win.getContentBounds();win.webContents.setZoomFactor(hearthZoom(width,height,state.data.preferences.uiZoom));return;}
          const display=screen.getDisplayMatching(win.getBounds());
          const width=Math.min(win.getContentBounds().width,display.workAreaSize.width);
          win.webContents.setZoomFactor(displayZoom(width,state.data.preferences.uiZoom));
        };
        ipcMain.removeAllListeners('ember-zoom');
        ipcMain.on('ember-zoom',(event,direction)=>{
          if(win.isDestroyed()||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!['in','out','reset'].includes(direction))return;
          state.data.preferences.uiZoom=direction==='reset'?1:changeZoom(state.data.preferences.uiZoom||1,direction==='in'?1:-1);
          fitDisplay();void state.save().catch(report);
        });
        // The pop-up window must never keep Ember alive after its main window closes.
        win.on('closed',()=>{overlay.close();invites.close();cancelPrompts();});
        fitWindow=fitDisplay;
        win.on('leave-full-screen',()=>{if(process.env.EMBER_HEARTH_WINDOWED)return;setHearth(false);if(maximizeAfter){maximizeAfter=false;win.maximize();}});
        // F11 would otherwise only stretch the desktop layout.
        win.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='F11'&&!input.isAutoRepeat){event.preventDefault();setHearth(!hearth);}});
        win.webContents.on('did-start-loading',cancelPrompts);
        win.on('resize',fitDisplay);win.on('move',fitDisplay);
        win.webContents.on('did-finish-load',fitDisplay);
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (e) => e.preventDefault());
        void win.loadFile(path.join(__dirname, "ui/index.html"));
        if(state.data.preferences.hearthOnStart)win.webContents.once('did-finish-load',()=>setHearth(true));
        win.on("close", (e) => {
          if(!quitting && tray){e.preventDefault();win.hide();return;}
          if (!quitting && (running.size || installing)) {
            e.preventDefault();
            void dialog.showMessageBox(win, {
              message:
                "Close the running game or installer before exiting Ember.",
            });
          }
        });
      }
      createWindow();
      if(!process.env.EMBER_DATA_DIR)void catalog.refreshRankings(true).then(changed).catch(report);
      if(updaterSupported){void launcherUpdates.check();const updatePoll=setInterval(()=>void launcherUpdates.check(),15*60000);updatePoll.unref();}
      if(!process.env.EMBER_DATA_DIR || process.env.EMBER_ENABLE_TRAY==='1'){
        tray=new Tray(nativeImage.createFromPath(path.join(__dirname,'ui/launcher.png')).resize({width:32,height:32}));
        const show=()=>{if(win.isDestroyed())createWindow();win.show();win.focus();};
        tray.setToolTip('Ember · running in background');tray.setContextMenu(Menu.buildFromTemplate([{label:'Open Ember',click:show},{label:'Quit Ember',click:()=>app.quit()}]));tray.on('double-click',show);
      }
      const installPoll=setInterval(()=>{if(!quitting)void detectInstallation().catch(report);},15000);installPoll.unref();
      if(!process.env.EMBER_DATA_DIR)void Promise.allSettled([catalog.search('coming'),catalog.search('all'),action('rankings',{offset:0})]).then(changed);
      void scan()
        .then(() => sync())
        .catch(report);
      if (!process.env.EMBER_DATA_DIR) void syncSources().catch(report);
      const poll = setInterval(() => void scan().catch(report), 30000);
      poll.unref();
      const achievementScan = () => achievements.scan().catch((e) => console.error("Achievement scan failed:", e));
      const registerGames = () => { if (!process.env.EMBER_DATA_DIR) void achievements.registerAll().catch((e) => console.error("Achievement registration failed:", e)); };
      void achievementScan().then(registerGames);
      const achievementPoll = setInterval(() => void achievementScan(), 3000);
      achievementPoll.unref();
      const registerPoll = setInterval(registerGames, 30 * 60000);
      registerPoll.unref();
      void social.run();
      let watching = false;
      const gamePoll = setInterval(() => { if (watching) return; watching = true; void watchGame().catch(() => {}).finally(() => { watching = false; }); }, process.env.EMBER_DATA_DIR ? 1000 : 6000);
      gamePoll.unref();
      const sharePoll = setInterval(() => { void nameUnknown().catch(() => {}); void shareGames().catch(() => {}); }, 60000);
      sharePoll.unref();
      app.on("will-quit", () => globalShortcut.unregisterAll());
      let asking = false;
      const onlinePoll = setInterval(() => {
        if (asking || !state.data.ownership.steamId) return;
        asking = true;
        void runningSteamApp().then((id) => (id ? achievements.syncOnline(id) : undefined)).catch(() => {}).finally(() => { asking = false; });
      }, 10000);
      onlinePoll.unref();
      const ranks = setInterval(() => {
        if (Date.now() >= state.data.rankings.nextRefresh)
          void catalog.refreshRankings().then(changed).catch(report);
      }, 60000);
      ranks.unref();
      app.on("activate", () => {
        if (!BrowserWindow.getAllWindows().length) createWindow();
      });
      app.on("second-instance", () => {
        if (quitting) return;
        if (!win || win.isDestroyed()) { createWindow(); return; }
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      });
    })
    .catch((e) => {
      dialog.showErrorBox("Ember needs attention", String(e));
      app.quit();
    });
app.on("before-quit", (e) => {
  if (!quitting && downloads) {
    e.preventDefault();
    quitting = true;
    closeOverlay();
    void (async()=>{
      try {await Promise.all([downloads.shutdown(),hostDownloads?.shutdown(),stopSocial()]);}
      catch(e) {console.error('Download shutdown failed:',e);}
      finally {app.quit();}
    })();
  }
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});


