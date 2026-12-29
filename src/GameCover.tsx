import React, { useState } from "react";
import { steamCoverSources } from "./steam-covers";
import { useSteamArt } from "./steam-art";
export function GameCover({
  sources,
  title,
  appId,
}: {
  sources: (string | undefined)[];
  title: string;
  /** Lets Steam be asked for the real address when the usual ones don't exist. */
  appId?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const lost = failed.length > 0 || !sources.some(Boolean), art = useSteamArt(appId, lost);
  const usual = steamCoverSources(appId), at = sources.findIndex((s) => s && usual.includes(s));
  const list = art?.cover ? [...sources.slice(0, at < 0 ? undefined : at), art.cover, ...(at < 0 ? [] : sources.slice(at))] : sources;
  const waiting = Boolean(appId) && lost && !art;
  const source = waiting ? undefined : list.find((s) => s && !failed.includes(s));
  return source ? (
    <img
      loading="lazy"
      decoding="async"
      src={source}
      alt=""
      onError={() => setFailed((old) => [...old, source])}
    />
  ) : (
    <span
      className="cover-fallback"
      aria-label={"Artwork unavailable for " + title}
    >
      {waiting ? "" : title}
    </span>
  );
}
