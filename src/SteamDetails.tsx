import React, { useState } from "react";
import type { Game } from "./types";
export function AboutGame({ game }: { game: Game }) {
  const [expanded, setExpanded] = useState(false);
  const text =
    game.steam?.about ||
    game.description ||
    "No description yet. Add one with Edit details.";
  return (
    <section className="about">
      <h2>About</h2>
      <div>
        <p>
          {expanded || text.length <= 700 ? text : text.slice(0, 700) + "…"}
        </p>
        {text.length > 700 && (
          <button onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : "Read full description"}
          </button>
        )}
        {game.steam?.about && (
          <small className="muted description-source">
            From the Steam store page ·{" "}
            {game.steam.aboutUpdated
              ? new Date(game.steam.aboutUpdated).toLocaleDateString()
              : ""}
          </small>
        )}
      </div>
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
