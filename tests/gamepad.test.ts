import test from "node:test";
import assert from "node:assert/strict";
import { hatButtons, inUse, PadReader } from "../src/gamepad";

const make = (extra: any, down: number[] = [], count = 17) => ({ id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], ...extra, buttons: Array.from({ length: extra.count ?? count }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) }) as any;
// Exactly what a GameSir G7 Pro sends over Bluetooth, recorded from a real one.
const rest = [0.004, 0.004, 0.004, -1, -1, 0.004, 0, 0, 0, 3.286], gamesir = (down: number[] = [], change: Record<number, number> = {}) => make({ id: "GameSir-G7 Pro (Vendor: 3537 Product: 1022)", mapping: "", count: 16, axes: rest.map((v, i) => change[i] ?? v) }, down);
const held = (pad: any) => Array.from({ length: 17 }, (_, i) => i).filter((i) => pad.pressed(i));

test("a Bluetooth GameSir at rest does nothing, so the page is never pushed to the top", () => {
  const pad = new PadReader().read(gamesir())!;
  assert.deepEqual([pad.any, pad.scroll, inUse(pad)], [false, 0.004, false]);
});
test("its buttons, D-pad and sticks mean what is printed on them", () => {
  const reader = new PadReader(); reader.read(gamesir());
  // A B X Y LB RB LT RT View Menu
  assert.deepEqual([0, 1, 3, 4, 6, 7, 8, 9, 10, 11].map((button) => held(reader.read(gamesir([button])))), [[0], [1], [2], [3], [4], [5], [6], [7], [8], [9]]);
  assert.deepEqual([-1, -0.429, 0.143, 0.714, -0.714].map((value) => held(reader.read(gamesir([], { 9: value })))), [[12], [15], [13], [14], [12, 15]]);
  assert.equal(reader.read(gamesir([], { 1: 0.969 }))!.y, 0.969);
  assert.equal(reader.read(gamesir([], { 5: -0.733 }))!.scroll, -0.733);
  assert.equal(reader.read(gamesir([9], { 4: 1 }))!.scroll, 0.004, "A pulled trigger must not scroll");
});
test("standard pads are unchanged, and a stick that is stuck at one end is ignored", () => {
  const reader = new PadReader(); reader.read(make({}));
  const pad = reader.read(make({ axes: [0.1, -0.9, 0, 0.7] }, [9, 13]))!;
  assert.deepEqual([held(pad), pad.y, pad.scroll], [[9, 13], -0.9, 0.7]);
  assert.equal(new PadReader().read(make({ axes: [0, 0, 0, -1] }))!.scroll, 0);
});
test("older Xbox numbering works, and microphones are not controllers", () => {
  const old = (down: number[]) => make({ mapping: "", count: 10, axes: [0.01, 0.01, 0.01, 0.01, 0.01, 0, 0, 0, 0, 1.286] }, down), reader = new PadReader();
  assert.deepEqual([2, 4, 6, 7].map((button) => held(reader.read(old([button])))), [[2], [4], [8], [9]]);
  assert.equal(reader.read(make({ id: "DGM20 USB Microphone", mapping: "", count: 7, axes: [] })), undefined);
  assert.equal(reader.read(null), undefined);
  assert.deepEqual([hatButtons(undefined), hatButtons(0), hatButtons(3.286)], [[], [], []]);
});
