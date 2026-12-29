import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GameCover } from "./GameCover";
import { Layer } from "./Hearth";
import { Icon } from "./icons";
import { useSteamArt } from "./steam-art";
import { Avatar, base64, cleanError, fitImage, pictureTypes, presenceKey, presenceText, social, steamArt, type SocialState } from "./people";
import type { ChatMessage, FileMeta, Friend, GameInvite, SocialEvent } from "./social-types";

const FILE_LIMIT = 2 * 1024 * 1024, VOICE_LIMIT = 120;
const emoji = ["😀", "😄", "😂", "🤣", "😊", "😉", "😍", "😘", "😎", "🤩", "🥳", "😇", "🙂", "🙃", "😏", "😅", "😬", "🤔", "🤨", "😐", "🙄", "😴", "🤤", "😮", "😱", "🥶", "🥵", "😢", "😭", "😤", "😡", "🤬", "🤯", "💀", "👻", "🤡", "👍", "👎", "👌", "✌️", "🤞", "🤘", "👏", "🙌", "🙏", "💪", "🫡", "👀", "❤️", "🧡", "💛", "💚", "💙", "💜", "💔", "💯", "🔥", "✨", "🎉", "🏆", "🎮", "🕹️", "🎯", "⚔️", "🛡️", "🏹", "💣", "🚀", "🍕", "☕", "🍺", "⏰"];
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const size = (bytes: number) => (bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB");
const dayName = (ms: number) => {
  const d = new Date(ms), today = new Date(), days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};
const bytes = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
/** Unsent text survives switching between chats. */
const drafts = new Map<string, string>();

function Picture({ id, meta }: { id: number; meta: FileMeta }) {
  const [source, setSource] = useState(""), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void social("file", { id }).then((file) => { if (live) setSource(`data:${meta.image};base64,${file.data}`); }).catch((e) => { if (live) setError(cleanError(e)); });
    return () => { live = false; };
  }, [id]);
  return source ? <img className="chat-picture" src={source} alt={meta.name} /> : <small className="muted">{error || "Loading picture…"}</small>;
}
function Voice({ id, meta }: { id: number; meta: FileMeta }) {
  const audio = useRef<HTMLAudioElement | undefined>(undefined), url = useRef(""), [playing, setPlaying] = useState(false), [at, setAt] = useState(0), [error, setError] = useState(""), live = useRef(true);
  const seconds = meta.seconds || 1;
  useEffect(() => { live.current = true; return () => { live.current = false; audio.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); }; }, []);
  const toggle = async () => {
    setError("");
    try {
      if (!audio.current) {
        const file = await social("file", { id });
        if (!live.current) return;
        url.current = URL.createObjectURL(new Blob([bytes(file.data)], { type: "audio/webm" }));
        const element = audio.current = new Audio(url.current);
        element.ontimeupdate = () => setAt(element.currentTime);
        element.onended = () => { setPlaying(false); setAt(0); };
        element.onpause = () => setPlaying(false);
        element.onplay = () => setPlaying(true);
      }
      if (playing) audio.current.pause(); else await audio.current.play();
    } catch (e) { setError(cleanError(e)); }
  };
  return (
    <div className="chat-voice">
      <button className="icon-button" aria-label={playing ? "Pause voice message" : "Play voice message"} onClick={() => void toggle()}><Icon name={playing ? "pause" : "play"} /></button>
      <span className="share-bar"><i style={{ width: Math.min(100, (at / seconds) * 100) + "%" }} /></span><small>{length(playing || at ? at : seconds)}</small>
      {error && <small className="error-text">{error}</small>}
    </div>
  );
}
function Invite({ invite, mine, name }: { invite: GameInvite; mine: boolean; name: string }) {
  const [status, setStatus] = useState(""), direct = Boolean(invite.lobby || invite.server), art = useSteamArt(invite.appId);
  const join = async () => {
    setStatus("Opening " + invite.name + "…");
    try { await window.ember2.call("joinInvite", { invite }); setTimeout(() => setStatus(""), 8000); } catch (e) { setStatus(cleanError(e)); }
  };
  return (
    <div className="chat-invite">
      <span className="invite-art">{art && <GameCover sources={[art.header, steamArt(invite.appId, "header.jpg")]} title={invite.name} />}</span>
      <div><p>{mine ? `You invited ${name} to play` : `${name} invited you to play`}</p><strong>{invite.name}</strong>
        {!mine && <><button className="primary" onClick={() => void join()}><Icon name="play" size={15} />Play Game</button><small>{status || (direct ? "Takes you straight into the lobby." : "Opens the game. There was no open lobby to join.")}</small></>}</div>
    </div>
  );
}
function Message({ message, mine, name, onDelete }: { message: ChatMessage; mine: boolean; name: string; onDelete: () => void }) {
  const [note, setNote] = useState("");
  const save = async () => { setNote("Saving…"); try { const result = await window.ember2.call("saveChatFile", { id: message.id }); setNote(result?.saved ? "Saved" : ""); } catch (e) { setNote(cleanError(e)); } };
  const big = message.kind === "text" && /^(?:\p{Extended_Pictographic}[\u{fe0f}\u{1f3fb}-\u{1f3ff}]?){1,3}$/u.test(message.body);
  return (
    <li className={"chat-message " + (mine ? "mine" : "theirs") + (big ? " big" : "") + " kind-" + message.kind} data-nav-id={message.id}>
      <div className="bubble">
        {message.kind === "text" ? <p>{message.body}</p> : message.kind === "invite" ? <Invite invite={message.meta} mine={mine} name={name} /> : message.kind === "voice" ? <Voice id={message.id} meta={message.meta} />
          : <>{message.meta.image && <Picture id={message.id} meta={message.meta} />}<button className="chat-file" onClick={() => void save()} title="Save this file"><Icon name="download" size={16} /><span>{message.meta.name}</span><small>{note || size(message.meta.size)}</small></button></>}
      </div>
      <span className="message-side"><time title={new Date(message.created).toLocaleString()}>{clock(message.created)}</time>{mine && <button className="icon-button" aria-label="Delete message" title="Delete for both of you" onClick={onDelete}><Icon name="trash" size={14} /></button>}</span>
    </li>
  );
}
function Recorder({ onSend, onCancel }: { onSend: (blob: Blob, seconds: number) => void; onCancel: (error?: string) => void }) {
  const [seconds, setSeconds] = useState(0), recorder = useRef<MediaRecorder | undefined>(undefined), started = useRef(0), send = useRef(false);
  const finish = (keep: boolean) => { send.current = keep; if (recorder.current?.state === "recording") recorder.current.stop(); else if (!keep) onCancel(); };
  useEffect(() => {
    let live = true, stream: MediaStream | undefined, timer: ReturnType<typeof setInterval>;
    void navigator.mediaDevices.getUserMedia({ audio: true }).then((value) => {
      stream = value;
      if (!live) return value.getTracks().forEach((track) => track.stop());
      const chunks: Blob[] = [], media = new MediaRecorder(value, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 32000 });
      recorder.current = media;
      media.ondataavailable = (event) => chunks.push(event.data);
      media.onstop = () => {
        const took = (performance.now() - started.current) / 1000;
        value.getTracks().forEach((track) => track.stop());
        if (!live) return;
        if (send.current && took >= 0.5) onSend(new Blob(chunks, { type: "audio/webm" }), took); else onCancel(send.current ? "Hold on a little longer to record a voice message." : undefined);
      };
      media.start();
      started.current = performance.now();
      timer = setInterval(() => { const now = (performance.now() - started.current) / 1000; setSeconds(now); if (now >= VOICE_LIMIT) finish(true); }, 200);
    }).catch(() => { if (live) onCancel("Ember couldn't use a microphone. Check that one is connected and allowed in your system's privacy settings."); });
    return () => { live = false; clearInterval(timer); if (recorder.current?.state === "recording") recorder.current.stop(); stream?.getTracks().forEach((track) => track.stop()); };
  }, []);
  return (
    <div className="chat-recording" role="status"><i /><span>Recording {length(seconds)}</span>
      <button type="button" className="ghost" onClick={() => finish(false)}>Cancel</button><button type="button" className="primary" data-autofocus="" onClick={() => finish(true)}><Icon name="send" size={16} />Send</button></div>
  );
}
function Conversation({ friend, me, typing, onRead }: { friend: Friend; me: number; typing: boolean; onRead: (id: number) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>(), [more, setMore] = useState(false), [error, setError] = useState(""), [text, setText] = useState(drafts.get(me + ":" + friend.id) || "");
  const [picker, setPicker] = useState(false), [recording, setRecording] = useState(false), [sending, setSending] = useState("");
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), stick = useRef(true), older = useRef<number | undefined>(undefined), typed = useRef(0), live = useRef(true), read = useRef(0);
  const merge = (next: ChatMessage[]) => setMessages((old) => [...new Map([...(old || []), ...next].map((m) => [m.id, m])).values()].sort((a, b) => a.id - b.id));
  const load = async (before?: number) => {
    try {
      const result = await social("messages", { id: friend.id, before });
      if (!live.current) return;
      if (before) { older.current = list.current ? list.current.scrollHeight - list.current.scrollTop : undefined; merge(result.messages); } else setMessages(result.messages);
      setMore(result.more); setError("");
    } catch (e) { if (live.current) setError(cleanError(e)); }
  };
  useEffect(() => {
    live.current = true;
    void load();
    const off = window.ember2.onSocial((event: SocialEvent) => {
      if (event.type === "reset") void load();
      else if (event.type === "message" && event.with === friend.id) merge([event.message]);
      else if (event.type === "deleted" && event.with === friend.id) setMessages((old) => old?.filter((m) => m.id !== event.id));
    });
    return () => { live.current = false; off(); };
  }, [friend.id]);
  useEffect(() => { drafts.set(me + ":" + friend.id, text); }, [text]);
  const newest = messages?.filter((m) => m.sender === friend.id).at(-1)?.id || 0;
  useEffect(() => {
    const mark = () => {
      if (!newest || !document.hasFocus()) return;
      onRead(friend.id);
      if (read.current < newest) { read.current = newest; void social("read", { id: friend.id, last: newest }).catch(() => { read.current = 0; }); }
    };
    mark();
    window.addEventListener("focus", mark);
    return () => window.removeEventListener("focus", mark);
  }, [newest, friend.unread]);
  useLayoutEffect(() => {
    const view = list.current;
    if (!view) return;
    if (older.current !== undefined) { view.scrollTop = view.scrollHeight - older.current; older.current = undefined; } else if (stick.current) view.scrollTop = view.scrollHeight;
  }, [messages, typing, recording]);
  // Pictures arrive later and push the newest message down.
  const settle = () => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; };
  const deliver = async (body: object, label = "") => {
    setSending(label || "Sending…"); setError(""); stick.current = true;
    try { const { message } = await social("send", { id: friend.id, ...body }); if (live.current) merge([message]); return true; } catch (e) { if (live.current) setError(cleanError(e)); return false; } finally { if (live.current) setSending(""); }
  };
  const submit = async () => { const value = text.trim(); if (!value || sending) return; setText(""); if (!await deliver({ text: value }) && live.current) setText((now) => now || value); };
  const attach = async (file?: File) => {
    if (!file) return;
    try {
      let blob: Blob = file, name = file.name || "picture.png";
      if (file.size > FILE_LIMIT) {
        if (!pictureTypes.includes(file.type)) throw Error("Files can be up to 2 MB.");
        blob = await fitImage(file, { width: 2560, height: 2560, limit: FILE_LIMIT }); name = name.replace(/\.\w+$/, "") + ".webp";
      }
      if (!blob.size) throw Error("This file is empty.");
      await deliver({ kind: "file", file: { name, data: await base64(blob) } }, `Sending ${name}…`);
    } catch (e) { setError(cleanError(e)); }
  };
  const insert = (char: string) => {
    const field = box.current, at = field?.selectionStart ?? text.length, end = field?.selectionEnd ?? at;
    setText(text.slice(0, at) + char + text.slice(end));
    requestAnimationFrame(() => { field?.setSelectionRange(at + char.length, at + char.length); });
  };
  const rows = useMemo(() => messages?.map((message, i) => ({ message, day: i && new Date(messages[i - 1].created).toDateString() === new Date(message.created).toDateString() ? "" : dayName(message.created) })), [messages]);
  return (
    <>
      <div className="chat-list" ref={list} role="log" aria-label={"Messages with " + friend.name} onLoadCapture={settle} onScroll={(e) => { const v = e.currentTarget; stick.current = v.scrollHeight - v.scrollTop - v.clientHeight < 60; }}>
        {more && <button className="link" onClick={() => void load(messages![0].id)}>Show earlier messages</button>}
        {!messages && !error && <p className="muted" role="status">Loading messages…</p>}
        {messages && !messages.length && <p className="chat-empty">This is the start of your chat with {friend.name}.</p>}
        <ul>{rows?.map(({ message, day }) => <React.Fragment key={message.id}>{day && <li className="chat-day"><span>{day}</span></li>}
          <Message message={message} mine={message.sender === me} name={friend.name} onDelete={() => void social("deleteMessage", { id: message.id }).then(() => setMessages((old) => old?.filter((m) => m.id !== message.id))).catch((e) => setError(cleanError(e)))} /></React.Fragment>)}</ul>
        {typing && <p className="chat-typing" role="status">{friend.name} is typing…</p>}
      </div>
      {(error || sending) && <p className={"chat-status" + (error ? " error-text" : "")} role={error ? "alert" : "status"}>{error || sending}</p>}
      {recording ? <Recorder onCancel={(problem) => { setRecording(false); if (problem) setError(problem); }} onSend={(blob, seconds) => { setRecording(false); void base64(blob).then((data) => deliver({ kind: "voice", file: { name: "Voice message.webm", data, seconds } }, "Sending voice message…")); }} /> : (
        <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {picker && <div className="emoji-picker" role="group" aria-label="Emoticons" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setPicker(false); } }}>{emoji.map((char) => <button type="button" key={char} onClick={() => insert(char)}>{char}</button>)}</div>}
          <textarea ref={box} rows={1} aria-label={"Message " + friend.name} placeholder={"Message " + friend.name} maxLength={4000} value={text} autoFocus data-autofocus=""
            onChange={(e) => { setText(e.target.value); if (e.target.value && Date.now() - typed.current > 3000) { typed.current = Date.now(); void social("typing", { id: friend.id }).catch(() => {}); } }}
            onPaste={(e) => { const file = e.clipboardData.files[0]; if (file) { e.preventDefault(); void attach(file); } }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); setPicker(false); void submit(); } }} />
          <div className="chat-tools">
            <button type="button" className="icon-button" aria-label="Emoticons" title="Emoticons" aria-expanded={picker} onClick={() => setPicker(!picker)}><Icon name="smile" /></button>
            <label className="icon-button file-button" title="Attach a file (up to 2 MB)"><Icon name="clip" /><input type="file" aria-label="Attach a file" onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; void attach(file); }} /></label>
            <button type="button" className="icon-button" aria-label="Record a voice message" title="Record a voice message" onClick={() => { setError(""); setPicker(false); setRecording(true); }}><Icon name="mic" /></button>
            <span className="toolbar-spacer" /><button className="primary" aria-label="Send message" disabled={!text.trim() || Boolean(sending)}><Icon name="send" size={16} /></button>
          </div>
        </form>
      )}
    </>
  );
}
/** One small window, with a tab for each open chat. */
export function ChatWindow({ state, me, open, active, hearth, onActive, onClose, onHide, onProfile }: { state: SocialState; me: number; open: number[]; active: number; hearth: boolean; onActive: (id: number) => void; onClose: (id: number) => void; onHide: () => void; onProfile: (id: number) => void }) {
  const friends = open.flatMap((id) => state.data?.friends.find((f) => f.id === id) || []), friend = friends.find((f) => f.id === active) || friends[0];
  if (!friend) return null;
  const body = <>
    <div className="chat-tabs" role="tablist" aria-label="Open chats" data-nav-tabs="">{friends.map((f) => (
      <div key={f.id} className={f.id === friend.id ? "selected" : ""}>
        <button role="tab" aria-selected={f.id === friend.id} onClick={() => onActive(f.id)}><Avatar person={f} size={22} presence={f.presence} /><span>{f.name}</span>{f.id !== friend.id && f.unread > 0 && <em className="count">{f.unread}</em>}</button>
        <button className="icon-button" aria-label={`Close chat with ${f.name}`} title="Close chat" onClick={() => onClose(f.id)}><Icon name="x" size={14} /></button>
      </div>))}</div>
    <header className="chat-head"><button className="ghost" title="View profile" onClick={() => onProfile(friend.id)}><Avatar person={friend} size={34} /><span><strong>{friend.name}</strong><small className={presenceKey(friend.presence)}>{presenceText(friend.presence)}</small></span></button>
      <button className="icon-button" aria-label="Hide chats" title="Hide chats" onClick={onHide}><Icon name="down" /></button></header>
    <Conversation key={friend.id} friend={friend} me={me} typing={state.typing.includes(friend.id)} onRead={state.markRead} />
  </>;
  return hearth ? <Layer label="Chat" className="chat-window in-hearth" onClose={onHide}>{body}</Layer> : <section className="chat-window" aria-label="Chat" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onHide(); } }}>{body}</section>;
}
