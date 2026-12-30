import { stat, truncate, type FileHandle } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { IncomingMessage } from "node:http";
import type { DownloadSegments } from "../src/v2types";

/** Files smaller than this gain nothing from extra connections. */
export const SEGMENTED_FROM = 32 * 1024 * 1024;
const PIECE = 16 * 1024 * 1024;
const WRITE = 1024 * 1024;

type Range = [start: number, end: number];
/** The server will not serve this piece: asking again on the same connection will not help. */
class Refused extends Error {}

/** Only strong ETags may guard a range; servers answer weak ones with the whole file. */
export const strongTag = (tag: unknown) => typeof tag === "string" && tag && !/^W\//i.test(tag) ? tag : undefined;

export const segmentsDone = (s: DownloadSegments) => s.reach - s.gaps.reduce((sum, [a, b]) => sum + b - a, 0);

function tidy(reach: number, gaps: Range[]): DownloadSegments {
  const sorted = gaps.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  while (sorted.length && sorted.at(-1)![1] >= reach) reach = Math.min(reach, sorted.pop()![0]);
  return { reach, gaps: sorted };
}

/**
 * Reads how much of a partial file is really there. Bytes past the last saved point
 * may have holes after a crash, so they are cut off and downloaded again.
 */
export async function readPartial(file: string, saved?: DownloadSegments) {
  const size = await stat(file).then((s) => s.size).catch(() => 0);
  if (!saved) return { downloaded: size, segments: undefined };
  const reach = Math.min(size, saved.reach);
  const segments = tidy(reach, saved.gaps.map(([a, b]): Range => [Math.min(a, reach), Math.min(b, reach)]));
  if (size > segments.reach) await truncate(file, segments.reach);
  return { downloaded: segmentsDone(segments), segments: segments.gaps.length ? segments : undefined };
}

/** Checks that a 206 answer is exactly the part that was asked for. */
export function rangeMatches(response: IncomingMessage, start: number, total: number) {
  const range = String(response.headers["content-range"] || "").match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  return !!range && Number(range[1]) === start && Number(range[2]) < total && Number(range[3]) === total;
}

export interface SegmentedTransfer {
  file: FileHandle;
  total: number;
  /** What is already on disk. */
  from: DownloadSegments;
  /** The open answer to the first request, starting at `at`. */
  first: { response: IncomingMessage; at: number };
  connections: number;
  request: (start: number, end: number) => Promise<IncomingMessage>;
  received: (bytes: number) => void;
  stallMs: number;
  retryMs: number;
  signal: AbortSignal;
}

export class Segmented {
  private reach: number;
  private gaps: Range[];
  private active = new Set<{ at: number; end: number }>();
  constructor(private t: SegmentedTransfer) {
    this.reach = t.from.reach;
    this.gaps = t.from.gaps.map(([a, b]): Range => [a, b]);
  }
  /** Everything written so far, in a form that can be saved and resumed. */
  state() {
    return tidy(this.reach, [...this.gaps, ...[...this.active].map((p): Range => [p.at, p.end])]);
  }
  private next() {
    const gap = this.gaps.shift();
    if (gap) {
      const end = Math.min(gap[1], gap[0] + PIECE);
      if (end < gap[1]) this.gaps.unshift([end, gap[1]]);
      return { at: gap[0], end };
    }
    if (this.reach >= this.t.total) return;
    const at = this.reach;
    this.reach = Math.min(this.t.total, at + PIECE);
    return { at, end: this.reach };
  }
  /** Resolves when every byte is on disk; otherwise throws and `state()` says what is missing. */
  async run() {
    let done = segmentsDone(this.t.from), first: SegmentedTransfer["first"] | undefined = this.t.first;
    let connections = Math.max(1, Math.min(this.t.connections, Math.ceil((this.t.total - done) / PIECE)));
    for (;;) {
      let failure: unknown;
      const opening = first;
      await Promise.all(Array.from({ length: connections }, (_, i) => this.connection(i ? undefined : opening).catch((e) => { failure = e; })));
      if (this.t.signal.aborted) throw Error("Interrupted");
      const now = segmentsDone(this.state());
      if (now === this.t.total) return;
      // A piece handed back after the other connections had finished is fetched on its own.
      if (now === done) throw failure ?? Error("Incomplete transfer. Resume or retry to continue.");
      done = now; first = undefined; connections = 1;
    }
  }
  private async connection(first?: SegmentedTransfer["first"]) {
    let failed = 0;
    for (;;) {
      if (this.t.signal.aborted) { first?.response.destroy(); throw Error("Interrupted"); }
      const piece = this.next();
      if (!piece) { first?.response.destroy(); return; }
      const began = piece.at;
      this.active.add(piece);
      try {
        const opened = first && first.at === piece.at ? first.response : undefined;
        if (!opened) first?.response.destroy();
        first = undefined;
        await this.fetch(piece, opened);
        failed = 0;
      } catch (e) {
        if (piece.at < piece.end) this.gaps.unshift([piece.at, piece.end]);
        this.active.delete(piece);
        if (this.t.signal.aborted) throw e;
        // Some servers allow fewer connections. Give this one up and let the others carry on.
        if (e instanceof Refused) throw e;
        failed = piece.at > began ? 1 : failed + 1;
        if (failed >= 3) throw e;
        await delay(this.t.retryMs * failed, undefined, { signal: this.t.signal }).catch(() => {});
      } finally {
        this.active.delete(piece);
      }
    }
  }
  private async fetch(piece: { at: number; end: number }, opened?: IncomingMessage) {
    const { t } = this;
    const response = opened ?? await t.request(piece.at, piece.end);
    if (!opened) {
      const encoding = response.headers["content-encoding"];
      if (response.statusCode !== 206 || !rangeMatches(response, piece.at, t.total) || (encoding && encoding !== "identity")) {
        response.destroy();
        throw new Refused(response.statusCode === 206 || response.statusCode === 200
          ? "Invalid resume response; partial file preserved."
          : "Download server returned HTTP " + response.statusCode);
      }
    }
    const stall = setTimeout(() => response.destroy(Error("No download progress for " + Math.round(t.stallMs / 1000) + " seconds. Connection interrupted; partial files preserved.")), t.stallMs);
    stall.unref();
    let held: Buffer[] = [], size = 0, flushed = Date.now();
    const flush = async () => {
      if (!size) return;
      const data = Buffer.concat(held, size);
      held = []; size = 0;
      for (let done = 0; done < data.length;) {
        const { bytesWritten } = await t.file.write(data, done, data.length - done, piece.at);
        done += bytesWritten;
        piece.at += bytesWritten;
        t.received(bytesWritten);
      }
      flushed = Date.now();
    };
    try {
      for await (const raw of response) {
        stall.refresh();
        const chunk = (raw as Buffer).subarray(0, piece.end - piece.at - size);
        held.push(chunk); size += chunk.length;
        if (size >= WRITE || Date.now() - flushed >= 250) await flush();
        // An open-ended answer, or a server that ignores where the piece ends, would go on forever.
        if (piece.at + size >= piece.end && (opened || chunk.length < (raw as Buffer).length)) break;
      }
      await flush();
    } catch (e) {
      // Bytes that did arrive are kept.
      await flush();
      throw e;
    } finally {
      clearTimeout(stall);
    }
    if (piece.at < piece.end) throw Error("Connection closed early; incomplete transfer.");
  }
}
