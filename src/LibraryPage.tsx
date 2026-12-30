import React, { useState } from "react";
import { Icon } from "./icons";
import { WideArt } from "./StorePages";
import type { Game } from "./types";
import type { CatalogGame } from "./v2types";

export interface LibraryFilters {
  source: string; filter: string; collection: string; genre: string; platform: string; rating: number; year: string; sort: string; view: string;
}
export const statusFilters = [["all", "All"], ["installed", "Installed"], ["favorite", "Favorites"], ["uninstalled", "Not installed"], ["playing", "Playing"], ["finished", "Finished"], ["backlog", "Backlog"], ["saved", "Saved"], ["controller", "Controller support"], ["hidden", "Hidden"]];
const sources = [["all", "Everything"], ["steam", "Steam"], ["local", "Added by me"]];
const sizes = [["118", "Small"], ["156", "Medium"], ["204", "Large"]];
const remembered = (key: string, fallback: string) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };

/** Every game the player has, wherever it came from. */
export function LibraryPage({ all, shown, recent, value, onChange, count, collections, genres, years, card, catalog, running, describe, hearth, busy, query, steamConnected, onOpen, onPlay, onAdd, onImport, onRefresh, onConnect }: {
  all: Game[]; shown: Game[]; recent: Game[]; value: LibraryFilters; onChange: (change: Partial<LibraryFilters>) => void; count: (filter: string) => number;
  collections: string[]; genres: string[]; years: number[]; card: (g: Game) => React.ReactNode; catalog: Record<string, CatalogGame>; running: (g: Game) => boolean; describe: (g: Game) => string;
  hearth: boolean; busy: boolean; query: string; steamConnected: boolean;
  onOpen: (id: string) => void; onPlay: (g: Game) => void; onAdd: () => void; onImport: () => void; onRefresh: () => void; onConnect: () => void;
}) {
  const [size, setSize] = useState(remembered("ember-cover-size", "156")), [more, setMore] = useState(false);
  const extra = [value.genre !== "all", value.platform !== "all", value.rating > 0, value.year !== "all"].filter(Boolean).length;
  const plain = value.filter === "all" && value.collection === "all" && !extra && !query, untouched = plain && value.source === "all";
  const clear = () => onChange({ source: "all", filter: "all", collection: "all", genre: "all", platform: "all", rating: 0, year: "all" });
  const ready = shown.filter((g) => g.installed), rest = shown.filter((g) => !g.installed), grouped = plain && ready.length > 0 && rest.length > 0;
  const style = { "--cover": size + "px" } as React.CSSProperties;
  const grid = (games: Game[]) => <div className={"game-collection " + value.view} style={style}>{games.map(card)}</div>;
  return (
    <div className="library">
      <div className="store-bar">
        <h1>Library</h1>
        <div className="segmented words" role="group" aria-label="Where games come from">{sources.map(([id, label]) => <button key={id} aria-pressed={value.source === id} onClick={() => onChange({ source: id })}>{label}</button>)}</div>
        <span className="toolbar-spacer" />
        {hearth && <button onClick={onAdd}><Icon name="plus" size={16} />Add game</button>}
        <button className="ghost" onClick={onImport}><Icon name="folder" size={16} />Import Steam</button>
        <button className="ghost" disabled={busy} onClick={onRefresh}><Icon name="refresh" size={16} />Refresh Steam</button>
      </div>
      {untouched && recent.length > 0 && (
        <section className="jump-back" aria-label="Jump back in">
          {recent.slice(0, 3).map((g) => {
            const m = g.steamId ? catalog[g.steamId] : g.catalogId ? catalog[g.catalogId] : undefined;
            return (
              <article key={g.id}>
                <button className="jump-open" data-nav-id={g.id} onClick={() => onOpen(g.id)}>
                  <WideArt hero m={{ title: g.name, appId: g.steamId || m?.steamAppId }} sources={[g.hero, m?.banner, m?.cover, g.customArtwork, g.artwork]} />
                  <span>{g.logo ? <img className="jump-logo" src={g.logo} alt={g.name} /> : <strong>{g.name}</strong>}<small>{describe(g)}</small></span>
                </button>
                <button className="card-play" aria-label={(running(g) ? "Running: " : "Play ") + g.name} title={running(g) ? "Running" : "Play"} disabled={running(g)} onClick={() => onPlay(g)}>{running(g) ? <span className="running-dot" /> : <Icon name="play" size={18} />}</button>
              </article>
            );
          })}
        </section>
      )}
      {value.source === "steam" && !steamConnected && (
        <div className="notice"><span>Connect Steam to see every game you own, including ones that aren't installed.</span><button onClick={onConnect}>Connect Steam</button></div>
      )}
      <div className="library-tools">
        <div className={hearth ? "hearth-tabs filters" : "chip-row"} role="tablist" aria-label="Library status" data-nav-tabs="">
          {statusFilters.map(([id, label]) => { const n = count(id); return ((n > 0 && !(id === "backlog" && n === count("all"))) || ["all", "installed", "favorite"].includes(id) || value.filter === id) && <button key={id} role="tab" aria-selected={value.filter === id} onClick={() => onChange({ filter: id })}>{label}<small>{n}</small></button>; })}
        </div>
        <div className="toolbar-row">
          {collections.length > 0 && <select className="collection-filter" aria-label="Collection" value={value.collection} onChange={(e) => onChange({ collection: e.target.value })}><option value="all">All collections</option>{collections.map((name) => <option key={name}>{name}</option>)}</select>}
          <button className={"ghost" + (more || extra ? " active" : "")} aria-expanded={more} aria-controls="more-filters" onClick={() => setMore(!more)}><Icon name="sliders" size={16} />Filters{extra > 0 && <em className="count">{extra}</em>}</button>
          <span className="toolbar-spacer" />
          <select aria-label="Sort" value={value.sort} onChange={(e) => onChange({ sort: e.target.value })}>
            <option value="name">Name</option><option value="recent">Recently played</option><option value="played">Most played</option><option value="added">Recently added</option><option value="quality">Best reviewed</option><option value="release">Release date</option>
          </select>
          {value.view === "grid" && <select aria-label="Cover size" value={size} onChange={(e) => { setSize(e.target.value); try { localStorage.setItem("ember-cover-size", e.target.value); } catch { /* Only for this visit. */ } }}>{sizes.map(([id, label]) => <option key={id} value={id}>{label} covers</option>)}</select>}
          <div className="segmented" role="group" aria-label="Layout">
            <button aria-pressed={value.view === "grid"} aria-label="Grid view" title="Grid view" onClick={() => onChange({ view: "grid" })}><Icon name="grid" size={16} /></button>
            <button aria-pressed={value.view === "list"} aria-label="List view" title="List view" onClick={() => onChange({ view: "list" })}><Icon name="list" size={16} /></button>
          </div>
        </div>
        <div className="toolbar-row toolbar-more" id="more-filters" hidden={!more}>
          <select aria-label="Genre" value={value.genre} onChange={(e) => onChange({ genre: e.target.value })}><option value="all">Any genre</option>{genres.map((x) => <option key={x}>{x}</option>)}</select>
          <select aria-label="Platform" value={value.platform} onChange={(e) => onChange({ platform: e.target.value })}><option value="all">Any platform</option><option value="windows">Windows</option><option value="mac">macOS native</option></select>
          <select aria-label="Minimum rating" value={value.rating} onChange={(e) => onChange({ rating: Number(e.target.value) })}><option value={0}>Any review score</option><option value={70}>70% positive or more</option><option value={90}>90% positive or more</option></select>
          <select aria-label="Release year" value={value.year} onChange={(e) => onChange({ year: e.target.value })}><option value="all">Any release year</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
          {extra > 0 && <button className="link" onClick={() => onChange({ genre: "all", platform: "all", rating: 0, year: "all" })}>Clear filters</button>}
        </div>
      </div>
      {grouped ? <>
        <section><div className="section-heading"><h2>Ready to play<small>{ready.length}</small></h2></div>{grid(ready)}</section>
        <section><div className="section-heading"><h2>Not installed<small>{rest.length}</small></h2></div>{grid(rest)}</section>
      </> : shown.length > 0 && grid(shown)}
      {!shown.length && (all.length ? (
        <div className="empty large"><Icon name="search" size={26} /><h2>No games here</h2><p>{query ? `Nothing in your library matches "${query}".` : "No game in your library fits these filters."}</p>{!untouched && !query && <button onClick={clear}>Show all games</button>}</div>
      ) : (
        <div className="empty large"><Icon name="library" size={28} /><h2>Your library is empty</h2><p>Bring in the Steam games on this computer, or add any game yourself.</p><div className="actions"><button className="primary" onClick={onImport}><Icon name="steam" size={16} />Import Steam games</button><button onClick={onAdd}><Icon name="plus" size={16} />Add a game</button></div></div>
      ))}
    </div>
  );
}
