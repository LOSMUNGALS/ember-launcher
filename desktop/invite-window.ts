import path from "node:path";
import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from "electron";

export interface InviteHost {
  state: () => Promise<unknown>;
  invite: (id: number) => Promise<unknown>;
}
/** The friend picker that opens over a running game. */
export class InviteWindow {
  private window?: BrowserWindow;
  constructor(private directory: string, private host: InviteHost) {
    ipcMain.handle("ember-invite", async (event: IpcMainInvokeEvent, action: string, id?: number) => {
      if (!this.window || this.window.isDestroyed() || event.sender !== this.window.webContents) throw Error("Untrusted sender.");
      if (action === "state") return this.host.state();
      if (action === "invite") return this.host.invite(Number(id));
      if (action === "close") this.close();
    });
  }
  get open() { return Boolean(this.window && !this.window.isDestroyed()); }
  toggle() { if (this.open) this.close(); else void this.show(); }
  close() { if (this.window && !this.window.isDestroyed()) this.window.destroy(); this.window = undefined; }
  async show() {
    if (this.open) { this.window!.focus(); return; }
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds, width = 480, height = Math.min(620, area.height - 40);
    const window = new BrowserWindow({
      width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2),
      show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
      backgroundColor: "#161413", title: "Invite friends",
      webPreferences: { preload: path.join(this.directory, "invite-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.window = window;
    window.setAlwaysOnTop(true, "screen-saver");
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.on("closed", () => { if (this.window === window) this.window = undefined; });
    await window.loadFile(path.join(this.directory, "invite.html"));
    if (!window.isDestroyed()) { window.show(); window.focus(); }
  }
}
