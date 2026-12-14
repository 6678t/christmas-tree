// ============================================================
// bgm.js — 轻柔的背景音乐（Web Audio 程序化生成，无音频文件、无版权问题）
// 浏览器要求「用户手势」后才能出声，所以只在点「点亮这棵树」或点音乐按钮时启动。
// 旋律是通用的 I–vi–IV–V 琶音 + 长音铺底，不是任何一首具体歌曲。
// ============================================================

let ctx = null;
let master = null;
let timer = null;
let playing = false;
let nextNoteTime = 0;
let step = 0;

const BPM = 64;
const BEAT = 60 / BPM;
const STEP = BEAT / 2;          // 八分音符
const STEPS_PER_BAR = 8;

// Cmaj7 / Am7 / Fmaj7 / G —— 只有和声走向，旋律音从和弦音里取
const CHORDS = [
  [261.63, 329.63, 392.00, 493.88],
  [220.00, 261.63, 329.63, 392.00],
  [174.61, 220.00, 261.63, 329.63],
  [196.00, 246.94, 293.66, 392.00],
];
const PATTERN = [0, 2, 1, 3, 2, 1, 3, 2];

function makeImpulse(c, seconds, decay) {
  const rate = c.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = c.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return buf;
}

function ensureCtx() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;

  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.0001;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 3;

  const wet = ctx.createGain();
  wet.gain.value = 0.32;
  const reverb = ctx.createConvolver();
  reverb.buffer = makeImpulse(ctx, 2.4, 2.6);

  master.connect(comp);
  master.connect(reverb);
  reverb.connect(wet);
  wet.connect(comp);
  comp.connect(ctx.destination);
  return true;
}

/** 铃音般的单音：基频 + 一个很轻的泛音 */
function noteAt(time, freq, dur, level) {
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const g = ctx.createGain();
  const g2 = ctx.createGain();

  osc.type = "sine";
  osc.frequency.value = freq;
  osc2.type = "triangle";
  osc2.frequency.value = freq * 2;
  g2.gain.value = 0.1;

  osc.connect(g);
  osc2.connect(g2);
  g2.connect(g);
  g.connect(master);

  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), time + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  osc.start(time); osc.stop(time + dur + 0.05);
  osc2.start(time); osc2.stop(time + dur + 0.05);
}

/** 每小节一次的长音铺底 */
function padAt(time, chord, dur) {
  for (const f of [chord[0] / 2, chord[1] / 2]) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    osc.detune.value = (Math.random() - 0.5) * 5;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.045, time + 1.0);
    g.gain.linearRampToValueAtTime(0.0001, time + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(time);
    osc.stop(time + dur + 0.1);
  }
}

function tick() {
  if (!ctx || !playing) return;
  while (nextNoteTime < ctx.currentTime + 0.7) {
    const bar = Math.floor(step / STEPS_PER_BAR) % CHORDS.length;
    const chord = CHORDS[bar];
    const freq = chord[PATTERN[step % STEPS_PER_BAR]];

    // 每 4 小节换一个八度，让旋律有起伏
    const octave = Math.floor(step / (STEPS_PER_BAR * 4)) % 2 === 0 ? 1 : 1.5;
    noteAt(nextNoteTime, freq * octave, STEP * 2.4, 0.15);
    if (step % STEPS_PER_BAR === 0) padAt(nextNoteTime, chord, STEP * STEPS_PER_BAR + 1.2);

    nextNoteTime += STEP;
    step++;
  }
}

export function isPlaying() {
  return playing;
}

export function startMusic() {
  if (playing) return;
  if (!ensureCtx()) return;
  if (ctx.state === "suspended") ctx.resume();

  playing = true;
  nextNoteTime = ctx.currentTime + 0.15;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
  master.gain.linearRampToValueAtTime(0.22, ctx.currentTime + 2.5);

  tick();
  timer = setInterval(tick, 200);
}

export function stopMusic() {
  if (!ctx || !playing) return;
  playing = false;
  if (timer) { clearInterval(timer); timer = null; }
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
  master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
}
