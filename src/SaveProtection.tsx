import React, { useRef, useState } from "react";
import { Icon } from "./icons";
import { cleanError } from "./people";
import type { Game } from "./types";
type Version = { id: string; created: string; files: number };
export function SaveProtection({ games }: { games: Game[] }) {
  const [id, setId] = useState(""), [versions, setVersions] = useState<Version[]>([]), [cloud, setCloud] = useState<{ revision: number; updated?: string }>(), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const selected = useRef("");
  const ask = (gameId: string, mode: string, extra: object = {}) => window.ember2.call("saveProtection", { id: gameId, mode, ...extra });
  const refresh = async (gameId: string) => { const result = await ask(gameId, "list"); if (selected.current === gameId) setVersions(result.versions); };
  const status = (gameId: string) => ask(gameId, "cloudStatus").then((r) => { if (selected.current === gameId) setCloud(r); });
  const pick = (value: string) => {
    selected.current = value; setId(value); setVersions([]); setCloud(undefined); setMessage("");
    if (!value) return;
    void refresh(value).catch((e) => { if (selected.current === value) setMessage(cleanError(e)); });
    void status(value).catch(() => { /* Backups on this computer work without the account. */ });
  };
  async function run(mode: string, version?: string) {
    setBusy(true); setMessage("");
    try {
      const r = await ask(id, mode, { version, expectedRevision: cloud?.revision ?? 0 });
      setMessage(r?.message || "Finished.");
      if (mode === "upload") await status(id).catch(() => setCloud(undefined));
    } catch (e) { setMessage(cleanError(e)); } finally { await refresh(id).catch((e) => setMessage(cleanError(e))); setBusy(false); }
  }
  return (
    <section className="settings-panel">
      <h2>Game saves</h2>
      <p>Close the game, then pick the folder where it keeps its saves. Every backup is kept, and restoring one never loses your current saves.</p>
      <select aria-label="Game" value={id} disabled={busy} onChange={(e) => pick(e.target.value)}><option value="">Choose a game</option>{[...games].sort((a, b) => a.name.localeCompare(b.name)).map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}</select>
      {id && <>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => void run("backup")}>Back up save folder…</button>
          <button disabled={busy || !cloud} onClick={() => void run("upload")}><Icon name="cloud" size={16} />{cloud?.revision ? "Update cloud copy…" : "Copy to cloud…"}</button>
          {cloud && cloud.revision > 0 && <button disabled={busy} onClick={() => void run("download")}><Icon name="download" size={16} />Get cloud copy</button>}
        </div>
        <small className="muted">{cloud ? (cloud.revision ? "Cloud copy from " + new Date(cloud.updated!).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "No cloud copy yet") + ". The cloud holds up to 2 MB per game." : "Checking the cloud…"}</small>
        {versions.length > 0 && <ul className="save-list">{versions.map((v) => <li key={v.id}><span>{new Date(v.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}<small>{v.files} {v.files === 1 ? "file" : "files"}</small></span><button disabled={busy} onClick={() => void run("restore", v.id)}>Restore…</button></li>)}</ul>}
      </>}
      {(busy || message) && <p role="status">{busy ? "Working…" : message}</p>}
    </section>
  );
}
