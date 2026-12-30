import React, { useEffect, useMemo, useState } from "react";
import { AchievementPanel } from "./Achievements";
import { Icon, type IconName } from "./icons";
import { MediaGallery } from "./ScreenshotGallery";
import { About, deckLabel, playedSeconds } from "./SteamDetails";
import { Avatar } from "./people";
import { askStore, CapsuleShelf, genreTag, Price, Score, type StoreTools } from "./StorePages";
import { useSteamArt } from "./steam-art";
import { steamCoverSources } from "./steam-covers";
import type { GameNews } from "./hearth-types";
import { countdown, type SimilarGames, type StoreTag } from "./store-types";
import type { Friend } from "./social-types";
import type { Game } from "./types";
import type { CatalogGame } from "./v2types";

/** The picture behind the title. Small pictures are softened instead of stretched. */
function Backdrop({ wide, soft }: { wide: (string | undefined)[]; soft: (string | undefined)[] }) {
  const [failed, setFailed] = useState<string[]>([]);
  const list = [...wide.map((src) => ({ src, blur: false })), ...soft.map((src) => ({ src, blur: true }))], art = list.find(({ src }) => src && !failed.includes(src));
  return art ? <div className={"hero-art" + (art.blur ? " soft" : "")} key={art.src}><img src={art.src} alt="" onError={() => setFailed((old) => [...old, art.src!])} /></div> : null;
}
function Title({ name, logos }: { name: string; logos: (string | undefined)[] }) {
  const [failed, setFailed] = useState<string[]>([]), logo = logos.find((src) => src && !failed.includes(src));
  return logo ? <><img className="game-logo" src={logo} alt="" onError={() => setFailed((old) => [...old, logo])} /><h1 className="sr-only">{name}</h1></> : <h1>{name}</h1>;
}
function News({ appId }: { appId: string }) {
  const [news, setNews] = useState<GameNews[]>([]), [open, setOpen] = useState<string>();
  useEffect(() => { let live = true; void window.ember2.call("gameNews", { ids: [appId] }).then((list) => { if (live) setNews(list); }).catch(() => {}); return () => { live = false; }; }, [appId]);
  if (!news.length) return null;
  const article = news.find((n) => n.id === open);
  return (
    <section className="game-news"><h2>Latest news</h2>
      <div className="news-cards">{news.slice(0, 3).map((n) => <button key={n.id} aria-expanded={n.id === open} onClick={() => setOpen(n.id === open ? undefined : n.id)}>{n.image && <img src={n.image} alt="" loading="lazy" />}<strong>{n.title}</strong><small>{new Date(n.date).toLocaleDateString(undefined, { dateStyle: "medium" })}</small></button>)}</div>
      {article && <article className="news-text"><h3>{article.title}</h3><p>{article.text}</p><button className="link" onClick={() => setOpen(undefined)}>Close</button></article>}
    </section>
  );
}

export interface GamePageProps {
  id: string; appId?: string; game?: Game; meta?: CatalogGame; loading: boolean; tools: StoreTools; revision?: number; friends: Friend[];
  running: boolean; playable: boolean; canDownload: boolean; hasDownload: boolean; uninstallable: boolean; progress?: React.ReactNode; findInstall?: () => void;
  played: string; lastPlayed: string;
  act: (action: "launch" | "installSteam" | "saveGame" | "store" | "uninstall" | "reveal" | "removeGame" | "favorite") => void;
  onDownload: () => void; onRepair: () => void; onManage: () => void; onEdit: () => void; onGenre: (tag: StoreTag) => void; onFriend: (id: number) => void;
}
export function GamePage(p: GamePageProps) {
  const { game: g, meta: m, appId, act } = p, art = useSteamArt(appId), name = g?.name || m?.title || "Loading game…";
  const [more, setMore] = useState<SimilarGames>({ tags: [], games: [] });
  useEffect(() => {
    let live = true;
    setMore({ tags: [], games: [] });
    if (appId) void askStore<SimilarGames>({ view: "similar", id: appId }).then((value) => { if (live) setMore(value); }).catch(() => {});
    return () => { live = false; };
  }, [appId]);
  const asset = (file: string) => (appId ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/${file}` : undefined);
  const mine = Boolean(g && (g.owned || g.installed || g.store === "local")), steamInstall = g?.store === "steam" && g.steamId && g.owned && !g.installed && !m?.comingSoon;
  const storeable = Boolean(appId || m?.purchaseUrl), storeName = m?.origin ? "Store page" : "View on Steam";
  const unlocked = g?.steam?.achievementUnlocked, total = g?.steam?.achievementTotal;
  const tags = more.tags.length ? more.tags : [...new Set([...(m?.genres || []), ...(m?.tags || [])])].flatMap((name) => { const id = genreTag(name); return id ? [{ id, name }] : []; }).slice(0, 12);
  const share = m?.reviews?.total ? Math.round((m.reviews.positive / m.reviews.total) * 100) : undefined;
  const playing = p.friends.filter((f) => f.presence?.game && (appId ? f.presence.game.appId === appId : f.presence.game.name === g?.name));
  const facts = useMemo(() => ([
    ["Developer", m?.developers.join(", ")], ["Publisher", m?.publishers.join(", ")], ["Released", m?.comingSoon ? undefined : m?.releaseDate], ["Expected", m?.comingSoon ? m.releaseDate : undefined],
    ["Platforms", m?.platforms.map((x) => (x === "mac" ? "macOS" : "Windows")).join(", ") || (g?.store === "local" ? "This computer" : "")],
    ["Controller", m?.controller ? { full: "Full support", partial: "Partial support", none: "" }[m.controller] : ""],
    ["Steam Deck", g && !["Unavailable", "Not rated"].includes(deckLabel(g)) ? deckLabel(g) : ""],
  ] as [string, string | undefined][]).filter(([, value]) => value), [m, g]);
  const tool = (label: string, icon: IconName, run: () => void, on = false, pressed?: boolean) => <button className={"icon-button" + (on ? " toggled" : "")} title={label} aria-label={label} aria-pressed={pressed} onClick={run}><Icon name={icon} size={20} /></button>;
  return (
    <div className="game-page">
      <section className="detail-hero">
        <Backdrop key={p.id} wide={[g?.hero, art?.hero, m?.banner && !/capsule_231/.test(m.banner) ? m.banner : undefined, m?.screenshots[0]]} soft={[m?.capsule, art?.header, m?.cover, g?.customArtwork, g?.artwork, m?.portrait]} />
        <div className="hero-body"><Title key={p.id} name={name} logos={[g?.logo, asset("logo_2x.png"), asset("logo.png")]} /></div>
      </section>
      <div className="game-bar">
        <div className="game-cta hero-actions">
          {g?.installed ? <button className="primary play-button" disabled={!p.playable || p.running} onClick={() => act("launch")}>{!p.running && <Icon name="play" />}{p.running ? "Running" : "Play"}</button>
            // A game you own on Steam installs from Steam first.
            : steamInstall ? <button className="primary play-button" disabled={!p.playable} onClick={() => act("installSteam")}><Icon name="steam" />Install in Steam</button>
              : p.canDownload ? <button className="primary play-button" onClick={p.onDownload}><Icon name="download" />Download</button>
                : storeable ? <button className="primary play-button" onClick={() => act("store")}>{storeName}<Icon name="external" size={16} /></button> : null}
          {steamInstall && p.canDownload && <button onClick={p.onDownload}><Icon name="download" size={16} />Download</button>}
          {p.findInstall && <button onClick={p.findInstall}>Find installed game</button>}
        </div>
        <dl className="game-stats">
          {mine ? <>
            <div><dt>Last played</dt><dd>{p.lastPlayed}</dd></div>
            <div><dt>Playtime</dt><dd>{p.played}</dd></div>
            {total ? <div className="stat-progress"><dt>Achievements</dt><dd>{unlocked ?? 0} of {total}<progress aria-label="Achievements" max={total} value={unlocked ?? 0} /></dd></div> : null}
          </> : m ? <>
            {m.comingSoon ? <div><dt>Release</dt><dd>{countdown(m)}</dd></div> : m.price && <div><dt>Price</dt><dd><Price m={m} /></dd></div>}
            {share !== undefined && <div><dt>Reviews</dt><dd><Score m={m} /></dd></div>}
          </> : null}
        </dl>
        <div className="game-tools">
          {g && mine && tool(g.favorite ? "Remove from favorites" : "Add to favorites", "star", () => act("favorite"), g.favorite, Boolean(g.favorite))}
          {(appId || m) && !mine && (!m?.productType || m.productType === "game") && <button className={g?.saved ? "toggled" : ""} aria-pressed={Boolean(g?.saved)} onClick={() => act("saveGame")}><Icon name={g?.saved ? "heartFilled" : "heart"} />{g?.saved ? "Saved" : "Save to library"}</button>}
          {g?.installed && tool("Open folder", "folder", () => act("reveal"))}
          {storeable && (mine || p.canDownload) && <button onClick={() => act("store")}>{storeName}<Icon name="external" size={15} /></button>}
        </div>
      </div>
      {!p.playable && (m || g) && <p className="hint">{p.hasDownload ? "Packages are available from your feeds, but this game isn't verified to run natively here." : "This game doesn't run on this computer's system."}</p>}
      {p.progress}
      <div className="detail-layout">
        <div className="detail-main">
          {m && <MediaGallery key={p.id} images={m.screenshots} trailers={m.trailers} poster={m.capsule || m.banner} />}
          <About key={"about-" + p.id} text={m?.description || g?.steam?.about || g?.description || (p.loading ? "Loading…" : "No description yet. You can write one with Edit details.")} />
          {appId && <AchievementPanel key={appId} appId={appId} revision={p.revision} />}
          {appId && <News key={"news-" + appId} appId={appId} />}
        </div>
        <aside className="detail-side">
          {playing.length > 0 && <section className="side-card"><h2>Playing now</h2>{playing.map((f) => <button key={f.id} className="friend-line" onClick={() => p.onFriend(f.id)}><Avatar person={f} size={30} presence={f.presence} />{f.name}</button>)}</section>}
          {share !== undefined && <section className="side-card review-card"><h2>Player reviews</h2><div><b>{share}%</b><span><strong>{m!.reviews!.summary}</strong><small>{share}% positive of {m!.reviews!.total.toLocaleString()} on Steam</small></span></div><span className="review-bar" aria-hidden="true"><i style={{ width: share + "%" }} /></span></section>}
          {(tags.length > 0 || facts.length > 0) && <section className="side-card">
            {tags.length > 0 && <div className="tags">{tags.map((t) => <button key={t.id} onClick={() => p.onGenre(t)}>{t.name}</button>)}</div>}
            <dl className="facts compact">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </section>}
          {g && <section className="side-card"><h2>Manage</h2><div className="side-actions management">
            <button onClick={p.onManage}><Icon name="sliders" size={16} />Manage game</button>
            <button onClick={p.onEdit}><Icon name="pencil" size={16} />Edit details</button>
            {g.installed && <button onClick={p.onRepair}><Icon name="wrench" size={16} />Fix this game</button>}
            {p.uninstallable && <button disabled={p.running} onClick={() => act("uninstall")}><Icon name="trash" size={16} />{g.store === "steam" ? "Uninstall in Steam" : "Uninstall"}</button>}
            <button className="danger" onClick={() => act("removeGame")}><Icon name="x" size={16} />Remove from library</button>
          </div></section>}
        </aside>
      </div>
      <CapsuleShelf title="More like this" games={more.games.filter(p.tools.show)} tools={p.tools} />
    </div>
  );
}
