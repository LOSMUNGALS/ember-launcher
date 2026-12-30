"use strict";
const $ = (id) => document.getElementById(id);
const stage = $("stage"), toast = $("toast"), capsule = $("capsule"), emblem = $("emblem"), canvas = $("sparks"), pen = canvas.getContext("2d");
const spring = "cubic-bezier(.2,1.5,.4,1)", ease = "cubic-bezier(.2,.75,.2,1)";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = (element, frames, options) => element.animate(frames, { fill: "both", easing: ease, ...options });

// The ring is a crown of filled flame tongues with uneven heights, all leaning one way.
function drawRing(count) {
  $("ring").replaceChildren(...Array.from({ length: count }, (_, i) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path"), step = (Math.PI * 2) / count, angle = i * step;
    const height = 7 + 5.5 * Math.abs(Math.sin(i * 2.4)) + (i % 3 === 0 ? 3 : 0);
    const point = (radius, offset) => `${(60 + Math.cos(angle + offset * step) * radius).toFixed(2)} ${(60 + Math.sin(angle + offset * step) * radius).toFixed(2)}`;
    path.setAttribute("d", `M${point(45, -0.75)}Q${point(50 + height * 0.35, -0.7)} ${point(47 + height, 0.75)}Q${point(47 + height * 0.45, 0.35)} ${point(45, 0.8)}Z`);
    return path;
  }));
}

let sparks = [], emit = null, frame = 0, previous = 0;
function resize() {
  const ratio = devicePixelRatio || 1;
  canvas.width = innerWidth * ratio;
  canvas.height = innerHeight * ratio;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
}
function tick(time) {
  const step = Math.min(40, time - previous) / 1000;
  previous = time;
  if (emit) emit(step);
  pen.clearRect(0, 0, innerWidth, innerHeight);
  pen.globalCompositeOperation = "lighter";
  sparks = sparks.filter((spark) => (spark.life -= step) > 0);
  for (const spark of sparks) {
    spark.x += (spark.vx + Math.sin(time / 260 + spark.seed) * 14) * step;
    spark.y += spark.vy * step;
    spark.vx *= 1 - 1.6 * step;
    spark.vy = spark.vy * (1 - 1.1 * step) - 26 * step;
    const fade = Math.min(1, spark.life / spark.span * 1.7);
    pen.globalAlpha = fade;
    pen.fillStyle = spark.color;
    pen.shadowColor = spark.color;
    pen.shadowBlur = 9;
    pen.beginPath();
    pen.arc(spark.x, spark.y, spark.size * fade, 0, Math.PI * 2);
    pen.fill();
  }
  pen.globalAlpha = 1;
  frame = emit || sparks.length ? requestAnimationFrame(tick) : 0;
}
function spark(x, y, speed, colors, angle = Math.random() * Math.PI * 2) {
  const span = 0.6 + Math.random() * 1.2, velocity = speed * (0.35 + Math.random() * 0.65);
  sparks.push({ x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, span, life: span, size: 1 + Math.random() * 2.2, seed: Math.random() * 9, color: colors[Math.floor(Math.random() * colors.length)] });
}
function startSparks() { if (!frame) { previous = performance.now(); frame = requestAnimationFrame(tick); } }
const colors = () => { const style = getComputedStyle(stage); return [style.getPropertyValue("--glow").trim(), style.getPropertyValue("--glow-2").trim(), "#fff3df"]; };
const centre = () => { const box = emblem.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; };

// Every kind of achievement has its own sound, synthesised here so nothing has to
// be licensed or downloaded. compose() also renders offline, which the tests use.
function compose(audio, type, start) {
  const master = audio.createGain(), limiter = audio.createDynamicsCompressor(), echo = audio.createConvolver(), wet = audio.createGain();
  const tail = audio.createBuffer(2, audio.sampleRate * 1.6, audio.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = tail.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
  }
  echo.buffer = tail;
  wet.gain.value = 0.22;
  limiter.threshold.value = -10;
  master.connect(limiter);
  master.connect(echo).connect(wet).connect(limiter);
  limiter.connect(audio.destination);
  const envelope = (at, attack, length, volume) => {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(master);
    return gain;
  };
  const note = (delay, frequency, length, volume, shape = "sine", attack = 0.012) => {
    const at = start + delay, oscillator = audio.createOscillator();
    oscillator.type = shape;
    oscillator.frequency.value = frequency;
    oscillator.connect(envelope(at, attack, length, volume));
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
  };
  const bell = (delay, frequency, length, volume) => { note(delay, frequency, length, volume); note(delay, frequency * 2.76, length * 0.45, volume * 0.28); note(delay, frequency * 5.4, length * 0.2, volume * 0.1); };
  const wood = (delay, frequency, length, volume) => { note(delay, frequency, length, volume); note(delay, frequency * 4, length * 0.18, volume * 0.35, "triangle", 0.004); };
  const pad = (delay, frequencies, length, volume) => frequencies.forEach((frequency) => { note(delay, frequency * 0.997, length, volume, "triangle", length * 0.25); note(delay, frequency * 1.004, length, volume, "triangle", length * 0.25); });
  const boom = (delay, from, length, volume) => {
    const at = start + delay, oscillator = audio.createOscillator();
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(from * 0.28, at + length * 0.7);
    oscillator.connect(envelope(at, 0.008, length, volume));
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
  };
  const fire = (delay, length, volume, from, to) => {
    const at = start + delay, buffer = audio.createBuffer(1, audio.sampleRate * length, audio.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((i / data.length) * Math.PI) ** 2;
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(master);
    source.start(at);
  };
  const scores = {
    // A light double tap.
    easy() { fire(0, 0.3, 0.12, 400, 1500); wood(0.12, 659.3, 0.55, 0.2); wood(0.25, 987.8, 0.8, 0.2); },
    // A bright three-step climb.
    medium() { fire(0, 0.4, 0.16, 300, 1700); [523.3, 659.3, 1046.5].forEach((f, i) => wood(0.12 + i * 0.12, f, 0.9, 0.2)); bell(0.48, 1568, 1.2, 0.05); },
    // A drum hit under a determined fourth.
    hard() { fire(0, 0.5, 0.25, 180, 1200); boom(0.14, 150, 0.7, 0.45); [392, 523.3, 587.3, 784].forEach((f, i) => bell(0.18 + i * 0.11, f, 1.5, 0.15)); pad(0.3, [196, 293.7], 1.8, 0.05); },
    // Mysterious minor chord that resolves upwards.
    veryhard() { fire(0, 0.8, 0.22, 200, 2600); pad(0.05, [220, 261.6, 329.6], 1.5, 0.07); [440, 523.3, 659.3, 830.6].forEach((f, i) => bell(0.2 + i * 0.14, f, 1.8, 0.12)); pad(0.95, [220, 277.2, 329.6, 440], 2.3, 0.07); bell(0.95, 1108.7, 2.2, 0.12); bell(1.1, 1760, 2, 0.05); },
    // Deep impact, then ice-cold high bells.
    brutal() { fire(0, 0.55, 0.4, 120, 3800); boom(0.42, 110, 1.9, 0.75); pad(0.42, [73.4, 110, 146.8], 3, 0.1); [1174.7, 1480, 1760, 2217.5, 2349.3].forEach((f, i) => bell(0.6 + i * 0.1, f, 2.1, 0.075)); [587.3, 740].forEach((f) => bell(1.25, f, 2.4, 0.13)); },
    // Neutral, for achievements Steam has no percentage for.
    unrated() { wood(0.1, 587.3, 0.6, 0.2); wood(0.24, 784, 0.8, 0.18); },
    // Gathering fire, ignition, and a full fanfare.
    everflame() {
      fire(0, 1.3, 0.5, 90, 2600);
      boom(1.15, 130, 2.2, 0.8);
      fire(1.15, 2.4, 0.3, 1800, 160);
      pad(1.15, [98, 146.8, 196], 2, 0.1);
      [392, 493.9, 587.3, 784].forEach((f, i) => bell(1.25 + i * 0.15, f, 1.6, 0.14));
      pad(2.05, [130.8, 196, 261.6, 329.6], 1.4, 0.08);
      bell(2.05, 1046.5, 1.5, 0.12);
      pad(2.75, [98, 196, 246.9, 293.7, 392], 4, 0.1);
      boom(2.75, 98, 1.6, 0.4);
      [784, 987.8, 1174.7, 1568, 1975.5, 2349.3].forEach((f, i) => bell(2.75 + i * 0.1, f, 3, 0.09));
    },
  };
  (scores[type] || scores.unrated)();
}
let audio;
function play(card) {
  try {
    audio ||= new AudioContext();
    compose(audio, card.kind === "everflame" ? "everflame" : card.tier, audio.currentTime + 0.04);
  } catch { /* A PC without an audio device still gets the pop-up. */ }
}

const loaded = (url) => new Promise((resolve) => {
  if (!url) return resolve(false);
  const image = new Image(), timer = setTimeout(() => resolve(false), 1500);
  image.onload = () => { clearTimeout(timer); resolve(true); };
  image.onerror = () => { clearTimeout(timer); resolve(false); };
  image.src = url;
});

// The name fades away and the description fades in where it was.
async function describe(card) {
  if (!card.describe) return;
  const move = card.reduceMotion ? "none" : "translateY(8px)", away = card.reduceMotion ? "none" : "translateY(-8px)";
  await run($("names"), [{ opacity: 1, transform: "none" }, { opacity: 0, transform: away }], { duration: 380, easing: "ease-in" }).finished;
  await run($("description"), [{ opacity: 0, transform: move }, { opacity: 1, transform: "none" }], { duration: 480 }).finished;
  await wait(card.describe);
}

async function show(card) {
  const epic = card.kind === "everflame";
  const [hasIcon, hasArt] = await Promise.all([loaded(card.icon), loaded(card.art)]);
  for (const animation of document.getAnimations()) animation.cancel();
  Object.assign(stage.dataset, { kind: card.kind, tier: card.tier, position: card.position, face: hasIcon ? "icon" : "flame" });
  if (hasIcon) $("icon").src = card.icon;
  $("art").style.backgroundImage = hasArt ? `url("${card.art}")` : "";
  $("heading").textContent = card.heading;
  $("title").textContent = card.title;
  $("subtitle").textContent = card.subtitle;
  $("description").textContent = card.description || "";
  $("description").classList.toggle("long", (card.description || "").length > 120);
  $("percent").textContent = card.percent || "";
  $("tier").textContent = card.tierLabel;
  $("rarity").hidden = !card.percent;
  drawRing(epic ? 26 : 20);
  stage.hidden = false;
  resize();
  if (card.sound) play(card);
  if (card.reduceMotion) {
    run(toast, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    await wait(card.hold);
    await describe(card);
    await run(toast, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).finished;
    return;
  }

  // Act one: the emblem lands alone, centred where the finished capsule will be.
  const size = emblem.offsetWidth, width = toast.offsetWidth, offset = (width - size) / 2;
  const closed = `inset(0 calc(100% - ${size - 8}px) 0 6px round 999px)`, open = "inset(0 0 0 0 round 999px)";
  const shift = `translateX(${offset}px)`, palette = colors();
  let opened = false;
  capsule.style.clipPath = closed;
  capsule.style.opacity = "0";
  toast.style.transform = shift;
  startSparks();
  run($("ring"), [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: epic ? 9000 : 12000, iterations: Infinity, easing: "linear" });
  if (epic) {
    // Embers gather inwards first, then the emblem ignites.
    const middle = centre();
    emblem.style.opacity = "0";
    emit = () => { for (let i = 0; i < 4; i++) { const angle = Math.random() * Math.PI * 2, far = 120 + Math.random() * 160; spark(middle[0] + Math.cos(angle) * far, middle[1] + Math.sin(angle) * far, 420, palette, angle + Math.PI); } };
    await wait(850);
    emblem.style.opacity = "";
  }
  run(emblem, epic
    ? [{ transform: "scale(0) rotate(-40deg)" }, { transform: "scale(1.45) rotate(6deg)", offset: 0.45 }, { transform: "scale(1.2) rotate(0deg)" }]
    : [{ transform: "scale(0)" }, { transform: "scale(1)" }], { duration: epic ? 760 : 480, easing: epic ? ease : spring });
  await wait(epic ? 300 : 210);
  const [x, y] = centre();
  for (let i = 0; i < (epic ? 230 : 34); i++) spark(x, y, epic ? 1000 : 330, palette);
  if (epic) {
    for (const [i, wave] of [...document.querySelectorAll(".wave")].entries())
      run(wave, [{ transform: "scale(.4)", opacity: 0.9 }, { transform: "scale(3.6)", opacity: 0 }], { duration: 1100, delay: i * 170 });
    run($("halo"), [{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1.25)", offset: 0.25 }, { opacity: 0.55, transform: "scale(1)" }], { duration: 1500 });
    emit = (step) => {
      const box = capsule.getBoundingClientRect();
      // The banner only gives off embers once it has opened.
      if (opened) for (let i = 0; i < 90 * step + Math.random(); i++) spark(box.left + 30 + Math.random() * (box.width - 60), box.top + 8 + Math.random() * box.height * 0.5, 90, palette, -Math.PI / 2 + (Math.random() - 0.5));
      if (Math.random() < 14 * step) { const [cx, cy] = centre(); spark(cx, cy - 40, 190, palette, -Math.PI / 2 + (Math.random() - 0.5) * 1.4); }
    };
    await wait(760);
    run(emblem, [{ transform: "scale(1.2)" }, { transform: "scale(1)" }], { duration: 520 });
  } else await wait(260);

  // Act two: it rolls left while the capsule opens out of it.
  capsule.style.opacity = "1";
  const opening = epic ? 760 : 520;
  run(toast, [{ transform: shift }, { transform: "translateX(0)" }], { duration: opening });
  run(capsule, [{ clipPath: closed }, { clipPath: open }], { duration: opening });
  [...$("names").children, $("rarity")].forEach((element, i) =>
    run(element, [{ opacity: 0, transform: "translateX(-18px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: opening * 0.35 + i * 70 }));
  await wait(opening);
  opened = true;
  run($("sheen"), [{ transform: "translateX(-140%) skewX(-20deg)" }, { transform: "translateX(440%) skewX(-20deg)" }], { duration: epic ? 1500 : 1000, iterations: epic ? 3 : 1, easing: "ease-in-out" });
  await wait(card.hold);
  await describe(card);

  // Act three: everything folds back into the emblem.
  emit = null;
  run($("copy"), [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
  if (epic) run($("halo"), [{ opacity: 0.55 }, { opacity: 0 }], { duration: 400 });
  run(capsule, [{ clipPath: open }, { clipPath: closed }], { duration: 380 });
  await run(toast, [{ transform: "translateX(0)" }, { transform: shift }], { duration: 380 }).finished;
  capsule.style.opacity = "0";
  await run(emblem, [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0)", opacity: 0 }], { duration: 260, easing: "ease-in" }).finished;
}
window.emberOverlay.onShow(async (card) => {
  try { await show(card); } catch (error) { console.error(error); }
  emit = null;
  stage.hidden = true;
  sparks = [];
  capsule.removeAttribute("style");
  toast.removeAttribute("style");
  window.emberOverlay.done();
});
