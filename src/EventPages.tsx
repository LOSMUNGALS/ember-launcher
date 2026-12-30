import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { useSteamArt } from "./steam-art";
import { cleanError } from "./people";
import { liveEvents, timeLeft } from "./event-data";
import { awardCategories, awardGames, awardGroups } from "./event-data/tga2026";
import type { AwardCategory, AwardGame, AwardNominee, EmberEvent, SalePick, SalePicks } from "./event-data/types";
import "./event-pages.css";

/** Opens a game's own page. Takes a Steam App ID, or "event-…" for games Steam doesn't sell. */
type OpenGame = (id: string) => void;
const awardGameId = (key: string) => awardGames[key].steam || "event-" + key;

export function EventsPage({ now, onVisit }: { now: number; onVisit: (id: string) => void }) {
  const live = liveEvents(now);
  return <>
    <div className="page-heading"><div><h1>Events</h1><p className="muted">What's happening in games right now.</p></div></div>
    {live.length ? <div className="event-list">{live.map((event) => (
      <article className={"event-card event-" + event.page} key={event.id}>
        <header><h2>{event.title}</h2><span className="event-time">Time left <b>{timeLeft(event, now)}</b></span></header>
        <div className="event-body">
          <div className="event-frame"><div style={{ backgroundImage: `url("${event.image}")` }} /></div>
          <div className="event-copy"><p>{event.about}</p><button className="primary event-go" aria-label={"Go to " + event.title} data-nav-id={"event-" + event.id} onClick={() => onVisit(event.id)}>Go!</button></div>
        </div>
      </article>
    ))}</div> : <div className="empty large"><Icon name="ticket" size={28} /><h2>No events right now</h2><p>New ones show up here and on Home as soon as they start.</p></div>}
  </>;
}

/** Competitors are better known by the name in quotes. */
const knownAs = (name: string) => name.match(/"([^"]+)"/)?.[1] || name;
/** The game's own picture, trying each known address before settling for its name. */
function AwardArt({ game, name, wide = false }: { game?: AwardGame; name: string; wide?: boolean }) {
  const steam = useSteamArt(game?.steam), [failed, setFailed] = useState<string[]>([]);
  const sources = game?.steam ? (steam ? [wide ? steam.hero : steam.header, steam.header, `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.steam}/header.jpg`] : []) : game?.art || [];
  const source = sources.find((s) => s && !failed.includes(s)), waiting = Boolean(game?.steam) && !steam;
  if (source) return <img className="award-art" src={source} alt="" loading="lazy" decoding="async" onError={() => setFailed((old) => [...old, source])} />;
  return <span className="award-art award-letters" aria-hidden="true">{waiting ? "" : game ? game.title : knownAs(name)}</span>;
}
function Nominee({ entry, onOpen }: { entry: AwardNominee; onOpen: OpenGame }) {
  const game = entry.game ? awardGames[entry.game] : undefined, name = entry.name || game!.title;
  const body = <>
    <span className="award-frame"><AwardArt game={game} name={name} wide={entry.won} /></span>
    <span className="award-copy">
      {entry.won && <em><Icon name="trophy" size={15} />Winner</em>}
      <strong>{name}</strong>
      <small>{entry.name && game && !entry.note?.includes(game.title) ? `${entry.note} · ${game.title}` : entry.note || game?.by}</small>
    </span>
  </>;
  const look = "award-entry" + (entry.won ? " won" : "") + (entry.game ? "" : " solo");
  return entry.game ? <button className={look} data-nav-id={"award-" + entry.game} aria-label={(entry.won ? "Winner: " : "") + name + (entry.name ? ", " + game!.title : "")} onClick={() => onOpen(awardGameId(entry.game!))}>{body}</button> : <div className={look}>{body}</div>;
}
function Category({ category, winners, onOpen }: { category: AwardCategory; winners: boolean; onOpen: OpenGame }) {
  const won = category.nominees.filter((n) => n.won), rest = category.nominees.filter((n) => !n.won);
  return (
    <section className="award-category" aria-label={category.name}>
      <header><h3>{category.name}</h3><p>{category.about}</p></header>
      <div className={"award-grid" + (winners ? " winners" : "")}>
        {won.map((entry, i) => <Nominee key={i} entry={entry} onOpen={onOpen} />)}
        {!winners && <div className={"award-rest of-" + rest.length}>{rest.map((entry, i) => <Nominee key={i} entry={entry} onOpen={onOpen} />)}</div>}
      </div>
    </section>
  );
}
const awardCount = (key: string) => awardCategories.reduce((sum, c) => sum + c.nominees.filter((n) => n.game === key && n.won).length, 0);
const Back = ({ onBack }: { onBack: () => void }) => <button className="ghost event-back" onClick={onBack}><Icon name="back" />Events</button>;

export function AwardsPage({ event, onBack, onOpen }: { event: EmberEvent; onBack: () => void; onOpen: OpenGame }) {
  const [winners, setWinners] = useState(false), groups = useRef<Record<string, HTMLElement | null>>({});
  const most = useMemo(() => Object.keys(awardGames).map((key) => ({ key, wins: awardCount(key) })).filter((g) => g.wins > 1).sort((a, b) => b.wins - a.wins), []);
  const jump = (id: string) => groups.current[id]?.scrollIntoView({ behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth", block: "start" });
  return (
    <div className="awards-page">
      <section className="awards-banner">
        <div className="awards-picture" style={{ backgroundImage: `url("${event.image}")` }} />
        <Back onBack={onBack} />
        <div><h1>Winners and nominees</h1><p>{awardCategories.length} categories from the show on December 10, 2026. Pick any game to open its page.</p></div>
      </section>
      <section className="awards-most" aria-label="Most awards">
        <h2>Most awards</h2>
        {most.map(({ key, wins }) => <button key={key} data-nav-id={"most-" + key} onClick={() => onOpen(awardGameId(key))}><b>{wins}</b><span>{awardGames[key].title}</span></button>)}
      </section>
      <nav className="awards-nav" aria-label="Award groups">
        {awardGroups.map(([id, label]) => <button key={id} onClick={() => jump(id)}>{label}</button>)}
        <span className="toolbar-spacer" />
        <button aria-pressed={winners} className={winners ? "toggled" : ""} onClick={() => setWinners(!winners)}><Icon name="trophy" size={16} />Winners only</button>
      </nav>
      {awardGroups.map(([id, label]) => (
        <section className={"award-group" + (winners ? " winners" : "")} key={id} ref={(node) => { groups.current[id] = node; }}>
          <h2>{label}</h2>
          <div className="award-categories">{awardCategories.filter((c) => c.group === id).map((c) => <Category key={c.id} category={c} winners={winners} onOpen={onOpen} />)}</div>
        </section>
      ))}
    </div>
  );
}

/** The page of a game, film or show that Steam doesn't sell. */
export function EventGamePage({ id, onError }: { id: string; onError: (text: string) => void }) {
  const key = id.slice(6), game = awardGames[key];
  if (!game) return <div className="empty large"><h2>This page isn't available</h2><p>The event it belongs to has ended.</p></div>;
  const mentions = awardCategories.flatMap((c) => c.nominees.filter((n) => n.game === key).map((n) => ({ category: c.name, ...n }))).sort((a, b) => Number(b.won || false) - Number(a.won || false));
  return (
    <div className="event-game">
      <section className="event-game-top">
        <div className="event-game-back"><AwardArt game={game} name={game.title} /></div>
        <div className="event-game-art"><AwardArt game={game} name={game.title} /></div>
        <div className="event-game-copy">
          <h1>{game.title}</h1><p>{game.about}</p>
          <div className="actions"><button className="primary play-button" onClick={() => void window.ember2.call("eventLink", { id: key }).catch((e) => onError(cleanError(e)))}>Official site<Icon name="external" size={15} /></button></div>
          <p className="hint">Not sold on Steam, so Ember can't install or launch it.</p>
        </div>
      </section>
      <dl className="event-game-facts"><div><dt>Released</dt><dd>{game.released}</dd></div><div><dt>Available on</dt><dd>{game.on}</dd></div><div><dt>Made by</dt><dd>{game.by}</dd></div></dl>
      <section><h2>At The Game Awards 2026</h2><ul className="event-game-awards">{mentions.map((m, i) => <li key={i} className={m.won ? "won" : ""}><Icon name="trophy" size={18} /><span><strong>{m.category}</strong>{m.name && <small>{m.name}</small>}</span><em>{m.won ? "Winner" : "Nominee"}</em></li>)}</ul></section>
    </div>
  );
}

function Deal({ pick, rank, onOpen }: { pick: SalePick; rank?: number; onOpen: OpenGame }) {
  const [broken, setBroken] = useState(false);
  return (
    <button className="deal" data-nav-id={"deal-" + pick.appId} title={pick.title} aria-label={`${pick.title}, ${pick.percent}% off, ${pick.price}`} onClick={() => onOpen(pick.appId)}>
      <span className="deal-art">{pick.image && !broken ? <img src={pick.image} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <b>{pick.title}</b>}{rank && <i>{rank}</i>}</span>
      <span className="deal-price"><small>{pick.positive}% liked it</small><b>-{pick.percent}%</b><s>{pick.was}</s><strong>{pick.price}</strong></span>
    </button>
  );
}
function DealRow({ title, picks, onOpen }: { title: string; picks: SalePick[]; onOpen: OpenGame }) {
  const row = useRef<HTMLDivElement>(null), [edge, setEdge] = useState({ start: true, end: false });
  const look = () => { const el = row.current; if (el) setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 }); };
  useEffect(() => { look(); addEventListener("resize", look); return () => removeEventListener("resize", look); }, [picks]);
  const move = (way: number) => row.current?.scrollBy({ left: way * row.current.clientWidth, behavior: "smooth" });
  return (
    <section className="deal-section"><h2>{title}</h2>
      <div className="deal-row-wrap">
        <button className="deal-arrow" tabIndex={-1} aria-label="Back" disabled={edge.start} onClick={() => move(-1)}><Icon name="back" size={26} /></button>
        <div className="deal-row" ref={row} onScroll={look}>{picks.map((p) => <Deal key={p.appId} pick={p} onOpen={onOpen} />)}</div>
        <button className="deal-arrow" tabIndex={-1} aria-label="More" disabled={edge.end} onClick={() => move(1)}><Icon name="forward" size={26} /></button>
      </div>
    </section>
  );
}
const orders: [string, string, (a: SalePick, b: SalePick) => number][] = [
  ["match", "Best for you", () => 0], ["percent", "Biggest discount", (a, b) => b.percent - a.percent], ["price", "Lowest price", (a, b) => a.cents - b.cents], ["reviews", "Best reviewed", (a, b) => b.positive - a.positive || b.reviews - a.reviews],
];
/** Splits the list into the top deals, a few "because you play" rows, and the rest. No game appears twice. */
export function dealSections(picks: SalePick[]) {
  const top = picks.slice(0, 16), left = picks.slice(16), rows = new Map<string, SalePick[]>();
  for (const pick of left) if (pick.because) rows.set(pick.because, [...(rows.get(pick.because) || []), pick]);
  const because = [...rows].filter(([, list]) => list.length >= 5).sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([name, list]) => ({ name, picks: list.slice(0, 15) }));
  const used = new Set(because.flatMap((row) => row.picks.map((p) => p.appId)));
  return { top, because, rest: left.filter((p) => !used.has(p.appId)) };
}
// Coming back from a game's page shows the list at once, in the same place.
let lastPicks: { event: string; data: SalePicks } | undefined;
export function SalePage({ event, now, onBack, onOpen }: { event: EmberEvent; now: number; onBack: () => void; onOpen: OpenGame }) {
  const [data, setData] = useState(lastPicks?.event === event.id ? lastPicks.data : undefined), [error, setError] = useState(""), [attempt, setAttempt] = useState(0), [order, setOrder] = useState("match");
  useEffect(() => {
    let live = true;
    setError("");
    void window.ember2.call("salePicks", { id: event.id }).then((value: SalePicks) => { lastPicks = { event: event.id, data: value }; if (live) setData(value); }).catch((e) => { if (live) setError(cleanError(e)); });
    return () => { live = false; };
  }, [event.id, attempt]);
  const sections = useMemo(() => dealSections(data?.picks || []), [data]);
  const sorted = useMemo(() => [...(data?.picks || [])].sort(orders.find(([id]) => id === order)![2]), [data, order]);
  const names = data?.basedOn.slice(0, 3) || [], listed = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0];
  return (
    <div className="sale-page">
      <section className="sale-banner"><Back onBack={onBack} /><img src={event.image} alt="Steam Winter Sale, December 17 to January 4" /></section>
      <div className="sale-heading">
        <div><h1>{data ? `Your ${data.picks.length} best games in the sale` : "Your best games in the sale"}</h1>
          <p>{!data ? "" : listed ? `Picked for you from what you play, like ${listed}.` : "Play a few games and this list will follow your taste. For now, these are the sale's best."} Ends in {timeLeft(event, now)}.</p></div>
        <label>Sort by<select value={order} disabled={!data} onChange={(e) => setOrder(e.target.value)}>{orders.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      {data?.old && <p className="hint">Steam isn't answering, so these prices are from {new Date(data.updated).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.</p>}
      {data ? order === "match" ? <>
        <section className="deal-section"><h2>{listed ? "Deals for you" : "Top deals"}</h2><div className="deal-grid">{sections.top.map((p, i) => <Deal key={p.appId} pick={p} rank={i + 1} onOpen={onOpen} />)}</div></section>
        {sections.because.map((row) => <DealRow key={row.name} title={"Because you play " + row.name} picks={row.picks} onOpen={onOpen} />)}
        {sections.rest.length > 0 && <section className="deal-section"><h2>More for you</h2><div className="deal-grid">{sections.rest.map((p) => <Deal key={p.appId} pick={p} onOpen={onOpen} />)}</div></section>}
      </> : <section className="deal-section"><h2>{orders.find(([id]) => id === order)![1]}</h2><div className="deal-grid">{sorted.map((p, i) => <Deal key={p.appId} pick={p} rank={i + 1} onOpen={onOpen} />)}</div></section>
        : error ? <div className="empty large"><h2>The sale didn't load</h2><p>{error}</p><button onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>
          : <div className="deal-grid" role="status" aria-label="Finding your best games">{Array.from({ length: 16 }, (_, i) => <span className="deal waiting" key={i} />)}</div>}
      {data && <p className="source-note">Prices from Steam for {data.region}, checked {new Date(data.updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Games you already own are left out.</p>}
    </div>
  );
}

/** The Home banner while it is an event's turn. */
export function EventHero({ event, now, onVisit }: { event: EmberEvent; now: number; onVisit: (id: string) => void }) {
  return (
    <section className={"home-hero event-hero event-" + event.page}>
      <div className="event-hero-art" style={{ backgroundImage: `url("${event.image}")` }} />
      <div className="hero-body">
        <p className="kicker">{event.kicker}</p><h1>{event.title}</h1><p className="hero-meta">{event.about}</p>
        <div className="actions hero-actions"><button className="primary play-button" onClick={() => onVisit(event.id)}>Visit event</button><span className="event-hero-time">{timeLeft(event, now)} left</span></div>
      </div>
    </section>
  );
}
/** Hearth mode has no banner, so events get their own row there. */
export function EventShelf({ now, onVisit }: { now: number; onVisit: (id: string) => void }) {
  const live = liveEvents(now);
  return live.length ? <section className="hearth-shelf"><h2>Events</h2><div className="hearth-row news">{live.map((event) => (
    <button key={event.id} className="news-card" data-nav-id={"event-" + event.id} onClick={() => onVisit(event.id)}><span className="news-image" style={{ backgroundImage: `url("${event.image}")` }} /><strong>{event.title}</strong><small>{timeLeft(event, now)} left</small></button>))}</div></section> : null;
}
