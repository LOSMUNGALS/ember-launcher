/** One controller, whatever its make, with buttons in the order of a standard Xbox pad. */
export interface PadState { id: string; pressed: (button: number) => boolean; any: boolean; x: number; y: number; scroll: number }
type RawPad = Pick<Gamepad, "id" | "index" | "connected" | "mapping" | "axes"> & { buttons: readonly { pressed: boolean; value: number }[] };

// Pads the browser doesn't know (mostly Bluetooth ones) arrive with their own numbering.
// Each list says where a standard button is found; -1 when the pad doesn't have it.
// Android style: A B C X Y Z LB RB LT RT View Menu Home L3 R3, as on GameSir pads.
const ANDROID = [0, 1, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14, -1, -1, -1, -1, 12];
// Windows' older view of an Xbox pad: A B X Y LB RB View Menu L3 R3 Home, triggers only as axes.
const XBOX = [0, 1, 2, 3, 4, 5, -1, -1, 6, 7, 8, 9, -1, -1, -1, -1, 10];
const HAT = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

/** The D-pad as one dial: eight steps clockwise from up, and out of range at rest. Unused axes read exactly 0. */
export function hatButtons(value: number | undefined): number[] {
  if (value === undefined || Math.abs(value) > 1.01) return [];
  const step = (value + 1) * 3.5, turn = Math.round(step);
  if (Math.abs(step - turn) > 0.1) return [];
  return [[UP], [UP, RIGHT], [RIGHT], [RIGHT, DOWN], [DOWN], [DOWN, LEFT], [LEFT], [LEFT, UP]][turn];
}

export class PadReader {
  /** How close to its middle each axis has come. A stick starts there; a trigger rests at the far end. */
  private middle = new Map<string, number[]>();

  read(pad: RawPad | null | undefined): PadState | undefined {
    // Some headsets and microphones announce themselves as game controllers too.
    if (!pad?.connected || pad.axes.length < 2 || pad.buttons.length < 4) return;
    const key = pad.index + pad.id, near = this.middle.get(key) || [];
    pad.axes.forEach((value, i) => { if (value !== 0 || pad.mapping === "standard") near[i] = Math.min(near[i] ?? 1, Math.abs(value)); });
    this.middle.set(key, near);
    const centred = (axis: number) => (near[axis] ?? 1) < 0.25, raw = (button: number) => Boolean(pad.buttons[button]?.pressed || (pad.buttons[button]?.value ?? 0) > 0.6);
    let stick = 3, held = raw;
    if (pad.mapping !== "standard") {
      const order = pad.buttons.length >= 15 ? ANDROID : pad.buttons.length <= 11 ? XBOX : undefined, hat = hatButtons(pad.axes[HAT]);
      stick = centred(5) ? 5 : 4;
      held = (button) => hat.includes(button) || (order ? order[button] >= 0 && raw(order[button]) : (button < UP || button > RIGHT) && raw(button));
    }
    const buttons = Array.from({ length: 17 }, (_, i) => held(i)), [x = 0, y = 0] = pad.axes;
    // An axis that never rests in the middle is not a stick, and must not scroll the page by itself.
    return { id: pad.id, pressed: (i) => buttons[i] || false, any: buttons.includes(true), x: centred(0) ? x : 0, y: centred(1) ? y : 0, scroll: centred(stick) ? pad.axes[stick] ?? 0 : 0 };
  }
  /** Every real controller that is connected. */
  all(): PadState[] { return [...navigator.getGamepads()].flatMap((pad) => this.read(pad) || []); }
}
export const inUse = (pad: PadState) => pad.any || [pad.x, pad.y, pad.scroll].some((axis) => Math.abs(axis) > 0.6);
