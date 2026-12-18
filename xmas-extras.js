// ============================================================
// xmas-extras.js — 附加功能：背景音乐开关 + 流星雨（2D 叠加层）
// 背景音乐：优先播放网易云外链的纯音乐《YneTannnTnLaMnropA》(Leonard)；
//   外链不可用时退回 bgm.js 的程序化铃音（无音频文件）。
// 流星雨画在独立的透明 canvas 上，只在有流星时重绘，尽量不影响帧率。
// ============================================================
import {
  startMusic as startFallback,
  stopMusic as stopFallback,
  isPlaying as fallbackPlaying,
} from "./bgm.js";

const SONG_URL = "https://music.163.com/song/media/outer/url?id=2088018613.mp3";
const SONG_TITLE = "YneTannnTnLaMnropA - Leonard";

/* ---------------- 背景音乐 ---------------- */
(() => {
  const KEY = "xmas-music";
  const btn = document.getElementById("bgm-btn");
  let enabled = true;
  try { enabled = localStorage.getItem(KEY) !== "off"; } catch (e) { /* 忽略 */ }
  let fallback = false;
  let starting = false;
  let wanting = false;

  const audio = new Audio();
  audio.loop = true;
  audio.preload = "none";
  audio.volume = 0.6;
  audio.src = SONG_URL;
  audio.hidden = true;
  audio.setAttribute("playsinline", "");
  document.body.appendChild(audio);

  const kickListeners = [];
  const removeKicks = () => {
    for (const [type, fn] of kickListeners) window.removeEventListener(type, fn, true);
    kickListeners.length = 0;
  };

  const render = () => {
    if (!btn) return;
    btn.textContent = enabled ? "♪ 音乐" : "♪ 音乐（关）";
    const where = fallback ? "内置铃音（网易云外链不可用）" : SONG_TITLE;
    btn.title = enabled ? `背景音乐：${where}（点击关闭）` : "背景音乐：关（点击开启）";
    btn.setAttribute("aria-label", btn.title);
    btn.style.opacity = enabled ? "" : "0.5";
  };

  const useFallback = () => {
    if (fallback) return;
    fallback = true;
    try { audio.pause(); } catch (e) { /* 忽略 */ }
    removeKicks();
    if (enabled && wanting) startFallback();
    render();
  };

  const start = () => {
    if (!enabled) return;
    wanting = true;
    if (fallback) { startFallback(); return; }
    if (starting) return;
    starting = true;
    let p;
    try {
      p = audio.play();
    } catch (e) {
      starting = false;
      useFallback();
      return;
    }
    if (p && typeof p.then === "function") {
      p.then(() => { starting = false; }).catch((e) => {
        starting = false;
        const name = e && e.name;
        // 浏览器的自动播放限制：等下一次手势再试，不要误判成外链失败
        if (name === "NotAllowedError" || name === "AbortError") return;
        useFallback();
      });
    } else {
      starting = false;
    }
  };

  const stop = () => {
    wanting = false;
    try { audio.pause(); } catch (e) { /* 忽略 */ }
    stopFallback();
  };

  audio.addEventListener("playing", () => {
    starting = false;
    removeKicks();
  });
  audio.addEventListener("error", () => {
    if (!fallback) useFallback();
  });

  render();

  // 浏览器不允许无手势自动播放：开启状态时，第一次点击/触摸/按键时启动
  if (enabled && btn) {
    const kick = (e) => {
      const t = e && e.target;
      if (t && t.closest && t.closest("#bgm-btn")) return; // 按钮本身交给 click 切换
      start();
    };
    for (const type of ["pointerdown", "keydown", "touchstart", "touchend", "click"]) {
      kickListeners.push([type, kick]);
      window.addEventListener(type, kick, true);
    }
  }

  if (btn) {
    btn.addEventListener("click", () => {
      enabled = !enabled;
      try { localStorage.setItem(KEY, enabled ? "on" : "off"); } catch (e) { /* 忽略 */ }
      if (enabled) start(); else stop();
      render();
    });
  }

  window.__xmasExtras = Object.assign(window.__xmasExtras || {}, {
    musicEnabled: () => enabled,
    musicPlaying: () => (fallback ? fallbackPlaying() : !audio.paused),
    musicFallback: () => fallback,
    musicTitle: SONG_TITLE,
    musicState: () => ({
      enabled, fallback, starting, paused: audio.paused, readyState: audio.readyState,
      networkState: audio.networkState, currentTime: audio.currentTime, currentSrc: audio.currentSrc,
    }),
    toggleMusic: () => { if (btn) btn.click(); },
  });
})();

/* ---------------- 流星雨 ---------------- */
(() => {
  const canvas = document.getElementById("meteor-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let w = 0, h = 0, dpr = 1;
  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);

  // 预渲染一颗带光晕的四芒星（重复贴图比每帧画线便宜，也更像「星星」）
  const starSprite = (() => {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d");
    if (!x) return null;
    const cx = size / 2, cy = size / 2;
    const glow = x.createRadialGradient(cx, cy, 0, cx, cy, size * 0.5);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.1, "rgba(255,250,235,0.95)");
    glow.addColorStop(0.24, "rgba(255,231,182,0.5)");
    glow.addColorStop(0.55, "rgba(200,222,255,0.12)");
    glow.addColorStop(1, "rgba(200,222,255,0)");
    x.fillStyle = glow;
    x.beginPath(); x.arc(cx, cy, size * 0.5, 0, Math.PI * 2); x.fill();
    const ray = (angle, length, width, alpha) => {
      x.save();
      x.translate(cx, cy);
      x.rotate(angle);
      const g = x.createLinearGradient(0, 0, length, 0);
      g.addColorStop(0, `rgba(255,255,255,${alpha})`);
      g.addColorStop(0.35, `rgba(255,244,210,${alpha * 0.55})`);
      g.addColorStop(1, "rgba(255,240,200,0)");
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(0, -width);
      x.lineTo(length, 0);
      x.lineTo(0, width);
      x.closePath();
      x.fill();
      x.restore();
    };
    ray(0, size * 0.48, 2.4, 0.95);
    ray(Math.PI / 2, size * 0.48, 2.4, 0.95);
    ray(Math.PI, size * 0.48, 2.4, 0.95);
    ray(-Math.PI / 2, size * 0.48, 2.4, 0.95);
    ray(Math.PI / 4, size * 0.27, 1.3, 0.5);
    ray(Math.PI * 0.75, size * 0.27, 1.3, 0.5);
    ray(-Math.PI / 4, size * 0.27, 1.3, 0.5);
    ray(-Math.PI * 0.75, size * 0.27, 1.3, 0.5);
    x.beginPath(); x.arc(cx, cy, 2.6, 0, Math.PI * 2);
    x.fillStyle = "rgba(255,255,255,1)";
    x.fill();
    return c;
  })();

  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const meteors = [];
  let nextSpawn = performance.now() + 900;
  let nextBurst = performance.now() + 2500;
  let burstUntil = 0;
  let last = performance.now();
  let dirty = false;
  const MAX_METEORS = 30;

  const spawn = () => {
    if (meteors.length >= MAX_METEORS) return;
    const startTop = Math.random() < 0.72;
    const angle = Math.PI * 0.72 + (Math.random() - 0.5) * 0.34;   // 向左下
    const speed = 400 + Math.random() * 260;
    meteors.push({
      x: startTop ? Math.random() * w * 0.85 + w * 0.15 : w + 40,
      y: startTop ? Math.random() * h * 0.38 : Math.random() * h * 0.32,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      maxLife: 1.0 + Math.random() * 0.6,
      tail: 55 + Math.random() * 65,               // 星尘尾迹长度（不是一条线）
      size: 18 + Math.random() * 16,               // 星头大小
      dot: 1.6 + Math.random() * 1.6,              // 尾迹星尘大小
      alpha: 0.75 + Math.random() * 0.25,
      phase: Math.random() * Math.PI * 2,
      glintAt: 0.12 + Math.random() * 0.35,        // 在生命比例处「闪一下」
      rot: Math.random() * Math.PI * 0.5,
      offsets: Array.from({ length: 5 }, () => (Math.random() - 0.5) * 6),
    });
  };

  /** 放一小波流星雨（测试/截图用） */
  const burst = (n = 10) => { for (let i = 0; i < n; i++) spawn(); };

  // 画一颗星（没有 sprite 时退回成一个小圆点）
  const drawStarAt = (x, y, size, alpha, rot) => {
    if (!starSprite) {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.6, size * 0.12), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,250,233,${Math.min(1, Math.max(0, alpha))})`;
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(starSprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!reduce) {
      if (now > nextBurst) {
        burstUntil = now + 1500 + Math.random() * 1300;
        nextBurst = now + 6500 + Math.random() * 5500;
      }
      if (now > nextSpawn) {
        const inBurst = now < burstUntil;
        spawn();
        if (inBurst && Math.random() < 0.55) spawn();
        nextSpawn = now + (inBurst ? 90 + Math.random() * 120 : 1500 + Math.random() * 2300);
      }
    }
    if (!meteors.length) {
      if (dirty) { ctx.clearRect(0, 0, w, h); dirty = false; }
      return;
    }
    ctx.clearRect(0, 0, w, h);
    dirty = true;
    ctx.globalCompositeOperation = "lighter";
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.life > m.maxLife || m.y > h + 180 || m.x < -240) { meteors.splice(i, 1); continue; }
      const prog = Math.min(1, m.life / m.maxLife);
      const k = Math.sin(prog * Math.PI) * m.alpha;
      if (k <= 0.01) continue;
      const sp = Math.hypot(m.vx, m.vy) || 1;
      const dx = m.vx / sp, dy = m.vy / sp;
      const px = -dy, py = dx;
      // 星尘尾迹：几颗由大到小、会闪的小星星 / 小光点（不是一条线）
      for (let j = 0; j < m.offsets.length; j++) {
        const f = (j + 1) / (m.offsets.length + 1);
        const shim = 0.55 + 0.45 * Math.sin(m.life * 24 + m.phase + j * 1.7);
        const dotX = m.x - dx * (m.tail * f) + px * m.offsets[j];
        const dotY = m.y - dy * (m.tail * f) + py * m.offsets[j];
        if (j < 3) {
          const ssize = m.size * (0.34 - j * 0.06) * (0.7 + 0.3 * k) * (0.7 + 0.3 * shim);
          drawStarAt(dotX, dotY, ssize, k * shim * (1 - 0.35 * f) * 0.8, m.rot + j * 0.7);
        } else {
          const r = Math.max(0.6, m.dot * (1 - 0.55 * f) * k * (0.55 + 0.45 * shim));
          ctx.beginPath();
          ctx.arc(dotX, dotY, r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,247,220,${Math.min(0.9, k * shim * (1 - 0.5 * f))})`;
          ctx.fill();
        }
      }
      // 星头：一颗四芒星，中途会「闪一下」
      const glint = Math.exp(-Math.pow((prog - m.glintAt) / 0.07, 2));
      const twinkle = 0.85 + 0.15 * Math.sin(m.life * 18 + m.phase);
      const sz = m.size * (0.65 + 0.35 * k) * twinkle * (1 + glint * 0.8);
      drawStarAt(m.x, m.y, sz, k * 1.05, m.rot);
      if (glint > 0.12) drawStarAt(m.x, m.y, sz * 2.1, glint * 0.65 * k, m.rot);
    }
    ctx.globalCompositeOperation = "source-over";
  };
  requestAnimationFrame(frame);

  window.__xmasExtras = Object.assign(window.__xmasExtras || {}, {
    meteorCount: () => meteors.length,
    spawnMeteor: spawn,
    meteorBurst: burst,
  });
})();
