export type Direction = "up" | "down" | "left" | "right";
export interface Box { left: number; top: number; right: number; bottom: number }

/** Picks the box a player expects when pressing a direction; -1 when there is none. */
export function nextBox(from: Box, boxes: Box[], direction: Direction): number {
  const vertical = direction === "up" || direction === "down", forward = direction === "down" || direction === "right";
  // Along: the axis being travelled, always increasing. Across: the other axis.
  const flat = (box: Box) => {
    const [start, end] = vertical ? [box.top, box.bottom] : [box.left, box.right];
    const [low, high] = vertical ? [box.left, box.right] : [box.top, box.bottom];
    return forward ? { start, end, low, high } : { start: -end, end: -start, low, high };
  };
  const origin = flat(from);
  let best = -1, bestScore = Infinity;
  boxes.forEach((box, index) => {
    const target = flat(box);
    const gap = target.start - origin.end, slack = Math.min(origin.end - origin.start, target.end - target.start) * 0.4;
    if (gap < -slack || target.start + target.end <= origin.start + origin.end + 1) return;
    const miss = Math.max(0, target.low - origin.high, origin.low - target.high);
    // Sideways never changes rows; vertically the nearest row wins, then the nearest column.
    if (!vertical && Math.min(origin.high, target.high) - Math.max(origin.low, target.low) < 2) return;
    const score = Math.max(0, gap) + miss * 0.35 + Math.abs(target.low - origin.low) * (vertical ? 0.1 : 0.35);
    if (score < bestScore) { best = index; bestScore = score; }
  });
  return best;
}

export type PadFamily = "xbox" | "playstation" | "nintendo" | "keyboard";
export function padFamily(id: string): PadFamily {
  if (/054c|playstation|dualsense|dualshock|^wireless controller/i.test(id)) return "playstation";
  if (/057e|nintendo|joy-con|switch/i.test(id)) return "nintendo";
  return "xbox";
}
/** Turns held buttons into a first press, a pause, then a steady repeat. */
export class Repeater {
  private held = new Map<string, number>();
  constructor(private first = 380, private rest = 105) {}
  press(name: string, down: boolean, now: number, repeats = true): boolean {
    if (!down) { this.held.delete(name); return false; }
    const next = this.held.get(name);
    if (next === undefined) { this.held.set(name, now + this.first); return true; }
    if (!repeats || now < next) return false;
    this.held.set(name, now + this.rest);
    return true;
  }
  clear() { this.held.clear(); }
}
