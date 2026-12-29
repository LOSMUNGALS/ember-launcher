import React, { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { Avatar, PersonActions, cleanError, presenceKey, presenceText, social, type SocialState } from "./people";
import { inviteKeys, type CurrentGame, type Person, type Relation, type SocialSettings, type UserRow } from "./social-types";

interface Shared { state: SocialState; onProfile: (id: number) => void; onChat: (id: number) => void }
function PersonRow({ person, relation, detail, onProfile, onChat, onChange, children }: { person: Person; relation: Relation; detail?: React.ReactNode; onProfile: (id: number) => void; onChat: (id: number) => void; onChange: (relation: Relation) => void; children?: React.ReactNode }) {
  return (
    <li className="person-row" data-nav-id={person.id}>
      <button className="person" onClick={() => onProfile(person.id)} aria-label={`View ${person.name}'s profile`}>
        <Avatar person={person} size={44} /><span><strong>{person.name}</strong><small>{detail || (person.role === "admin" ? "Administrator" : "")}</small></span>
      </button>
      {children || <PersonActions compact person={person} relation={relation} onChat={onChat} onChange={onChange} />}
    </li>
  );
}
function Find({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <label className="search people-search"><Icon name="search" size={16} /><input type="search" aria-label={label} placeholder={label} maxLength={100} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
export function UsersPage({ state, onProfile, onChat }: Shared) {
  const [users, setUsers] = useState<UserRow[]>(), [more, setMore] = useState(false), [search, setSearch] = useState(""), [query, setQuery] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), request = useRef(0);
  const load = async (offset = 0) => {
    const current = ++request.current;
    setBusy(true);
    try {
      const result = await social("users", { query, offset });
      if (current !== request.current) return;
      setUsers((old) => (offset ? [...new Map([...(old || []), ...result.users].map((u: UserRow) => [u.id, u])).values()] : result.users)); setMore(result.more); setError("");
    } catch (e) { if (current === request.current) setError(cleanError(e)); } finally { if (current === request.current) setBusy(false); }
  };
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { void load(); return () => { request.current++; }; }, [query]);
  // Requests can be answered while this list is open; keep every button truthful.
  const data = state.data, relation = (user: UserRow): Relation => (!data || user.relation === "self" ? user.relation : data.friends.some((f) => f.id === user.id) ? "friend" : data.incoming.some((f) => f.id === user.id) ? "incoming" : data.outgoing.some((f) => f.id === user.id) ? "outgoing" : "none");
  const shown = users?.filter((u) => !data?.blocked.some((b) => b.id === u.id));
  return (
    <>
      <div className="page-heading"><div><h1>Users</h1><p className="muted">Everyone with an Ember account.</p></div><Find label="Search users" value={search} onChange={setSearch} /></div>
      {error ? <div className="empty large"><Icon name="users" size={30} /><p role="alert">{error}</p><button onClick={() => { void load(); void state.reload(); }}>Try again</button></div>
        : !shown ? <p className="muted" role="status">Loading users…</p>
          : <><ul className="people">{shown.map((user) => <PersonRow key={user.id} person={user} relation={relation(user)} detail={user.relation === "self" ? "This is you" : undefined} onProfile={onProfile} onChat={onChat} onChange={() => void state.reload()} />)}</ul>
            {!shown.length && <p className="empty">No one matches “{query}”.</p>}{more && <button className="load-more" disabled={busy} onClick={() => void load(users!.length)}>Show more</button>}</>}
    </>
  );
}
const tabs = ["Friends", "Requests", "Blocked"] as const;
export function FriendsPage({ state, onProfile, onChat, onUsers }: Shared & { onUsers: () => void }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Friends"), [search, setSearch] = useState(""), [error, setError] = useState(""), [game, setGame] = useState<CurrentGame>();
  useEffect(() => {
    let live = true;
    const check = () => void window.ember2.call("currentGame").then((value) => { if (live) setGame(value); }).catch(() => {});
    check();
    const timer = setInterval(check, 5000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  const data = state.data, order = { playing: 0, online: 1, away: 2, offline: 3 } as Record<string, number>;
  const matches = (person: Person) => person.name.toLowerCase().includes(search.trim().toLowerCase());
  const friends = (data?.friends || []).filter(matches).sort((a, b) => order[presenceKey(a.presence)] - order[presenceKey(b.presence)] || a.name.localeCompare(b.name));
  const online = friends.filter((f) => f.presence), offline = friends.filter((f) => !f.presence), counts = { Friends: data?.friends.length, Requests: data?.incoming.length, Blocked: data?.blocked.length };
  const row = (person: Person, relation: Relation, detail?: React.ReactNode) => <PersonRow key={person.id} person={person} relation={relation} detail={detail} onProfile={onProfile} onChat={onChat} onChange={() => void state.reload()} />;
  const friendRow = (f: (typeof friends)[number]) => (
    <li key={f.id} className="person-row" data-nav-id={f.id}>
      <button className="person" onClick={() => onProfile(f.id)} aria-label={`View ${f.name}'s profile`}><Avatar person={f} size={44} presence={f.presence} /><span><strong>{f.name}</strong><small className={presenceKey(f.presence)}>{presenceText(f.presence)}</small></span></button>
      {f.unread > 0 && <em className="count" title="Unread messages">{f.unread}</em>}
      <PersonActions compact person={f} relation="friend" onChat={onChat} onChange={() => void state.reload()} />
    </li>);
  const unblock = async (id: number) => { setError(""); try { await social("unblock", { id }); await state.reload(); } catch (e) { setError(cleanError(e)); } };
  return (
    <>
      <div className="page-heading"><div><h1>Friends</h1><p className="muted">{data ? `${data.friends.filter((f) => f.presence).length} online` : "\u00a0"}</p></div>{tab === "Friends" && Boolean(data?.friends.length) && <Find label="Search friends" value={search} onChange={setSearch} />}</div>
      {(error || (state.error && data)) && <p className="alert" role="alert">{error || state.error}</p>}
      {game?.appId && Boolean(data?.friends.length) && <div className="notice"><span>You're playing <strong>{game.name}</strong>.</span><button className="primary" onClick={() => void window.ember2.call("openInvites").catch((e) => setError(cleanError(e)))}>Invite friends</button></div>}
      {!data ? <div className="empty large"><Icon name="friends" size={30} /><p role={state.error ? "alert" : "status"}>{state.error || "Loading friends…"}</p>{state.error && <button onClick={() => void state.reload()}>Try again</button>}</div> : (
        <div className="friends-layout">
          <div className="side-tabs" role="tablist" aria-orientation="vertical" data-nav-tabs="">{tabs.map((name) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}{name === "Requests" && counts.Requests ? <em className="count">{counts.Requests}</em> : <small>{counts[name] || ""}</small>}</button>)}</div>
          <div role="tabpanel" aria-label={tab} data-page={"friends-" + tab}>
            {tab === "Friends" && (friends.length ? <>
              {online.length > 0 && <><h2>Online</h2><ul className="people">{online.map(friendRow)}</ul></>}
              {offline.length > 0 && <><h2>Offline</h2><ul className="people">{offline.map(friendRow)}</ul></>}
            </> : <div className="empty large"><Icon name="friends" size={30} /><p>{search ? "No friends match." : "You haven't added anyone yet. Find people you know in Users."}</p>{!search && <button className="primary" onClick={onUsers}>Browse users</button>}</div>)}
            {tab === "Requests" && <>
              <h2>Received</h2>{data.incoming.length ? <ul className="people">{data.incoming.map((p) => row(p, "incoming", "Wants to be friends"))}</ul> : <p className="muted">No requests waiting for you.</p>}
              <h2>Sent</h2>{data.outgoing.length ? <ul className="people">{data.outgoing.map((p) => row(p, "outgoing", "Waiting for them to accept"))}</ul> : <p className="muted">Nothing pending.</p>}
            </>}
            {tab === "Blocked" && (data.blocked.length ? <ul className="people">{data.blocked.map((p) => <li key={p.id} className="person-row" data-nav-id={p.id}><span className="person"><Avatar person={p} size={44} /><span><strong>{p.name}</strong></span></span><button onClick={() => void unblock(p.id)}>Unblock</button></li>)}</ul> : <p className="muted">You haven't blocked anyone. You can block someone from their profile.</p>)}
          </div>
        </div>
      )}
    </>
  );
}
export function SocialPreferences() {
  const [value, setValue] = useState<SocialSettings>(), [error, setError] = useState("");
  useEffect(() => { void window.ember2.call("socialSettings", {}).then(setValue).catch((e) => setError(cleanError(e))); }, []);
  const change = (next: Partial<SocialSettings>) => { setError(""); void window.ember2.call("socialSettings", next).then(setValue).catch((e) => setError(cleanError(e))); };
  const check = (key: "shareGame" | "notifyMessages" | "inviteTips", label: string) => <label className="check"><input type="checkbox" disabled={!value} checked={value?.[key] ?? true} onChange={(e) => change({ [key]: e.target.checked })} /> {label}</label>;
  return (
    <section className="settings-panel"><h2>Friends and invites</h2>
      <p>While a Steam game runs, a shortcut opens a list of online friends to invite. Connect your Steam account above so invites can lead straight into your lobby. Games in exclusive fullscreen may hide the list.</p>
      {check("shareGame", "Show friends what I'm playing")}{check("notifyMessages", "Notify me about messages and requests when Ember isn't in front")}{check("inviteTips", "Remind me of the shortcut when I enter a lobby")}
      <label className="popup-position">Invite shortcut<select disabled={!value} value={value?.inviteKey ?? inviteKeys[0]} onChange={(e) => change({ inviteKey: e.target.value })}>{inviteKeys.map((key) => <option key={key}>{key}</option>)}</select></label>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
