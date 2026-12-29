import path from "node:path";
import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { difficulty, isRare, percentText, type AchievementEvent, type AchievementSettings } from "../src/achievement-types";

export interface PopupCard {
  kind: "achievement" | "everflame";
  heading: string;
  title: string;
  subtitle: string;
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
    tier: tier.key, tierLabel: tier.label, icon: item.icon,
  };
}
const WIDTH = 1040, HEIGHT = 520;
/** Shows pop-ups strictly one after another in a click-through window over the game. */
export class AchievementOverlay {
  private queue: PopupCard[] = [];
  private window?: BrowserWindow;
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
  }
  private async play() {
    this.playing = true;
    try {
      while (this.queue.length) {
        const card = this.queue.shift()!;
        const window = await this.open();
        // Many at once (a game that reports on exit) get a quicker turn each.
        const hold = card.kind === "everflame" ? 8200 : this.queue.length >= 3 ? 2600 : 4600;
        await this.present(window, card, hold);
      }
    } catch (error) {
      console.error("Achievement pop-up failed:", error);
    } finally {
      this.playing = false;
      if (this.window && !this.window.isDestroyed()) this.window.destroy();
      this.window = undefined;
      if (this.queue.length) void this.play();
    }
  }
  private present(window: BrowserWindow, card: PopupCard, hold: number) {
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        ipcMain.off("ember-overlay-done", done);
        window.off("closed", finish);
        resolve();
      };
      const done = (event: IpcMainEvent) => { if (!window.isDestroyed() && event.sender === window.webContents) finish(); };
      const timer = setTimeout(finish, hold + 6000);
      ipcMain.on("ember-overlay-done", done);
      window.on("closed", finish);
      const { sound, position, reduceMotion } = this.settings();
      this.place(window);
      window.showInactive();
      window.webContents.send("ember-overlay-show", { ...card, hold, sound: sound && !card.quiet, position, reduceMotion });
    });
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
