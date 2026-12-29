import path from "node:path";
import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { difficulty, isRare, percentText, type AchievementEvent, type AchievementSettings } from "../src/achievement-types";

export interface PopupCard {
  kind: "achievement" | "everflame";
  heading: string;
  title: string;
  subtitle: string;
  /** Takes the place of the name once that has been read. */
  description?: string;
  percent?: string;
  tier: string;
  tierLabel: string;
  icon?: string;
  art?: string;
  /** Notices that should not play the unlock sound. */
  quiet?: boolean;
}
export function popupCard(event: AchievementEvent, art?: string): PopupCard {
  if (event.kind === "everflame") {
    const tier = difficulty(event.rarest);
    return {
      kind: "everflame", heading: "Everflame unlocked", title: event.game,
      subtitle: `All ${event.total} achievements` + (event.rarest === undefined ? "" : ` · rarest held by ${percentText(event.rarest)}`),
      tier: tier.key, tierLabel: tier.label, art,
    };
  }
  const { item } = event, tier = difficulty(item.percent);
  return {
    kind: "achievement", heading: isRare(item.percent) ? "Rare achievement unlocked" : "Achievement unlocked",
    title: item.name, subtitle: event.game, percent: item.percent === undefined ? undefined : percentText(item.percent),
    description: item.description?.trim() || undefined, tier: tier.key, tierLabel: tier.label, icon: item.icon,
  };
}
/** How long the name and then the description stay up, in milliseconds. */
export function popupTiming(card: PopupCard, waiting: number) {
  // Many at once (a game that reports on exit) get a quicker turn each.
  const quick = waiting >= 3, length = card.description?.length || 0;
  if (!length) return { hold: card.kind === "everflame" ? 8200 : quick ? 2600 : 4600, describe: 0 };
  // Longer descriptions stay up longer so there is time to read them.
  return quick
    ? { hold: 1600, describe: Math.min(4500, Math.max(2000, length * 30)) }
    : { hold: 2600, describe: Math.min(9000, Math.max(3600, length * 55)) };
}
const WIDTH = 1040, HEIGHT = 520;
/** Shows pop-ups strictly one after another in a click-through window over the game. */
export class AchievementOverlay {
  private queue: PopupCard[] = [];
  private window?: BrowserWindow;
  /** Invisible, see lift(). */
  private lifter?: BrowserWindow;
  private playing = false;
  constructor(private directory: string, private settings: () => AchievementSettings & { reduceMotion: boolean }) {}

  get busy() { return this.playing; }
  show(cards: PopupCard[]) {
    this.queue.push(...cards);
    if (!this.playing) void this.play();
  }
  close() {
    this.queue = [];
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = undefined;
    this.drop();
  }
  private async play() {
    this.playing = true;
    try {
      while (this.queue.length) {
        const card = this.queue.shift()!;
        const window = await this.open();
        await this.present(window, card, popupTiming(card, this.queue.length));
      }
    } catch (error) {
      console.error("Achievement pop-up failed:", error);
    } finally {
      this.playing = false;
      if (this.window && !this.window.isDestroyed()) this.window.destroy();
      this.window = undefined;
      this.drop();
      if (this.queue.length) void this.play();
    }
  }
  private present(window: BrowserWindow, card: PopupCard, timing: ReturnType<typeof popupTiming>) {
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        clearInterval(raise);
        ipcMain.off("ember-overlay-done", done);
        window.off("closed", finish);
        resolve();
      };
      const done = (event: IpcMainEvent) => { if (!window.isDestroyed() && event.sender === window.webContents) finish(); };
      const timer = setTimeout(finish, timing.hold + timing.describe + 6000);
      ipcMain.on("ember-overlay-done", done);
      window.on("closed", finish);
      const { sound, position, reduceMotion } = this.settings();
      this.place(window);
      window.showInactive();
      this.lift(window);
      // Games that go fullscreen put themselves first; stay above them while showing.
      const raise = setInterval(() => { if (!window.isDestroyed()) { window.setAlwaysOnTop(true, "screen-saver"); window.moveTop(); } }, 400);
      window.webContents.send("ember-overlay-show", { ...card, ...timing, sound: sound && !card.quiet, position, reduceMotion });
    });
  }
  /**
   * While a game owns the whole screen, Windows leaves out windows that let the
   * mouse through, like the pop-up. One ordinary window on top makes it draw them
   * all, so a fully transparent one sits just past the corner of the screen.
   */
  private lift(window: BrowserWindow) {
    if (process.platform !== "win32") return;
    const area = screen.getDisplayMatching(window.getBounds()).bounds;
    if (!this.lifter || this.lifter.isDestroyed()) {
      this.lifter = new BrowserWindow({
        width: 2, height: 2, minWidth: 1, minHeight: 1, show: false, frame: false, transparent: true, backgroundColor: "#00000000", resizable: false, movable: false,
        focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, title: "Ember achievement", webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
      });
      this.lifter.setAlwaysOnTop(true, "screen-saver");
      void this.lifter.loadURL("about:blank").catch(() => {});
    }
    this.lifter.setBounds({ x: area.x, y: area.y + area.height - 2, width: 2, height: 2 });
    this.lifter.showInactive();
    window.moveTop();
  }
  private drop() {
    if (this.lifter && !this.lifter.isDestroyed()) this.lifter.destroy();
    this.lifter = undefined;
  }
  private place(window: BrowserWindow) {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
    const width = Math.min(WIDTH, area.width), height = Math.min(HEIGHT, area.height);
    const [vertical, side] = this.settings().position.split("-");
    window.setBounds({
      width, height,
      x: Math.round(side === "left" ? area.x : side === "right" ? area.x + area.width - width : area.x + (area.width - width) / 2),
      y: Math.round(vertical === "top" ? area.y : area.y + area.height - height),
    });
  }
  private async open() {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const window = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, hasShadow: false,
      alwaysOnTop: true, title: "Ember achievement", backgroundColor: "#00000000",
      webPreferences: {
        preload: path.join(this.directory, "overlay-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true,
        autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false,
      },
    });
    this.window = window;
    window.setAlwaysOnTop(true, "screen-saver");
    window.setIgnoreMouseEvents(true);
    if (process.platform === "darwin") window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    await window.loadFile(path.join(this.directory, "overlay.html"));
    return window;
  }
}
