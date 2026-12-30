import React, { useEffect, useRef, useState } from "react";
import { popupPositions, type AchievementSettings, type PopupPosition } from "./achievement-types";
import { CloudLibrary } from "./CloudLibrary";
import { SourceSettings } from "./DownloadSources";
import type { HearthState } from "./hearth-types";
import { Icon, type IconName } from "./icons";
import { StorageManager } from "./LibraryTools";
import { cleanError } from "./people";
import { SaveProtection } from "./SaveProtection";
import { inviteKeys, type SocialSettings } from "./social-types";
import type { Preferences, V2Action, V2Snapshot } from "./v2types";

type Call = (action: V2Action, p?: any) => Promise<any>;
export type SettingsTab = "general" | "steam" | "downloads" | "friends" | "achievements" | "backups" | "about";
const tabs: [SettingsTab, string, IconName][] = [["general", "General", "sliders"], ["steam", "Steam", "steam"], ["downloads", "Downloads", "download"], ["achievements", "Achievements", "trophy"], ["friends", "Friends", "friends"], ["backups", "Backups", "cloud"], ["about", "About", "info"]];
let lastTab: SettingsTab = "general";
export const openSettingsAt = (tab: SettingsTab) => { lastTab = tab; };

function Row({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return <div className="setting"><div><strong>{title}</strong>{note && <small>{note}</small>}</div>{children}</div>;
}
/** One switch. It saves by itself. */
function Switch({ title, note, on, disabled, onChange }: { title: string; note?: React.ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <label className="setting"><div><strong>{title}</strong>{note && <small>{note}</small>}</div><input type="checkbox" role="switch" className="switch" aria-label={title} checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>;
}
function Card({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return <section className="settings-card"><h2>{title}</h2>{note && <p>{note}</p>}<div>{children}</div></section>;
}
/** Loads one group of settings and saves each change at once, going back if that fails. */
function useSettings<T extends object>(action: V2Action, report: (text: string) => void, start?: object) {
  const [value, setValue] = useState<T>();
  useEffect(() => { let live = true; void window.ember2.call(action, start).then((v) => { if (live) setValue(v); }).catch((e) => report(cleanError(e))); return () => { live = false; }; }, []);
  const change = (next: Partial<T>, send: (all: T) => [V2Action, unknown]) => {
    if (!value) return;
    const old = value, all = { ...value, ...next };
    setValue(all); report("");
    void window.ember2.call(...send(all)).then((saved) => { if (saved && typeof saved === "object") setValue({ ...all, ...saved }); }).catch((e) => { setValue(old); report(cleanError(e)); });
  };
  return [value, change] as const;
}

const regions = ["US", "MX", "ES", "AR", "BR", "CL", "CO", "PE", "UY", "CR", "CA", "GB", "IE", "DE", "FR", "IT", "PT", "NL", "BE", "CH", "AT", "SE", "NO", "DK", "FI", "PL", "CZ", "HU", "RO", "GR", "TR", "UA", "IL", "SA", "AE", "ZA", "IN", "ID", "MY", "SG", "TH", "VN", "PH", "HK", "TW", "CN", "KR", "JP", "AU", "NZ", "KZ", "KW", "QA"];
const regionName = (code: string) => { try { return new Intl.DisplayNames(undefined, { type: "region" }).of(code) || code; } catch { return code; } };
const strict: [number, string][] = [[0, "Show every game"], [40, "Hide badly reviewed games"], [70, "Only well reviewed games"], [85, "Only the very best reviewed"]];

function General({ prefs, save, report }: { prefs: Preferences; save: (change: Partial<Preferences>) => void; report: (text: string) => void }) {
  const [display, changeDisplay] = useSettings<Record<string, boolean>>("displaySettings", report), [hearth, setHearth] = useState<HearthState>();
  const setMode = (change: object) => void window.ember2.call("hearthMode", change).then(setHearth).catch((e) => report(cleanError(e)));
  useEffect(() => { setMode({}); }, []);
  const look = (key: string, title: string, note?: string, normal = false) => <Switch title={title} note={note} on={display?.[key] ?? normal} disabled={!display} onChange={(on) => changeDisplay({ [key]: on }, (all) => ["personalization", all])} />;
  const levels = strict.some(([n]) => n === prefs.minimumPositive) ? strict : [...strict, [prefs.minimumPositive, `At least ${prefs.minimumPositive}% positive`] as [number, string]].sort((a, b) => a[0] - b[0]);
  return <>
    <Card title="Look and feel">
      {look("reduceMotion", "Reduce motion", "Turns off sliding and fading.")}
      {look("highContrast", "High contrast", "Stronger text and borders.")}
      {look("announcementBadge", "Show a dot for new announcements", undefined, true)}
      <Row title="Zoom" note="Hold Ctrl and turn the mouse wheel. Ctrl and middle-click goes back to normal."><kbd>Ctrl + wheel</kbd></Row>
    </Card>
    <Card title="Store">
      <Row title="Country" note="Used for prices and top sellers."><select aria-label="Country" value={prefs.region} onChange={(e) => save({ region: e.target.value })}>{[...new Set([prefs.region, ...regions])].map((code) => [code, regionName(code)]).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></Row>
      <Row title="Games to show" note="Games with few reviews, and the charts, always show everything."><select aria-label="Games to show" value={prefs.minimumPositive} onChange={(e) => save({ minimumPositive: Number(e.target.value) })}>{levels.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select></Row>
    </Card>
    <Card title="Hearth mode" note="Ember on your TV, made for a controller. F11 opens it at any time.">
      <Switch title="Start in Hearth mode" on={hearth?.hearthOnStart ?? false} disabled={!hearth} onChange={(on) => setMode({ onStart: on })} />
      <Switch title="Interface sounds" on={hearth?.hearthSounds ?? true} disabled={!hearth} onChange={(on) => setMode({ sounds: on })} />
      <Row title={hearth?.hearth ? "Hearth mode is on" : "Try it now"}><button onClick={() => setMode({ on: !hearth?.hearth })}><Icon name="controller" size={16} />{hearth?.hearth ? "Exit Hearth mode" : "Open Hearth mode"}</button></Row>
    </Card>
  </>;
}
function Steam({ snap, call }: { snap: V2Snapshot; call: Call }) {
  const own = snap.state.ownership, [id, setId] = useState(own.steamId || ""), [key, setKey] = useState(""), [found, setFound] = useState(false), [edit, setEdit] = useState(!own.steamId), typed = useRef(Boolean(own.steamId));
  useEffect(() => { if (!own.steamId) void window.ember2.call("steamHint").then((r) => { if (r?.steamId && !typed.current) { setId(r.steamId); setFound(true); } }).catch(() => {}); }, []);
  useEffect(() => { setEdit(!own.steamId); }, [own.steamId]);
  const link = id.trim().match(/7656119\d{10}/)?.[0] || id.trim();
  return <>
    {own.steamId && <section className="settings-card steam-state"><Icon name="steam" size={34} /><div><strong>Steam is connected</strong><small>{own.ids.length.toLocaleString()} games owned{own.updated ? " · checked " + new Date(own.updated).toLocaleDateString(undefined, { dateStyle: "medium" }) : ""}</small></div><div className="actions"><button disabled={snap.busy} onClick={() => void call("syncSteam")}><Icon name="refresh" size={16} />Refresh</button><button onClick={() => setEdit(!edit)}>{edit ? "Close" : "Change"}</button><button className="danger" onClick={() => void call("disconnectSteam")}>Disconnect</button></div></section>}
    {own.error && <p className="alert" role="alert">{own.error}</p>}
    {edit && <Card title={own.steamId ? "Change account or key" : "Connect Steam"} note="Shows every game you own, with playtime and achievements. Ember never asks for your Steam password.">
      <form className="steam-steps" onSubmit={(e) => { e.preventDefault(); void call("connectSteam", { steamId: link, key: key.trim() }).then(() => setKey("")); }}>
        <div><b>1</b><label><strong>Your Steam ID</strong><small>{found ? "Found on this computer." : "A 17-digit number, or paste your profile link if it has one."}</small><input aria-label="Steam ID" value={id} onChange={(e) => { typed.current = true; setFound(false); setId(e.target.value); }} placeholder="7656119…" required /></label></div>
        <div><b>2</b><label><strong>Your Steam key</strong><small>Steam gives you one for free. Any domain name works. It's stored encrypted on this computer.</small><span><input aria-label="Steam Web API key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required /><button type="button" onClick={() => void call("steamKeyPage")}>Get my key<Icon name="external" size={15} /></button></span></label></div>
        <button className="primary">Connect Steam</button>
      </form>
    </Card>}
  </>;
}
function Downloads({ snap, prefs, save, call, report }: { snap: V2Snapshot; prefs: Preferences; save: (change: Partial<Preferences>) => void; call: Call; report: (text: string) => void }) {
  const [display, change] = useSettings<Record<string, boolean>>("displaySettings", report), [index, setIndex] = useState(prefs.catalogUrl);
  const notify = (key: string, title: string) => <Switch title={title} on={display?.[key] ?? false} disabled={!display} onChange={(on) => change({ [key]: on }, (all) => ["personalization", all])} />;
  return <>
    <Card title="Downloads">
      <Row title="Downloads at the same time"><div className="segmented words" role="group" aria-label="Downloads at the same time">{[1, 2, 3, 4].map((n) => <button key={n} aria-pressed={prefs.concurrency === n} onClick={() => save({ concurrency: n })}>{n}</button>)}</div></Row>
      <Switch title="Continue unfinished downloads when Ember opens" note="Downloads you paused stay paused." on={prefs.resumeDownloads !== false} onChange={(on) => save({ resumeDownloads: on })} />
      {notify("notifyDownloads", "Tell me when a download finishes")}
      {notify("notifyErrors", "Tell me when a download fails")}
    </Card>
    <StorageManager />
    <details className="settings-card more-settings"><summary><strong>Download sources</strong><small>{snap.state.sources.length ? `${snap.state.sources.length} added` : "None added"}</small></summary>
      <SourceSettings sources={snap.state.sources} call={call} />
      <form className="settings-panel" onSubmit={(e) => { e.preventDefault(); save({ catalogUrl: index.trim() }); }}><h2>Custom game list</h2><p>An HTTPS address to search instead of the Steam store. Most people leave this empty.</p><div className="inline-form"><input aria-label="Custom game list" placeholder="https://" value={index} onChange={(e) => setIndex(e.target.value)} /><button disabled={index.trim() === prefs.catalogUrl}>Save</button></div></form>
    </details>
  </>;
}
const placeNames: Record<PopupPosition, string> = { "top-left": "Top left", top: "Top center", "top-right": "Top right", "bottom-left": "Bottom left", bottom: "Bottom center", "bottom-right": "Bottom right" };
function Achievements({ report }: { report: (text: string) => void }) {
  const [value, change] = useSettings<AchievementSettings>("achievementSettings", report);
  const set = (next: Partial<AchievementSettings>) => change(next, (all) => ["achievementSettings", all]);
  const preview = (kind: string) => { report(""); void window.ember2.call("achievementTest", { kind }).catch((e) => report(cleanError(e))); };
  return <>
    <Card title="Achievement pop-ups">
      <Switch title="Show achievement pop-ups" note="Over your game, also in fullscreen, while Ember is open or in the tray." on={value?.popups ?? true} disabled={!value} onChange={(on) => set({ popups: on })} />
      <Switch title="Play a sound" note="Each difficulty has its own." on={value?.sound ?? true} disabled={!value} onChange={(on) => set({ sound: on })} />
      <Row title="Where they appear" note={value && placeNames[value.position]}><div className="screen-picker" role="radiogroup" aria-label="Where pop-ups appear">{(Object.keys(placeNames) as PopupPosition[]).filter((p) => popupPositions.includes(p)).map((p) => <button key={p} role="radio" aria-checked={value?.position === p} aria-label={placeNames[p]} title={placeNames[p]} disabled={!value} onClick={() => set({ position: p })} />)}</div></Row>
    </Card>
    <Card title="Try one"><div className="actions preview-row">
      {(["easy", "medium", "hard", "veryhard", "brutal"] as const).map((kind) => <button key={kind} onClick={() => preview(kind)}><span className={"tier tier-" + kind}>{({ easy: "Easy", medium: "Medium", hard: "Hard", veryhard: "Very hard", brutal: "Brutal" })[kind]}</span></button>)}
      <button onClick={() => preview("everflame")}><Icon name="flame" size={16} />Everflame</button>
    </div></Card>
  </>;
}
function Friends({ report }: { report: (text: string) => void }) {
  const [value, change] = useSettings<SocialSettings>("socialSettings", report, {});
  const set = (next: Partial<SocialSettings>) => change(next, () => ["socialSettings", next]);
  return <Card title="Friends and invites">
    <Switch title="Show friends what I'm playing" on={value?.shareGame ?? true} disabled={!value} onChange={(on) => set({ shareGame: on })} />
    <Switch title="Notify me about messages and requests" note="Only while Ember isn't in front." on={value?.notifyMessages ?? true} disabled={!value} onChange={(on) => set({ notifyMessages: on })} />
    <Switch title="Remind me of the invite shortcut" note="When you enter a lobby." on={value?.inviteTips ?? true} disabled={!value} onChange={(on) => set({ inviteTips: on })} />
    <Row title="Invite shortcut" note="Opens your friends list while you play."><select aria-label="Invite shortcut" disabled={!value} value={value?.inviteKey ?? inviteKeys[0]} onChange={(e) => set({ inviteKey: e.target.value })}>{inviteKeys.map((key) => <option key={key}>{key}</option>)}</select></Row>
  </Card>;
}
function AboutEmber({ snap, call }: { snap: V2Snapshot; call: Call }) {
  const update = snap.launcherUpdate;
  return <>
    <section className="settings-card about-ember"><img src="./launcher.png" alt="" /><div><strong>Ember {update?.currentVersion}</strong><small>{update?.supported ? (update.release ? "An update is ready." : "Checks for updates by itself.") : update?.reason}</small></div>
      {update && <button disabled={!update.supported || ["checking", "downloading", "downloaded", "installing"].includes(update.phase)} onClick={() => void call("checkLauncherUpdate")}>{update.phase === "checking" ? "Checking…" : "Check for updates"}</button>}</section>
    {update?.error && <p className="alert" role="alert">{update.error}</p>}
    <Card title="On this computer"><Row title="Ember's data" note={<code>{snap.dataPath}</code>}><span /></Row>
      <Row title="Games it can run" note={snap.platform === "darwin" ? "Native macOS games. Some Intel games need Rosetta." : "Windows games. Steam installs and signs in to Steam games."}><span /></Row></Card>
  </>;
}
export function SettingsPage({ snap, call, hearth }: { snap: V2Snapshot; call: Call; hearth: boolean }) {
  const [tab, setTab] = useState(lastTab), [message, setMessage] = useState(""), [prefs, setPrefs] = useState(snap.state.preferences);
  // Quick changes wait for each other, so none overwrites another.
  const newest = useRef(prefs), queue = useRef<Promise<unknown>>(Promise.resolve());
  const save = (change: Partial<Preferences>) => {
    const old = newest.current, next = { ...old, ...change };
    newest.current = next; setPrefs(next); setMessage("");
    queue.current = queue.current.then(() => window.ember2.call("preferences", next)).catch((e) => { newest.current = { ...newest.current, ...Object.fromEntries(Object.keys(change).map((k) => [k, (old as any)[k]])) }; setPrefs(newest.current); setMessage(cleanError(e)); });
  };
  const pick = (next: SettingsTab) => { lastTab = next; setMessage(""); setTab(next); };
  return (
    <div className="settings-page">
      <div className="store-bar"><h1>Settings</h1><span className="muted settings-saved">Changes save by themselves.</span></div>
      <div className="settings-layout">
        <nav className={hearth ? "hearth-tabs filters" : "settings-tabs"} role="tablist" aria-label="Settings sections" data-nav-tabs="">{tabs.map(([id, label, icon]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => pick(id)}>{!hearth && <Icon name={icon} />}{label}</button>)}</nav>
        <div className="settings-body" role="tabpanel" key={tab}>
          {message && <p className="alert" role="alert">{message}</p>}
          {tab === "general" ? <General prefs={prefs} save={save} report={setMessage} />
            : tab === "steam" ? <Steam snap={snap} call={call} />
              : tab === "downloads" ? <Downloads snap={snap} prefs={prefs} save={save} call={call} report={setMessage} />
                : tab === "achievements" ? <Achievements report={setMessage} />
                  : tab === "friends" ? <Friends report={setMessage} />
                    : tab === "backups" ? <><CloudLibrary /><SaveProtection games={snap.games} /></>
                      : <AboutEmber snap={snap} call={call} />}
        </div>
      </div>
    </div>
  );
}
