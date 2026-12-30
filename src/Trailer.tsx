import React, { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Icon } from "./icons";
/** Shows a picture until the player presses play, then loads and starts the video. */
export function Trailer({ src, poster }: { src: string; poster?: string }) {
  const video = useRef<HTMLVideoElement>(null), [started, setStarted] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => { setStarted(false); setFailed(false); }, [src]);
  useEffect(() => {
    const element = video.current;
    if (!element || !started) return;
    const play = () => void element.play().catch(() => {});
    if (/\.m3u8(?:\?|$)/.test(src) && Hls.isSupported()) {
      const player = new Hls({ enableWorker: false });
      player.on(Hls.Events.MANIFEST_PARSED, play);
      player.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) setFailed(true); });
      player.loadSource(src); player.attachMedia(element);
      return () => player.destroy();
    }
    element.src = src; play();
    return () => { element.removeAttribute("src"); element.load(); };
  }, [src, started]);
  if (failed) return <p className="trailer-failed">This trailer isn't available right now. You can watch it on the game's store page.</p>;
  return started ? <video ref={video} className="game-trailer" controls autoPlay poster={poster} onError={() => setFailed(true)} />
    : <button className="trailer-start" aria-label="Play trailer" onClick={() => setStarted(true)}>{poster && <img src={poster} alt="" />}<span><Icon name="play" size={34} /></span></button>;
}
