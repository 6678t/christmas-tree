// ============================================================
// galaxy-bg.js — 动态星河背景
// 用 window.__xmasCamera 拿到主相机，把一块全屏背景平面挂到相机前面：
//   深蓝星云（缓慢漂移）+ 密密的星星（闪烁）+ 竖向星雨（带星星的头部）
// 平面 depthTest:false + renderOrder:-1000，会先画、且不写深度，所以天然在圣诞树 / 照片 / 装饰后面。
// 不替换 scene.background，避免和 app 自己的背景色动画冲突。
// ============================================================
import * as THREE from "three";

(() => {
  const DPR_CAP = 1.25;
  const FRAME_MS = 1000 / 30;   // 背景约 30fps 更新，够顺滑也不过分吃性能
  let booted = false;

  const boot = () => {
    const cam = window.__xmasCamera;
    const scene = cam && cam.parent && cam.parent.isScene ? cam.parent : null;
    if (!cam || !scene) {
      if (!booted) setTimeout(boot, 250);
      return;
    }
    if (booted) return;
    booted = true;
    init(scene, cam);
  };
  boot();

  function init(scene, camera) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    // 背景平面：挂在相机前面，永远铺满视野
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const bgMesh = new THREE.Mesh(geo, mat);
    bgMesh.frustumCulled = false;
    bgMesh.renderOrder = -1000;
    bgMesh.position.set(0, 0, -1);
    bgMesh.raycast = () => {};        // 不参与点击/照片球的射线检测
    camera.add(bgMesh);
    function fit() {
      const cam = window.__xmasCamera;
      if (!cam) return;
      if (cam.isOrthographicCamera) {
        const z = cam.zoom || 1;
        bgMesh.scale.set(Math.abs(cam.right - cam.left) / z, Math.abs(cam.top - cam.bottom) / z, 1);
      } else {
        const fov = (cam.fov || 45) * Math.PI / 180;
        const zoom = cam.zoom || 1;
        const hgt = 2 * Math.tan(fov / 2) / zoom;
        const aspect = cam.aspect || (window.innerWidth / window.innerHeight);
        bgMesh.scale.set(hgt * aspect, hgt, 1);
      }
    }
    fit();

    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 1, h = 1, dpr = 1;
    let baseCanvas = null, nebulaCanvas = null, starCanvas = null;
    let rain = [], twinkles = [];
    let glowSprite = null, starSprite = null, streakSprites = [];
    let lastFrame = 0, startAt = 0, resizeTimer = 0;
    let lastFitKey = "";

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function gauss() {
      let u = 0, v = 0;
      while (u === 0) u = Math.random();
      while (v === 0) v = Math.random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }

    // ---------- 小贴图 ----------
    function makeGlow() {
      const s = 64;
      const c = document.createElement("canvas");
      c.width = c.height = s;
      const x = c.getContext("2d");
      const r = s / 2;
      const g = x.createRadialGradient(r, r, 0, r, r, r);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.16, "rgba(255,255,255,0.92)");
      g.addColorStop(0.4, "rgba(180,210,255,0.32)");
      g.addColorStop(1, "rgba(120,160,255,0)");
      x.fillStyle = g;
      x.beginPath(); x.arc(r, r, r, 0, Math.PI * 2); x.fill();
      return c;
    }

    function makeStar() {
      const s = 96;
      const c = document.createElement("canvas");
      c.width = c.height = s;
      const x = c.getContext("2d");
      const p = s / 2;
      const g = x.createRadialGradient(p, p, 0, p, p, s * 0.5);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.1, "rgba(255,250,235,0.9)");
      g.addColorStop(0.25, "rgba(190,215,255,0.35)");
      g.addColorStop(0.6, "rgba(140,175,255,0.08)");
      g.addColorStop(1, "rgba(120,150,255,0)");
      x.fillStyle = g;
      x.beginPath(); x.arc(p, p, s * 0.5, 0, Math.PI * 2); x.fill();
      const ray = (angle, len, width, alpha) => {
        x.save(); x.translate(p, p); x.rotate(angle);
        const rg = x.createLinearGradient(0, 0, len, 0);
        rg.addColorStop(0, `rgba(255,255,255,${alpha})`);
        rg.addColorStop(0.4, `rgba(225,235,255,${alpha * 0.5})`);
        rg.addColorStop(1, "rgba(200,220,255,0)");
        x.fillStyle = rg;
        x.beginPath();
        x.moveTo(0, -width);
        x.lineTo(len, 0);
        x.lineTo(0, width);
        x.closePath();
        x.fill();
        x.restore();
      };
      ray(0, s * 0.46, 2.0, 0.9);
      ray(Math.PI / 2, s * 0.46, 2.0, 0.9);
      ray(Math.PI, s * 0.46, 2.0, 0.9);
      ray(-Math.PI / 2, s * 0.46, 2.0, 0.9);
      ray(Math.PI / 4, s * 0.24, 1.0, 0.45);
      ray(Math.PI * 0.75, s * 0.24, 1.0, 0.45);
      ray(-Math.PI / 4, s * 0.24, 1.0, 0.45);
      ray(-Math.PI * 0.75, s * 0.24, 1.0, 0.45);
      return c;
    }

    function makeStreak(rgb) {
      const c = document.createElement("canvas");
      c.width = 32; c.height = 256;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, `rgba(${rgb},0)`);
      g.addColorStop(0.35, `rgba(${rgb},0.08)`);
      g.addColorStop(0.7, `rgba(${rgb},0.3)`);
      g.addColorStop(0.93, `rgba(${rgb},0.85)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      x.globalCompositeOperation = "lighter";
      x.fillStyle = g;
      x.shadowColor = `rgba(${rgb},0.85)`;
      x.shadowBlur = 7;
      x.fillRect(15, 0, 2, 256);
      x.shadowBlur = 0;
      x.fillRect(15.5, 0, 1, 256);
      return c;
    }

    function buildSprites() {
      glowSprite = makeGlow();
      starSprite = makeStar();
      streakSprites = [
        makeStreak("185,215,255"),
        makeStreak("205,180,255"),
        makeStreak("255,160,220"),
        makeStreak("150,230,255"),
      ];
    }
    buildSprites();

    // ---------- 图层 ----------
    function makeLayer() {
      const c = document.createElement("canvas");
      c.width = canvas.width;
      c.height = canvas.height;
      const x = c.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { c, x };
    }

    function bandPoint(t) {
      return {
        x: w * (0.06 + 0.9 * t),
        y: h * (0.6 - 0.28 * t) + Math.sin(t * 5.2) * h * 0.035,
      };
    }

    function buildBase() {
      const layer = makeLayer();
      const x = layer.x;
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#01040e");
      g.addColorStop(0.28, "#020916");
      g.addColorStop(0.58, "#04142c");
      g.addColorStop(0.82, "#061c3a");
      g.addColorStop(1, "#0a2850");
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);

      const hg = x.createRadialGradient(w * 0.5, h * 1.02, 0, w * 0.5, h * 1.02, h * 0.55);
      hg.addColorStop(0, "rgba(64,132,255,0.22)");
      hg.addColorStop(0.45, "rgba(34,80,190,0.08)");
      hg.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = hg;
      x.fillRect(0, 0, w, h);

      const vg = x.createLinearGradient(0, 0, 0, h * 0.45);
      vg.addColorStop(0, "rgba(0,0,0,0.6)");
      vg.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = vg;
      x.fillRect(0, 0, w, h * 0.45);
      baseCanvas = layer.c;
    }

    function buildNebula() {
      const layer = makeLayer();
      const x = layer.x;
      x.globalCompositeOperation = "lighter";

      const blob = (cx, cy, rx, ry, rgb, a) => {
        x.save();
        x.translate(cx, cy);
        x.scale(1, ry / rx);
        const g = x.createRadialGradient(0, 0, 0, 0, 0, rx);
        g.addColorStop(0, `rgba(${rgb},${a})`);
        g.addColorStop(0.45, `rgba(${rgb},${a * 0.42})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = g;
        x.beginPath();
        x.arc(0, 0, rx, 0, Math.PI * 2);
        x.fill();
        x.restore();
      };

      const bigs = [
        [0.32, 0.38, 0.42, 0.28, "40,90,220", 0.17],
        [0.68, 0.46, 0.4, 0.3, "60,60,210", 0.15],
        [0.48, 0.62, 0.46, 0.28, "30,110,235", 0.12],
        [0.15, 0.72, 0.34, 0.22, "40,70,200", 0.1],
        [0.86, 0.32, 0.32, 0.24, "100,60,220", 0.13],
        [0.5, 0.3, 0.34, 0.22, "40,160,255", 0.09],
        [0.45, 0.5, 0.2, 0.16, "220,80,200", 0.13],
        [0.58, 0.44, 0.16, 0.12, "235,90,205", 0.12],
        [0.36, 0.28, 0.2, 0.14, "120,80,255", 0.1],
        [0.72, 0.68, 0.28, 0.2, "40,120,230", 0.09],
      ];
      for (const [xr, yr, rxr, ryr, rgb, a] of bigs) {
        blob(w * xr, h * yr, Math.max(w, h) * rxr, Math.max(w, h) * ryr, rgb, a);
      }

      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const p = bandPoint(t);
        const rgb = i % 4 === 0 ? "120,80,255" : (i % 3 === 0 ? "60,120,255" : "70,110,240");
        blob(p.x, p.y, w * (0.22 + 0.12 * Math.sin(t * 3.14)), h * (0.12 + 0.04 * Math.sin(t * 4)), rgb, 0.095);
      }
      blob(w * 0.56, h * 0.47, w * 0.3, h * 0.18, "230,90,205", 0.16);
      blob(w * 0.5, h * 0.44, w * 0.18, h * 0.1, "255,150,230", 0.13);
      blob(w * 0.66, h * 0.4, w * 0.22, h * 0.14, "120,90,255", 0.12);

      nebulaCanvas = layer.c;
    }

    function buildStars() {
      const layer = makeLayer();
      const x = layer.x;
      x.globalCompositeOperation = "lighter";
      const area = w * h;
      const total = Math.max(420, Math.min(1500, Math.round(area / 400)));
      const bandCount = Math.round(total * 0.45);

      const pickColor = () => {
        const r = Math.random();
        if (r < 0.68) return "255,255,255";
        if (r < 0.82) return "200,220,255";
        if (r < 0.9) return "175,190,255";
        if (r < 0.96) return "255,225,180";
        return "255,190,235";
      };
      const dot = (cx, cy, radius, alpha, rgb) => {
        x.beginPath();
        x.arc(cx, cy, radius, 0, Math.PI * 2);
        x.fillStyle = `rgba(${rgb},${alpha})`;
        x.fill();
      };

      for (let i = 0; i < total; i++) {
        let cx = Math.random() * w;
        let cy = Math.random() * h;
        if (i < bandCount) {
          const t = Math.random();
          const p = bandPoint(t);
          cx = clamp(p.x + gauss() * w * 0.12, 0, w);
          cy = clamp(p.y + gauss() * h * (0.06 + Math.random() * 0.12), 0, h);
        }
        const bright = Math.random();
        const radius = bright > 0.985 ? 1.7 + Math.random() * 0.8 : 0.35 + Math.random() * 0.75;
        dot(cx, cy, radius, 0.25 + Math.random() * 0.65, pickColor());
      }

      for (let i = 0; i < 16; i++) {
        const t = Math.random();
        const p = bandPoint(t);
        const nearBand = Math.random() < 0.6;
        const cx = nearBand ? clamp(p.x + gauss() * w * 0.13, 0, w) : Math.random() * w;
        const cy = nearBand ? clamp(p.y + gauss() * h * 0.1, 0, h) : Math.random() * h;
        const size = 7 + Math.random() * 17;
        x.globalAlpha = 0.3 + Math.random() * 0.4;
        x.drawImage(glowSprite, cx - size / 2, cy - size / 2, size, size);
        x.globalAlpha = 1;
        dot(cx, cy, 1.1 + Math.random() * 0.9, 0.9, "255,255,255");
      }
      starCanvas = layer.c;
    }

    function seedTwinkles() {
      const count = Math.max(14, Math.min(34, Math.round(w / 11)));
      twinkles = Array.from({ length: count }, () => {
        const t = Math.random();
        const p = bandPoint(t);
        const nearBand = Math.random() < 0.55;
        return {
          x: nearBand ? clamp(p.x + gauss() * w * 0.16, 0, w) : Math.random() * w,
          y: nearBand ? clamp(p.y + gauss() * h * 0.14, 0, h) : Math.random() * h,
          size: 7 + Math.random() * 16,
          phase: Math.random() * Math.PI * 2,
          rate: 0.8 + Math.random() * 1.8,
          star: Math.random() < 0.4,
          alpha: 0.35 + Math.random() * 0.45,
        };
      });
    }

    function makeRain(initial) {
      const r = Math.random();
      let color = 0;
      if (r > 0.9) color = 2;
      else if (r > 0.72) color = 1;
      else if (r > 0.62) color = 3;
      const big = Math.random() < 0.22;
      const len = (big ? 140 : 55) + Math.random() * (big ? 180 : 140);
      return {
        x: Math.random() * (w + 80) - 40,
        y: initial ? Math.random() * (h + 260) - 130 : -len - Math.random() * 160,
        len,
        width: (big ? 1.5 : 0.85) + Math.random() * 1.0,
        speed: 34 + Math.random() * 80 + (big ? 12 : 0),
        color,
        alpha: 0.22 + Math.random() * 0.32 + (big ? 0.12 : 0),
        phase: Math.random() * Math.PI * 2,
        rate: 0.7 + Math.random() * 1.6,
        big,
        head: big ? 12 + Math.random() * 12 : 5 + Math.random() * 5,
        starHead: big && Math.random() < 0.5,
      };
    }

    function seedRain() {
      const count = Math.max(46, Math.min(130, Math.round(w / 5)));
      rain = Array.from({ length: count }, () => makeRain(true));
    }

    function buildAll() {
      baseCanvas = null; nebulaCanvas = null; starCanvas = null;
      buildBase();
      buildNebula();
      buildStars();
      seedTwinkles();
      seedRain();
      lastFrame = 0;
    }

    function resize() {
      w = Math.max(1, window.innerWidth);
      h = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildAll();
      fit();
      texture.needsUpdate = true;
    }

    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 160);
    });

    function frame(now) {
      requestAnimationFrame(frame);
      // app 在 resize / 改 FOV 后更新相机参数，这里跟着重新适配背景大小
      const fitKey = camera.isOrthographicCamera
        ? `${camera.zoom || 1}:${camera.right - camera.left}:${camera.top - camera.bottom}`
        : `${camera.aspect}:${camera.fov}:${camera.zoom || 1}`;
      if (fitKey !== lastFitKey) { lastFitKey = fitKey; fit(); }
      if (!lastFrame) lastFrame = now;
      if (document.hidden) { lastFrame = now; return; }
      if (now - lastFrame < FRAME_MS) return;
      const dt = Math.min(0.12, (now - lastFrame) / 1000);
      lastFrame = now;
      const t = now - startAt;
      const time = reduce ? 0 : t / 1000;

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(baseCanvas, 0, 0, w, h);

      const driftX = reduce ? 0 : Math.sin(t * 0.000055) * w * 0.016;
      const driftY = reduce ? 0 : Math.cos(t * 0.000043) * h * 0.012;
      const rot = reduce ? 0 : Math.sin(t * 0.000037) * 0.022;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.translate(w / 2 + driftX, h / 2 + driftY);
      ctx.rotate(rot);
      ctx.scale(1.12, 1.12);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(nebulaCanvas, 0, 0, w, h);
      ctx.restore();

      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(starCanvas, 0, 0, w, h);

      for (const s of twinkles) {
        const tw = 0.5 + 0.5 * Math.sin(time * s.rate * Math.PI * 2 + s.phase);
        ctx.globalAlpha = s.alpha * (0.15 + 0.85 * tw * tw);
        const img = s.star ? starSprite : glowSprite;
        ctx.drawImage(img, s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
      }
      ctx.globalAlpha = 1;

      for (let i = 0; i < rain.length; i++) {
        const m = rain[i];
        if (!reduce) m.y += m.speed * dt;
        if (m.y - m.len > h + 30) {
          rain[i] = makeRain(false);
          continue;
        }
        const tw = 0.7 + 0.3 * Math.sin(time * m.rate * Math.PI * 2 + m.phase);
        const a = Math.max(0, m.alpha * tw);
        if (a <= 0.005) continue;
        ctx.globalAlpha = Math.min(1, a * 1.05);
        const sw = Math.max(1.6, m.width * 6.5);
        ctx.drawImage(streakSprites[m.color], m.x - sw / 2, m.y - m.len, sw, m.len);
        ctx.globalAlpha = Math.min(1, a * 1.7);
        const img = m.starHead ? starSprite : glowSprite;
        ctx.drawImage(img, m.x - m.head / 2, m.y - m.head / 2, m.head, m.head);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      if (!reduce) texture.needsUpdate = true;
    }

    resize();
    startAt = performance.now();
    requestAnimationFrame(frame);

    window.__xmasGalaxy = {
      scene, camera, mesh: bgMesh, texture, canvas,
      rainCount: () => rain.length,
      twinkleCount: () => twinkles.length,
      rebuild: resize,
      fit,
    };
  }
})();
