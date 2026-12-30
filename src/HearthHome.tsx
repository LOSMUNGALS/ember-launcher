import React, { useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "./icons";
import { Layer } from "./Hearth";
import { EventShelf } from "./EventPages";
import { percentText, difficulty, type AchievementOverview } from "./achievement-types";
import { lastActivity } from "./home";
import type { Game } from "./types";
import type { CatalogGame } from "./v2types";
import type { GameNews } from "./hearth-types";

export function PadBadge({ meta, text = false }: { meta?: CatalogGame; text?: boolean }) {
  if (!meta?.controller) return null;
  const label = { full: "Full controller support", partial: "Partial controller support", none: "No controller support listed" }[meta.controller];
  if (!text && meta.controller === "none") return null;
  return <span className={"pad-badge " + meta.controller} title={label}><Icon name="controller" size={text ? 20 : 16} />{text && label}</span>;
}
export function GuideMenu({ page, items, user, unread, downloads, onGo, onAdd, onPower, onLogout, onClose }: {
  page: string; items: [string, IconName][]; user: string; unread: boolean; downloads: number;
  onGo: (page: string) => void; onAdd: () => void; onPower: () => void; onLogout: () => void; onClose: () => void;
}) {
  return (
    <Layer label="Menu" className="hearth-guide" onClose={onClose}>
      <div className="guide-user"><span className="avatar" aria-hidden="true">{user.slice(0, 1).toUpperCase()}</span><strong>{user}</strong></div>
      {items.map(([name, icon]) => (
        <button key={name} className={name === page ? "selected" : ""} data-autofocus={name === page ? "" : undefined} onClick={() => onGo(name)}>
          <Icon name={icon} size={20} />{name}{name === "Updates" && unread && <span className="updates-unread" />}{name === "Downloads" && downloads > 0 && <em className="count">{downloads}</em>}
        </button>
      ))}
      <hr />
      <button onClick={onAdd}><Icon name="plus" size={20} />Add a game</button>
      <button onClick={onLogout}><Icon name="logout" size={20} />Log out</button>
      <button onClick={onPower}><Icon name="power" size={20} />Power</button>
    </Layer>
  );
}
const ago = (time: number) => { const days = Math.floor((Date.now() - time) / 86400000); return days < 1 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? days + " days ago" : new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" }); };

export function HearthHome({ games, catalog, revision, recommendations, coming, card, describe, onOpen, onPage, now, onEvent }: {
  games: Game[]; catalog: Record<string, CatalogGame>; revision?: number; recommendations: CatalogGame[]; coming: CatalogGame[];
  card: (g: Game | undefined, m: CatalogGame | undefined) => React.ReactNode; describe: (g: Game) => string; onOpen: (id: string) => void; onPage: (page: string) => void; now: number; onEvent: (id: string) => void;
}) {
  const recent = useMemo(() => {
    const playable = games.filter((g) => !g.hidden && lastActivity(g) > 0).sort((a, b) => lastActivity(b) - lastActivity(a));
    // Games ready to play come first; anything else only fills an otherwise short row.
    return [...playable.filter((g) => g.installed), ...games.filter((g) => !g.hidden && g.installed && !lastActivity(g)), ...playable.filter((g) => !g.installed)].slice(0, 16);
  }, [games]);
  const [focused, setFocused] = useState<string>(), [tab, setTab] = useState("news"), [news, setNews] = useState<GameNews[]>(), [article, setArticle] = useState<GameNews>(), [progress, setProgress] = useState<AchievementOverview>();
  const game = recent.find((g) => g.id === focused) || recent[0], meta = game?.steamId ? catalog[game.steamId] : undefined;
  const ids = recent.flatMap((g) => (g.steamId ? [g.steamId] : [])).slice(0, 10).join();
  useEffect(() => { let active = true; if (!ids) setNews([]); else void window.ember2.call("gameNews", { ids: ids.split(",") }).then((list) => { if (active) setNews(list); }).catch(() => { if (active) setNews([]); }); return () => { active = false; }; }, [ids]);
  useEffect(() => { let active = true; void window.ember2.call("achievementOverview").then((data) => { if (active) setProgress(data); }).catch(() => {}); return () => { active = false; }; }, [revision]);
  const score = progress?.games.find((entry) => entry.appId === game?.steamId), art = game?.hero || (game?.steamId ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.steamId}/library_hero.jpg` : ""), fallback = meta?.banner || meta?.cover || "";
  const close = (progress?.games || []).filter((entry) => entry.unlocked && entry.everflame === undefined).sort((a, b) => b.unlocked / b.total - a.unlocked / a.total).slice(0, 8);
  const openApp = (appId: string) => onOpen(games.find((g) => g.steamId === appId)?.id || "steam-" + appId);
  const tabs = [["news", "What's new"], ["achievements", "Achievements"], ["discover", "For you"]];
  return (
    <div className="hearth-home">
      {game && <div className="hearth-art" key={game.id} style={{ backgroundImage: [art, fallback].filter(Boolean).map((url) => `url("${url}")`).join() }} />}
      <section className="hearth-stage" aria-live="off">
        {game ? <>
          {game.logo ? <img className="game-logo" src={game.logo} alt={game.name} /> : <h1>{game.name}</h1>}
          <p className="hero-meta">{describe(game)}</p>
          <div className="stage-facts">
            {score && score.unlocked > 0 && <span className="stage-score">{score.everflame !== undefined ? <><Icon name="flame" size={18} />Everflame earned</> : <><Icon name="trophy" size={18} />{score.unlocked} of {score.total}<progress max={score.total} value={score.unlocked} /></>}</span>}
            <PadBadge meta={meta} text />
          </div>
        </> : <><h1>Welcome to Ember</h1><p className="hero-meta">Your games appear here once Ember finds them.</p></>}
      </section>
      <div className="hearth-row" data-nav-top="" onFocusCapture={(e) => { const id = (e.target as HTMLElement).closest<HTMLElement>("[data-nav-id]")?.dataset.navId; if (id) setFocused(id); }}>
        {recent.map((g) => card(g, g.steamId ? catalog[g.steamId] : undefined))}
        <button className="row-more" onClick={() => onPage(recent.length ? "Library" : "Settings")}><Icon name={recent.length ? "library" : "settings"} size={30} />{recent.length ? "All your games" : "Connect Steam"}</button>
      </div>
      <div className="hearth-tabs" role="tablist" data-nav-tabs="">{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
      {tab === "news" && <EventShelf now={now} onVisit={onEvent} />}
      {tab === "news" && <section className="hearth-shelf">
        <h2>From your games</h2>
        {news?.length ? <div className="hearth-row news">{news.map((item) => (
          <button key={item.appId + item.id} className="news-card" data-nav-id={"news-" + item.id} onClick={() => setArticle(item)}>
            <span className="news-image" style={{ backgroundImage: [item.image, catalog[item.appId]?.cover].filter(Boolean).map((url) => `url("${url}")`).join() }} />
            <strong>{item.title}</strong><small>{item.game} · {ago(item.date)}</small>
          </button>))}</div> : <p className="muted">{news ? "No recent announcements from the games you play." : "Loading news…"}</p>}
      </section>}
      {tab === "achievements" && <>
        {progress && progress.recent.length > 0 && <section className="hearth-shelf"><h2>Recently unlocked</h2><div className="hearth-row unlocks">{progress.recent.map((item) => (
          <button key={item.appId + item.id} className="unlock-card" data-nav-id={"unlock-" + item.appId + item.id} onClick={() => openApp(item.appId)}>
            <img src={item.icon} alt="" /><span><strong>{item.name}</strong><small>{item.game}</small><small className={"tier tier-" + difficulty(item.percent).key}>{percentText(item.percent)} · {difficulty(item.percent).label}</small></span>
          </button>))}</div></section>}
        <section className="hearth-shelf"><h2>Closest to an Everflame</h2>
          <div className="hearth-row unlocks">{close.map((entry) => (
            <button key={entry.appId} className="unlock-card" data-nav-id={"close-" + entry.appId} onClick={() => openApp(entry.appId)}>
              <img src={entry.cover || `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${entry.appId}/library_600x900.jpg`} alt="" /><span><strong>{entry.name}</strong><small>{entry.total - entry.unlocked} to go</small><progress max={entry.total} value={entry.unlocked} /></span>
            </button>))}
            <button className="unlock-card" onClick={() => onPage("Achievements")}><Icon name="trophy" size={28} /><span><strong>All achievements</strong></span></button>
          </div></section>
      </>}
      {tab === "discover" && <>
        {recommendations.length > 0 && <section className="hearth-shelf"><h2>Recommended for you</h2><div className="hearth-row">{recommendations.slice(0, 14).map((m) => card(games.find((g) => g.steamId === (m.steamAppId || m.appId)), m))}</div></section>}
        {coming.length > 0 && <section className="hearth-shelf"><h2>Coming soon</h2><div className="hearth-row">{coming.slice(0, 14).map((m) => card(games.find((g) => g.steamId === (m.steamAppId || m.appId)), m))}</div></section>}
        <section className="hearth-shelf"><div className="actions"><button onClick={() => onPage("All Games")}>Browse all games</button><button onClick={() => onPage("Top Sellers")}>Top sellers</button></div></section>
      </>}
      {article && <Layer label="News" className="hearth-article" onClose={() => setArticle(undefined)}>
        {article.image && <img src={article.image} alt="" />}
        <h2>{article.title}</h2><small>{article.game} · {new Date(article.date).toLocaleDateString(undefined, { dateStyle: "long" })}</small>
        <p>{article.text}</p>
        <div className="actions"><button onClick={() => { setArticle(undefined); openApp(article.appId); }}>Go to game</button><button onClick={() => setArticle(undefined)}>Close</button></div>
      </Layer>}
    </div>
  );
}
