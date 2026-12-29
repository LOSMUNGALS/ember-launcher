import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { GameCover } from "./GameCover";
import { steamCoverSources } from "./steam-covers";
import { matchesSearch } from "./library-search";
import {
  difficulty, percentText, popupPositions,
  type AchievementGameDetail, type AchievementGameSummary, type AchievementItem, type AchievementOverview, type AchievementSettings as SettingsValue, type PopupPosition,
} from "./achievement-types";

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const day = (seconds?: number) => (seconds ? new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: "medium" }) : "");
const share = (game: AchievementGameSummary) => (game.total ? Math.floor((game.unlocked / game.total) * 100) : 0);

export function DifficultyTag({ percent }: { percent?: number }) {
  const tier = difficulty(percent);
  return <span className={"tier tier-" + tier.key}>{tier.label}</span>;
}
function AchievementArt({ item, secret }: { item: AchievementItem; secret?: boolean }) {
  const locked = item.unlockedAt === undefined;
  const sources = secret ? [] : locked ? [item.iconLocked, item.icon] : [item.icon, item.iconLocked];
  const [failed, setFailed] = useState<string[]>([]);
  const source = sources.find((url) => url && !failed.includes(url));
  return source ? (
    <img className={"achievement-icon" + (locked ? " is-locked" : "")} loading="lazy" src={source} alt="" onError={() => setFailed((old) => [...old, source])} />
  ) : (
    <span className="achievement-icon fallback" aria-hidden="true"><Icon name={secret ? "lock" : "trophy"} size={22} /></span>
  );
}
function AchievementRow({ item, reveal }: { item: AchievementItem; reveal: boolean }) {
  const [shown, setShown] = useState(false);
  const unlocked = item.unlockedAt !== undefined;
  const secret = Boolean(item.hidden) && !unlocked && !reveal && !shown;
  return (
    <li className={"achievement-row" + (unlocked ? " unlocked" : "")}>
      <AchievementArt key={String(secret)} item={item} secret={secret} />
      <div className="achievement-text">
        <strong>{secret ? "Secret achievement" : item.name}{item.hidden && !secret && <span className="secret-mark">Secret</span>}</strong>
        <p>{secret ? "Hidden by the developer to avoid spoilers." : item.description || "Steam has no description for this one."}</p>
        {unlocked && <small>{item.unlockedAt ? "Unlocked " + day(item.unlockedAt) : "Unlocked"}</small>}
        {secret && <button className="link reveal" onClick={() => setShown(true)}><Icon name="eye" size={15} />Reveal</button>}
      </div>
      <div className="achievement-share">
        <span><b>{percentText(item.percent)}</b>{item.percent !== undefined && " of players"}</span>
        <span className="share-bar" aria-hidden="true"><i className={"tier-" + difficulty(item.percent).key} style={{ width: Math.max(1, item.percent ?? 0) + "%" }} /></span>
        <DifficultyTag percent={item.percent} />
      </div>
    </li>
  );
}
function EverflameRow({ game }: { game: AchievementGameSummary }) {
  const earned = game.everflame !== undefined, left = game.total - game.unlocked;
  return (
    <div className={"everflame-row" + (earned ? " earned" : "")}>
      <span className="everflame-emblem" aria-hidden="true"><Icon name="flame" size={30} /></span>
      <div>
        <strong>Everflame</strong>
        <p>{earned
          ? `Earned${game.everflame ? " " + day(game.everflame) : ""}. You unlocked everything.`
          : game.unlocked
            ? `${plural(left, "achievement")} to go. Unlock all ${game.total} to earn it.`
            : `Awarded for unlocking all ${plural(game.total, "achievement")}.`}</p>
      </div>
      {game.rarest !== undefined && (
        <div className="achievement-share">
          <span><b>{percentText(game.rarest)}</b> of players at most</span>
          <DifficultyTag percent={game.rarest} />
        </div>
      )}
    </div>
  );
}

/** Every achievement of one Steam game. Works for games the player doesn't own. */
export function AchievementPanel({ appId, revision }: { appId: string; revision?: number }) {
  const [data, setData] = useState<AchievementGameDetail>(), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all"), [sort, setSort] = useState("steam"), [reveal, setReveal] = useState(false), [limit, setLimit] = useState(24);
  const request = useRef(0);
  const load = async (force = false) => {
    const current = ++request.current;
    if (force) setBusy(true);
    try {
      const result: AchievementGameDetail = await window.ember2.call("achievements", { id: appId, force });
      if (current === request.current) { setData(result); setError(""); }
    } catch (e) {
      if (current === request.current) setError(String(e).replace(/^Error:.*?Error: /, ""));
    } finally {
      if (force) setBusy(false);
    }
  };
  useEffect(() => { void load(); return () => { request.current++; }; }, [appId, revision]);
  const items = data?.items || [], secrets = items.filter((item) => item.hidden && item.unlockedAt === undefined).length;
  const rows = useMemo(() => {
    const list = items.filter((item) => filter === "all" || (filter === "unlocked" ? item.unlockedAt !== undefined : filter === "locked" ? item.unlockedAt === undefined : item.hidden));
    if (sort === "rarest") list.sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
    if (sort === "common") list.sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
    if (sort === "recent") list.sort((a, b) => (b.unlockedAt ?? -1) - (a.unlockedAt ?? -1));
    return list;
  }, [data, filter, sort]);
  if (!data) return <section className="achievement-panel"><h2>Achievements</h2><p className="muted" role={error ? "alert" : "status"}>{error || "Loading achievements…"}</p></section>;
  if (!items.length) return <section className="achievement-panel"><h2>Achievements</h2><p className="muted">{data.message || "This game has no Steam achievements."}</p></section>;
  return (
    <section className="achievement-panel">
      <div className="section-heading">
        <h2>Achievements</h2>
        <span className="muted">{data.unlocked ? `${data.unlocked} of ${data.total} unlocked · ${share(data)}%` : plural(data.total, "achievement")}</span>
      </div>
      {data.unlocked > 0 && <progress aria-label="Achievements unlocked" max={data.total} value={data.unlocked} />}
      {data.message && <p className="hint">{data.message}</p>}
      <EverflameRow game={data} />
      <div className="toolbar-row">
        <select aria-label="Show achievements" value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(24); }}>
          <option value="all">All achievements</option>
          <option value="unlocked">Unlocked</option>
          <option value="locked">Locked</option>
          <option value="secret">Secret</option>
        </select>
        <select aria-label="Sort achievements" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="steam">Sort: Game order</option>
          <option value="rarest">Sort: Hardest first</option>
          <option value="common">Sort: Easiest first</option>
          <option value="recent">Sort: Recently unlocked</option>
        </select>
        {secrets > 0 && (
          <button className={"ghost" + (reveal ? " active" : "")} aria-pressed={reveal} onClick={() => setReveal(!reveal)}>
            <Icon name={reveal ? "lock" : "eye"} size={16} />{reveal ? "Hide secrets" : `Reveal ${plural(secrets, "secret")}`}
          </button>
        )}
        <span className="toolbar-spacer" />
        <button className="ghost" disabled={busy} onClick={() => void load(true)}><Icon name="refresh" size={16} />{busy ? "Refreshing…" : "Refresh"}</button>
      </div>
      {/* Remounting on toggle also re-hides rows that were revealed one by one. */}
      <ul className="achievement-list" key={String(reveal)}>{rows.slice(0, limit).map((item) => <AchievementRow key={item.id} item={item} reveal={reveal} />)}</ul>
      {!rows.length && <p className="empty">No achievements match this filter.</p>}
      {rows.length > limit && <button className="load-more" onClick={() => setLimit(limit + 60)}>Show {Math.min(60, rows.length - limit)} more</button>}
    </section>
  );
}

export function AchievementsPage({ revision, query, onOpenGame }: { revision?: number; query: string; onOpenGame: (appId: string) => void }) {
  const [data, setData] = useState<AchievementOverview>(), [error, setError] = useState(""), [selected, setSelected] = useState<string>();
  const [filter, setFilter] = useState("all"), [sort, setSort] = useState("recent"), [limit, setLimit] = useState(40);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    void window.ember2.call("achievementOverview").then((result) => { if (active) { setData(result); setError(""); } }).catch((e) => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [revision]);
  useEffect(() => { top.current?.closest("main")?.scrollTo({ top: 0 }); }, [selected]);
  useEffect(() => { setSelected(undefined); setLimit(40); }, [query]);
  const games = useMemo(() => {
    const list = (data?.games || []).filter((game) => matchesSearch(query, game.name) && (
      filter === "all" || (filter === "progress" ? game.unlocked > 0 && game.everflame === undefined : filter === "everflame" ? game.everflame !== undefined : !game.unlocked)));
    return list.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name)
        : sort === "closest" ? Number(a.everflame !== undefined) - Number(b.everflame !== undefined) || b.unlocked / b.total - a.unlocked / a.total || a.name.localeCompare(b.name)
          : (b.lastUnlock || 0) - (a.lastUnlock || 0) || a.name.localeCompare(b.name));
  }, [data, query, filter, sort]);
  if (!data) return <div className="page-heading"><div><h1>Achievements</h1><p className="muted" role={error ? "alert" : "status"}>{error || "Loading your achievements…"}</p></div></div>;
  const current = data.games.find((game) => game.appId === selected);
  if (current) return (
    <div className="achievements-page" ref={top} data-page={"achievements-" + current.appId}>
      <div className="page-heading">
        <div className="achievement-game-heading">
          <span className="achievement-cover"><GameCover key={current.appId} appId={current.appId} sources={[current.cover, ...steamCoverSources(current.appId)]} title={current.name} /></span>
          <div><button className="link" data-nav-back="" onClick={() => setSelected(undefined)}><Icon name="back" size={15} />All games</button><h1>{current.name}</h1></div>
        </div>
        <button onClick={() => onOpenGame(current.appId)}>Open game page</button>
      </div>
      <AchievementPanel key={current.appId} appId={current.appId} revision={revision} />
    </div>
  );
  const started = data.games.filter((game) => game.unlocked), flames = data.games.filter((game) => game.everflame !== undefined);
  const average = started.length ? Math.round(started.reduce((sum, game) => sum + game.unlocked / game.total, 0) / started.length * 100) : 0;
  return (
    <div className="achievements-page" ref={top}>
      <div className="page-heading">
        <div>
          <h1>Achievements</h1>
          <p className="muted">{plural(data.games.length, "game")} with achievements{data.pending ? ` · loading player percentages, ${data.pending} left` : ""}</p>
        </div>
      </div>
      {data.source !== "ready" && (
        <div className="notice"><span>{data.source === "no-account" ? "Sign in to Steam on this computer, or connect your account in Settings, to see what you've unlocked." : "No Steam achievement data was found here. Import your Steam folder from the Library to add it."}</span></div>
      )}
      <dl className="home-stats">
        <div><dt>Unlocked</dt><dd>{started.reduce((sum, game) => sum + game.unlocked, 0).toLocaleString()}</dd></div>
        <div><dt>Everflames</dt><dd>{flames.length}</dd></div>
        <div><dt>Average completion</dt><dd>{average}%</dd></div>
        <div><dt>Games started</dt><dd>{started.length}</dd></div>
        {data.rarest && <div className="rarest-stat"><dt>Your rarest</dt><dd>{percentText(data.rarest.percent)}</dd><small title={`${data.rarest.name} · ${data.rarest.game}`}>{data.rarest.name} · {data.rarest.game}</small></div>}
      </dl>
      {data.recent.length > 0 && !query && (
        <section>
          <div className="section-heading"><h2>Recently unlocked</h2></div>
          <div className="recent-unlocks">
            {data.recent.slice(0, 6).map((item) => (
              <button key={item.appId + item.id} onClick={() => setSelected(item.appId)}>
                <AchievementArt item={item} />
                <span><strong>{item.name}</strong><small>{item.game}</small><small>{percentText(item.percent)} · {difficulty(item.percent).label}</small></span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <div className="toolbar-row achievement-toolbar">
          <select aria-label="Show games" value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(40); }}>
            <option value="all">All games</option>
            <option value="progress">In progress</option>
            <option value="everflame">Everflame earned</option>
            <option value="new">Not started</option>
          </select>
          <select aria-label="Sort games" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="recent">Sort: Latest unlock</option>
            <option value="closest">Sort: Closest to Everflame</option>
            <option value="name">Sort: Name</option>
          </select>
        </div>
        <ul className="achievement-games">
          {games.slice(0, limit).map((game) => (
            <li key={game.appId} data-nav-id={game.appId}>
              <button onClick={() => setSelected(game.appId)}>
                <span className="achievement-cover"><GameCover appId={game.appId} sources={[game.cover, ...steamCoverSources(game.appId)]} title={game.name} /></span>
                <span className="achievement-game-text">
                  <strong>{game.name}</strong>
                  <span className="share-bar" aria-hidden="true"><i style={{ width: share(game) + "%" }} /></span>
                  <small>{game.unlocked ? `${game.unlocked} of ${game.total}` : plural(game.total, "achievement")}{game.lastUnlock ? " · last unlocked " + day(game.lastUnlock) : ""}</small>
                </span>
                {game.everflame !== undefined
                  ? <span className="everflame-badge" title="Everflame earned"><Icon name="flame" size={18} />Everflame</span>
                  : <b className="achievement-percent">{share(game)}%</b>}
              </button>
            </li>
          ))}
        </ul>
        {!games.length && <p className="empty">{data.games.length ? "No games match." : "Games with achievements appear here once Ember finds them in Steam."}</p>}
        {games.length > limit && <button className="load-more" onClick={() => setLimit(limit + 80)}>Show more games</button>}
      </section>
    </div>
  );
}

const positionLabels: Record<PopupPosition, string> = { bottom: "Bottom center", top: "Top center", "bottom-left": "Bottom left", "bottom-right": "Bottom right", "top-left": "Top left", "top-right": "Top right" };
export function AchievementPreferences() {
  const [value, setValue] = useState<SettingsValue>(), [message, setMessage] = useState("");
  useEffect(() => { void window.ember2.call("achievementSettings").then(setValue).catch((e) => setMessage(String(e))); }, []);
  const failed = (e: unknown) => setMessage(String(e).replace(/^Error:.*?Error: /, ""));
  const change = (next: Partial<SettingsValue>) => {
    if (!value) return;
    const updated = { ...value, ...next };
    setValue(updated);
    setMessage("");
    void window.ember2.call("achievementSettings", updated).catch((e) => { setValue(value); failed(e); });
  };
  const preview = (kind: string) => { setMessage(""); void window.ember2.call("achievementTest", { kind }).catch(failed); };
  return (
    <section className="settings-panel">
      <h2>Achievement pop-ups</h2>
      <p>Shown over your game when you unlock something while Ember is open or in the tray. Games need to run windowed or borderless; exclusive fullscreen covers every overlay of this kind.</p>
      <label className="check"><input type="checkbox" disabled={!value} checked={value?.popups ?? true} onChange={(e) => change({ popups: e.target.checked })} /> Show achievement pop-ups</label>
      <label className="check"><input type="checkbox" disabled={!value} checked={value?.sound ?? true} onChange={(e) => change({ sound: e.target.checked })} /> Play a sound (each difficulty has its own)</label>
      <label className="popup-position">Position
        <select disabled={!value} value={value?.position ?? "bottom"} onChange={(e) => change({ position: e.target.value as PopupPosition })}>
          {popupPositions.map((key) => <option key={key} value={key}>{positionLabels[key]}</option>)}
        </select>
      </label>
      <div className="actions">
        <span className="muted">Preview</span>
        {(["easy", "medium", "hard", "veryhard", "brutal"] as const).map((kind) => (
          <button key={kind} onClick={() => preview(kind)}><span className={"tier tier-" + kind}>{({ easy: "Easy", medium: "Medium", hard: "Hard", veryhard: "Very hard", brutal: "Brutal" })[kind]}</span></button>
        ))}
        <button onClick={() => preview("everflame")}><Icon name="flame" size={16} />Everflame</button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
