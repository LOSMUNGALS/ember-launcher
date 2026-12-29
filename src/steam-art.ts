import { useEffect, useState } from "react";

export interface SteamArt { cover?: string; header?: string; hero?: string }
const known = new Map<string, SteamArt>(), asking = new Map<string, Promise<void>>();
let batch: string[] = [], timer: Promise<void> | undefined;
function ask(id: string) {
  if (!asking.has(id)) {
    batch.push(id);
    // One request for everything a page needs.
    timer ??= new Promise<void>((resolve) => setTimeout(resolve, 25)).then(async () => {
      const ids = batch;
      batch = []; timer = undefined;
      try { for (const [key, art] of Object.entries((await window.ember2.call("steamArt", { ids })) as Record<string, SteamArt>)) if (art.cover || art.header || art.hero) known.set(key, art); } catch { /* The usual addresses are tried instead. */ }
      for (const key of ids) asking.delete(key);
    });
    asking.set(id, timer);
  }
  return asking.get(id)!;
}
/** Where Steam really keeps a game's pictures. Undefined while asking, empty if unknown. */
export function useSteamArt(appId: string | undefined, wanted = true): SteamArt | undefined {
  const id = /^\d{1,12}$/.test(appId || "") ? appId! : "", [settled, setSettled] = useState("");
  useEffect(() => {
    if (!id || !wanted || known.has(id)) return;
    let live = true;
    void ask(id).then(() => { if (live) setSettled(id); });
    return () => { live = false; };
  }, [id, wanted]);
  return !id ? {} : known.get(id) || (settled === id ? {} : undefined);
}
