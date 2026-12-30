import type { EmberEvent } from "./types";

// Everything on the Events page comes from this list. To add an event, put its
// picture in public/events and add an entry; it hides itself again once it ends.
export const events: EmberEvent[] = [
  {
    id: "game-awards-2026",
    page: "awards",
    title: "The Game Awards 2026: Winners and nominees",
    kicker: "The results are in",
    about: "Every nominee and winner in all 31 categories, from Game of the Year to Best Esports Team. Pick a game to open its page.",
    image: "./events/game-awards-2026.webp",
    focus: "72% 50%",
    starts: "2026-12-11T04:00:00Z",
    ends: "2027-01-31T18:00:00Z",
  },
  {
    id: "winter-sale-2026",
    page: "sale",
    title: "Best games in the Steam Winter Sale",
    kicker: "Picked for you",
    about: "The 100 best deals of the sale for you, chosen from the games you play the most.",
    image: "./events/winter-sale-2026.webp",
    focus: "78% 50%",
    starts: "2026-12-17T18:00:00Z",
    ends: "2027-01-04T18:00:00Z",
  },
];
export const isLive = (event: EmberEvent, now: number) => now >= Date.parse(event.starts) && now < Date.parse(event.ends);
export const liveEvents = (now: number, list = events) => list.filter((event) => isLive(event, now));
/** "5d 23h", then "23h 10m", then minutes only. */
export function timeLeft(event: EmberEvent, now: number) {
  const minutes = Math.max(0, Math.ceil((Date.parse(event.ends) - now) / 60000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
/**
 * What the big Home banner shows this time: Ember is opened, and the banner moves
 * on to the next one. Events sit between the usual two.
 */
export function homeTurn(visits: number, live: EmberEvent[]): { show: "play" | "new" | EmberEvent; round: number } {
  const turns: ("play" | "new" | EmberEvent)[] = [];
  const usual = ["play", "new"] as const;
  for (let i = 0; i < Math.max(2, live.length); i++) {
    if (i < 2) turns.push(usual[i]);
    if (live[i]) turns.push(live[i]);
  }
  const at = visits - 1;
  return { show: turns.at(at % turns.length)!, round: Math.max(0, Math.floor(at / turns.length)) };
}
