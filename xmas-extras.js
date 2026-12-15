// ============================================================
// xmas-extras.js — 附加功能：背景音乐开关 + 流星雨（2D 叠加层）
// 音乐用 Web Audio 程序化生成（bgm.js），没有音频文件；
// 流星雨画在独立的透明 canvas 上，只在有流星时重绘，尽量不影响帧率。
// ============================================================
import { startMusic, stopMusic, isPlaying } from "./bgm.js";

/* ---------------- 背景音乐 ---------------- */
(() => {
  const KEY = "xmas-music";
  const btn = document.getElementById("bgm-btn");
  let enabled = true;
  try { enabled = localStorage.getItem(KEY) !== "off"; } catch (e) { /* 忽略 */ }

  const render = () => {
    if (!btn) return;
    btn.textContent = enabled ? "♪ 音乐" : "♪ 音乐（关）";
    btn.title = enabled ? "背景音乐：开（点击关闭）" : "背景音乐：关（点击开启）";
    btn.setAttribute("aria-label", btn.title);
    btn.style.opacity = enabled ? "" : "0.5";
  };
  render();

  // 浏览器不允许无手势自动播放：开启状态时，第一次点击/触摸/按键时启动
  if (enabled && btn) {
    const kick = () => {
      startMusic();
      window.removeEventListener("pointerdown", kick, true);
      window.removeEventListener("keydown", kick, true);
      window.removeEventListener("touchstart", kick, true);
      render();
    };
    window.addEventListener("pointerdown", kick, true);
    window.addEventListener("keydown", kick, true);
    window.addEventListener("touchstart", kick, true);
  }

  if (btn) {
    btn.addEventListener("click", () => {
      enabled = !enabled;
      try { localStorage.setItem(KEY, enabled ? "on" : "off"); } catch (e) { /* 忽略 */ }
      if (enabled) startMusic(); else stopMusic();
      render();
    });
  }

  window.__xmasExtras = Object.assign(window.__xmasExtras || {}, {
    musicEnabled: () => enabled,
    musicPlaying: isPlaying,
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

  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const meteors = [];
  let nextSpawn = performance.now() + 1200;
  let last = performance.now();
  let dirty = false;

  const spawn = () => {
    const startTop = Math.random() < 0.7;
    const angle = Math.PI * 0.72 + (Math.random() - 0.5) * 0.34;   // 向左下
    const speed = 380 + Math.random() * 260;
    meteors.push({
      x: startTop ? Math.random() * w * 0.95 + w * 0.05 : w + 40,
      y: startTop ? Math.random() * h * 0.35 : Math.random() * h * 0.3,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      maxLife: 1.1 + Math.random() * 0.7,
      len: 90 + Math.random() * 110,
      width: 1.1 + Math.random() * 1.0,
    });
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduce && now > nextSpawn) {
      spawn();
      nextSpawn = now + 1600 + Math.random() * 2800;
    }
    if (!meteors.length) {
      if (dirty) { ctx.clearRect(0, 0, w, h); dirty = false; }
      return;
    }
    ctx.clearRect(0, 0, w, h);
    dirty = true;
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.life > m.maxLife || m.y > h + 160 || m.x < -220) { meteors.splice(i, 1); continue; }
      const k = Math.sin(Math.min(1, m.life / m.maxLife) * Math.PI);
      const sp = Math.hypot(m.vx, m.vy) || 1;
      const tx = m.x - (m.vx / sp) * m.len;
      const ty = m.y - (m.vy / sp) * m.len;
      const g = ctx.createLinearGradient(m.x, m.y, tx, ty);
      g.addColorStop(0, `rgba(255,250,235,${0.85 * k})`);
      g.addColorStop(0.35, `rgba(200,225,255,${0.35 * k})`);
      g.addColorStop(1, "rgba(180,210,255,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(0.6, m.width * k);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
  };
  requestAnimationFrame(frame);

  window.__xmasExtras = Object.assign(window.__xmasExtras || {}, {
    meteorCount: () => meteors.length,
    spawnMeteor: spawn,
  });
})();
