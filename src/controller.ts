import { nextBox, padFamily, Repeater, type Box, type Direction, type PadFamily } from "./spatial";
import { cue } from "./hearth-sounds";
import { inUse, PadReader } from "./gamepad";

// Drives the whole interface from a gamepad (or arrow keys) by moving DOM focus.
// Because it works on whatever is on screen, every page and dialog Ember has is
// reachable without a separate controller version of it.
export interface Hint { action?: string; typing?: boolean; menu?: boolean; play?: boolean; options?: boolean; tabs?: boolean; back?: boolean; search?: boolean }
export interface ControllerHost {
  /** These replace native popups that a gamepad cannot reach. */
  editText: (element: HTMLInputElement | HTMLTextAreaElement) => void;
  pickOption: (element: HTMLSelectElement) => void;
  pickFiles: (element: HTMLInputElement) => void;
  power: () => void;
  hint: (hint: Hint) => void;
  family: (family: PadFamily) => void;
  scopeChanged: () => void;
}
const SELECTOR = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,video,[tabindex="0"]';
const reduced = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const isText = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !["checkbox", "radio", "file", "button", "submit", "range"].includes(element.type));

/** The topmost layer that should receive input. */
export function scope(): HTMLElement {
  const last = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].at(-1);
  return last("dialog.hearth-dialog[open]") || last("dialog[open]") || last(".context-menu-backdrop") || last(".modal-backdrop") || document.getElementById("root")!;
}
function targets(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(SELECTOR)].filter((element) =>
    !(element as HTMLButtonElement).disabled && element.tabIndex >= 0 && element.checkVisibility({ visibilityProperty: true }) &&
    // Controls inside a closed <details> are only reachable once it is open.
    !element.closest("[inert]") && (element.tagName === "SUMMARY" || !element.closest("details:not([open])")));
}
/** What people come to a page for: the Play button, or the first game. */
const MAIN = ".play-button,.game-collection .card-open,.achievement-games button,[data-nav-top] .card-open";
const chrome = (element: Element) => Boolean(element.closest("[data-nav-last]"));

export function startController(host: ControllerHost) {
  const repeat = new Repeater(), reader = new PadReader(), memory = new Map<string, { id?: string; element: HTMLElement }>();
  let box: Box | undefined, key = "", moved = false, restored = false, patience = 0, scrolled = false, waitForRelease = true, padId: string | undefined, family: PadFamily = "keyboard", stopped = false, checked = 0, focusedAt = 0, layer: HTMLElement | undefined, topItem: HTMLElement | undefined;

  const pageKey = (root: HTMLElement) => root.id === "root"
    ? [...document.querySelectorAll<HTMLElement>("[data-page]")].at(-1)?.dataset.page || "start"
    : root.querySelector<HTMLElement>("[data-page]")?.dataset.page || root.getAttribute("aria-label") || root.className;
  const active = (root = scope()) => {
    const element = document.activeElement as HTMLElement | null;
    return element && element !== document.body && root.contains(element) && element.matches(SELECTOR) ? element : undefined;
  };
  function focus(element: HTMLElement, instant = false) {
    element.focus({ preventScroll: true });
    const behavior = instant || reduced() ? "instant" : "smooth", row = element.closest<HTMLElement>("[data-nav-top]");
    if (row) {
      topItem = element;
      // The first row belongs with the artwork above it, so the page stays at the top.
      const item = element.getBoundingClientRect(), view = row.getBoundingClientRect();
      row.scrollBy({ left: (item.left + item.right - view.left - view.right) / 2, behavior });
      element.closest(".v2-main")?.scrollTo({ top: 0, behavior });
    } else {
      const tall = element.getBoundingClientRect().height > innerHeight * 0.6;
      element.scrollIntoView({ block: tall ? "nearest" : "center", inline: "center", behavior });
    }
    scrolled = false;
    focusedAt = performance.now();
  }
  const scroller = (root: HTMLElement) => {
    let node: HTMLElement | null = active(root) || root;
    while (node && node !== document.body) {
      if (node.scrollHeight > node.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
      node = node.parentElement;
    }
    const main = root.querySelector<HTMLElement>(".v2-main") || root;
    return main.scrollHeight > main.clientHeight + 4 ? main : undefined;
  };
  /** Chooses where focus belongs after a page or dialog appears. */
  function settle(root: HTMLElement, restore = true) {
    const list = targets(root);
    if (!list.length) return false;
    const content = list.filter((element) => !chrome(element)), saved = restore ? memory.get(pageKey(root)) : undefined;
    const known = saved && (list.find((element) => element === saved.element) || (saved.id && list.find((element) => element.closest<HTMLElement>("[data-nav-id]")?.dataset.navId === saved.id)));
    restored = Boolean(known);
    const preferred = known
      || content.find((element) => element.matches("[data-autofocus]"))
      || content.find((element) => element.matches(MAIN))
      || content.find((element) => !/^close/i.test(element.getAttribute("aria-label") || "")) || content[0] || list[0];
    focus(preferred, true);
    return true;
  }
  function move(direction: Direction, quiet = false): boolean {
    const root = scope();
    if (root.matches("[data-nav-keys]")) {
      const name = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" }[direction];
      root.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
      cue("move");
      return true;
    }
    const current = active(root), list = targets(root).filter((element) => element !== current);
    moved = true;
    if (!current) {
      const near = box && list.length ? nearest(box, list) : undefined;
      if (near) focus(near); else settle(root);
      return true;
    }
    const from = current.getBoundingClientRect();
    // After scrolling with the stick, carry on from what is visible.
    if (scrolled && (from.bottom < 0 || from.top > innerHeight)) {
      const visible = list.filter((element) => { const r = element.getBoundingClientRect(); return !chrome(element) && r.top >= 60 && r.bottom <= innerHeight - 40; });
      if (visible.length) { focus(visible[0]); cue("move"); return true; }
    }
    const pick = (pool: HTMLElement[]) => pool[nextBox(from, pool.map((element) => element.getBoundingClientRect()), direction)];
    // The top bar floats over scrolled content, so it only counts when nothing else is left.
    const inside = chrome(current);
    let next = pick(list.filter((element) => chrome(element) === inside));
    if (!next && inside && direction === "down") {
      const content = list.filter((element) => !chrome(element)), seen = content.filter((element) => element.getBoundingClientRect().bottom > from.bottom);
      next = pick(seen) || content[0];
    }
    if (!next && !inside && direction === "up") next = pick(list.filter(chrome)) || (list.some(chrome) ? list.filter(chrome)[0] : undefined)!;
    // A strip of tabs is a stop of its own, however far to the side it is, and is entered at the open tab.
    if (next && (direction === "up" || direction === "down")) {
      const target = next.getBoundingClientRect(), strip = [...root.querySelectorAll<HTMLElement>("[data-nav-tabs]")].find((element) => {
        if (!element.checkVisibility() || element.contains(current)) return false;
        const r = element.getBoundingClientRect();
        return element.contains(next) || (direction === "down" ? r.top >= from.bottom - 4 && r.bottom <= target.top + 4 : r.bottom <= from.top + 4 && r.top >= target.bottom - 4);
      });
      next = strip?.querySelector<HTMLElement>('[aria-selected="true"]') || next;
    }
    // Coming back up to the first row returns to the game that was left.
    if (direction === "up" && next?.closest("[data-nav-top]") && !current.closest("[data-nav-top]") && topItem?.isConnected && list.includes(topItem)) next = topItem;
    if (next) { focus(next); if (!quiet) cue("move"); return true; }
    if (direction === "up" || direction === "down") {
      const area = scroller(root), before = area?.scrollTop;
      area?.scrollBy({ top: (direction === "down" ? 1 : -1) * innerHeight * 0.4, behavior: "instant" });
      if (area && area.scrollTop !== before) return true;
    }
    if (!quiet) cue("edge");
    return false;
  }
  const nearest = (from: Box, list: HTMLElement[]) => {
    const x = (from.left + from.right) / 2, y = (from.top + from.bottom) / 2;
    const distance = (element: HTMLElement) => { const r = element.getBoundingClientRect(); return Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y) + (chrome(element) ? 5000 : 0); };
    return list.reduce((best, element) => (distance(element) < distance(best) ? element : best));
  };
  const remember = (element: HTMLElement) => memory.set(pageKey(scope()), { id: element.closest<HTMLElement>("[data-nav-id]")?.dataset.navId, element });
  function activate() {
    const element = active();
    if (!element) { settle(scope()); return; }
    remember(element);
    cue("select");
    if (element instanceof HTMLSelectElement) host.pickOption(element);
    else if (element instanceof HTMLInputElement && element.type === "file") host.pickFiles(element);
    else if (isText(element)) host.editText(element);
    else if (element instanceof HTMLVideoElement) { if (element.paused) void element.play().catch(() => {}); else element.pause(); }
    else element.click();
  }
  function back() {
    const root = scope();
    cue("back");
    if (root instanceof HTMLDialogElement) root.dispatchEvent(new Event("cancel", { cancelable: true }));
    else if (root.id !== "root") (active(root) || root.querySelector("form") || root).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    else {
      const button = [...root.querySelectorAll<HTMLElement>("[data-nav-back]")].at(-1);
      if (button) button.click(); else dispatchEvent(new CustomEvent("hearth-back"));
    }
  }
  function tab(step: number) {
    const root = scope(), strip = [...root.querySelectorAll<HTMLElement>("[data-nav-tabs]")].find((element) => element.checkVisibility());
    moved = true;
    if (strip) {
      const tabs = [...strip.querySelectorAll<HTMLElement>("button")], index = tabs.findIndex((element) => element.getAttribute("aria-selected") === "true");
      const next = tabs[(index + step + tabs.length) % tabs.length];
      cue("tab");
      next.click();
      focus(next);
      return;
    }
    // Without tabs, the shoulder buttons jump between sections of a long page.
    const sections = [...root.querySelectorAll<HTMLElement>("section,form.settings-panel,.download-card")].filter((element) => targets(element).length);
    const current = active(root), index = sections.findIndex((element) => current && element.contains(current)), next = sections[index < 0 ? (step > 0 ? 0 : -1) : index + step];
    if (!next) return cue("edge");
    cue("tab");
    focus(targets(next)[0]);
  }
  function options() {
    const card = active()?.closest<HTMLElement>(".v2-card");
    if (!card || scope().id !== "root") return;
    const r = card.getBoundingClientRect();
    cue("open");
    card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 3 }));
  }
  const quickPlay = () => active()?.closest(".v2-card")?.querySelector<HTMLButtonElement>(".card-play:not(:disabled):not(.install)");
  function menu() {
    if (scope().id !== "root") return back();
    cue("open");
    // The app cancels the event when it shows its own menu; the login screen has none.
    if (dispatchEvent(new CustomEvent("hearth-menu", { cancelable: true }))) host.power();
  }
  function search() {
    if (scope().id !== "root") return;
    const input = document.querySelector<HTMLInputElement>(".v2-topbar .search input");
    if (input?.checkVisibility()) { cue("open"); input.focus({ preventScroll: true }); host.editText(input); }
  }
  function hint() {
    const root = scope(), element = active(root), card = element?.closest(".v2-card");
    const label = !element ? undefined : element instanceof HTMLSelectElement ? "Change" : isText(element) ? "Type"
      : element instanceof HTMLInputElement && element.type === "checkbox" ? (element.checked ? "Turn off" : "Turn on")
        : element instanceof HTMLVideoElement ? (element.paused ? "Play" : "Pause") : "Select";
    host.hint({
      typing: root.matches(".hearth-keyboard"), menu: root.id === "root", action: label, play: Boolean(quickPlay()), options: Boolean(card) && root.id === "root",
      tabs: [...root.querySelectorAll<HTMLElement>("[data-nav-tabs]")].some((node) => node.checkVisibility()),
      back: root.id !== "root" || !["Home", "start"].includes(pageKey(root)),
      search: root.id === "root" && Boolean(document.querySelector<HTMLElement>(".v2-topbar .search input")?.checkVisibility()),
    });
  }
  /** Keeps focus somewhere useful as React swaps pages, dialogs and buttons. */
  function watch() {
    const root = scope(), next = pageKey(root), current = active(root);
    if (layer !== root) { layer = root; host.scopeChanged(); }
    if (next !== key) {
      // The button that opened a dialog is often disabled until its work is done.
      const saved = memory.get(next)?.element;
      if (saved?.isConnected && (saved as HTMLButtonElement).disabled && ++patience < 25) return;
      patience = 0;
      key = next;
      moved = false;
      // A dialog focuses its first button by itself; keep that unless it names a better one.
      const keep = root.id !== "root" && current && !isText(current) && !root.querySelector("[data-autofocus]");
      if (!keep && !settle(root)) key = "";
      hint();
    } else if (!current) {
      const list = targets(root);
      if (list.length) focus(box ? nearest(box, list) : list[0], true);
      hint();
    } else {
      box = current.getBoundingClientRect();
      // The main action or the games often arrive a moment after the page itself.
      const play = !moved && !restored && root.id === "root" && !current.matches(MAIN) ? targets(root).find((element) => element.matches(MAIN)) || (chrome(current) ? targets(root).find((element) => !chrome(element)) : undefined) : undefined;
      if (play) focus(play, true);
      remember(current);
      // Whatever is selected has to be on screen, unless the player scrolled away from it.
      if (!scrolled && root.id === "root" && !chrome(current) && performance.now() - focusedAt > 700 && (box.top >= innerHeight - 50 || box.bottom <= 50)) focus(current, true);
    }
  }
  function useFamily(next: PadFamily) { if (family !== next) { family = next; host.family(next); } }

  function frame(now: number) {
    if (stopped) return;
    requestAnimationFrame(frame);
    // Never react to input meant for a game running on top.
    if (!document.hasFocus()) { waitForRelease = true; repeat.clear(); return; }
    if (now - checked > 90) { checked = now; watch(); }
    const pads = reader.all(), pad = pads.find(inUse) || pads.find((item) => item.id === padId);
    if (!pad) return;
    padId = pad.id;
    const { any, x, y, scroll, pressed: down } = pad;
    if (waitForRelease) { if (!any) waitForRelease = false; return; }
    if (document.querySelector(".hearth-boot")) { if (any) { dispatchEvent(new CustomEvent("hearth-skip")); waitForRelease = true; } return; }
    if (any || Math.abs(x) > 0.6 || Math.abs(y) > 0.6) { useFamily(padFamily(pad.id)); document.documentElement.dataset.pointer = "off"; }
    const stick = (value: number, other: number) => value > 0.55 && value > Math.abs(other);
    const press = (name: string, held: boolean, run: () => void, repeats = false) => { if (repeat.press(name, held, now, repeats)) { run(); hint(); } };
    press("up", down(12) || stick(-y, x), () => move("up"), true);
    press("down", down(13) || stick(y, x), () => move("down"), true);
    press("left", down(14) || stick(-x, y), () => move("left"), true);
    press("right", down(15) || stick(x, y), () => move("right"), true);
    const shortcut = (name: string, held: boolean, run: () => void, repeats = false) => press(name, held, () => {
      // An open keyboard gives the extra buttons its own meaning.
      if (!dispatchEvent(new CustomEvent("hearth-button", { detail: name, cancelable: true }))) return;
      run();
    }, repeats);
    press("a", down(0), activate);
    press("b", down(1), back);
    shortcut("x", down(2), () => { const play = quickPlay(); if (play) { cue("select"); play.click(); } }, true);
    shortcut("y", down(3), search);
    shortcut("lb", down(4), () => tab(-1));
    shortcut("rb", down(5), () => tab(1));
    shortcut("lt", down(6), () => { for (let i = 0; i < 4; i++) move("up", true); }, true);
    shortcut("rt", down(7), () => { for (let i = 0; i < 4; i++) move("down", true); }, true);
    shortcut("view", down(8), options);
    shortcut("menu", down(9) || down(16), menu);
    if (Math.abs(scroll) > 0.2) { scroller(scope())?.scrollBy({ top: scroll * 22, behavior: "instant" }); scrolled = true; }
  }
  function keydown(event: KeyboardEvent) {
    // back() replays Escape for existing handlers; only real key presses count here.
    if (!event.isTrusted || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const element = active(), typing = isText(element ?? null), direction = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as Record<string, Direction>)[event.key];
    if (event.key !== "Shift") useFamily("keyboard");
    const take = (run: () => void) => { event.preventDefault(); event.stopPropagation(); run(); hint(); };
    if (direction) {
      if (scope().matches("[data-nav-keys]")) return;
      if (typing && (direction === "left" || direction === "right" || element instanceof HTMLTextAreaElement)) return;
      return take(() => move(direction));
    }
    if (event.key === "Enter" && element && !typing && !event.repeat && !(element instanceof HTMLButtonElement)) return take(activate);
    if (event.key === " " && element instanceof HTMLSelectElement) return take(activate);
    if (event.key === "Escape" && scope().id === "root" && !(typing && (element as HTMLInputElement).value)) return take(back);
    if (typing || event.repeat || event.shiftKey) return;
    const run = ({ m: menu, q: () => tab(-1), e: () => tab(1), o: options, f: search } as Record<string, () => void>)[event.key.toLowerCase()];
    if (run && scope().id === "root") take(run);
  }
  // After a search or a menu choice, start at the top instead of the old position.
  const restart = (event: Event) => { memory.delete((event as CustomEvent).detail || pageKey(scope())); key = ""; };
  const pointer = () => { document.documentElement.dataset.pointer = "on"; };
  // A click or the wheel is a choice too: focus must not jump back to the first game.
  const pressed = () => { moved = true; }, wheel = () => { moved = true; scrolled = true; };
  addEventListener("keydown", keydown, true);
  addEventListener("pointermove", pointer);
  addEventListener("pointerdown", pressed, true);
  addEventListener("wheel", wheel, { capture: true, passive: true });
  addEventListener("hearth-restart", restart);
  addEventListener("focusin", hint);
  const connected = reader.all()[0];
  if (connected) { padId = connected.id; useFamily(padFamily(connected.id)); }
  requestAnimationFrame(frame);
  return () => {
    stopped = true;
    removeEventListener("keydown", keydown, true);
    removeEventListener("pointermove", pointer);
    removeEventListener("pointerdown", pressed, true);
    removeEventListener("wheel", wheel, true);
    removeEventListener("hearth-restart", restart);
    removeEventListener("focusin", hint);
    delete document.documentElement.dataset.pointer;
  };
}
/** Lets a controller's Menu button open Hearth mode from the normal window. */
export function watchForMenuButton(open: () => void) {
  let armed = false;
  const reader = new PadReader();
  const timer = setInterval(() => {
    if (!document.hasFocus()) { armed = false; return; }
    const held = reader.all().some((pad) => pad.pressed(9) || pad.pressed(16));
    if (held && armed) { armed = false; open(); } else if (!held) armed = true;
  }, 120);
  return () => clearInterval(timer);
}
/** Sets a React-controlled field the way typing would. */
export function setFieldValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}
