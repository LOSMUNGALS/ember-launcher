import React, { useEffect, useMemo, useRef, useState } from "react";
import { GameCover } from "./GameCover";
import { Icon } from "./icons";
import { steamCoverSources } from "./steam-covers";
import { useSteamArt } from "./steam-art";
import { Avatar, PersonActions, cleanError, dataUrl, fitImage, playtime, plural, presenceKey, presenceText, social, steamArt, useImage, validAccent, type SocialState } from "./people";
import type { PlayedGame, PlayingGame, Profile, ProfileSection, Visibility } from "./social-types";

const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });
const cover = (game: PlayingGame) => <GameCover appId={game.appId} sources={steamCoverSources(game.appId)} title={game.name} />;
const audiences: [Visibility, string][] = [["everyone", "Everyone on Ember"], ["friends", "Friends only"], ["private", "Only me"]];
const swatches: [string, string][] = [["", "Ember orange"], ["#e5484d", "Red"], ["#e54666", "Rose"], ["#8e6cf0", "Violet"], ["#4c8dff", "Blue"], ["#2fb5c4", "Teal"], ["#46a758", "Green"], ["#d9a514", "Gold"], ["#b8b2ab", "Silver"]];

/* Playtime charts -------------------------------------------------------- */
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const back = (days: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - days); return d; };
function useTip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number }>();
  const show = (event: React.PointerEvent) => {
    const mark = (event.target as Element).closest<HTMLElement>("[data-tip]"), box = event.currentTarget.getBoundingClientRect();
    if (!mark) return setTip(undefined);
    const at = mark.getBoundingClientRect();
    setTip({ text: mark.dataset.tip!, x: Math.max(70, Math.min(box.width - 70, at.x + at.width / 2 - box.x)), y: at.y - box.y });
  };
  return { handlers: { onPointerMove: show, onPointerLeave: () => setTip(undefined) }, view: tip && <span className="chart-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span> };
}
function YearCalendar({ days }: { days: Record<string, number> }) {
  const tip = useTip(), today = back(0), weeks = 53, start = back(today.getDay() + (weeks - 1) * 7);
  const top = Math.max(60, ...Object.values(days)), months: { name: string; week: number }[] = [];
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    if (d > today) return undefined;
    if (d.getDate() === 1 || (i === 0 && d.getDate() < 12)) { const week = Math.floor(i / 7); if (week < weeks - 1) months.push({ name: d.toLocaleDateString(undefined, { month: "short" }), week }); }
    const minutes = days[dayKey(d)] || 0;
    return { key: dayKey(d), level: minutes ? Math.min(4, 1 + Math.floor((minutes / top) * 3.99)) : 0, tip: `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${minutes ? playtime(minutes) : "not played"}` };
  });
  const played = Object.values(days).filter(Boolean).length;
  return (
    <div className="year-chart" {...tip.handlers} role="img" aria-label={`Played on ${plural(played, "day")} in the last year`}>
      <div className="year-months">{months.map((m) => <span key={m.week} style={{ gridColumn: m.week + 1 }}>{m.name}</span>)}</div>
      <div className="year-grid">{cells.map((cell, i) => (cell ? <i key={cell.key} data-level={cell.level} data-tip={cell.tip} /> : <i key={i} className="future" />))}</div>
      <div className="year-key"><span>Less</span>{[0, 1, 2, 3, 4].map((n) => <i key={n} data-level={n} />)}<span>More</span></div>
      {tip.view}
    </div>
  );
}
function RecentDays({ days }: { days: Record<string, number> }) {
  const tip = useTip(), list = Array.from({ length: 14 }, (_, i) => { const d = back(13 - i); return { d, minutes: days[dayKey(d)] || 0 }; });
  const top = Math.max(60, ...list.map((day) => day.minutes)), total = list.reduce((sum, day) => sum + day.minutes, 0);
  return (
    <div className="days-chart" {...tip.handlers} role="img" aria-label={`${playtime(total)} played in the last 14 days`}>
      <p className="muted">Last 14 days <b>{playtime(total)}</b></p>
      <div className="days-bars">{list.map(({ d, minutes }) => <span key={d.getTime()} data-tip={`${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}: ${minutes ? playtime(minutes) : "not played"}`}><i style={{ height: minutes ? Math.max(3, (minutes / top) * 100) + "%" : 0 }} /><small>{d.getDate()}</small></span>)}</div>
      {tip.view}
    </div>
  );
}

/* Page ------------------------------------------------------------------- */
export interface ProfileProps {
  id: number; self: boolean; state: SocialState; ready: boolean; from?: string;
  onBack: () => void; onReady: () => Promise<unknown>; onTheme: (accent: string) => void; onGame: (game: PlayingGame) => void; onChat: (id: number) => void;
}
export function ProfilePage({ id, self, state, ready, from, onBack, onReady, onTheme, onGame, onChat }: ProfileProps) {
  const [profile, setProfile] = useState<Profile>(), [error, setError] = useState(""), [editing, setEditing] = useState(false), [saving, setSaving] = useState(false);
  const [sort, setSort] = useState("played"), [limit, setLimit] = useState(18), request = useRef(0);
  const load = async () => {
    const current = ++request.current;
    try { const next = await social<Profile>("profile", { id }); if (current === request.current) { setProfile(next); setError(""); } }
    catch (e) { if (current === request.current) setError(cleanError(e)); }
  };
  useEffect(() => { void load(); return () => { request.current++; }; }, [id, state.version]);
  // Your own page always shows what this computer knows right now.
  useEffect(() => { if (self && ready) void window.ember2.call("shareGames").then(load).catch(() => {}); }, [self, ready]);
  useEffect(() => { if (!editing) onTheme(profile?.accent || ""); }, [profile?.accent, editing]);
  useEffect(() => () => onTheme(""), []);
  const live = state.data?.friends.find((f) => f.id === id), presence = live ? live.presence : profile?.presence ?? null;
  const banner = useImage(id, "banner", profile?.banner || 0);
  const games = useMemo(() => [...(profile?.games || [])].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "recent" ? (b.last || 0) - (a.last || 0) : b.minutes - a.minutes)), [profile?.games, sort]);
  const favorite = profile?.games.length ? profile.games.reduce((top, g) => (g.minutes > top.minutes ? g : top)).appId : undefined, favoriteArt = useSteamArt(favorite, Boolean(profile && !profile.banner));
  if (!profile) return (
    <>
      {from && <button className="link profile-back" data-nav-back="" onClick={onBack}><Icon name="back" size={15} />{from}</button>}
      <div className="empty large"><Icon name="user" size={30} /><p role={error ? "alert" : "status"}>{error || "Loading profile…"}</p>{error && <button onClick={() => void load()}>Try again</button>}</div>
    </>
  );
  if (editing) return <ProfileEditor profile={profile} banner={banner} onTheme={onTheme} onClose={(saved) => { setEditing(false); if (saved) { void load(); void state.reload(); } }} />;
  const total = profile.games.reduce((sum, g) => sum + g.minutes, 0), most = [...profile.games].sort((a, b) => b.minutes - a.minutes).filter((g) => g.minutes).slice(0, 5);
  const flames = profile.games.filter((g) => g.everflame !== undefined).sort((a, b) => (b.everflame || 0) - (a.everflame || 0));
  const unlocked = profile.games.reduce((sum, g) => sum + (g.unlocked || 0), 0), art = banner || (!profile.banner && favorite && favoriteArt ? favoriteArt.hero || steamArt(favorite, "library_hero.jpg") : undefined);
  const setAudience = async (visibility: Visibility) => {
    setSaving(true); setError("");
    try {
      await social("saveProfile", { bio: profile.bio, accent: profile.accent, sections: profile.sections, visibility });
      setProfile({ ...profile, visibility });
      if (!ready) await onReady();
    } catch (e) { setError(cleanError(e)); } finally { setSaving(false); }
  };
  return (
    <div className="profile-page">
      <header className="profile-head">
        <div className="profile-banner">{art && <img key={art} src={art} alt="" onError={(e) => { e.currentTarget.hidden = true; }} />}
          {from && <button className="profile-back" data-nav-back="" onClick={onBack}><Icon name="back" size={15} />{from}</button>}
        </div>
        <div className="profile-id">
          <div className="profile-picture"><Avatar person={profile} size={128} />{flames.length > 0 && <span className="flame-count" title={plural(flames.length, "Everflame")}><Icon name="flame" size={17} />{flames.length}</span>}</div>
          <div className="profile-name">
            <h1>{profile.name}{profile.role === "admin" && <span className="pill">Administrator</span>}</h1>
            {(self || profile.relation === "friend") && <p className={"presence-line " + presenceKey(presence)}><i className={"presence " + presenceKey(presence)} />{presenceText(presence)}</p>}
          </div>
          {self ? <button data-autofocus="" onClick={() => setEditing(true)}><Icon name="pencil" size={16} />Edit profile</button>
            : <PersonActions person={profile} relation={profile.relation} onChat={onChat} onChange={() => { void state.reload(); }} />}
        </div>
        {profile.bio && <p className="profile-bio">{profile.bio}</p>}
      </header>
      {error && <p className="alert" role="alert">{error}</p>}
      {self && !ready && (
        <section className="settings-panel share-question">
          <h2>Who can see your games?</h2>
          <p>Your profile can list the games you've played, your hours and your achievements. Nothing has been shared yet. Games you hid in Ember stay hidden, and you can change this at any time.</p>
          <div className="actions">{audiences.map(([key, label]) => <button key={key} disabled={saving} onClick={() => void setAudience(key)}>{label}</button>)}</div>
        </section>
      )}
      <dl className="home-stats">
        <div><dt>Friends</dt><dd>{profile.friends.toLocaleString()}</dd></div>
        {!profile.gamesHidden && <>
          <div><dt>Games played</dt><dd>{profile.games.length.toLocaleString()}</dd></div>
          <div><dt>Total playtime</dt><dd>{playtime(total)}</dd></div>
          <div><dt>Everflames</dt><dd>{flames.length}</dd></div>
          <div><dt>Achievements</dt><dd>{unlocked.toLocaleString()}</dd></div>
        </>}
        <div><dt>Joined</dt><dd>{new Date(profile.joined).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</dd></div>
      </dl>
      {profile.sections.length > 0 && <div className="profile-sections">{profile.sections.map((section, i) => (
        <section key={i} className={section.kind === "games" ? "wide" : ""}>
          <h2>{section.title}</h2>
          {section.kind === "text" ? <p>{section.text}</p> : <ul className="cover-row">{section.games.map((g, n) => <li key={g.name + n} data-nav-id={`${i}-${n}`}><button disabled={!g.appId} onClick={() => onGame(g)} title={g.name}><span>{cover(g)}</span><small>{g.name}</small></button></li>)}</ul>}
        </section>
      ))}</div>}
      {profile.gamesHidden ? <p className="empty"><span><Icon name="lock" size={16} /> {profile.name} keeps their games and playtime private.</span></p> : <>
        <section>
          <div className="section-heading"><h2>Playtime</h2>
            {self && ready && <label className="audience">Visible to <select aria-label="Who can see your games and playtime" disabled={saving} value={profile.visibility} onChange={(e) => void setAudience(e.target.value as Visibility)}>{audiences.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          </div>
          <div className="playtime-panel">
            <div>
              <YearCalendar days={profile.days} /><RecentDays days={profile.days} />
              {!Object.keys(profile.days).length && <p className="hint">{self ? "Steam only reports totals, so Ember counts days from now on, while it's open." : "No days recorded yet."}</p>}
            </div>
            <div className="most-played">
              <h3>Most played</h3>
              {most.length ? <ul>{most.map((g) => <li key={g.appId || g.name}><span className="tiny-cover">{cover(g)}</span><div><span><strong>{g.name}</strong><small>{playtime(g.minutes)}</small></span><span className="share-bar"><i style={{ width: (g.minutes / most[0].minutes) * 100 + "%" }} /></span></div></li>)}</ul> : <p className="hint">Nothing here yet.</p>}
            </div>
          </div>
        </section>
        {flames.length > 0 && <section><div className="section-heading"><h2>Everflames</h2><span className="muted">Every achievement unlocked</span></div>
          <ul className="cover-row flames">{flames.map((g) => <li key={g.appId || g.name} data-nav-id={"flame-" + g.appId}><button onClick={() => onGame(g)} title={g.name}><span>{cover(g)}<Icon name="flame" size={18} /></span><small>{g.name}</small><small className="muted">{g.everflame ? date(g.everflame) : plural(g.total || 0, "achievement")}</small></button></li>)}</ul></section>}
        <section>
          <div className="section-heading"><h2>Games played</h2>
            {games.length > 1 && <select aria-label="Sort games" value={sort} onChange={(e) => setSort(e.target.value)}><option value="played">Sort: Most played</option><option value="recent">Sort: Last played</option><option value="name">Sort: Name</option></select>}
          </div>
          {games.length ? <ul className="played-games">{games.slice(0, limit).map((g) => <PlayedRow key={g.appId || g.name} game={g} onGame={onGame} />)}</ul> : <p className="empty">{self ? "Games you play show up here." : "No games to show yet."}</p>}
          {games.length > limit && <button className="load-more" onClick={() => setLimit(limit + 60)}>Show more games</button>}
        </section>
      </>}
    </div>
  );
}
function PlayedRow({ game, onGame }: { game: PlayedGame; onGame: (game: PlayingGame) => void }) {
  return (
    <li data-nav-id={game.appId || game.name}>
      <button disabled={!game.appId} onClick={() => onGame(game)}>
        <span className="tiny-cover">{cover(game)}</span>
        <span className="played-text"><strong>{game.name}</strong><small>{game.last ? "Last played " + date(game.last) : ""}</small></span>
        {game.total ? <span className="played-achievements"><small>{game.unlocked} of {game.total}{game.everflame !== undefined && <Icon name="flame" size={14} />}</small><span className="share-bar"><i style={{ width: ((game.unlocked || 0) / game.total) * 100 + "%" }} /></span></span> : null}
        <b>{game.minutes ? playtime(game.minutes) : "—"}</b>
      </button>
    </li>
  );
}

/* Editing ---------------------------------------------------------------- */
const presets: ProfileSection[] = [{ kind: "games", title: "Favorite games", games: [] }, { kind: "games", title: "Least favorite games", games: [] }, { kind: "text", title: "Favorite genre", text: "" }, { kind: "text", title: "", text: "" }];
function ProfileEditor({ profile, banner, onTheme, onClose }: { profile: Profile; banner: string | null; onTheme: (accent: string) => void; onClose: (saved: boolean) => void }) {
  const [bio, setBio] = useState(profile.bio), [accent, setAccent] = useState(profile.accent), [sections, setSections] = useState(profile.sections);
  const [pictures, setPictures] = useState<{ avatar?: string | null; banner?: string | null }>({}), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (!accent || validAccent(accent)) onTheme(accent); }, [accent]);
  const pick = async (kind: "avatar" | "banner", input: HTMLInputElement) => {
    const file = input.files?.[0]; input.value = "";
    if (!file) return;
    setError("");
    try {
      const blob = await fitImage(file, kind === "avatar" ? { width: 512, height: 512, crop: true, limit: 400 * 1024 } : { width: 1920, height: 480, crop: true, limit: 700 * 1024 }), data = await dataUrl(blob);
      setPictures((old) => ({ ...old, [kind]: data }));
    } catch (e) { setError(cleanError(e)); }
  };
  const save = async () => {
    setBusy(true); setError("");
    try {
      for (const kind of ["avatar", "banner"] as const) if (pictures[kind] !== undefined) { await social("setImage", { kind, data: pictures[kind] }); setPictures((old) => { const { [kind]: _, ...rest } = old; return rest; }); }
      await social("saveProfile", { bio, accent, sections, visibility: profile.visibility });
      onClose(true);
    } catch (e) { setError(cleanError(e)); setBusy(false); }
  };
  const change = (i: number, next: ProfileSection) => setSections(sections.map((s, n) => (n === i ? next : s)));
  const shownBanner = pictures.banner === undefined ? banner : pictures.banner, shownAvatar = pictures.avatar;
  const picture = (kind: "avatar" | "banner", label: string, hint: string, present: boolean) => (
    <div className="picture-field"><strong>{label}</strong><small className="muted">{hint}</small>
      <div className="actions"><label className="file-button">Choose image<input type="file" aria-label={"Choose " + label.toLowerCase()} accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => void pick(kind, e.currentTarget)} /></label>
        {present && <button type="button" className="ghost" onClick={() => setPictures((old) => ({ ...old, [kind]: null }))}>Remove</button>}</div>
    </div>
  );
  return (
    <form className="profile-editor" data-page="profile-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="page-heading"><h1>Edit profile</h1><div className="actions"><button type="button" data-nav-back="" onClick={() => onClose(false)}>Cancel</button><button className="primary" disabled={busy || Boolean(accent && !validAccent(accent))}>{busy ? "Saving…" : "Save profile"}</button></div></div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="profile-banner preview">{shownBanner && <img src={shownBanner} alt="" />}<Avatar person={{ ...profile, accent }} size={96} image={shownAvatar} /></div>
      <div className="picture-fields">{picture("avatar", "Profile picture", "Cropped to 512 × 512", shownAvatar === undefined ? profile.avatar > 0 : Boolean(shownAvatar))}{picture("banner", "Banner", "A wide image works best, 1920 × 480", Boolean(shownBanner))}</div>
      <section className="settings-panel"><h2>Color</h2><p>Ember takes on this color for anyone looking at your profile.</p>
        <div className="swatches">{swatches.map(([value, name]) => <button type="button" key={name} aria-label={name} title={name} aria-pressed={accent === value} style={{ background: value || "#ff7b3a" }} onClick={() => setAccent(value)}>{accent === value && <Icon name="check" size={16} />}</button>)}
          <label className="hex">Custom<input value={accent} placeholder="#ff7b3a" maxLength={7} spellCheck={false} aria-invalid={Boolean(accent && !validAccent(accent))} onChange={(e) => setAccent(e.target.value.trim())} /></label></div>
      </section>
      <section className="settings-panel"><h2>About you</h2><label>Bio<textarea rows={3} maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} /></label></section>
      <section className="settings-panel"><h2>Sections</h2><p>Optional. Show off favorites, warn people about the bad ones, or write anything you like.</p>
        {sections.map((section, i) => (
          <fieldset key={i} className="section-editor">
            <div className="section-tools"><label>Title<input required maxLength={40} value={section.title} onChange={(e) => change(i, { ...section, title: e.target.value })} /></label>
              {i > 0 && <button type="button" onClick={() => setSections(sections.map((s, n) => (n === i - 1 ? section : n === i ? sections[i - 1] : s)))}>Move up</button>}
              <button type="button" className="danger" onClick={() => setSections(sections.filter((_, n) => n !== i))}>Remove</button></div>
            {section.kind === "text" ? <label>Text<textarea rows={2} maxLength={600} value={section.text} onChange={(e) => change(i, { ...section, text: e.target.value })} /></label>
              : <GamePicker games={section.games} known={profile.games} onChange={(games) => change(i, { ...section, games })} />}
          </fieldset>
        ))}
        {sections.length < 8 && <div className="actions"><span className="muted">Add</span>{presets.filter((p) => !p.title || !sections.some((s) => s.title === p.title)).map((p) => <button type="button" key={p.title} onClick={() => setSections([...sections, { ...p }])}><Icon name="plus" size={15} />{p.title || "Something else"}</button>)}</div>}
      </section>
    </form>
  );
}
function GamePicker({ games, known, onChange }: { games: PlayingGame[]; known: PlayedGame[]; onChange: (games: PlayingGame[]) => void }) {
  const [name, setName] = useState("");
  const add = () => {
    const value = name.trim(), match = known.find((g) => g.name.toLowerCase() === value.toLowerCase());
    if (!value || games.some((g) => g.name.toLowerCase() === value.toLowerCase())) return setName("");
    onChange([...games, { name: match?.name || value, ...(match?.appId ? { appId: match.appId } : {}) }]);
    setName("");
  };
  return (
    <div className="game-picker">
      {games.length > 0 && <ul>{games.map((g, i) => <li key={g.name}><span className="tiny-cover">{cover(g)}</span>{g.name}<button type="button" className="icon-button" aria-label={"Remove " + g.name} onClick={() => onChange(games.filter((_, n) => n !== i))}><Icon name="x" size={14} /></button></li>)}</ul>}
      {games.length < 12 && <div className="actions"><input aria-label="Add a game" placeholder="Type a game's name" list="profile-games" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><button type="button" onClick={add}>Add game</button></div>}
      <datalist id="profile-games">{known.slice(0, 400).map((g) => <option key={g.appId || g.name} value={g.name} />)}</datalist>
    </div>
  );
}
