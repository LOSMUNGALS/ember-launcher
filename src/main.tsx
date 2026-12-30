import {SaveProtection} from './SaveProtection';
import {Personalization,DisplayPreferences} from './Personalization';
import {CloudLibrary} from './CloudLibrary';
import { Trailer } from './Trailer';
import {AccountGate, type AccountUser} from './AccountGate';
import {Updates} from './Updates';
import {Feedback} from './Feedback';
import {GameRepair} from './GameRepair';
import {GameManagement,StorageManager} from './LibraryTools';
import {matchesSearch} from './library-search';
import {downloadStage,downloadAdvice} from './download-health';
import {LauncherUpdateDialog} from './LauncherUpdateDialog';
import { SourcePicker, SourceSettings } from "./DownloadSources";
import { InfiniteLoader } from './InfiniteLoader';
import { catalogCandidates } from './catalog-view';
import {downloadOptions} from './package-matching';
import {useArtworkTheme} from './useArtworkTheme';
import { belongsInLibrary } from "./library-membership";
import { ScreenshotGallery } from "./ScreenshotGallery";
import { Icon, type IconName } from "./icons";
import { HearthLayer, HearthPreferences } from "./Hearth";
import { GuideMenu, HearthHome, PadBadge } from "./HearthHome";
import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import type { Game } from "./types";
import type { CatalogGame, V2Snapshot, V2Action, Preferences } from "./v2types";
import { AchievementPanel, AchievementsPage, AchievementPreferences } from "./Achievements";
import {
  AboutGame,
  playedSeconds,
  deckLabel,
} from "./SteamDetails";
import { quality } from "./recommendations";
import { homeSelection } from "./home";
import { GameCover } from "./GameCover";
import { steamCoverSources } from "./steam-covers";
import { UsersPage, FriendsPage, SocialPreferences } from "./SocialPages";
import { ProfilePage } from "./Profile";
import { ChatWindow } from "./Chat";
import { AwardsPage, EventGamePage, EventHero, EventsPage, SalePage } from "./EventPages";
import { events, isLive, liveEvents } from "./event-data";
import { Avatar, cleanError, profileTheme, useSocial } from "./people";
import "./ember.css";
import "./social.css";
const navigation = [
  ["", ["Home"]],
  ["Library", ["Library", "Steam Library", "Achievements"]],
  ["Discover", ["All Games", "Coming Soon", "Top Sellers", "Events"]],
  ["Social", ["Users", "Friends"]],
  ["Ember", ["Downloads", "Feedback", "Settings"]],
] as const;
const icons: Record<string, IconName> = {
  Home: "home",
  Library: "library",
  "Steam Library": "steam",
  Achievements: "trophy",
  "All Games": "compass",
  "Coming Soon": "calendar",
  "Top Sellers": "trending",
  Events: "ticket",
  Users: "users",
  Friends: "friends",
  Downloads: "download",
  Feedback: "message",
  Settings: "settings",
};
/** Pages where the game search in the top bar would only get in the way. */
const ownSearch = ["Events", "Settings", "Downloads", "Users", "Friends", "Profile"];
const compact = (n: number) => n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 });
const statusFilters = [["all", "All games"], ["installed", "Installed"], ["favorite", "Favorites"], ["controller", "Controller support"], ["uninstalled", "Not installed"], ["owned", "Owned"], ["saved", "Saved"], ["playing", "Playing"], ["finished", "Finished"], ["backlog", "Backlog"], ["hidden", "Hidden"]];
const percent = (m?: CatalogGame) =>
  m?.reviews?.total ? Math.round((m.reviews.positive / m.reviews.total) * 100) : undefined;
const relativeDay = (ms: number) => {
  const days = Math.floor((Date.now() - ms) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return days + " days ago";
  const date = new Date(ms);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};
const hours = (seconds: number) =>
  (seconds / 3600).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
  " h";
const bytes = (n: number) =>
  n >= 1024 ** 3
    ? (n / 1024 ** 3).toFixed(1) + " GB"
    : n >= 1024 ** 2
      ? (n / 1024 ** 2).toFixed(1) + " MB"
      : (n / 1024).toFixed(1) + " KB";
const last = (g: Game) =>
  g.steam?.lastPlayed
    ? g.steam.lastPlayed * 1000
    : Date.parse(g.lastPlayed || "") || 0;
const playLabel = (g: Game) =>
  g.store === "steam" && g.steam?.playtimeMinutes === undefined
    ? "Unavailable"
    : hours(playedSeconds(g));
function App({user,logout}:{user:AccountUser;logout:()=>void}) {
  const [repair,setRepair]=useState<{id:string;name:string}>();
  const [managing,setManaging]=useState<string>(),[collection,setCollection]=useState('all');
  const [context,setContext]=useState<{game?:Game;meta?:CatalogGame;id:string;x:number;y:number}>();
  const searchInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{const key=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();if(searchInput.current?.hidden){setDetail(undefined);setPage('Library');setFilter('all');setCollection('all');requestAnimationFrame(()=>{searchInput.current?.focus();searchInput.current?.select()})}else{searchInput.current?.focus();searchInput.current?.select()}}if(event.key==='Escape')setContext(undefined)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
  const catalogRequest=useRef(0);
  const [updateDialog,setUpdateDialog]=useState(false),[unreadUpdates,setUnreadUpdates]=useState(false),[updatesVisit,setUpdatesVisit]=useState(0);
  const announcementsRequest=useRef(0);
  const readAnnouncements=useCallback(async(through:number)=>{
    const request=++announcementsRequest.current;
    const status=await window.ember2.call('readAnnouncements',{through});
    if(request===announcementsRequest.current)setUnreadUpdates(status.unread);
  },[]);
  useEffect(()=>{
    let active=true;
    const check=async()=>{const request=++announcementsRequest.current;try{const status=await window.ember2.call('announcementStatus');if(active&&request===announcementsRequest.current)setUnreadUpdates(status.unread);}catch{/* Account gate handles service outages. */}};
    void check();const timer=setInterval(()=>void check(),30000);
    const focus=()=>void check();window.addEventListener('focus',focus);
    return()=>{active=false;announcementsRequest.current++;clearInterval(timer);window.removeEventListener('focus',focus);};
  },[]);
  const [snap, setSnap] = useState<V2Snapshot>(),
    [page, setPage] = useState("Home"),
    [collapsed, setCollapsed] = useState(false),
    [error, setError] = useState(""),
    [pending, setPending] = useState(0),
    [detail, setDetail] = useState<string>(),
    [meta, setMeta] = useState<CatalogGame>(),
    [sources, setSources] = useState(false),
    [edit, setEdit] = useState<Game>();
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [sort, setSort] = useState("name"),
    [view, setView] = useState("grid"),
    [filter, setFilter] = useState("all"),
    [genre, setGenre] = useState("all"),
    [platform, setPlatform] = useState("all"),
    [results, setResults] = useState<CatalogGame[]>([]),
    [pageIndex, setPageIndex] = useState(0),
    [hasMore, setHasMore] = useState(false),
    [sourceLabel, setSourceLabel] = useState(""),
    [clock, setClock] = useState(Date.now()),
    [rating, setRating] = useState(0),
    [reviewCount, setReviewCount] = useState(0),
    [year, setYear] = useState("all"),
    [rankLimit, setRankLimit] = useState(20),
    [showFilters, setShowFilters] = useState(false),
    [guide, setGuide] = useState(false),
    [starting, setStarting] = useState<string>(),
    [eventId, setEventId] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const social = useSocial(), [profileId, setProfileId] = useState(user.id), [profileFrom, setProfileFrom] = useState(""), [profileAccent, setProfileAccent] = useState("");
  const [chats, setChats] = useState<number[]>([]), [activeChat, setActiveChat] = useState(0), [chatShown, setChatShown] = useState(false);
  const openChat = useCallback((id: number) => { setChats((old) => (old.includes(id) ? old : [...old, id])); setActiveChat(id); setChatShown(true); }, []);
  const closeChat = (id: number) => { const rest = chats.filter((n) => n !== id); setChats(rest); if (activeChat === id) setActiveChat(rest.at(-1) || 0); if (!rest.length) setChatShown(false); };
  // An invitation opens its chat by itself, so Play Game is one click away.
  useEffect(() => window.ember2.onSocial((event) => {
    if (event.type === "open-chat") openChat(event.id);
    else if (event.type === "message" && event.message.kind === "invite" && event.message.sender === event.with) openChat(event.with);
  }), [openChat]);
  const me = social.data?.me || { id: user.id, name: user.displayName || user.username, role: user.role, avatar: 0, accent: "" };
  const socialCount = (social.data?.incoming.length || 0) + (social.data?.friends.reduce((sum, f) => sum + f.unread, 0) || 0);
  // Every page and game opens at the top, not at the previous page's scroll position.
  // Only event pages are long lists to browse, so those pick up where they were left.
  const eventScroll = useRef(0);
  useEffect(() => { mainRef.current?.scrollTo({ top: page === "Events" && eventId && !detail ? eventScroll.current : 0 }); }, [page, detail, profileId, eventId]);
  const latestSnapshot = useRef<V2Snapshot | undefined>(undefined);
  const refreshTask = useRef<Promise<void> | undefined>(undefined);
  const refresh = useCallback(() => {
    if(refreshTask.current) return refreshTask.current;
    refreshTask.current = (async()=>{
      const next = await window.ember2.call('snapshot',{sourcesRevision:latestSnapshot.current?.sourcesRevision});
      if(!next.state.sources) next.state.sources=latestSnapshot.current?.state.sources || [];
      latestSnapshot.current=next;setSnap(next);
    })().finally(()=>{refreshTask.current=undefined});
    return refreshTask.current;
  },[]);
  const call = useCallback(
    async (action: V2Action, p?: any) => {
      setPending((n) => n + 1);
      setError("");
      try {
        const result = await window.ember2.call(action, p);
        if (action === "launch" && latestSnapshot.current?.hearth) setStarting(p.id);
        await refresh();
        return result;
      } catch (e) {
        setError(
          String(e).replace(
            /^Error: Error invoking remote method '[^']+': Error: /,
            "",
          ),
        );
        return undefined;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [refresh],
  );
  useEffect(()=>{
    let active=true;
    const updateStatus=async()=>{try{const launcherUpdate=await window.ember2.call('launcherUpdateStatus');if(active)setSnap(current=>current?{...current,launcherUpdate}:current);}catch{/* Retry at the next poll or focus. */}};
    void updateStatus();const timer=setInterval(()=>void updateStatus(),60000);
    const focus=()=>void updateStatus();window.addEventListener('focus',focus);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',focus);};
  },[]);
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
    const off = window.ember2.subscribe(
      () => void refresh().catch((e) => setError(String(e))),
    );
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 350);
    return () => clearTimeout(timer);
  }, [search]);
  const detailGame=snap?.games.find(g=>g.id===detail);
  const detailCatalogId=detail?.startsWith('steam-')?detail.slice(6):detailGame?.catalogId||detailGame?.steamId;
  useEffect(() => {
    let current = true;
    setMeta(undefined);
    setSources(false);
    if (detailCatalogId)
      void window.ember2
        .call("detail", { id: detailCatalogId })
        .then((m) => {
          if (current) {
            if (!m) setDetail(undefined);
            setMeta(m || undefined);
            void refresh();
          }
        })
        .catch((e) => {
          if (current) setError(cleanError(e));
        });
    return () => {
      current = false;
    };
  }, [detail, detailCatalogId, refresh]);
  useEffect(() => {
    let current = true;
    catalogRequest.current++;
    setResults([]);
    setPageIndex(0);
    setHasMore(false);
    setSourceLabel("");
    if (["All Games", "Coming Soon"].includes(page)) {
      setPending((n) => n + 1);
      void window.ember2
        .call("catalog", {
          kind: page === "Coming Soon" ? "coming" : "all",
          term: query,
          page: 0,
        })
        .then((r) => {
          if (current) {
            setResults(r.games);
            setHasMore(r.hasMore);
            setSourceLabel(r.source);
            void refresh();
          }
        })
        .catch((e) => {
          if (current) setError(String(e));
        })
        .finally(() => setPending((n) => n - 1));
    } else if (page === "Top Sellers") void call("rankings", { offset: 0 });
    return () => {
      current = false;
    };
  }, [page, query, page==='Coming Soon'?snap?.state.charts?.coming?.updated:undefined]);
  const navigate = (next: string) => {
    if(next==='Updates')setUpdatesVisit(n=>n+1);
    if(next==="Profile"){setProfileId(user.id);setProfileFrom("");}
    eventScroll.current=0;setEventId("");
    setPage(next);
    setDetail(undefined);
    setSearch("");
    setFilter("all");
    setCollection('all');setContext(undefined);
    setGenre("all");
    setPlatform("all");
    setRating(0);
    setReviewCount(0);
    setYear("all");
    setShowFilters(false);
    setError("");
  };
  const openProfile = (id: number) => {
    const from = page === "Profile" ? profileFrom : ["Users", "Friends"].includes(page) ? page : "";
    navigate("Profile"); setProfileId(id); setProfileFrom(from);
  };
  useEffect(() => {
    if (!starting) return;
    // The game takes over the screen; until then, show that something is happening.
    const clear = () => setStarting(undefined), timer = setTimeout(clear, 8000);
    window.addEventListener("blur", clear);
    return () => { clearTimeout(timer); window.removeEventListener("blur", clear); };
  }, [starting]);
  const hearthBack = useRef(() => {});
  hearthBack.current = () => { if (detail) setDetail(undefined); else if (page === "Events" && eventId) navigate("Events"); else if (page !== "Home") navigate(page === "Profile" && profileFrom ? profileFrom : "Home"); };
  useEffect(() => {
    if (!snap?.hearth) { setGuide(false); return; }
    const back = () => hearthBack.current(), menu = (event: Event) => { event.preventDefault(); setGuide(true); };
    window.addEventListener("hearth-back", back);
    window.addEventListener("hearth-menu", menu);
    return () => { window.removeEventListener("hearth-back", back); window.removeEventListener("hearth-menu", menu); };
  }, [snap?.hearth]);
  const filteredDiscovery=filter!=='all'||genre!=='all'||platform!=='all'||rating>0||reviewCount>0||year!=='all';
  const home=useMemo(()=>{if(!snap)return;const hidden=new Set(snap.games.filter(g=>g.hidden).flatMap(g=>[g.steamId,g.catalogId].filter(Boolean)));const catalog=Object.fromEntries(Object.entries(snap.state.catalog).filter(([id,game])=>!hidden.has(id)&&!hidden.has(game.steamAppId||game.appId)));return homeSelection(snap.games.filter(g=>!g.hidden),catalog,snap.state.preferences,snap.state.visits,snap.running,liveEvents(Date.now()))},[snap]);
  const gamesByCatalog=useMemo(()=>{
    const index=new Map<string,Game>();
    for(const game of snap?.games||[])for(const id of [game.steamId,game.catalogId])if(id)index.set(id,game);
    return index;
  },[snap]);
  const discoveryGames=useMemo(()=>snap?catalogCandidates(results,snap.state.catalog,page==='Coming Soon'?'coming':'all',filteredDiscovery).filter(m=>quality(m,snap.state.preferences)):[],[results,snap,page,filteredDiscovery]);
  const genres=useMemo(()=>[...new Set(Object.values(snap?.state.catalog||{}).flatMap(g=>g.genres))].sort(),[snap]);
  const detailMeta=meta||(detailCatalogId?snap?.state.catalog[detailCatalogId]:undefined);
  // Offer Download only when an enabled feed actually has a package for this game.
  const detailDownloads=useMemo(()=>detail?downloadOptions(snap?.state.sources||[],detailMeta?.origin?undefined:detailMeta?.steamAppId||detailMeta?.appId||detailGame?.steamId,detailMeta?.title||detailGame?.name||'',snap?.platform||'').length:0,[detail,snap?.state.sources,snap?.platform,detailMeta?.origin,detailMeta?.steamAppId,detailMeta?.appId,detailMeta?.title,detailGame?.steamId,detailGame?.name]);
  const loadMore=async()=>{
    const request=catalogRequest.current;
    const r=await call('catalog',{kind:page==='Coming Soon'?'coming':'all',term:query,page:pageIndex+1});
    if(request!==catalogRequest.current)return;
    if(!r)throw Error('Unable to load more games');
    setResults(old=>[...new Map([...old,...r.games].map(g=>[g.appId,g])).values()]);setPageIndex(n=>n+1);setHasMore(r.hasMore);
  };
  const themeGame=detail?snap?.games.find(g=>g.id===detail||Boolean(g.catalogId===detail.replace(/^steam-/,''))):home?.heroGame;
  const themeMeta=detail?detailMeta:home?.heroMeta;
  const artworkTheme=useArtworkTheme([themeGame?.customArtwork,themeMeta?.portrait,themeGame?.artwork,themeMeta?.cover,themeGame?.hero,themeMeta?.banner],detail?themeGame?.themeColor:home?.heroGame?.themeColor);
  if (!snap)
    return (
      <div className="startup">
        <img src="./launcher.png" />
        <h1>Ember</h1>
        <p>{error || "Opening your library…"}</p>
      </div>
    );
  const { state, games } = snap,
    hearth = snap.hearth === true,
    installed = games.filter((g) => g.installed),
    steamOwned = games.filter((g) => g.store === "steam" && g.owned),
    local = games.filter((g) => g.store === "local"),
    game = games.find((g) => g.id === detail || (Boolean(detail) && Boolean(g.catalogId) && g.catalogId===detail?.replace(/^steam-/,'')) || (Boolean(detail) && g.store==='local' && Boolean(g.steamId) && g.steamId===detail?.replace(/^steam-/,''))),
    selectedMeta = detailMeta;
  const displayVersion=(snap.launcherUpdate?.currentVersion||'1.0.0').split('.').slice(0,2).join('.');
  const native = (m?: CatalogGame, g?: Game) => {
    if (
      snap.platform === "darwin" &&
      g &&
      (g.platform === "windows" || /\.(exe|msi)$/i.test(g.executable))
    )
      return false;
    return m
      ? m.platforms.includes(snap.platform === "darwin" ? "mac" : "windows")
      : g?.store === "local" || snap.platform === "win32";
  };
  const status = (g?: Game) =>
    g?.installed
      ? "Installed"
      : g?.saved && !g.owned
        ? "Saved"
        : "Not installed";
  const visitEvent = (id: string) => { navigate("Events"); setEventId(id); };
  const event = page === "Events" ? events.find((e) => e.id === eventId && isLive(e, clock)) : undefined;
  const openEventGame = (id: string) => open(gamesByCatalog.get(id)?.id || (id.startsWith("event-") ? id : "steam-" + id));
  const open = (id: string) => {
    if (page === "Events" && !detail) eventScroll.current = mainRef.current?.scrollTop || 0;
    setDetail(id);
    setError("");
  };
  const { recommendations, recent, recentPick, heroGame, heroMeta, discover, heroEvent } =
    home!;
  const heroId =
    heroGame?.id || (heroMeta ? "steam-" + heroMeta.appId : undefined);
  const theme = artworkTheme;
  const running = (g?: Game) => Boolean(g && snap!.running.includes(g.id));
  function actionButtons(g: Game | undefined, m: CatalogGame | undefined) {
    const id = g?.steamId || g?.catalogId || m?.steamAppId || m?.appId;
    // A local game has no id; never match it to downloads that have no Steam id either.
    const job = id ? [...state.downloads].reverse().find(j => j.package.steamAppId === id && j.status !== "canceled") : undefined;
    const canDownload = !g?.installed && Boolean(id) && !(m?.comingSoon || m?.isFree || m?.price === "Free") && detailDownloads > 0;
    const steamInstall = g?.store === "steam" && g.steamId && g.owned && !g.installed && !m?.comingSoon;
    return <>
      <div className="actions hero-actions">
        {g?.installed ? (
          <button className="primary play-button" disabled={!native(m, g) || running(g)} onClick={() => void call("launch", { id: g.id })}>
            {!running(g) && <Icon name="play" />}{running(g) ? "Running" : "Play"}
          </button>
        ) : canDownload ? (
          <button className="primary play-button" onClick={() => setSources(true)}><Icon name="download" />Download</button>
        ) : steamInstall ? (
          <button className="primary play-button" disabled={!native(m, g)} onClick={() => void call("installSteam", { id: g!.steamId })}><Icon name="steam" />Install in Steam</button>
        ) : null}
        {canDownload && steamInstall && <button disabled={!native(m, g)} onClick={() => void call("installSteam", { id: g!.steamId })}><Icon name="steam" size={16} />Install in Steam</button>}
        {job?.status === "completed" && !g?.installed && <button onClick={() => void call("detectInstall", { id: job.id })}>Find installed game</button>}
        {g?.installed && (g.managed || state.downloads.some(j => j.installedGameId === g.id)) && <button disabled={running(g)} onClick={() => void call("uninstall", { id: g.id })}>Uninstall</button>}
        {id && (!m?.productType || m.productType === "game") && (
          <button className={g?.saved ? "toggled" : ""} aria-pressed={Boolean(g?.saved)} onClick={() => void call("saveGame", { id })}>
            <Icon name={g?.saved ? "heartFilled" : "heart"} />{g?.saved ? "Saved" : "Save to library"}
          </button>
        )}
        {id && (!m?.origin || m?.purchaseUrl) && <button onClick={() => void call("store", { id })}>{m?.origin ? "Store page" : "View on Steam"}<Icon name="external" size={15} /></button>}
      </div>
      {!native(m, g) && <p className="hint">{canDownload ? "Packages are available from your feeds, but this game isn't verified to run natively here." : "Not available on this platform. Ember only runs native games."}</p>}
      {job && <button className="game-download-progress" onClick={() => navigate("Downloads")} aria-label="View game download">
        <span>{downloadStage(job).label}{job.status !== "completed" && job.total > 0 ? " · " + Math.min(100, job.downloaded / job.total * 100).toFixed(1) + "%" : ""}</span>
        <progress max={job.total || 1} value={job.total ? job.downloaded : undefined} />
      </button>}
    </>;
  }
  function cardMeta(g: Game | undefined, m: CatalogGame | undefined) {
    if (g && playedSeconds(g) > 0) return hours(playedSeconds(g)) + " played";
    if (m?.comingSoon) return m.releaseDate ? m.releaseDate + " (estimate)" : "Release date not announced";
    const score = percent(m);
    const parts = [score !== undefined ? score + "% positive" + (m!.reviews!.total >= 1000 ? " · " + compact(m!.reviews!.total) + " reviews" : "") : "", !g ? m?.price || "" : ""].filter(Boolean);
    return parts.join(" · ") || (g ? (g.installed ? "Not played yet" : status(g)) : "No reviews yet");
  }
  function card(g: Game | undefined, m: CatalogGame | undefined, rank?: number) {
    m = (g?.catalogId && state.catalog[g.catalogId]) || m;
    const id = g?.id || "steam-" + m!.appId;
    const badge = g ? (g.installed ? "Installed" : g.saved && !g.owned ? "Saved" : "") : m?.comingSoon && page !== "Coming Soon" ? "Coming soon" : "";
    const lastPlayed = g ? last(g) : 0;
    return (
      <article className="v2-card" key={id} data-nav-id={id} onContextMenu={e => { e.preventDefault(); setContext({ game: g, meta: m, id, x: Math.max(8, Math.min(e.clientX, window.innerWidth - 260)), y: Math.max(8, Math.min(e.clientY, window.innerHeight - 380)) }); }}>
        <button className="card-open" onClick={() => open(id)}>
          <div className="card-image">
            <GameCover key={id + ":" + (m?.updated || "")} appId={g?.steamId || m?.steamAppId || m?.appId} sources={[g?.customArtwork, m?.portrait, ...steamCoverSources(g?.steamId || m?.steamAppId || m?.appId, g?.artwork), m?.cover]} title={g?.name || m?.title || "Game"} />
            {rank && <b className="rank">{rank}</b>}
            {hearth && <PadBadge meta={m} />}
            {badge && <span className={"card-status " + badge.toLowerCase().replace(/ /g, "-")}>{badge}</span>}
          </div>
          <span className="card-text">
            <strong>{g?.favorite && <Icon name="star" size={13} className="favorite-marker" />}{g?.name || m?.title}</strong>
            <small>{cardMeta(g, m)}</small>
            {view === "list" && <small className="card-extra">{[m?.developers[0], m?.genres.slice(0, 3).join(", "), lastPlayed ? "Last played " + relativeDay(lastPlayed) : ""].filter(Boolean).join(" · ")}</small>}
          </span>
        </button>
        {g?.installed && (
          <button className={"card-play" + (running(g) ? " is-running" : "")} title={running(g) ? "Running" : "Play"} aria-label={running(g) ? "Running" : "Play"} disabled={!native(m, g) || running(g)} onClick={() => void call("launch", { id: g.id })}>
            {running(g) ? <span className="running-dot" /> : <Icon name="play" size={16} />}
          </button>
        )}
        {g?.store === "steam" && g.owned && !g.installed && !m?.comingSoon && (
          <button className="card-play install" aria-label="Install in Steam" title="Install in Steam" disabled={!native(m, g)} onClick={() => void call("installSteam", { id: g.steamId })}>
            <Icon name="download" size={16} />
          </button>
        )}
      </article>
    );
  }
  const filterMeta = (m?: CatalogGame, g?: Game) => {
    if (query && !matchesSearch(query, g?.name, m?.title)) return false;
    if (genre !== "all" && !m?.genres.includes(genre)) return false;
    if (filter === "hidden" ? !g?.hidden : g?.hidden) return false;
    if (filter === "favorite" && !g?.favorite) return false;
    if (filter === "controller" && !["full", "partial"].includes(m?.controller || "")) return false;
    if (["backlog", "playing", "finished"].includes(filter) && (!g || (g.playStatus || "backlog") !== filter)) return false;
    if (collection !== "all" && !g?.collections?.includes(collection)) return false;
    if (platform !== "all" && !m?.platforms.includes(platform as any)) return false;
    if (rating && (!m?.reviews?.total || (m.reviews.positive / m.reviews.total) * 100 < rating)) return false;
    if (reviewCount && (m?.reviews?.total || 0) < reviewCount) return false;
    if (year !== "all" && (!m?.releaseTimestamp || new Date(m.releaseTimestamp).getFullYear() !== Number(year))) return false;
    if ((filter === "installed" && !g?.installed) || (filter === "owned" && !g?.owned) || (filter === "saved" && !g?.saved) || (filter === "uninstalled" && g?.installed)) return false;
    return true;
  };
  const compareMeta = (a: CatalogGame | undefined, b: CatalogGame | undefined) =>
    sort === "quality"
      ? (b?.reviews?.positive || 0) / Math.max(1, b?.reviews?.total || 0) - (a?.reviews?.positive || 0) / Math.max(1, a?.reviews?.total || 0)
      : sort === "popularity"
        ? (b?.reviews?.total || 0) - (a?.reviews?.total || 0)
        : sort === "release"
          ? (a?.releaseTimestamp || Infinity) - (b?.releaseTimestamp || Infinity)
          : (a?.title || "").localeCompare(b?.title || "");
  const libraryPage = page === "Library" || page === "Steam Library";
  const libraryGames = games
    .filter(belongsInLibrary)
    .filter((g) => (page !== "Steam Library" || (g.store === "steam" && g.owned)) && filterMeta(g.steamId ? state.catalog[g.steamId] : undefined, g))
    .sort((a, b) =>
      sort === "played" ? playedSeconds(b) - playedSeconds(a)
        : sort === "recent" ? last(b) - last(a)
          : sort === "added" ? Date.parse(b.added) - Date.parse(a.added)
            : ["quality", "popularity", "release"].includes(sort) ? compareMeta(state.catalog[a.steamId!], state.catalog[b.steamId!])
              : a.name.localeCompare(b.name));
  const collections = [...new Set(games.flatMap(g => g.collections || []))].sort();
  const extraFilters = [genre !== "all", platform !== "all", rating > 0, reviewCount > 0, year !== "all"].filter(Boolean).length;
  const clearFilters = () => { setGenre("all"); setPlatform("all"); setRating(0); setReviewCount(0); setYear("all"); };
  const anyFilter = filter !== "all" || collection !== "all" || extraFilters > 0;
  const clearAll = () => { setFilter("all"); setCollection("all"); clearFilters(); };
  const toolbar = (
    <div className="toolbar">
      <div className="toolbar-row">
        {hearth ? (
          <div className="hearth-tabs filters" role="tablist" aria-label="Library status" data-nav-tabs="">
            {statusFilters.map(([value, label]) => <button key={value} role="tab" aria-selected={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
          </div>
        ) : (
          <select aria-label="Library status" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {statusFilters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        )}
        {libraryPage && collections.length > 0 && (
          <select className="collection-filter" aria-label="Collection" value={collection} onChange={e => setCollection(e.target.value)}>
            <option value="all">All collections</option>
            {collections.map(name => <option key={name}>{name}</option>)}
          </select>
        )}
        <select aria-label="Sort" disabled={page === "Top Sellers"} title={page === "Top Sellers" ? "Top Sellers keeps Steam's order" : "Sort games"} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="name">Sort: Name</option>
          {libraryPage && <>
            <option value="played">Sort: Most played</option>
            <option value="recent">Sort: Recently played</option>
            <option value="added">Sort: Recently added</option>
          </>}
          <option value="quality">Sort: Review score</option>
          <option value="popularity">Sort: Number of reviews</option>
          <option value="release">Sort: Release date</option>
        </select>
        <button className={"ghost" + (showFilters || extraFilters ? " active" : "")} aria-expanded={showFilters} aria-controls="more-filters" onClick={() => setShowFilters(!showFilters)}>
          <Icon name="sliders" size={16} />Filters{extraFilters > 0 && <em className="count">{extraFilters}</em>}
        </button>
        <span className="toolbar-spacer" />
        <div className="segmented" role="group" aria-label="Layout">
          <button aria-pressed={view === "grid"} aria-label="Grid view" title="Grid view" onClick={() => setView("grid")}><Icon name="grid" size={16} /></button>
          <button aria-pressed={view === "list"} aria-label="List view" title="List view" onClick={() => setView("list")}><Icon name="list" size={16} /></button>
        </div>
      </div>
      {(
        <div className="toolbar-row toolbar-more" id="more-filters" hidden={!showFilters}>
          <select aria-label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)}>
            <option value="all">Any genre</option>
            {genres.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select aria-label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            <option value="all">Any platform</option>
            <option value="windows">Windows</option>
            <option value="mac">macOS native</option>
          </select>
          <select aria-label="Minimum rating" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
            <option value={0}>Any review score</option>
            <option value={70}>70% positive or more</option>
            <option value={90}>90% positive or more</option>
          </select>
          <select aria-label="Minimum reviews" value={reviewCount} onChange={(e) => setReviewCount(Number(e.target.value))}>
            <option value={0}>Any number of reviews</option>
            <option value={100}>100+ reviews</option>
            <option value={1000}>1,000+ reviews</option>
          </select>
          <select aria-label="Release year" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="all">Any release year</option>
            {[...new Set(Object.values(state.catalog).filter((m) => m.releaseTimestamp).map((m) => new Date(m.releaseTimestamp!).getFullYear()))]
              .sort((a, b) => b - a).map((y) => <option key={y}>{y}</option>)}
          </select>
          {extraFilters > 0 && <button className="link" onClick={clearFilters}>Clear filters</button>}
        </div>
      )}
    </div>
  );
  const activeDownloads = state.downloads.filter((d) => !["completed", "canceled"].includes(d.status)).length;
  const recentSidebar = games.filter(g => g.installed && last(g) > 0).sort((a, b) => last(b) - last(a)).slice(0, 4);
  const totalPlayed = games.reduce((sum, g) => sum + playedSeconds(g), 0);
  const heroArt = heroGame?.hero || heroMeta?.banner || heroMeta?.cover;
  const detailArt = game?.hero || selectedMeta?.banner || selectedMeta?.cover;
  // Any Steam game lists its achievements, whether or not it is owned or installed.
  const achievementApp = detail ? [game?.steamId, selectedMeta?.steamAppId, selectedMeta?.appId, detailCatalogId].find((id) => id && /^\d+$/.test(id)) : undefined;
  const facts: [string, React.ReactNode][] = detail ? [
    ["Playtime", game ? playLabel(game) : "—"],
    ["Last played", !game ? "—" : last(game) ? relativeDay(last(game)) : playedSeconds(game) > 0 || (game.store === "steam" && game.steam?.playtimeMinutes === undefined) ? "Unknown" : "Never"],
    ["Reviews", selectedMeta?.reviews?.total ? <><span>{percent(selectedMeta)}% positive</span><small>{selectedMeta.reviews.summary} · {selectedMeta.reviews.total.toLocaleString()} on {selectedMeta.reviewsSource || "Steam"}</small></> : selectedMeta?.reviews?.total === 0 ? "No reviews yet" : "Unavailable"],
    ["Controller", selectedMeta?.controller ? { full: "Full support", partial: "Partial support", none: "Not listed" }[selectedMeta.controller] : "Unknown"],
    ["Steam Deck", game ? deckLabel(game) : "Unknown"],
    ["Released", selectedMeta?.releaseDate || "Unknown"],
    ["Developer", selectedMeta?.developers.join(", ") || "Unknown"],
    ["Publisher", selectedMeta?.publishers.join(", ") || "Unknown"],
    ["Platforms", selectedMeta?.platforms.map(p => p === "mac" ? "macOS" : "Windows").join(", ") || (game?.store === "local" ? "This computer" : "Unknown")],
  ] : [];
  return (
    <div className={"v2-app " + (hearth ? "hearth" : collapsed ? "compact" : "") + (event && !detail ? " theme-" + event.page : "")} style={{ "--theme": theme, ...(page === "Profile" && !detail ? profileTheme(profileAccent) : {}) } as React.CSSProperties}>
      {!hearth && <aside className="v2-sidebar">
        <div className="sidebar-head">
          <button className="brand" onClick={() => navigate("Home")} aria-label="Ember home">
            <img src="./launcher.png" alt="" />
            {!collapsed && <span>Ember<span className="version">{displayVersion}</span></span>}
          </button>
          <button className="collapse icon-button" aria-label="Toggle sidebar" title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed(!collapsed)}>
            <Icon name="sidebar" />
          </button>
        </div>
        <div className="sidebar-scroll">
          {navigation.map(([label, items]) => (
            <nav key={label || "main"} aria-label={label || "Home"}>
              {!collapsed && label && <small>{label}</small>}
              {items.map((item) => (
                <button key={item} title={item} className={page === item && !detail ? "selected" : page === item ? "selected in-detail" : ""} onClick={() => navigate(item)}>
                  <Icon name={icons[item]} />
                  {!collapsed && <span className="nav-label">{item}</span>}
                  {item === "Downloads" && activeDownloads > 0 && <em>{activeDownloads}</em>}
                  {item === "Friends" && socialCount > 0 && <em title="Requests and unread messages">{socialCount}</em>}
                </button>
              ))}
            </nav>
          ))}
          {!collapsed && recentSidebar.length > 0 && (
            <div className="sidebar-recent">
              <small>Recent</small>
              {recentSidebar.map(g => {
                const m = g.steamId ? state.catalog[g.steamId] : g.catalogId ? state.catalog[g.catalogId] : undefined;
                return <button key={g.id} className={detail === g.id ? "selected" : ""} onClick={() => open(g.id)} title={g.name}>
                  <span className="recent-thumb"><GameCover appId={g.steamId} sources={[g.customArtwork, ...steamCoverSources(g.steamId, g.artwork), m?.portrait, m?.cover]} title={g.name} /></span>
                  <span className="nav-label">{g.name}</span>
                  {running(g) && <span className="running-dot" title="Running" />}
                </button>;
              })}
            </div>
          )}
        </div>
        <div className="sidebar-bottom">
          <button className={page === "Updates" ? "selected" : ""} title="Updates" aria-label="Updates" onClick={() => navigate("Updates")}>
            <Icon name="bell" />{!collapsed && <span className="nav-label">Updates</span>}
            {snap?.state.preferences.announcementBadge !== false && unreadUpdates && <span className="updates-unread" role="status" aria-label="Unread announcements" />}
          </button>
          <div className="account-row">
            <button className={"account-link" + (page === "Profile" && profileId === user.id && !detail ? " selected" : "")} title="Your profile" aria-label="Your profile" onClick={() => navigate("Profile")}>
              <Avatar person={me} size={30} />
              {!collapsed && <span className="account-name"><strong>{user.displayName || user.username}</strong>{user.role === "admin" && <small>Administrator</small>}</span>}
            </button>
            <button className="icon-button" title="Log out" aria-label="Log out" onClick={logout}><Icon name="logout" /></button>
          </div>
        </div>
      </aside>}
      <main className="v2-main" ref={mainRef}>
        <header className="v2-topbar" data-nav-last="">
          {detail && !hearth && <button className="ghost back" onClick={() => setDetail(undefined)}><Icon name="back" />Back</button>}
          <label className="search" hidden={ownSearch.includes(page) && !detail}>
            <Icon name="search" size={16} />
            <input
              aria-label="Search games"
              ref={searchInput}
              list="recent-game-searches"
              onKeyDown={e => { if (e.key === "Enter") void call("rememberSearch", { query: search }); if (e.key === "Escape" && search) { e.stopPropagation(); setSearch(""); } }}
              hidden={ownSearch.includes(page) && !detail}
              placeholder="Search games"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (page === "Home" || detail) { setDetail(undefined); setPage("Library"); }
              }}
            />
            <kbd>{snap.platform === "darwin" ? "⌘ K" : "Ctrl K"}</kbd>
          </label>
          <span className="toolbar-spacer" />
          {snap.launcherUpdate?.release && <button className="launcher-update-available" onClick={() => setUpdateDialog(true)}>Update available</button>}
          {hearth ? <>
            <button className="icon-button" title="Updates" aria-label="Updates" onClick={() => navigate("Updates")}><Icon name="bell" />{state.preferences.announcementBadge !== false && unreadUpdates && <span className="updates-unread" role="status" aria-label="Unread announcements" />}</button>
            <time>{new Date(clock).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
            <button className="icon-button" title="Your profile" aria-label="Your profile" onClick={() => navigate("Profile")}><Avatar person={me} size={30} /></button>
          </> : <>
            <button className="icon-button" title="Hearth mode (F11)" aria-label="Open Hearth mode" onClick={() => void call("hearthMode", { on: true })}><Icon name="controller" /></button>
            <button onClick={() => void call("addGame")}><Icon name="plus" size={16} />Add game</button>
          </>}
        </header>
        {updateDialog && snap.launcherUpdate?.release && <LauncherUpdateDialog state={snap.launcherUpdate} onClose={() => setUpdateDialog(false)} />}
        {error && (
          <div className="alert" role="alert">
            <span>{error}</span>
            <button className="icon-button" aria-label="Dismiss" title="Dismiss" onClick={() => setError("")}><Icon name="x" size={16} /></button>
          </div>
        )}
        <div className={"v2-page" + (detail ? " is-detail" : "")} key={detail || (page === "Profile" ? "profile-" + profileId : page + (event?.id || ""))} data-page={detail || (page === "Profile" ? "profile-" + profileId : page)}>
          {detail?.startsWith("event-") ? <EventGamePage id={detail} onError={setError} /> : detail ? (
            <>
              <section className={"detail-hero" + (detailArt ? "" : " no-art")}>
                {detailArt && <div className="hero-art" style={{ backgroundImage: `url("${detailArt}"), url("${selectedMeta?.cover || selectedMeta?.portrait || ""}")` }} />}
                <div className="hero-body">
                  {game?.logo ? <><img className="game-logo" src={game.logo} alt="" /><h1 className="sr-only">{game.name}</h1></> : <h1>{game?.name || selectedMeta?.title || "Loading game…"}</h1>}
                  <p className="hero-meta">{[game ? status(game) : selectedMeta?.comingSoon ? "Coming soon" : selectedMeta?.price, selectedMeta?.developers[0], selectedMeta?.releaseDate].filter(Boolean).join(" · ")}</p>
                  {actionButtons(game, selectedMeta)}
                </div>
              </section>
              <div className="detail-layout">
                <div className="detail-main">
                  {selectedMeta ? (
                    <section className="v2-about">
                      <h2>About</h2>
                      <p>{selectedMeta.description}</p>
                      <small className="muted">From the Steam store page · updated {new Date(selectedMeta.updated).toLocaleDateString()}</small>
                    </section>
                  ) : game ? <AboutGame game={game} /> : null}
                  {selectedMeta?.screenshots.length ? <ScreenshotGallery key={detail} images={selectedMeta.screenshots} /> : null}
                  {selectedMeta?.trailers?.length ? <section><h2>Trailer</h2><Trailer poster={selectedMeta.banner} src={selectedMeta.trailers[0]} /></section> : null}
                  {achievementApp && <AchievementPanel key={achievementApp} appId={achievementApp} revision={snap.achievementsRevision} />}
                </div>
                <aside className="detail-side">
                  <dl className="facts">
                    {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                  {selectedMeta?.genres.length ? <div className="tags">{selectedMeta.genres.map((g) => <button key={g} onClick={() => { navigate("All Games"); setGenre(g); setShowFilters(true); }}>{g}</button>)}</div> : null}
                  {game && (
                    <div className="side-actions management">
                      <button onClick={() => setRepair({ id: game.id, name: game.name })}><Icon name="wrench" size={16} />Fix this game</button>
                      <button onClick={() => setManaging(game.id)}><Icon name="sliders" size={16} />Manage game</button>
                      {game.installed && <button onClick={() => void call("reveal", { id: game.id })}><Icon name="folder" size={16} />Open folder</button>}
                      <button onClick={() => setEdit({ ...game })}><Icon name="pencil" size={16} />Edit details</button>
                      {game.installed && game.store === "steam" && <button onClick={() => void call("uninstall", { id: game.id })}><Icon name="steam" size={16} />Uninstall in Steam</button>}
                      <button className="danger" onClick={() => void call("removeGame", { id: game.id }).then(() => setDetail(undefined))}><Icon name="trash" size={16} />Remove from library</button>
                    </div>
                  )}
                </aside>
              </div>
            </>
          ) : page === "Events" ? (event?.page === "awards" ? <AwardsPage event={event} onBack={() => navigate("Events")} onOpen={openEventGame} />
            : event ? <SalePage event={event} now={clock} onBack={() => navigate("Events")} onOpen={openEventGame} /> : <EventsPage now={clock} onVisit={visitEvent} />)
          : page === "Users" ? <UsersPage state={social} onProfile={openProfile} onChat={openChat} />
          : page === "Friends" ? <FriendsPage state={social} onProfile={openProfile} onChat={openChat} onUsers={() => navigate("Users")} />
          : page === "Profile" ? <ProfilePage id={profileId} self={profileId === user.id} state={social} ready={snap.socialReady === true} from={profileFrom} onBack={() => navigate(profileFrom)} onTheme={setProfileAccent} onChat={openChat}
              onReady={async () => { await window.ember2.call("socialSettings", { ready: true }); await refresh(); }} onGame={(g) => { if (g.appId) open(gamesByCatalog.get(g.appId)?.id || "steam-" + g.appId); }} />
          : page === "Feedback" ? <Feedback admin={user.role === "admin"} /> : page === "Updates" ? <Updates admin={user.role === "admin"} onRead={readAnnouncements} refreshSignal={updatesVisit} /> : page === "Home" && hearth ? (
            <HearthHome games={games.filter(belongsInLibrary)} catalog={state.catalog} revision={snap.achievementsRevision} recommendations={recommendations} coming={state.charts?.coming?.games.map((m) => state.catalog[m.steamAppId || m.appId] || state.catalog[m.appId] || m) || []}
              card={card} describe={(g) => [running(g) ? "Running now" : status(g), playedSeconds(g) > 0 ? hours(playedSeconds(g)) + " played" : "", last(g) ? "last played " + relativeDay(last(g)) : ""].filter(Boolean).join(" · ")} onOpen={open} onPage={navigate} now={clock} onEvent={visitEvent} />
          ) : page === "Home" ? (
            <>
              {heroEvent ? <EventHero event={heroEvent} now={clock} onVisit={visitEvent} /> : <section className={"home-hero" + (heroArt ? "" : " no-art")}>
                {heroArt && <div className="hero-art" style={{ backgroundImage: `url("${heroArt}"), url("${heroMeta?.cover || heroMeta?.portrait || ""}")` }} />}
                <div className="hero-body">
                  <p className="kicker">{discover ? "Something new for you" : recentPick ? "Continue playing" : heroGame ? "From your library" : "Welcome to Ember"}</p>
                  {heroGame?.logo ? <><img className="game-logo" src={heroGame.logo} alt="" /><h1 className="sr-only">{heroGame.name}</h1></> : <h1>{heroGame?.name || heroMeta?.title || "Your library starts here"}</h1>}
                  <p className="hero-meta">
                    {heroGame && playedSeconds(heroGame) > 0
                      ? hours(playedSeconds(heroGame)) + " played" + (last(heroGame) ? " · last played " + relativeDay(last(heroGame)) : "")
                      : heroMeta?.description.slice(0, 180) || (heroGame ? "Ready when you are." : "Import your Steam installations or add a game from this computer.")}
                  </p>
                  <div className="actions hero-actions">
                    {heroGame?.installed ? (
                      <button className="primary play-button" disabled={!native(heroMeta, heroGame) || running(heroGame)} onClick={() => void call("launch", { id: heroGame.id })}>
                        {!running(heroGame) && <Icon name="play" />}{running(heroGame) ? "Running" : "Play"}
                      </button>
                    ) : heroId ? (
                      <button className="primary play-button" onClick={() => open(heroId)}>View game</button>
                    ) : (
                      <button className="primary play-button" onClick={() => void call("importSteam")}><Icon name="steam" />Import Steam games</button>
                    )}
                    {heroId && heroGame?.installed && <button onClick={() => open(heroId)}>Details</button>}
                    {!heroId && <button onClick={() => void call("addGame")}><Icon name="plus" size={16} />Add a game</button>}
                  </div>
                </div>
              </section>}
              <dl className="home-stats">
                {([
                  ["Games", games.length],
                  ["Installed", installed.length],
                  ["Total playtime", hours(totalPlayed)],
                  ["On Steam", hours(games.filter((g) => g.store === "steam").reduce((s, g) => s + playedSeconds(g), 0))],
                  ["In Ember", hours(local.reduce((s, g) => s + g.seconds, 0))],
                  ["Deck verified", games.filter((g) => g.steam?.deck === "verified").length],
                  ["Added this week", games.filter((g) => Date.now() - Date.parse(g.added) < 604800000).length],
                ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <section className="shelf">
                <div className="section-heading">
                  <h2>Recently played</h2>
                  <button className="link" onClick={() => navigate("Library")}>Open library<Icon name="forward" size={15} /></button>
                </div>
                {recent.length ? (
                  <div className="carousel">{recent.slice(0, 12).map((g) => card(g, g.steamId ? state.catalog[g.steamId] : undefined))}</div>
                ) : <p className="empty">Games you play show up here. Refresh Steam to bring in your recent sessions.</p>}
              </section>
              <section className="shelf">
                <div className="section-heading">
                  <div>
                    <h2>Recommended for you</h2>
                    <small className="muted">Picked from the genres you play most and how well each game is reviewed.</small>
                  </div>
                  <button className="link" onClick={() => navigate("All Games")}>Browse games<Icon name="forward" size={15} /></button>
                </div>
                {recommendations.length ? (
                  <div className="carousel">{recommendations.slice(0, 12).map((m) => card(games.find((g) => (g.steamId || g.catalogId) === (m.steamAppId || m.appId)), m))}</div>
                ) : (
                  <div className="empty">
                    <p>Recommendations appear once Ember has seen a few store pages.</p>
                    <button onClick={() => navigate("All Games")}>Browse Steam games</button>
                  </div>
                )}
              </section>
            </>
          ) : page === "Achievements" ? (
            <AchievementsPage revision={snap.achievementsRevision} query={query} onOpenGame={(id) => open(games.find((g) => g.steamId === id)?.id || "steam-" + id)} />
          ) : libraryPage ? (
            <>
              <div className="page-heading">
                <div>
                  <h1>{page}</h1>
                  <p className="muted">
                    {page === "Steam Library"
                      ? `${steamOwned.length} owned on Steam · ${steamOwned.filter(g => g.installed).length} installed`
                      : `${games.filter(belongsInLibrary).length} games · ${installed.length} installed`}
                  </p>
                </div>
                <div className="actions">
                  {hearth && <button onClick={() => void call("addGame")}><Icon name="plus" size={16} />Add game</button>}
                  <button onClick={() => void call("importSteam")}><Icon name="folder" size={16} />Import Steam</button>
                  <button disabled={snap.busy} onClick={() => void call("syncSteam")}><Icon name="refresh" size={16} />Refresh Steam</button>
                </div>
              </div>
              {page === "Steam Library" && !state.ownership.steamId && (
                <div className="notice">
                  <span>Connect your SteamID64 and Web API key to see every game you own, including ones that aren't installed.</span>
                  <button onClick={() => navigate("Settings")}>Connect Steam</button>
                </div>
              )}
              {toolbar}
              <div className={"game-collection " + view}>
                {libraryGames.map((g) => card(g, g.steamId ? state.catalog[g.steamId] : undefined))}
              </div>
              {!libraryGames.length && (
                <div className="empty">
                  <p>{query || anyFilter ? "No games match these filters." : "Nothing here yet. Import your Steam games or add one from this computer."}</p>
                  {anyFilter && <button onClick={clearAll}>Show all games</button>}
                </div>
              )}
            </>
          ) : page === "All Games" || page === "Coming Soon" || page === "Top Sellers" ? (
            <>
              <div className="page-heading">
                <div>
                  <h1>{page}</h1>
                  <p className="muted">
                    {page === "Coming Soon"
                      ? "The most wishlisted upcoming games on Steam. Updated hourly."
                      : page === "Top Sellers"
                        ? `Steam's top sellers${state.rankings.region ? " in " + state.rankings.region : ""}. Updated hourly · ${state.rankings.updated ? "last updated " + new Date(state.rankings.updated).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "not refreshed yet"}.`
                        : "Search the Steam store. Your review thresholds from Settings apply here."}
                  </p>
                </div>
                {(page === "Top Sellers" || page === "Coming Soon") && (
                  <button disabled={pending > 0} onClick={() => void call("rankings", { refresh: true, offset: 0 })}><Icon name="refresh" size={16} />Refresh list</button>
                )}
              </div>
              {page === "Coming Soon" && state.charts?.coming?.error && <p className="hint">Showing the last saved list. {state.charts.coming.error}</p>}
              {toolbar}
              {page === "Top Sellers" ? (
                <>
                  {state.rankings.error && <p className="hint">Showing the last saved list. {state.rankings.error}</p>}
                  <div className={"game-collection " + view}>
                    {state.rankings.ids.slice(0, rankLimit).map((id) => {
                      const m = state.catalog[id], g = games.find((g) => g.steamId === (m?.steamAppId || id));
                      return m && quality(m, state.preferences) && filterMeta(m, g) ? card(g, m, state.rankings.positions?.[id]) : null;
                    })}
                  </div>
                  <InfiniteLoader hasMore={rankLimit < state.rankings.ids.length} loading={pending > 0} onLoad={async () => { await call("rankings", { offset: rankLimit }); setRankLimit(n => n + 20); }} />
                  <p className="source-note">{state.rankings.source} · {state.rankings.ids.length} of 100 entries returned</p>
                </>
              ) : (
                <>
                  <div className={"game-collection " + view}>
                    {discoveryGames
                      .filter((m) => filterMeta(m, gamesByCatalog.get(m.steamAppId || m.appId)))
                      .sort((a, b) =>
                        page === "Coming Soon" && sort === "name" ? (a.chartRank || 0) - (b.chartRank || 0)
                          : ["name", "quality", "popularity", "release"].includes(sort) ? compareMeta(a, b)
                            : sort === "played" ? playedSeconds(games.find((g) => g.steamId === b.appId) || ({ store: "steam" } as Game)) - playedSeconds(games.find((g) => g.steamId === a.appId) || ({ store: "steam" } as Game))
                              : 0)
                      .map((m) => card(gamesByCatalog.get(m.steamAppId || m.appId), m))}
                  </div>
                  {!discoveryGames.some(m => filterMeta(m, gamesByCatalog.get(m.steamAppId || m.appId))) && !pending && (
                    <div className="empty"><p>No games match. Try a different search{anyFilter ? " or clear your filters" : ""}.</p>{anyFilter && <button onClick={clearAll}>Clear filters</button>}</div>
                  )}
                  {filteredDiscovery ? hasMore && <button className="load-more" disabled={pending > 0} onClick={() => void loadMore().catch(() => {})}>{pending > 0 ? "Loading more games…" : "Load more games"}</button> : <InfiniteLoader hasMore={hasMore} loading={pending > 0} onLoad={loadMore} />}
                  {sourceLabel && <p className="source-note">{sourceLabel}</p>}
                </>
              )}
            </>
          ) : page === "Downloads" ? (
            <>
              <div className="page-heading">
                <div>
                  <h1>Downloads</h1>
                  <p className="muted">
                    {state.downloads.some(j => ["connecting", "downloading", "verifying"].includes(j.status))
                      ? `${bytes(state.downloads.reduce((s, j) => s + j.speed, 0))}/s · ${state.downloads.filter((j) => ["queued", "connecting", "downloading", "verifying"].includes(j.status)).length} in the queue`
                      : "Nothing downloading right now."}
                    {" "}Up to {state.preferences.concurrency} at a time. Steam games download in Steam.
                  </p>
                </div>
                <div className="actions">
                  <button onClick={() => void call("downloadControl", { action: "pauseAll" })}><Icon name="pause" size={16} />Pause all</button>
                  <button onClick={() => void call("downloadControl", { action: "resumeAll" })}><Icon name="play" size={14} />Resume all</button>
                  <button onClick={() => void call("offlineInstaller")}><Icon name="box" size={16} />Run offline installer</button>
                </div>
              </div>
              {!state.downloads.length && (
                <div className="empty large">
                  <Icon name="download" size={28} />
                  <h2>No downloads yet</h2>
                  <p>Add a package feed in Settings to download games you're allowed to install. Steam games download in Steam.</p>
                  <button onClick={() => navigate("Settings")}>Open download sources</button>
                </div>
              )}
              <div className="download-list">
                {state.downloads.map((j) => {
                  const stage = downloadStage(j), active = ["connecting", "downloading", "verifying"].includes(j.status), meta = j.package.steamAppId ? state.catalog[j.package.steamAppId] : undefined;
                  return (
                    <article className={"download-card status-" + j.status} key={j.id}>
                      <div className="download-thumbnail"><GameCover title={j.package.title} sources={j.package.steamAppId ? [meta?.cover, meta?.portrait, ...steamCoverSources(j.package.steamAppId)] : []} /></div>
                      <div className="download-body">
                        <div className="download-title">
                          <div>
                            <h2>{j.package.title}</h2>
                            <small className="muted">{j.package.sourceName} · version {j.package.version} · {j.package.platforms.map(p => p === "mac" ? "macOS" : "Windows").join(", ")}</small>
                          </div>
                          <span className={"pill stage-" + stage.step}>{stage.label}</span>
                        </div>
                        <progress value={j.total ? j.downloaded : undefined} max={j.total || 1} />
                        <div className="download-metrics">
                          <span>{j.total ? `${bytes(j.downloaded)} of ${bytes(j.total)} · ${((j.downloaded / j.total) * 100).toFixed(1)}%` : `${bytes(j.downloaded)} · size pending`}</span>
                          {active && <span>{bytes(j.speed)}/s · average {bytes(j.averageSpeed)}/s</span>}
                          {active && <span>{j.eta !== undefined ? Math.ceil(j.eta / 60) + " min left" : "Estimating…"}</span>}
                        </div>
                        <ol className="installation-stages" aria-label="Installation progress">
                          {["Download", "Install", "Ready to play"].map((s, i) => <li key={s} className={stage.step > i ? "complete" : stage.step === i ? "current" : ""}>{s}</li>)}
                        </ol>
                        {stage.detail && <p className="muted">{stage.detail}</p>}
                        {j.error && <p className="error-text" role="alert">{j.error}</p>}
                        {downloadAdvice(j) && <p className="muted">{downloadAdvice(j)}</p>}
                        {(j.retryAt || j.lastProgress) && <small className="muted">{j.retryAt ? `Next retry at ${new Date(j.retryAt).toLocaleTimeString()} · attempt ${j.attempts} of 3` : ""}{j.retryAt && j.lastProgress ? " · " : ""}{j.lastProgress ? "Last data received " + new Date(j.lastProgress).toLocaleString() : ""}</small>}
                        <div className="actions">
                          {j.installedGameId && <><button className="primary" onClick={() => void call("launch", { id: j.installedGameId })}><Icon name="play" size={14} />Play</button><button onClick={() => setRepair({ id: j.installedGameId!, name: j.package.title })}>Fix this game</button></>}
                          {j.status === "completed" && !j.installedGameId && <button className="primary" onClick={() => void call("installPackage", { id: j.id })}>Install verified package</button>}
                          {j.status === "completed" && !j.installedGameId && <button onClick={() => void call("detectInstall", { id: j.id })}>Locate installed game</button>}
                          {["queued", "connecting", "downloading", "verifying"].includes(j.status) && <button onClick={() => void call("downloadControl", { id: j.id, action: "pause" })}>Pause</button>}
                          {["paused", "failed", "canceled"].includes(j.status) && <button onClick={() => void call("downloadControl", { id: j.id, action: "resume" })}>{j.status === "paused" ? "Resume" : "Retry"}</button>}
                          {j.status === "queued" && <button onClick={() => void call("downloadControl", { id: j.id, action: "top" })}>Move to top</button>}
                          {j.status === "failed" && <button onClick={() => navigate("Settings")}>Check download sources</button>}
                          {!["completed", "canceled", "installing", "extracting"].includes(j.status) && <button className="danger" onClick={() => void call("downloadControl", { id: j.id, action: "cancel" })}>Cancel</button>}
                          {["completed", "failed", "canceled"].includes(j.status) && <button onClick={() => void call("downloadControl", { id: j.id, action: "remove" })}>Remove download</button>}
                        </div>
                        <details>
                          <summary>Package details</summary>
                          <dl className="facts compact">
                            <div><dt>License</dt><dd>{j.package.authorization.license}</dd></div>
                            <div><dt>Distribution</dt><dd>{j.package.authorization.distribution}</dd></div>
                            <div><dt>Saved to</dt><dd>{j.destination}</dd></div>
                            {j.package.sha256 && <div><dt>SHA-256</dt><dd><code>{j.package.sha256}</code></dd></div>}
                            <div><dt>Added</dt><dd>{new Date(j.created).toLocaleString()}</dd></div>
                            <div><dt>Started</dt><dd>{j.started ? new Date(j.started).toLocaleString() : "Not started"}</dd></div>
                          </dl>
                          {j.installedGameId && <button onClick={() => void call("reveal", { id: j.installedGameId })}><Icon name="folder" size={16} />Open installation folder</button>}
                        </details>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : page === "Settings" ? (
            <Settings snap={snap} call={call} admin={user.role === "admin"} />
          ) : null}
        </div>
        <footer className="v2-footer" hidden={hearth}>
          <span>{!snap.busy && snap.message}</span>
          <span>Ember {snap.launcherUpdate?.currentVersion || displayVersion} · {snap.platform === "darwin" ? "macOS, native games only" : "Windows"}</span>
        </footer>
      </main>
      {(pending > 0 || snap.busy) && <div className="activity" role="status"><span className="spinner" aria-hidden="true" />{snap.busy ? snap.message : "Working…"}</div>}
      {chatShown && !guide && <ChatWindow state={social} me={user.id} open={chats} active={activeChat} hearth={hearth} onActive={setActiveChat} onClose={closeChat} onHide={() => setChatShown(false)} onProfile={(id) => { if (hearth) setChatShown(false); openProfile(id); }} />}
      {guide && <GuideMenu page={detail ? "" : page} user={user.displayName || user.username} unread={state.preferences.announcementBadge !== false && unreadUpdates} downloads={activeDownloads}
        items={[...navigation.flatMap(([, items]) => items.map((item) => [item, icons[item]] as [string, IconName])), ["Profile", "user"], ["Updates", "bell"]]}
        onGo={(next) => { setGuide(false); navigate(next); mainRef.current?.scrollTo({ top: 0 }); window.dispatchEvent(new CustomEvent("hearth-restart", { detail: next })); }} onAdd={() => { setGuide(false); void call("addGame"); }} onLogout={() => { setGuide(false); logout(); }} onPower={() => { setGuide(false); window.dispatchEvent(new CustomEvent("hearth-power")); }} onClose={() => setGuide(false)} />}
      {starting && (() => { const g = games.find((entry) => entry.id === starting); return g && <div className="hearth-starting" role="status">
        <span style={{ backgroundImage: g.hero ? `url("${g.hero}")` : undefined }} />{g.logo ? <img src={g.logo} alt={g.name} /> : <h1>{g.name}</h1>}<p><span className="spinner" />Starting…</p></div>; })()}
      {sources && <SourcePicker onReport={() => { setSources(false); navigate("Feedback"); }} sources={state.sources} appId={selectedMeta?.origin ? undefined : game?.steamId || selectedMeta?.steamAppId || selectedMeta?.appId} title={selectedMeta?.title || game?.name || "Game"} platform={snap.platform} onClose={() => setSources(false)} onManage={() => { setSources(false); navigate("Settings"); }} onRefresh={async () => { await call("syncSources"); }} onChoose={async (s, p) => {
        const id = await call("download", { sourceId: s.id, packageId: p.id, appId: game?.steamId || selectedMeta?.steamAppId || selectedMeta?.appId });
        if (id) setSources(false);
      }} />}
      <datalist id="recent-game-searches">{(state.recentSearches || []).map(query => <option key={query} value={query} />)}</datalist>
      {context && <div className="context-menu-backdrop" onPointerDown={() => setContext(undefined)}><div className="game-context-menu" role="menu" aria-label="Game actions" style={{ left: context.x, top: context.y }} onPointerDown={e => e.stopPropagation()}>
        <button role="menuitem" onClick={() => { open(context.id); setContext(undefined); }}>Open details</button>
        {context.game ? <>
          {context.game.installed && <button role="menuitem" onClick={() => { void call("launch", { id: context.game!.id }); setContext(undefined); }}>Play</button>}
          <button role="menuitem" onClick={() => { void call("organizeGame", { id: context.game!.id, favorite: !context.game!.favorite }); setContext(undefined); }}>{context.game.favorite ? "Remove from favorites" : "Add to favorites"}</button>
          <button role="menuitem" onClick={() => { setManaging(context.game!.id); setContext(undefined); }}>Manage collections and cover</button>
          {context.game.installed && <>
            <hr />
            <button role="menuitem" onClick={() => { void call("reveal", { id: context.game!.id }); setContext(undefined); }}>Open folder</button>
            <button role="menuitem" onClick={() => { void call("uninstall", { id: context.game!.id }); setContext(undefined); }}>Uninstall…</button>
          </>}
        </> : <button role="menuitem" onClick={() => { void call("saveGame", { id: context.meta!.appId, saved: true }); setContext(undefined); }}>Save to library</button>}
      </div></div>}
      {managing && games.find(g => g.id === managing) && <GameManagement key={managing} game={games.find(g => g.id === managing)!} onClose={() => setManaging(undefined)} />}
      {repair && <GameRepair id={repair.id} name={repair.name} onClose={() => setRepair(undefined)} />}
      {edit && (
        <div className="modal-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) setEdit(undefined); }}>
          <form className="v2-modal" onSubmit={(e) => { e.preventDefault(); void call("updateGame", edit).then(() => setEdit(undefined)); }} onKeyDown={e => { if (e.key === "Escape") setEdit(undefined); }}>
            <h2>Edit game</h2>
            <label>Name<input value={edit.name} required autoFocus onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>Description<textarea rows={5} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <label>Launch arguments<small className="muted">One per line.</small><textarea rows={3} value={edit.args.join("\n")} onChange={(e) => setEdit({ ...edit, args: e.target.value ? e.target.value.split("\n") : [] })} /></label>
            <div className="actions">
              <button type="submit" className="primary">Save</button>
              <button type="button" onClick={() => setEdit(undefined)}>Cancel</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
function Settings({ snap, call, admin }: { admin: boolean; snap: V2Snapshot; call: (action: V2Action, p?: any) => Promise<any> }) {
  const [prefs, setPrefs] = useState<Preferences>(snap.state.preferences),
    [steamId, setSteamId] = useState(snap.state.ownership.steamId || ""),
    [key, setKey] = useState("");
  return (
    <div className="settings-page">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p className="muted">Steam connection, downloads, backups and how Ember looks.</p>
        </div>
      </div>
      <section className="settings-panel">
        <h2>Steam account</h2>
        <p>Ember checks which games you own through Steam's official Web API. Your key is encrypted with this computer's credential storage. Ember never asks for your Steam password.</p>
        <form onSubmit={(e) => { e.preventDefault(); void call("connectSteam", { steamId, key }).then(() => setKey("")); }}>
          <div className="settings-grid">
            <label>SteamID64<input value={steamId} onChange={(e) => setSteamId(e.target.value)} placeholder="17-digit SteamID64" inputMode="numeric" required /></label>
            <label>Steam Web API key<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required /></label>
          </div>
          <div className="actions">
            <button className="primary">Verify and connect</button>
            {snap.state.ownership.steamId && <button type="button" onClick={() => void call("disconnectSteam")}>Disconnect</button>}
          </div>
        </form>
        <p className="muted">
          {snap.state.ownership.updated
            ? `Connected · verified ${new Date(snap.state.ownership.updated).toLocaleString()} · ${snap.state.ownership.ids.length} games owned`
            : "Not connected."}
        </p>
        {snap.state.ownership.error && <p className="alert">{snap.state.ownership.error}</p>}
      </section>
      <form className="settings-panel" onSubmit={(e) => { e.preventDefault(); void call("preferences", prefs); }}>
        <h2>Discovery and downloads</h2>
        <div className="settings-grid">
          <label>Store region<small className="muted">Two-letter country code, e.g. US</small>
            <input maxLength={2} value={prefs.region} onChange={(e) => setPrefs({ ...prefs, region: e.target.value.toUpperCase() })} />
          </label>
          <label>Concurrent downloads<small className="muted">How many packages download at once</small>
            <select value={prefs.concurrency} onChange={(e) => setPrefs({ ...prefs, concurrency: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <label>Minimum positive reviews (%)<small className="muted">Hide games reviewed worse than this</small>
            <input type="number" min={0} max={100} value={prefs.minimumPositive} onChange={(e) => setPrefs({ ...prefs, minimumPositive: Number(e.target.value) })} />
          </label>
          <label>Apply that limit after this many reviews<small className="muted">Games with fewer reviews always show</small>
            <input type="number" min={0} max={1000000} value={prefs.minimumReviews} onChange={(e) => setPrefs({ ...prefs, minimumReviews: Number(e.target.value) })} />
          </label>
        </div>
        <label>Catalog index (optional)<small className="muted">An HTTPS index you're permitted to use. Leave empty to search the Steam store.</small>
          <input placeholder="https://" value={prefs.catalogUrl} onChange={(e) => setPrefs({ ...prefs, catalogUrl: e.target.value })} />
        </label>
        <p className="muted">Games with only a few reviews stay visible, and so do adult titles and games without a content rating. The review filters above still apply.</p>
        <label className="check"><input type="checkbox" checked={prefs.resumeDownloads !== false} onChange={e => setPrefs({ ...prefs, resumeDownloads: e.target.checked })} /> Resume interrupted downloads after login. Downloads you paused stay paused.</label>
        <div className="actions"><button className="primary">Save preferences</button></div>
      </form>
      <SourceSettings sources={snap.state.sources} call={call} />
      <HearthPreferences /><AchievementPreferences /><SocialPreferences /><SaveProtection games={snap.games} /><Personalization /><CloudLibrary /><StorageManager />
      {snap.launcherUpdate && <section className="settings-panel">
        <h2>Launcher updates</h2>
        <p>Installed version {snap.launcherUpdate.currentVersion}. {snap.launcherUpdate.supported ? "Ember checks for new releases at startup and every 15 minutes." : snap.launcherUpdate.reason}</p>
        {snap.launcherUpdate.error && <p className="alert" role="alert">{snap.launcherUpdate.error}</p>}
        <div className="actions"><button disabled={!snap.launcherUpdate.supported || ["checking", "downloading", "downloaded", "installing"].includes(snap.launcherUpdate.phase)} onClick={() => void call("checkLauncherUpdate")}>{snap.launcherUpdate.phase === "checking" ? "Checking…" : "Check for updates"}</button></div>
      </section>}
      <section className="settings-panel">
        <h2>Platform and data</h2>
        <p>{snap.platform === "darwin" ? "Ember runs native macOS apps only. Intel apps may need Rosetta. Windows-only games are blocked." : "Ember runs native Windows games. Steam still handles installing and signing in to Steam games."}</p>
        <dl className="facts compact"><div><dt>Data folder</dt><dd><code>{snap.dataPath}</code></dd></div></dl>
        <small className="muted">Steam Deck ratings describe Deck compatibility, not Mac compatibility or performance.</small>
      </section>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<><DisplayPreferences/><HearthLayer/><AccountGate>{(user,logout)=><App user={user} logout={logout}/>}</AccountGate></>);




