// Short interface sounds for Hearth mode, synthesised so there is nothing to license.
type Cue = "move" | "edge" | "select" | "back" | "tab" | "open" | "boot";
let audio: AudioContext | undefined;
let enabled = true;
export const setHearthSounds = (value: boolean) => { enabled = value; };
export function cue(name: Cue) {
  if (!enabled) return;
  try {
    audio ||= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const context = audio, start = context.currentTime + 0.005;
    const note = (delay: number, from: number, to: number, length: number, volume: number, shape: OscillatorType = "sine") => {
      const oscillator = context.createOscillator(), gain = context.createGain(), at = start + delay;
      oscillator.type = shape;
      oscillator.frequency.setValueAtTime(from, at);
      oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.01, length / 4));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + length + 0.02);
    };
    if (name === "move") note(0, 620, 540, 0.045, 0.035, "triangle");
    if (name === "edge") note(0, 190, 150, 0.07, 0.05, "triangle");
    if (name === "tab") { note(0, 480, 640, 0.06, 0.04); }
    if (name === "select") { note(0, 523, 523, 0.09, 0.05); note(0.045, 784, 784, 0.14, 0.05); }
    if (name === "back") { note(0, 587, 587, 0.08, 0.04); note(0.045, 392, 392, 0.12, 0.04); }
    if (name === "open") { note(0, 330, 494, 0.14, 0.045); note(0.05, 659, 659, 0.16, 0.03); }
    if (name === "boot") {
      note(0, 62, 98, 1.3, 0.16, "triangle");
      [196, 293.7, 392, 587.3].forEach((f, i) => note(0.55 + i * 0.1, f, f, 1.5, 0.045));
      note(1.05, 1174.7, 1174.7, 1.3, 0.025);
    }
  } catch { /* No audio device: stay silent. */ }
}
