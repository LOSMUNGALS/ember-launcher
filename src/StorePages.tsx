import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { InfiniteLoader } from "./InfiniteLoader";
import { matchesSearch } from "./library-search";
import { cleanError } from "./people";
import { useSteamArt } from "./steam-art";
import { countdown, exactDate, storeGenres, storeLists, type StoreFront, type StoreList, type StorePage } from "./store-types";
import type { Game } from "./types";
import type { CatalogGame } from "./v2types";
import "./store.css";

/** What the store pages need from the rest of Ember. */
export interface StoreTools {
  open: (m: CatalogGame) => void;
  mine: (m: CatalogGame) => Game | undefined;
  menu: (event: React.MouseEvent, m: CatalogGame) => void;
  card: (m: CatalogGame) => React.ReactNode;
  save: (m: CatalogGame) => void;
  /** Hidden games and the review filter from Settings. */
  show: (m: CatalogGame) => boolean;
  recommended: CatalogGame[];
}
const steamId = (m: CatalogGame) => [m.steamAppId, m.appId].find((id) => id && /^\d{1,12}$/.test(id));
const inLibrary = (g?: Game) => Boolean(g && (g.owned || g.installed));
const still = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const compact = (n: number) => n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const askStore = <T,>(body: object): Promise<T> => window.ember2.call("storefront", body);

/** Tries every known picture, then asks Steam where it really is. */
export function WideArt({ m, sources, hero = false }: { m: { title: string; steamAppId?: string; appId?: string }; sources: (string | undefined)[]; hero?: boolean }) {
  const [failed, setFailed] = useState<string[]>([]), usable = sources.filter((s): s is string => Boolean(s) && !failed.includes(s!));
  const steam = useSteamArt(steamId(m as CatalogGame), !usable.length), extra = [hero ? steam?.hero : steam?.header, steam?.header].filter((s): s is string => Boolean(s) && !failed.includes(s!));
  const source = usable[0] || extra[0];
  return source ? <img src={source} alt="" loading="lazy" decoding="async" onError={() => setFailed((old) => [...old, source])} /> : <span className="art-name" aria-hidden="true">{steam ? m.title : ""}</span>;
}
export function Score({ m, words = false }: { m: CatalogGame; words?: boolean }) {
  if (!m.reviews?.total) return null;
  const share = Math.round((m.reviews.positive / m.reviews.total) * 100);
  return <span className={"score " + (share >= 80 ? "good" : share >= 60 ? "fair" : "poor")} title={`${m.reviews.summary}, ${m.reviews.total.toLocaleString()} reviews`}><Icon name="thumb" size={14} />{share}%{words && <small>{compact(m.reviews.total)} reviews</small>}</span>;
}
export function Price({ m, game }: { m: CatalogGame; game?: Game }) {
  if (inLibrary(game)) return <span className="price have"><Icon name="check" size={14} />{game!.installed ? "Installed" : "In library"}</span>;
  if (m.comingSoon || !m.price) return null;
  return <span className="price">{m.percent ? <><b>-{m.percent}%</b><s>{m.was}</s></> : null}<strong>{m.price}</strong></span>;
}
function Capsule({ m, tools, note }: { m: CatalogGame; tools: StoreTools; note?: React.ReactNode }) {
  return (
    <button className="capsule" data-nav-id={"steam-" + m.appId} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
      <span className="capsule-art"><WideArt m={m} sources={[m.capsule, m.cover]} /></span>
      <strong>{m.title}</strong>
      <span className="capsule-line">{note ?? <Score m={m} />}<Price m={m} game={tools.mine(m)} /></span>
    </button>
  );
}
/** A sideways row with arrows. */
export function Shelf({ title, note, more, children }: { title: string; note?: string; more?: React.ReactNode; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null), [edge, setEdge] = useState({ start: true, end: false });
  const look = () => { const el = row.current; if (el) setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 }); };
  useEffect(() => { look(); addEventListener("resize", look); return () => removeEventListener("resize", look); }, [children]);
  const move = (way: number) => row.current?.scrollBy({ left: way * row.current.clientWidth * 0.9, behavior: still() ? "auto" : "smooth" });
  return (
    <section className="store-shelf">
      <div className="section-heading"><div><h2>{title}</h2>{note && <small className="muted">{note}</small>}</div>
        <div className="shelf-tools">{more}<button className="icon-button" tabIndex={-1} aria-label={"Back in " + title} disabled={edge.start} onClick={() => move(-1)}><Icon name="back" /></button><button className="icon-button" tabIndex={-1} aria-label={"More in " + title} disabled={edge.end} onClick={() => move(1)}><Icon name="forward" /></button></div></div>
      <div className="shelf-row" ref={row} onScroll={look}>{children}</div>
    </section>
  );
}
export const CapsuleShelf = ({ title, note, games, tools, more }: { title: string; note?: string; games: CatalogGame[]; tools: StoreTools; more?: React.ReactNode }) =>
  games.length ? <Shelf title={title} note={note} more={more}>{games.map((m) => <Capsule key={m.appId} m={m} tools={tools} />)}</Shelf> : null;

const reason = (m: CatalogGame) => m.percent ? "On sale" : m.releaseTimestamp && Date.now() - m.releaseTimestamp < 75 * 86400000 ? "New release" : "Loved by players";
/** The big rotating picture at the top of All Games. */
function Spotlight({ games, tools }: { games: CatalogGame[]; tools: StoreTools }) {
  const [at, setAt] = useState(0), [shot, setShot] = useState(-1), [held, setHeld] = useState(false);
  const m = games[at % games.length];
  const go = (next: number) => { setAt((next + games.length) % games.length); setShot(-1); };
  useEffect(() => {
    if (held || still() || games.length < 2) return;
    const timer = setTimeout(() => { if (!document.hidden) go(at + 1); else setAt((n) => n); }, 9000);
    return () => clearTimeout(timer);
  }, [at, held, games.length]);
  const picture = shot >= 0 ? m.screenshots[shot] : undefined;
  return (
    <section className={"spotlight" + (held ? " held" : "")} aria-label="Featured games" onMouseEnter={() => setHeld(true)} onMouseLeave={() => { setHeld(false); setShot(-1); }} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="spot-main">
        <button className="spot-open" data-nav-id={"steam-" + m.appId} aria-label={"Open " + m.title} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
          <span className="spot-art" key={m.appId + shot}><WideArt m={m} hero sources={[picture, m.banner, m.screenshots[0], m.capsule]} /></span>
        </button>
        <div className="spot-copy" key={m.appId}>
          <em>{reason(m)}</em>
          <h2>{m.title}</h2>
          <p className="spot-tags">{(m.tags.length ? m.tags : m.genres).slice(0, 4).map((t) => <span key={t}>{t}</span>)}</p>
          <div className="spot-buy"><Score m={m} words /><Price m={m} game={tools.mine(m)} /></div>
        </div>
        <div className="spot-shots" aria-hidden="true">{m.screenshots.slice(0, 4).map((src, i) => <span key={src} className={shot === i ? "on" : ""} onMouseEnter={() => setShot(i)} onClick={() => tools.open(m)}><img src={src.replace("1920x1080", "600x338")} alt="" onError={(e) => { if (e.currentTarget.src !== src) e.currentTarget.src = src; }} /></span>)}</div>
      </div>
      <div className="spot-list">{games.map((g, i) => (
        <button key={g.appId} aria-pressed={g === m} onClick={() => go(i)}><span className="spot-thumb"><WideArt m={g} sources={[g.cover, g.capsule]} /></span><span>{g.title}</span>{g === m && <i key={at + String(held)} />}</button>
      ))}</div>
    </section>
  );
}
/** Steam-style list: point at a game to see more of it. */
function Charts({ front, tools, onList }: { front: StoreFront; tools: StoreTools; onList: (list: StoreList) => void }) {
  const tabs = ([["fresh", "New and popular", "new"], ["rated", "Best reviewed", "rated"], ["free", "Free to play", "free"], ["played", "Most played now", "popular"]] as const).filter(([key]) => front[key].filter(tools.show).length > 3);
  const [tab, setTab] = useState<string>(tabs[0]?.[0] || "fresh"), [look, setLook] = useState<string>();
  const current = tabs.find(([key]) => key === tab) || tabs[0];
  if (!current) return null;
  const games = front[current[0]].filter(tools.show).slice(0, 10), m = games.find((g) => g.appId === look) || games[0];
  return (
    <section className="store-charts">
      <div className="tab-row" role="tablist" aria-label="Lists">{tabs.map(([key, label]) => <button key={key} role="tab" aria-selected={key === current[0]} onClick={() => { setTab(key); setLook(undefined); }}>{label}</button>)}<span className="toolbar-spacer" /><button className="link" onClick={() => onList(current[2])}>See more<Icon name="forward" size={15} /></button></div>
      <div className="charts-body">
        <div className="charts-list">{games.map((g) => (
          <button key={g.appId} className={g === m ? "on" : ""} data-nav-id={"steam-" + g.appId} onMouseEnter={() => setLook(g.appId)} onFocus={() => setLook(g.appId)} onClick={() => tools.open(g)} onContextMenu={(e) => tools.menu(e, g)}>
            <span className="charts-art"><WideArt m={g} sources={[g.cover, g.capsule]} /></span>
            <span className="charts-name"><strong>{g.title}</strong><small>{g.players !== undefined ? g.players.toLocaleString() + " playing" : (g.tags.length ? g.tags : g.genres).slice(0, 3).join(", ")}</small></span>
            <Price m={g} game={tools.mine(g)} />
          </button>
        ))}</div>
        <aside className="charts-look" key={m.appId}>
          <h3>{m.title}</h3><Score m={m} words />
          <p className="spot-tags">{(m.tags.length ? m.tags : m.genres).slice(0, 5).map((t) => <span key={t}>{t}</span>)}</p>
          <div>{m.screenshots.slice(0, 3).map((src) => <img key={src} src={src.replace("1920x1080", "600x338")} alt="" onError={(e) => { if (e.currentTarget.src !== src) e.currentTarget.src = src; }} />)}</div>
        </aside>
      </div>
    </section>
  );
}

interface View { list: StoreList | "front"; tag: number; name?: string }
// Coming back from a game finds the store as it was left.
const kept: { view: View; front?: StoreFront; pages: Map<string, StorePage> } = { view: { list: "front", tag: 0 }, pages: new Map() };
export function setStoreView(view: View = { list: "front", tag: 0 }) { kept.view = view; }
export const genreTag = (name: string) => storeGenres.find(([, label]) => label === name)?.[0] || 0;

/** `feed` is the search result or popular list the rest of Ember already loads. */
export function AllGames({ tools, query, feed, onSearchEnd }: { tools: StoreTools; query: string; feed: { games: CatalogGame[]; hasMore: boolean; loading: boolean; more: () => Promise<unknown>; label: string }; onSearchEnd: () => void }) {
  const [view, setView] = useState(kept.view), [front, setFront] = useState(kept.front), [error, setError] = useState(""), [attempt, setAttempt] = useState(0);
  const [hideMine, setHideMine] = useState(false), [least, setLeast] = useState(0);
  const go = (next: View) => { kept.view = next; setView(next); setError(""); if (query) onSearchEnd(); document.querySelector(".v2-main")?.scrollTo({ top: 0 }); };
  const searching = Boolean(query.trim()), showFront = !searching && view.list === "front", list: StoreList = view.list === "front" ? "popular" : view.list;
  const own = !searching && !showFront && (list !== "popular" || view.tag > 0), key = [list, view.tag].join();
  const [page, setPage] = useState<StorePage | undefined>(kept.pages.get(key)), [loading, setLoading] = useState(false), wanted = useRef("");
  useEffect(() => {
    if (!showFront) return;
    let live = true;
    void askStore<StoreFront>({ view: "front" }).then((value) => { kept.front = value; if (live) { setFront(value); setError(""); } }).catch((e) => { if (live) setError(cleanError(e)); });
    return () => { live = false; };
  }, [showFront, attempt]);
  const load = async (n: number) => {
    const id = key; wanted.current = id; setLoading(true);
    try {
      const next = await askStore<StorePage>({ view: "browse", list, tag: view.tag, page: n }), old = n ? kept.pages.get(id)?.games || [] : [];
      kept.pages.set(id, { ...next, games: [...new Map([...old, ...next.games].map((g) => [g.appId, g])).values()] });
      if (wanted.current === id) { setPage(kept.pages.get(id)); setError(""); }
    } catch (e) { if (wanted.current === id) setError(cleanError(e)); throw e; } finally { if (wanted.current === id) setLoading(false); }
  };
  useEffect(() => { if (!own) return; setPage(kept.pages.get(key)); if (!kept.pages.has(key)) void load(0).catch(() => {}); }, [own, key, attempt]);
  const games = (own ? page?.games || [] : feed.games).filter((m) => tools.show(m) && !(hideMine && inLibrary(tools.mine(m))) && !(least && !(m.reviews?.total && (m.reviews.positive / m.reviews.total) * 100 >= least)));
  // Entries that no store has a picture for would only be grey boxes in the grid.
  const pictured = games.filter((m) => m.portrait || m.cover || steamId(m)), plain = games.filter((m) => !pictured.includes(m));
  const busy = own ? loading : feed.loading, genre = storeGenres.find(([id]) => id === view.tag)?.[1] || view.name, listName = storeLists.find(([id]) => id === list)![1];
  const spotlight = useMemo(() => {
    const fit = (front?.featured || []).filter((m) => tools.show(m) && !inLibrary(tools.mine(m)));
    const start = fit.length > 6 ? (new Date().getDate() * 3) % (fit.length - 5) : 0;
    return fit.slice(start, start + 6);
  }, [front]);
  return (
    <div className="store">
      <div className="store-bar">
        <h1>{searching ? "Search" : "All Games"}</h1>
        <div className="tab-row" role="tablist" aria-label="Store" data-nav-tabs="">
          <button role="tab" aria-selected={showFront} onClick={() => go({ list: "front", tag: 0 })}>Discover</button>
          {storeLists.map(([id, label]) => <button key={id} role="tab" aria-selected={!searching && !showFront && list === id} onClick={() => go({ ...view, list: id })}>{label}</button>)}
        </div>
        <select aria-label="Genre" value={view.tag} onChange={(e) => go({ list, tag: Number(e.target.value) })}><option value={0}>All genres</option>{view.tag > 0 && !storeGenres.some(([id]) => id === view.tag) && <option value={view.tag}>{view.name}</option>}{storeGenres.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      {showFront ? front ? <>
        {front.old && <p className="hint">Steam isn't answering, so this page may be a little out of date.</p>}
        {spotlight.length > 0 && <Spotlight games={spotlight} tools={tools} />}
        <CapsuleShelf title="On sale now" games={front.sale.filter((m) => tools.show(m) && !inLibrary(tools.mine(m)))} tools={tools} more={<button className="link" onClick={() => go({ list: "sale", tag: 0 })}>See all</button>} />
        <section><div className="section-heading"><h2>Browse by genre</h2></div>
          <div className="genre-tiles">{front.genres.slice(0, 12).map((g) => <button key={g.id} onClick={() => go({ list: "popular", tag: g.id })}><img src={g.art} alt="" loading="lazy" /><span>{g.name}</span></button>)}</div></section>
        <Charts front={front} tools={tools} onList={(next) => go({ list: next, tag: 0 })} />
        <CapsuleShelf title="Recommended for you" note="From the genres you play most." games={tools.recommended.filter((m) => !m.comingSoon).slice(0, 18)} tools={tools} />
        <button className="browse-all" onClick={() => go({ list: "popular", tag: 0 })}>Browse every game on Steam<Icon name="forward" size={18} /></button>
      </> : error ? <div className="empty large"><Icon name="compass" size={28} /><h2>The store didn't load</h2><p>{error}</p><button onClick={() => { setError(""); setAttempt((n) => n + 1); }}>Try again</button></div>
        : <div className="store-waiting" role="status" aria-label="Loading the store"><span /><span /><span /></div>
      : <>
        <div className="browse-head">
          <div><h2>{searching ? `Results for "${query.trim()}"` : [listName, genre].filter(Boolean).join(" · ")}</h2>{own && page?.total !== undefined && <small className="muted">{page.total.toLocaleString()} games</small>}</div>
          <span className="toolbar-spacer" />
          <label className="check"><input type="checkbox" checked={hideMine} onChange={(e) => setHideMine(e.target.checked)} />Hide games I have</label>
          <select aria-label="Minimum rating" value={least} onChange={(e) => setLeast(Number(e.target.value))}><option value={0}>Any review score</option><option value={70}>70% or better</option><option value={80}>80% or better</option><option value={90}>90% or better</option></select>
        </div>
        <div className="game-collection grid">{pictured.map(tools.card)}{busy && !games.length && Array.from({ length: 12 }, (_, i) => <span className="v2-card waiting" key={i} />)}</div>
        {plain.length > 0 && <details className="plain-names"><summary>{plain.length} more without store artwork</summary><div>{plain.map((m) => <button key={m.appId} className="link" onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>{m.title}</button>)}</div></details>}
        {!games.length && !busy && <div className="empty large"><Icon name="search" size={26} /><h2>{error ? "This list didn't load" : "No games found"}</h2><p>{error || (searching ? "Check the spelling, or try part of the name." : "Loosen the filters to see more.")}</p>{error ? <button onClick={() => setAttempt((n) => n + 1)}>Try again</button> : (hideMine || least > 0) && <button onClick={() => { setHideMine(false); setLeast(0); }}>Clear filters</button>}</div>}
        <InfiniteLoader hasMore={own ? Boolean(page?.hasMore) : feed.hasMore} loading={busy && games.length > 0} onLoad={own ? () => load((page?.page || 0) + 1) : feed.more} />
      </>}
    </div>
  );
}

/** Loads full details for a chart that only knows names and numbers. */
function useItems(ids: string[]) {
  const key = ids.join(), [items, setItems] = useState<Map<string, CatalogGame>>(() => lastItems.get(key) || new Map());
  useEffect(() => {
    if (!key) return;
    let live = true;
    setItems(lastItems.get(key) || new Map());
    void askStore<CatalogGame[]>({ view: "items", ids: key.split(",") }).then((list) => { const map = new Map(list.map((g) => [g.appId, g])); if (lastItems.size > 6) lastItems.clear(); lastItems.set(key, map); if (live) setItems(map); }).catch(() => { /* The chart's own entries still work. */ });
    return () => { live = false; };
  }, [key]);
  return items;
}
const lastItems = new Map<string, Map<string, CatalogGame>>();
const merge = (entry: CatalogGame, items: Map<string, CatalogGame>): CatalogGame => { const full = items.get(entry.steamAppId || entry.appId); return full ? { ...entry, ...full, chartRank: entry.chartRank } : entry; };
const Save = ({ m, tools }: { m: CatalogGame; tools: StoreTools }) => { const saved = Boolean(tools.mine(m)?.saved); return <button className={"icon-button save-heart" + (saved ? " toggled" : "")} aria-pressed={saved} title={saved ? "Saved to your library" : "Save to library"} aria-label={(saved ? "Saved: " : "Save ") + m.title} onClick={() => tools.save(m)}><Icon name={saved ? "heartFilled" : "heart"} /></button>; };

export function ComingSoon({ entries, tools, query, note, refresh, busy }: { entries: CatalogGame[]; tools: StoreTools; query: string; note?: string; refresh: () => void; busy: boolean }) {
  const [order, setOrder] = useState(lastOrder);
  const items = useItems(useMemo(() => entries.flatMap((m) => steamId(m) || []), [entries]));
  const games = entries.map((m) => merge(m, items)).filter((m) => m.comingSoon !== false && tools.show(m) && (!query || matchesSearch(query, m.title)));
  const lead = order === "wanted" && !query ? games.slice(0, 5) : [], rest = games.slice(lead.length);
  const months = useMemo(() => {
    const groups = new Map<string, CatalogGame[]>();
    for (const m of [...games].sort((a, b) => (exactDate(a) || Infinity) - (exactDate(b) || Infinity))) {
      const at = exactDate(m), key = at ? new Date(at).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) : "No date yet";
      groups.set(key, [...(groups.get(key) || []), m]);
    }
    return [...groups];
  }, [games]);
  const tile = (m: CatalogGame) => {
    const at = exactDate(m), day = at ? new Date(at) : undefined;
    return (
      <article className="soon" key={m.appId}>
        <button className="soon-open" data-nav-id={"steam-" + m.appId} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
          <span className="capsule-art"><WideArt m={m} sources={[m.capsule, items.size ? m.cover : undefined]} />{day && <time><b>{day.getUTCDate()}</b>{day.toLocaleDateString(undefined, { month: "short", timeZone: "UTC" })}</time>}</span>
          <strong>{m.title}</strong><small>{countdown(m)}{(m.tags.length ? m.tags : m.genres).length > 0 && " · " + (m.tags.length ? m.tags : m.genres).slice(0, 2).join(", ")}</small>
        </button><Save m={m} tools={tools} />
      </article>
    );
  };
  return (
    <div className="store">
      <div className="store-bar">
        <h1>Coming Soon</h1>
        <div className="tab-row" role="tablist" aria-label="Order" data-nav-tabs="">{([["wanted", "Most wanted"], ["date", "By date"]] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={order === id} onClick={() => { lastOrder = id; setOrder(id); }}>{label}</button>)}</div>
        <span className="toolbar-spacer" /><button className="icon-button" title="Refresh list" aria-label="Refresh list" disabled={busy} onClick={refresh}><Icon name="refresh" /></button>
      </div>
      {note && <p className="hint">{note}</p>}
      {lead.length > 0 && <section className="soon-lead" aria-label="Most wanted">{lead.map((m, i) => (
        <article key={m.appId}>
          <button data-nav-id={"steam-" + m.appId} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
            <WideArt m={m} hero={!i} sources={i ? [m.capsule] : [items.size ? m.banner : undefined, m.capsule]} />
            <span><b>{i + 1}</b><strong>{m.title}</strong><small>{countdown(m)}</small></span>
          </button><Save m={m} tools={tools} />
        </article>
      ))}</section>}
      {order === "date" ? months.map(([name, list]) => <section key={name}><div className="section-heading"><h2>{name}</h2><small className="muted">{list.length} {list.length === 1 ? "game" : "games"}</small></div><div className="soon-grid">{list.map(tile)}</div></section>) : <div className="soon-grid">{rest.map(tile)}</div>}
      {!games.length && <div className="empty large"><Icon name="calendar" size={28} /><h2>{query ? "No upcoming games match" : "Loading upcoming games…"}</h2></div>}
      <p className="source-note">Steam's most wishlisted upcoming games. Dates can still change.</p>
    </div>
  );
}
let lastOrder: "wanted" | "date" = "wanted";

export function TopSellers({ entries, tools, query, note, refresh, busy, region }: { entries: CatalogGame[]; tools: StoreTools; query: string; note?: string; refresh: () => void; busy: boolean; region: string }) {
  const [tab, setTab] = useState(lastChart), [played, setPlayed] = useState<CatalogGame[] | undefined>(lastPlayed), [error, setError] = useState("");
  const items = useItems(useMemo(() => entries.flatMap((m) => steamId(m) || []), [entries]));
  useEffect(() => {
    if (tab !== "played") return;
    let live = true;
    void askStore<CatalogGame[]>({ view: "played" }).then((list) => { lastPlayed = list; if (live) { setPlayed(list); setError(""); } }).catch((e) => { if (live) setError(cleanError(e)); });
    return () => { live = false; };
  }, [tab]);
  const ranked = (tab === "played" ? (played || []).map((m, i) => ({ m, rank: i + 1 })) : entries.map((m, i) => ({ m: merge(m, items), rank: m.chartRank || i + 1 }))).filter(({ m }) => !tools.mine(m)?.hidden && (!query || matchesSearch(query, m.title)));
  const podium = query ? [] : ranked.slice(0, 3), most = Math.max(1, ...ranked.map(({ m }) => m.players || 0));
  return (
    <div className="store">
      <div className="store-bar">
        <h1>Top Sellers</h1>
        <div className="tab-row" role="tablist" aria-label="Chart" data-nav-tabs="">{([["sellers", "Top sellers"], ["played", "Most played now"]] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => { lastChart = id; setTab(id); }}>{label}</button>)}</div>
        <span className="toolbar-spacer" /><button className="icon-button" title="Refresh list" aria-label="Refresh list" disabled={busy} onClick={refresh}><Icon name="refresh" /></button>
      </div>
      {note && tab === "sellers" && <p className="hint">{note}</p>}
      {podium.length === 3 && <section className="podium" aria-label="Top three">{podium.map(({ m, rank }) => (
        <button key={m.appId} data-nav-id={"steam-" + m.appId} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
          <WideArt m={m} hero={rank === 1} sources={rank === 1 ? [items.size || tab === "played" ? m.banner : undefined, m.capsule] : [m.capsule]} /><b>{rank}</b>
          <span><strong>{m.title}</strong><span className="capsule-line">{m.players !== undefined ? <span className="players">{m.players.toLocaleString()} playing</span> : <Score m={m} words />}<Price m={m} game={tools.mine(m)} /></span></span>
        </button>
      ))}</section>}
      <ol className="chart-list" start={podium.length + 1}>{ranked.slice(podium.length).map(({ m, rank }) => (
        <li key={m.appId}><button data-nav-id={"steam-" + m.appId} onClick={() => tools.open(m)} onContextMenu={(e) => tools.menu(e, m)}>
          <b>{rank}</b><span className="charts-art"><WideArt m={m} sources={[items.size || tab === "played" ? m.cover : undefined]} /></span>
          <span className="charts-name"><strong>{m.title}</strong><small>{(m.tags.length ? m.tags : m.genres).slice(0, 4).join(", ")}</small></span>
          {m.players !== undefined ? <span className="chart-players"><span className="players">{m.players.toLocaleString()} playing</span><i style={{ width: Math.max(2, (m.players / most) * 100) + "%" }} /></span> : <Score m={m} words />}
          <Price m={m} game={tools.mine(m)} />
        </button></li>
      ))}</ol>
      {!ranked.length && <div className="empty large"><Icon name="trending" size={28} /><h2>{query ? "No games in this chart match" : error ? "This chart didn't load" : "Loading the chart…"}</h2>{error && <p>{error}</p>}</div>}
      <p className="source-note">{tab === "played" ? "People playing on Steam right now, updated every few minutes." : `Steam's best-selling games${region ? " in " + region : ""}, updated hourly.`}</p>
    </div>
  );
}
let lastChart: "sellers" | "played" = "sellers", lastPlayed: CatalogGame[] | undefined;
