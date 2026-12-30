import React, { useRef, useState, useEffect } from "react";
import { Icon } from "./icons";
import { Trailer } from "./Trailer";

const small = (src: string) => src.replace(/\.1920x1080\.(jpg|png)/, ".600x338.$1");
/** Trailers and screenshots in one viewer. A click on a picture fills the screen. */
export function MediaGallery({ images, trailers = [], poster }: { images: string[]; trailers?: string[]; poster?: string }) {
  const dialog = useRef<HTMLDialogElement>(null), strip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [shown, setShown] = useState(0), [index, setIndex] = useState(0), [closing, setClosing] = useState(false);
  const [failed, setFailed] = useState(false), [direction, setDirection] = useState(1);
  useEffect(() => () => clearTimeout(timer.current), []);
  const total = trailers.length + images.length, at = Math.min(shown, total - 1), picture = at - trailers.length;
  const pick = (next: number) => { const n = (next + total) % total; setShown(n); strip.current?.children[n]?.scrollIntoView({ block: "nearest", inline: "nearest" }); };
  const close = () => {
    if (closing) return;
    setClosing(true);
    timer.current = setTimeout(() => { dialog.current?.close(); setClosing(false); setShown(trailers.length + index); }, 180);
  };
  const move = (step: number) => { setDirection(step); setFailed(false); setIndex((i) => (i + step + images.length) % images.length); };
  if (!total) return null;
  return <section className="media" aria-label="Trailers and screenshots">
    <div className="media-stage">
      {picture < 0 ? <Trailer key={trailers[at]} src={trailers[at]} poster={images[at] || poster} />
        : <button className="media-picture" aria-label={`Open screenshot ${picture + 1}`} onClick={() => { setIndex(picture); setFailed(false); dialog.current?.showModal(); }}><img key={images[picture]} src={images[picture]} alt={`Game screenshot ${picture + 1}`} /></button>}
      {total > 1 && <><button className="media-step back" aria-label="Previous" onClick={() => pick(at - 1)}><Icon name="back" size={24} /></button><button className="media-step next" aria-label="Next" onClick={() => pick(at + 1)}><Icon name="forward" size={24} /></button></>}
    </div>
    {total > 1 && <div className="media-strip" ref={strip}>
      {trailers.map((src, i) => <button key={src} aria-label={`Show trailer ${i + 1}`} aria-pressed={at === i} onClick={() => setShown(i)}><img loading="lazy" src={images[i] ? small(images[i]) : poster} alt="" /><i><Icon name="play" size={16} /></i></button>)}
      {images.map((src, i) => <button key={src} aria-label={`Show screenshot ${i + 1}`} aria-pressed={picture === i} onClick={() => setShown(trailers.length + i)}><img loading="lazy" src={small(src)} alt="" onError={(e) => { if (e.currentTarget.src !== src) e.currentTarget.src = src; }} /></button>)}
    </div>}
    <dialog ref={dialog} className={`screenshot-viewer ${closing ? "closing" : ""}`} aria-label="Screenshot gallery" data-nav-keys="" onCancel={e => { e.preventDefault(); close(); }} onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); move(e.key === "ArrowRight" ? 1 : -1); } }}>
      <button className="viewer-close" autoFocus onClick={close} aria-label="Close screenshots"><Icon name="x" size={22} /></button>
      <button className="viewer-prev" disabled={images.length < 2} onClick={() => move(-1)} aria-label="Previous screenshot"><Icon name="back" size={26} /></button>
      <div key={index} className={`viewer-frame ${direction < 0 ? "backwards" : ""}`}>
        {failed ? <p>Screenshot unavailable. Try the next image.</p> : images[index] && <img src={images[index]} alt={`Screenshot ${index + 1} of ${images.length}`} onError={() => setFailed(true)} />}
      </div>
      <button className="viewer-next" disabled={images.length < 2} onClick={() => move(1)} aria-label="Next screenshot"><Icon name="forward" size={26} /></button>
      <p className="viewer-count" aria-live="polite">{index + 1} / {images.length}</p>
    </dialog>
  </section>;
}
