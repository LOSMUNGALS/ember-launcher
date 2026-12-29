import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import { setFieldValue, startController, watchForMenuButton, type Hint } from "./controller";
import { cue, setHearthSounds } from "./hearth-sounds";
import type { PadFamily } from "./spatial";
import type { FolderListing, HearthPrompt, HearthState } from "./hearth-types";
import "./hearth.css";

/** A modal layer. Uses <dialog> so it sits above Ember's own dialogs too. */
export function Layer({ label, className = "", onClose, children, ...rest }: { label: string; className?: string; onClose: () => void; children: React.ReactNode } & Omit<React.DialogHTMLAttributes<HTMLDialogElement>, "onClose">) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => { if (element?.open) element.close(); }; }, []);
  return <dialog {...rest} ref={dialog} aria-label={label} className={"hearth-dialog " + className} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>{children}</dialog>;
}

/* Button pictures ------------------------------------------------------- */
const shapes: Record<string, React.ReactNode> = {
  cross: <path d="M8 8l8 8M16 8l-8 8" />, circle: <circle cx="12" cy="12" r="5" />, square: <rect x="7.5" y="7.5" width="9" height="9" />, triangle: <path d="M12 7l5.2 9H6.8z" />,
};
const faces: Record<PadFamily, Record<string, string>> = {
  xbox: { a: "A", b: "B", x: "X", y: "Y", lb: "LB", rb: "RB", view: "⧉", menu: "☰" },
  playstation: { a: "cross", b: "circle", x: "square", y: "triangle", lb: "L1", rb: "R1", view: "⧉", menu: "☰" },
  nintendo: { a: "B", b: "A", x: "Y", y: "X", lb: "L", rb: "R", view: "−", menu: "+" },
  keyboard: { a: "Enter", b: "Esc", x: "", y: "F", lb: "Q", rb: "E", view: "O", menu: "M" },
};
export function Glyph({ family, button }: { family: PadFamily; button: string }) {
  const face = faces[family][button];
  if (!face) return null;
  return shapes[face]
    ? <svg className={"glyph round " + face} viewBox="0 0 24 24" aria-hidden="true">{shapes[face]}</svg>
    : <span className={`glyph ${family === "keyboard" || button.length > 1 ? "wide" : "round"} ${family}-${button}`} aria-hidden="true">{face}</span>;
}
function HintBar({ hint, family, layer }: { hint: Hint; family: PadFamily; layer: number }) {
  const bar = useRef<HTMLDivElement>(null);
  // Re-showing moves the bar above whichever dialog opened last.
  useEffect(() => { const element = bar.current; if (!element) return; if (element.matches(":popover-open")) element.hidePopover(); element.showPopover(); }, [layer]);
  const item = (button: string, text: string) => faces[family][button] && text ? <span key={button}><Glyph family={family} button={button} />{text}</span> : null;
  return (
    <div className="hearth-hints" popover="manual" ref={bar} aria-hidden="true">
      {hint.menu && item("menu", "Menu")}
      <i />
      {hint.typing && <>{item("x", "Delete")}{item("y", family === "keyboard" ? "" : "Space")}{item("menu", family === "keyboard" ? "" : "Done")}</>}
      {hint.tabs && <span><Glyph family={family} button="lb" /><Glyph family={family} button="rb" />Tabs</span>}
      {hint.search && item("y", "Search")}
      {hint.options && item("view", "Options")}
      {hint.play && item("x", "Play")}
      {hint.action && item("a", hint.action)}
      {hint.back && item("b", "Back")}
    </div>
  );
}

/* On-screen keyboard ---------------------------------------------------- */
const letters = ["1234567890", "qwertyuiop", "asdfghjklñ", "zxcvbnm,.-"], accents = ["áéíóúüçàèì", "@#$%&*()/\\", "!?¡¿'\":;_+", "=<>[]{}~|^"];
function Keyboard({ field, onDone }: { field: HTMLInputElement | HTMLTextAreaElement; onDone: (value?: string) => void }) {
  const many = field instanceof HTMLTextAreaElement, secret = field.type === "password";
  const [value, setValue] = useState(field.value), [caret, setCaret] = useState(field.value.length), [shift, setShift] = useState(false), [extra, setExtra] = useState(false);
  const max = field.maxLength > 0 ? field.maxLength : 20000, state = useRef({ value, caret });
  state.current = { value, caret };
  const insert = useCallback((text: string) => {
    const { value, caret } = state.current;
    if (value.length + text.length > max) return cue("edge");
    setValue(value.slice(0, caret) + text + value.slice(caret));
    setCaret(caret + text.length);
    setShift(false);
  }, [max]);
  const erase = useCallback(() => { const { value, caret } = state.current; if (!caret) return cue("edge"); setValue(value.slice(0, caret - 1) + value.slice(caret)); setCaret(caret - 1); }, []);
  const step = useCallback((by: number) => setCaret((old) => Math.max(0, Math.min(state.current.value.length, old + by))), []);
  const done = useCallback(() => onDone(state.current.value), [onDone]);
  useEffect(() => {
    // Pad shortcuts, so typing doesn't need a trip to every special key.
    const button = (event: Event) => {
      const run = ({ x: () => { cue("move"); erase(); }, y: () => { cue("move"); insert(" "); }, lb: () => step(-1), rb: () => step(1), lt: () => setShift((old) => !old), menu: done } as Record<string, () => void>)[(event as CustomEvent).detail];
      event.preventDefault();
      run?.();
    };
    let arrows = false;
    const key = (event: KeyboardEvent) => {
      if (!event.isTrusted || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key.startsWith("Arrow")) { arrows = true; return; }
      if (event.key === "Enter") { if (arrows) return; event.preventDefault(); event.stopPropagation(); if (many) insert("\n"); else done(); return; }
      if (event.key === "Backspace") { event.preventDefault(); erase(); return; }
      if (event.key.length === 1) { arrows = false; event.preventDefault(); event.stopPropagation(); insert(event.key); }
    };
    addEventListener("hearth-button", button);
    addEventListener("keydown", key, true);
    return () => { removeEventListener("hearth-button", button); removeEventListener("keydown", key, true); };
  }, [insert, erase, step, done, many]);
  const shown = secret ? "•".repeat(value.length) : value, label = field.getAttribute("aria-label") || field.closest("label")?.firstChild?.textContent || field.placeholder || "Text";
  return (
    <Layer label="On-screen keyboard" className="hearth-keyboard" onClose={() => onDone()}>
      <small>{label}</small>
      <div className={"typed" + (many ? " many" : "")}><span>{shown.slice(0, caret)}</span><i className="caret" /><span>{shown.slice(caret)}</span>{!value && <em>{field.placeholder}</em>}</div>
      <div className="keys">
        {(extra ? accents : letters).flatMap((row, y) => [...row].map((char, x) => {
          const text = shift ? char.toUpperCase() : char;
          return <button key={`${extra}${y}${x}`} data-autofocus={!extra && y === 1 && x === 4 ? "" : undefined} onClick={() => insert(text)}>{text}</button>;
        }))}
        <button className="w2" aria-pressed={shift} onClick={() => setShift(!shift)}>⇧ Shift</button>
        <button className="w2" onClick={() => setExtra(!extra)}>{extra ? "abc" : "á # ?"}</button>
        <button className={many ? "w2" : "w3"} onClick={() => insert(" ")}>Space</button>
        {many && <button onClick={() => insert("\n")} aria-label="New line">↵</button>}
        <button onClick={erase} aria-label="Delete">⌫</button>
        <button className="w2 primary" onClick={done}>Done</button>
      </div>
    </Layer>
  );
}

/* Lists, questions and files -------------------------------------------- */
function Choices({ field, onDone }: { field: HTMLSelectElement; onDone: (value?: string) => void }) {
  return (
    <Layer label={field.getAttribute("aria-label") || field.closest("label")?.firstChild?.textContent || "Choose"} className="hearth-list" onClose={() => onDone()}>
      <h2>{field.getAttribute("aria-label") || field.closest("label")?.firstChild?.textContent || "Choose"}</h2>
      <div className="hearth-options">
        {[...field.options].filter((option) => !option.disabled).map((option) => (
          <button key={option.value + option.index} data-autofocus={option.selected ? "" : undefined} aria-pressed={option.selected} onClick={() => onDone(option.value)}>{option.text.replace(/^Sort: /, "")}{option.selected && <Icon name="check" size={18} />}</button>
        ))}
      </div>
    </Layer>
  );
}
function Question({ title, detail, action, onAnswer }: { title: string; detail?: string; action: string; onAnswer: (yes: boolean) => void }) {
  return (
    <Layer label="Confirm" className="hearth-question" role="alertdialog" onClose={() => onAnswer(false)}>
      <h2>{title}</h2>
      {detail && <p>{detail}</p>}
      <div className="actions"><button data-autofocus="" onClick={() => onAnswer(false)}>Cancel</button><button className="primary" onClick={() => onAnswer(true)}>{action}</button></div>
    </Layer>
  );
}
function FileBrowser({ prompt, onDone }: { prompt: Extract<HearthPrompt, { kind: "browse" }>; onDone: (path?: string) => void }) {
  const [listing, setListing] = useState<FolderListing>(), [error, setError] = useState("");
  const open = useCallback(async (path?: string) => {
    try { setListing(await window.ember2.call("hearthFiles", { prompt: prompt.id, path })); setError(""); }
    catch (e) { setError(String(e).replace(/^Error:.*?Error: /, "")); if (path === prompt.start) setListing(await window.ember2.call("hearthFiles", { prompt: prompt.id })); }
  }, [prompt]);
  useEffect(() => { void open(prompt.start); }, [open]);
  const up = () => (listing?.parent === undefined ? onDone() : void open(listing.parent || undefined));
  return (
    <Layer label="File browser" className="hearth-files" onClose={up}>
      <div className="files-head"><div><h2>{prompt.title}</h2><small>{listing?.path || "This computer"}</small></div><button onClick={() => onDone()}>Cancel</button></div>
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="hearth-options" key={listing?.path} data-page={"files:" + (listing?.path ?? "…")}>
        {prompt.folder && listing?.path && <button className="primary" onClick={() => onDone(listing.path)}><Icon name="check" size={20} />Use this folder</button>}
        {listing?.parent !== undefined && <button onClick={up}><Icon name="back" size={20} />Up one level</button>}
        {listing?.folders.map((folder, i) => <button key={folder.path} data-autofocus={i ? undefined : ""} onClick={() => void open(folder.path)}><Icon name="folder" size={20} />{folder.name}</button>)}
        {listing?.files.map((file, i) => <button key={file.path} data-autofocus={i || listing.folders.length ? undefined : ""} className="file" onClick={() => onDone(file.path)}><Icon name="box" size={20} />{file.name}</button>)}
        {listing && !listing.folders.length && !listing.files.length && <p className="muted">Nothing to choose here.</p>}
      </div>
    </Layer>
  );
}
function PowerMenu({ onClose, onExit }: { onClose: () => void; onExit: () => void }) {
  const [asking, setAsking] = useState<"restart" | "shutdown">(), [error, setError] = useState("");
  const power = (action: string) => void window.ember2.call("hearthPower", { action }).then(onClose).catch((e) => { setAsking(undefined); setError(String(e).replace(/^Error:.*?Error: /, "")); });
  const items: [IconName, string, () => void][] = [
    ["exit", "Exit Hearth mode", onExit], ["minimize", "Minimize Ember", () => power("minimize")], ["x", "Quit Ember", () => power("quit")],
    ["moon", "Sleep", () => power("sleep")], ["refresh", "Restart computer", () => setAsking("restart")], ["power", "Shut down computer", () => setAsking("shutdown")],
  ];
  return <>
    <Layer label="Power" className="hearth-list" onClose={onClose}>
      <h2>Power</h2>
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="hearth-options">{items.map(([icon, text, run]) => <button key={text} onClick={run}><Icon name={icon} size={20} />{text}</button>)}<button onClick={onClose}><Icon name="back" size={20} />Cancel</button></div>
    </Layer>
    {asking && <Question title={asking === "restart" ? "Restart this computer?" : "Shut down this computer?"} detail="Save your work in other programs first. Downloads will continue next time." action={asking === "restart" ? "Restart" : "Shut down"} onAnswer={(yes) => (yes ? power(asking) : setAsking(undefined))} />}
  </>;
}
function Boot({ onEnd }: { onEnd: () => void }) {
  useEffect(() => {
    cue("boot");
    const timer = setTimeout(onEnd, 2300);
    addEventListener("keydown", onEnd); addEventListener("pointerdown", onEnd); addEventListener("hearth-skip", onEnd);
    return () => { clearTimeout(timer); removeEventListener("keydown", onEnd); removeEventListener("pointerdown", onEnd); removeEventListener("hearth-skip", onEnd); };
  }, [onEnd]);
  const embers = useMemo(() => Array.from({ length: 46 }, () => ({ left: Math.random() * 100, delay: Math.random() * 1.1, size: 2 + Math.random() * 5, drift: (Math.random() - 0.5) * 160 })), []);
  return (
    <div className="hearth-boot" aria-hidden="true">
      {embers.map((ember, i) => <i key={i} style={{ left: ember.left + "%", width: ember.size, height: ember.size, animationDelay: ember.delay + "s", "--drift": ember.drift + "px" } as React.CSSProperties} />)}
      <svg viewBox="0 0 64 64"><defs><linearGradient id="boot-fire" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd27a" /><stop offset=".5" stopColor="#ff7b3a" /><stop offset="1" stopColor="#d9361c" /></linearGradient></defs>
        <path fill="url(#boot-fire)" d="M34 3c2 11 16 18 16 34 0 13-8 23-18 23S14 51 14 39c0-9 5-14 7-21 4 3 5 7 5 11 5-6 8-15 8-26Z" /><path className="core" fill="#fff1cf" d="M33 31c1 7 8 10 8 18 0 6-4 10-9 10s-9-4-9-10c0-7 8-10 10-18Z" /></svg>
      <strong>Ember</strong>
    </div>
  );
}

/** Everything Hearth mode adds around the app, including on the login screen. */
export function HearthLayer() {
  const [state, setState] = useState<HearthState>(), [boot, setBoot] = useState(false), [layer, setLayer] = useState(0);
  const [field, setField] = useState<HTMLInputElement | HTMLTextAreaElement>(), [choice, setChoice] = useState<HTMLSelectElement>(), [power, setPower] = useState(false);
  const [prompts, setPrompts] = useState<HearthPrompt[]>([]), [hint, setHint] = useState<Hint>({}), [family, setFamily] = useState<PadFamily>("keyboard"), [notice, setNotice] = useState("");
  const on = state?.hearth === true;
  useEffect(() => {
    let active = true, last: boolean | undefined;
    const refresh = () => void window.ember2.call("displaySettings").then((next: HearthState) => {
      if (!active) return;
      if (next.hearth && last !== true) setBoot(true);
      last = next.hearth;
      setHearthSounds(next.hearthSounds);
      setState((old) => (old && old.hearth === next.hearth && old.hearthSounds === next.hearthSounds && old.hearthOnStart === next.hearthOnStart ? old : next));
    }).catch(() => {});
    refresh();
    const off = window.ember2.subscribe(refresh);
    return () => { active = false; off(); };
  }, []);
  useEffect(() => window.ember2.onPrompt((prompt) => setPrompts((old) => [...old, prompt])), []);
  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.hearth = on ? "on" : "";
    if (!on) { setField(undefined); setChoice(undefined); setPower(false); setPrompts([]); return watchForMenuButton(() => void window.ember2.call("hearthMode", { on: true })); }
    const openPower = () => setPower(true);
    addEventListener("hearth-power", openPower);
    const stop = startController({
      editText: setField, pickOption: setChoice, power: openPower, family: setFamily, scopeChanged: () => setLayer((n) => n + 1),
      hint: (next) => setHint((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)),
      pickFiles: (element) => void window.ember2.call("hearthImage", { any: !element.accept }).then((image) => {
        if (!image) return;
        const transfer = new DataTransfer(), bytes = Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0));
        transfer.items.add(new File([bytes], image.name, { type: image.type }));
        element.files = transfer.files;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }).catch((e) => setNotice(String(e).replace(/^Error:.*?Error: /, ""))),
    });
    return () => { stop(); removeEventListener("hearth-power", openPower); };
  }, [on, state === undefined]);
  const endBoot = useCallback(() => setBoot(false), []);
  if (!on) return null;
  const closeNotice = () => setNotice("");
  const prompt = prompts[0], answer = (value: unknown) => { setPrompts((old) => old.slice(1)); void window.ember2.answerPrompt(prompt.id, value); };
  return <>
    {power && <PowerMenu onClose={() => setPower(false)} onExit={() => { setPower(false); void window.ember2.call("hearthMode", { on: false }); }} />}
    {prompt?.kind === "confirm" && <Question key={prompt.id} title={prompt.title} detail={prompt.detail} action={prompt.action} onAnswer={answer} />}
    {prompt?.kind === "browse" && <FileBrowser key={prompt.id} prompt={prompt} onDone={answer} />}
    {choice && <Choices field={choice} onDone={(value) => { setChoice(undefined); if (value !== undefined && choice.isConnected) setFieldValue(choice, value); }} />}
    {field && <Keyboard field={field} onDone={(value) => {
      setField(undefined);
      if (value === undefined || !field.isConnected) return;
      setFieldValue(field, value);
      // Searching is over once the text is in, so go straight to the results.
      if (field.closest(".v2-topbar")) { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); field.blur(); setTimeout(() => dispatchEvent(new CustomEvent("hearth-restart")), 420); }
    }} />}
    {notice && <Layer label="Message" className="hearth-question" role="alertdialog" onClose={closeNotice}><h2>That file can't be used</h2><p>{notice}</p><div className="actions"><button data-autofocus="" className="primary" onClick={closeNotice}>OK</button></div></Layer>}
    {!boot && <HintBar hint={hint} family={family} layer={layer} />}
    {boot && <Boot onEnd={endBoot} />}
  </>;
}
export function HearthPreferences() {
  const [state, setState] = useState<HearthState>(), [error, setError] = useState("");
  const set = (change: { on?: boolean; onStart?: boolean; sounds?: boolean }) => void window.ember2.call("hearthMode", change).then(setState).catch((e) => setError(String(e)));
  useEffect(() => { set({}); }, []);
  return (
    <section className="settings-panel">
      <h2>Hearth mode</h2>
      <p>Ember on your TV: full screen, readable from the couch and built for a controller. Press F11 or your controller's Menu button to open it.</p>
      <label className="check"><input type="checkbox" disabled={!state} checked={state?.hearthOnStart ?? false} onChange={(e) => set({ onStart: e.target.checked })} /> Start Ember in Hearth mode</label>
      <label className="check"><input type="checkbox" disabled={!state} checked={state?.hearthSounds ?? true} onChange={(e) => set({ sounds: e.target.checked })} /> Interface sounds</label>
      <div className="actions"><button onClick={() => set({ on: !state?.hearth })}><Icon name="controller" size={16} />{state?.hearth ? "Exit Hearth mode" : "Open Hearth mode"}</button></div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
