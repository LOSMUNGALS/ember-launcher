import React, { useCallback, useEffect, useRef, useState } from "react";
import { Layer } from "./Hearth";
import { accentVars } from "./profile-colors";
export { accentVars, profileTheme, validAccent } from "./profile-colors";
import type { FriendsState, Person, Presence, Relation, SocialEvent } from "./social-types";

export const cleanError = (error: unknown) => {
  const text = String(error).replace(/^Error:.*?Error: /, "").replace(/^Error: /, "");
  // An account service from before this feature answers every social request this way.
  return text === "Not found." ? "Profiles and friends aren't available on this Ember account service yet. They will appear here once it has been updated." : text;
};
export async function social<T = any>(action: string, body?: unknown): Promise<T> {
  try { return await window.ember2.call("social", { action, body }); } catch (e) { throw Error(cleanError(e)); }
}
export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
export const playtime = (minutes: number) => (minutes >= 60 ? (minutes / 60).toLocaleString(undefined, { maximumFractionDigits: minutes < 6000 ? 1 : 0 }) + " h" : Math.round(minutes) + " min");
export const steamArt = (appId: string, file: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/${file}`;
export const presenceText = (presence: Presence | null) => (!presence ? "Offline" : presence.game ? "Playing " + presence.game.name : presence.away ? "Away" : "Online");
export const presenceKey = (presence: Presence | null) => (!presence ? "offline" : presence.game ? "playing" : presence.away ? "away" : "online");

/* Pictures -------------------------------------------------------------- */
const images = new Map<string, Promise<string | null>>(), waiting: (() => void)[] = [];
let loading = 0;
// A few at a time, so a long user list doesn't hold up everything else.
async function slot<T>(work: () => Promise<T>) {
  if (loading >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  loading++;
  try { return await work(); } finally { loading--; waiting.shift()?.(); }
}
export function useImage(id: number, kind: "avatar" | "banner", version: number) {
  const key = `${kind}:${id}:${version}`, [found, setFound] = useState<{ key: string; data: string | null }>();
  useEffect(() => {
    if (!version) return;
    let live = true;
    if (!images.has(key)) {
      images.set(key, slot(() => social("image", { id, kind })).then((r) => r.data as string | null).catch(() => { images.delete(key); return null; }));
      if (images.size > 200) images.delete(images.keys().next().value!);
    }
    void images.get(key)!.then((data) => { if (live) setFound({ key, data }); });
    return () => { live = false; };
  }, [key]);
  return version && found?.key === key ? found.data : null;
}
export function Avatar({ person, size = 40, presence, image }: { person: Pick<Person, "id" | "name" | "avatar" | "accent">; size?: number; presence?: Presence | null; image?: string | null }) {
  const saved = useImage(person.id, "avatar", image === undefined ? person.avatar : 0), source = image === undefined ? saved : image;
  return (
    <span className="user-avatar" style={{ "--size": size + "px", ...(person.accent ? accentVars(person.accent) : {}) } as React.CSSProperties} aria-hidden="true">
      {source ? <img src={source} alt="" /> : <span>{person.name.slice(0, 1).toUpperCase()}</span>}
      {presence !== undefined && <i className={"presence " + presenceKey(presence)} />}
    </span>
  );
}
const readUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(Error("This file could not be read."));
  reader.readAsDataURL(blob);
});
export const base64 = async (blob: Blob) => (await readUrl(blob)).split(",")[1] || "";
export const pictureTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Resizes a picture until it fits, cropping to the exact shape when asked. */
export async function fitImage(file: File, { width, height, crop, limit }: { width: number; height: number; crop?: boolean; limit: number }): Promise<Blob> {
  if (!pictureTypes.includes(file.type)) throw Error("Use a PNG, JPEG, WebP or GIF image.");
  if (file.size > 20 * 1024 * 1024) throw Error("Use an image up to 20 MB.");
  if (file.type === "image/gif") {
    if (file.size > limit) throw Error(`GIFs can be up to ${Math.round(limit / 1024)} KB.`);
    return file;
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw Error("This image could not be opened."); });
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw Error("This image is too large. Use one under 50 megapixels.");
    const scale = Math.min(1, (crop ? Math.max : Math.min)(width / bitmap.width, height / bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = crop ? width : Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = crop ? height : Math.max(1, Math.round(bitmap.height * scale));
    const cover = crop ? Math.max(width / bitmap.width, height / bitmap.height) : scale;
    const w = bitmap.width * cover, h = bitmap.height * cover;
    canvas.getContext("2d")!.drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    for (const quality of [0.9, 0.78, 0.6, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob && blob.size <= limit) return blob;
    }
  } finally { bitmap.close(); }
  throw Error("This image is too detailed to fit. Try a smaller one.");
}
export const dataUrl = readUrl;

/* Friends ---------------------------------------------------------------- */
export interface SocialState { data?: FriendsState; error: string; version: number; typing: number[]; reload: () => Promise<void>; markRead: (id: number) => void }
export function useSocial(): SocialState {
  const [data, setData] = useState<FriendsState>(), [error, setError] = useState(""), [version, setVersion] = useState(0), [typing, setTyping] = useState<number[]>([]);
  const request = useRef(0), timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const reload = useCallback(async () => {
    const current = ++request.current;
    try { const next = await social<FriendsState>("friends", {}); if (current === request.current) { setData(next); setError(""); } }
    catch (e) { if (current === request.current) setError(cleanError(e)); }
    setVersion((n) => n + 1);
  }, []);
  const stopTyping = (id: number) => { clearTimeout(timers.current.get(id)); timers.current.delete(id); setTyping((old) => old.filter((n) => n !== id)); };
  useEffect(() => {
    void reload();
    const patch = (id: number, change: (friend: FriendsState["friends"][number]) => Partial<FriendsState["friends"][number]>) =>
      setData((old) => old && { ...old, friends: old.friends.map((f) => (f.id === id ? { ...f, ...change(f) } : f)) });
    const off = window.ember2.onSocial((event: SocialEvent) => {
      if (event.type === "presence") patch(event.id, () => ({ presence: event.presence }));
      else if (event.type === "message") {
        const incoming = event.message.sender === event.with;
        patch(event.with, (f) => ({ lastMessage: event.message.created, unread: f.unread + (incoming ? 1 : 0) }));
        if (incoming) stopTyping(event.with);
      } else if (event.type === "typing") {
        clearTimeout(timers.current.get(event.from));
        timers.current.set(event.from, setTimeout(() => stopTyping(event.from), 4500));
        setTyping((old) => (old.includes(event.from) ? old : [...old, event.from]));
      } else if (["friends", "reset", "request", "accepted"].includes(event.type)) void reload();
    });
    return () => { off(); request.current++; for (const timer of timers.current.values()) clearTimeout(timer); };
  }, [reload]);
  const markRead = useCallback((id: number) => setData((old) => (old?.friends.some((f) => f.id === id && f.unread) ? { ...old, friends: old.friends.map((f) => (f.id === id ? { ...f, unread: 0 } : f)) } : old)), []);
  return { data, error, version, typing, reload, markRead };
}
export function Confirm({ title, detail, action, onAnswer }: { title: string; detail: string; action: string; onAnswer: (yes: boolean) => void }) {
  return (
    <Layer label={title} className="hearth-question social-confirm" role="alertdialog" onClose={() => onAnswer(false)}>
      <h2>{title}</h2><p>{detail}</p>
      <div className="actions"><button data-autofocus="" onClick={() => onAnswer(false)}>Cancel</button><button className="danger" onClick={() => onAnswer(true)}>{action}</button></div>
    </Layer>
  );
}
/** Friend, chat and block buttons that always match the current relationship. */
export function PersonActions({ person, relation, onChange, onChat, compact }: { person: Pick<Person, "id" | "name">; relation: Relation; onChange: (relation: Relation) => void; onChat: (id: number) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [asking, setAsking] = useState<"remove" | "block">();
  const act = async (action: string) => {
    setBusy(true); setError("");
    try { onChange((await social(action, { id: person.id })).relation); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); }
  };
  if (relation === "self") return null;
  return (
    <div className="actions person-actions">
      {relation === "none" && <button className="primary" disabled={busy} onClick={() => void act("request")}>Add friend</button>}
      {relation === "outgoing" && <><span className="pill">Request pending</span><button className="ghost" disabled={busy} onClick={() => void act("remove")}>Cancel</button></>}
      {relation === "incoming" && <><button className="primary" disabled={busy} onClick={() => void act("accept")}>Accept</button><button disabled={busy} onClick={() => void act("remove")}>Decline</button></>}
      {relation === "friend" && <><button className="primary" onClick={() => onChat(person.id)}>Chat</button><button disabled={busy} onClick={() => setAsking("remove")}>Remove friend</button></>}
      {!compact && <button className="ghost danger" disabled={busy} onClick={() => setAsking("block")}>Block</button>}
      {error && <small className="error-text" role="alert">{error}</small>}
      {asking && <Confirm title={asking === "block" ? `Block ${person.name}?` : `Remove ${person.name}?`} action={asking === "block" ? "Block" : "Remove friend"}
        detail={asking === "block" ? "You won't see each other in Ember, and neither of you can send messages or requests." : "You'll need to send a new request to chat again."}
        onAnswer={(yes) => { setAsking(undefined); if (yes) void act(asking); }} />}
    </div>
  );
}
