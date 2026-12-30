import React, { useState } from "react";
import type { Game } from "./types";
/** A description, folded when it is long. */
export function About({ text, note }: { text: string; note?: string }) {
  const [open, setOpen] = useState(false), long = text.length > 620;
  const cut = long && !open ? text.slice(0, 560).replace(/\s+\S*$/, "") + "…" : text;
  return (
    <section className="v2-about">
      <h2>About this game</h2>
      <p>{cut}</p>
      {long && <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Read more"}</button>}
      {note && <small className="muted">{note}</small>}
    </section>
  );
}
export const playedSeconds = (g: Game) =>
  g.store === "steam" ? (g.steam?.playtimeMinutes ?? 0) * 60 : g.seconds;
export const deckLabel = (g: Game) =>
  g.steam?.deck
    ? {
        verified: "Verified",
        playable: "Playable",
        unsupported: "Unsupported",
        unknown: "Not rated",
      }[g.steam.deck]
    : "Unavailable";
