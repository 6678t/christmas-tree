// ============================================================
// main.js — Three.js 螺旋发光粒子圣诞树
// 纯发光点粒子 + 自定义 shader（位置插值在 GPU 完成，极致丝滑）
// ============================================================
import * as THREE from "./vendor/three/three.module.js";
import { OrbitControls } from "./vendor/three/OrbitControls.js";
import { gesture, photos, bus, nextPhotoId } from "./store.js";

console.log("✅ main.js loaded (螺旋发光粒子版)");

export let scene, camera, renderer, controls;

let booted = false;
let clock;
let treeRoot;
let treePoints, treeUniforms;
let ringGroup;
let heartGroup, heartLight, heartGlow;
let ornamentPoints = null, snowPoints = null, snowData = null, dustPoints = null;
let photoObjects = [];
let starPoints = null;

// —— 入场动效状态 ——
let camStartZ = 44, camEndZ = 19;
let entered = false;        // 相机推进是否结束（结束后交还鼠标控制）
let flashFired = false;     // 落位闪光是否已触发
let flashT = -1;            // 闪光发生的时刻（用于树体脉冲与曝光爆闪）
let timeOffset = 0;         // 重播入场时的时间原点偏移
const nowT = () => (clock ? clock.getElapsedTime() - timeOffset : 0);
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);

/* ============================================================
   一、程序化贴图
   ============================================================ */
function radialTexture(inner = "rgba(255,255,255,0.95)", mid = "rgba(180,220,255,0.35)", outer = "rgba(120,180,255,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.3, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 流星拖尾贴图：右端亮、左端透明，上下边缘柔化 */
function streakTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 32;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.45, "rgba(190,220,255,0.18)");
  g.addColorStop(0.85, "rgba(235,246,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,1)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 32);
  const v = ctx.createLinearGradient(0, 0, 0, 32);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(0.5, "rgba(0,0,0,1)");
  v.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 256, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 圆形挂饰贴图：照片圆形裁切 + 金色圆环 + 顶部小吊环 */
function frameTexture(image, caption) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  const draw = (drawn) => {
    ctx.clearRect(0, 0, 512, 512);
    const cx = 256, cy = 264, R = 228;

    // 外发光
    const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.04);
    halo.addColorStop(0, "rgba(255,230,180,0.18)");
    halo.addColorStop(1, "rgba(255,210,150,0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2); ctx.fill();

    // 底
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = "#08120d"; ctx.fill();

    // 照片
    if (drawn) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R - 16, 0, Math.PI * 2); ctx.clip();
      drawCover(ctx, drawn, cx - (R - 16), cy - (R - 16), (R - 16) * 2, (R - 16) * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(255,225,170,0.14)";
      ctx.font = '76px "Apple Color Emoji","Segoe UI Emoji",serif';
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🎄", cx, cy);
    }

    // 金色圆环
    const ring = ctx.createLinearGradient(0, 0, 512, 512);
    ring.addColorStop(0, "#ffeec9"); ring.addColorStop(0.45, "#d8b473"); ring.addColorStop(1, "#8f6f3a");
    ctx.lineWidth = 16; ctx.strokeStyle = ring;
    ctx.beginPath(); ctx.arc(cx, cy, R - 8, 0, Math.PI * 2); ctx.stroke();

    // 高光
    ctx.lineWidth = 5; ctx.strokeStyle = "rgba(255,255,255,0.34)";
    ctx.beginPath(); ctx.arc(cx, cy, R - 28, -2.5, -1.5); ctx.stroke();

    // 顶部小吊环
    ctx.fillStyle = "#e9ca8c";
    ctx.beginPath(); ctx.arc(cx, 22, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(80,55,20,0.6)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, 22, 13, 0, Math.PI * 2); ctx.stroke();
  };
  draw(null);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (image) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { draw(img); tex.needsUpdate = true; };
    img.onerror = () => {};
    img.src = image;
  }
  return tex;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height, br = w / h;
  let sw, sh, sx, sy;
  if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
  else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function demoDataURL(title, sub, c1, c2) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 512, 640);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 640);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.globalAlpha = Math.random() * 0.7 + 0.2;
    ctx.beginPath(); ctx.arc(Math.random() * 512, Math.random() * 640, Math.random() * 1.8 + 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,244,218,0.96)"; ctx.font = '300 62px "Songti SC","SimSun",serif'; ctx.fillText(title, 256, 330);
  ctx.fillStyle = "rgba(255,244,218,0.72)"; ctx.font = '300 24px "Songti SC","SimSun",serif'; ctx.fillText(sub, 256, 380);
  return c.toDataURL("image/jpeg", 0.9);
}

/* ============================================================
   二、树的形态：白色灯串 + 枝条 + 红金挂饰
   ============================================================ */
const TREE_H = 9.6;
const TREE_BOTTOM = -4.8;
const TREE_R = 4.6;

function coneRadius(t) { return TREE_R * Math.pow(1 - t, 0.88); }
function treePoint(t, angle, jitter = 0) {
  const r = coneRadius(t) + jitter;
  return { x: Math.cos(angle) * r, y: TREE_BOTTOM + t * TREE_H, z: Math.sin(angle) * r };
}
function scatterPoint() {
  const u = Math.random(), v = Math.random();
  const theta = u * Math.PI * 2, phi = Math.acos(2 * v - 1);
  const r = rand(5.5, 12);
  return {
    x: Math.sin(phi) * Math.cos(theta) * r,
    y: Math.cos(phi) * r * 0.7 + rand(-1, 1),
    z: Math.sin(phi) * Math.sin(theta) * r,
  };
}

const TREE_PALETTE = {
  cool: new THREE.Color(0xecf6ff),
  bright: new THREE.Color(0xffffff),
  dim: new THREE.Color(0xb8d8f5),
  warm: new THREE.Color(0xffe6c2),
  green: new THREE.Color(0xc8eee0),
};

/**
 * 「灯串树」：每层伸出若干枝条（带下垂与小分叉），沿枝布满发光点；
 * 再补一层贴锥面的细密碎光，形成视频里那种白色灯串 + 满树星点的层次。
 */
function strandTreePoints() {
  const pts = [];
  const push = (x, y, z, t, size, kind) => pts.push({ x, y, z, t, size, kind });

  const LEVELS = 17;
  for (let li = 0; li < LEVELS; li++) {
    const t = li / (LEVELS - 1);
    const y0 = TREE_BOTTOM + t * TREE_H;
    const rad = coneRadius(t);
    const branches = Math.max(5, Math.round(11 * (1 - t * 0.6)));
    for (let b = 0; b < branches; b++) {
      const baseAng = (b / branches) * Math.PI * 2 + li * 0.7 + rand(-0.12, 0.12);
      const len = rad * rand(0.8, 1.02);
      const rise = rand(0.08, 0.4);
      const droop = rand(0.2, 0.65) * (1 - t * 0.4);
      const steps = Math.max(16, Math.round(len * 8));
      for (let s = 0; s <= steps; s++) {
        const k = s / steps;
        const r = 0.1 + (len - 0.1) * k;
        const yy = y0 + rise * k - droop * k * k;
        const aa = baseAng + Math.sin(k * 2.6) * 0.06;
        push(Math.cos(aa) * r, yy + rand(-0.025, 0.025), Math.sin(aa) * r, t, rand(0.6, 1.15), "cool");
        if (Math.random() < 0.35) {
          push(Math.cos(aa) * (r + rand(-0.04, 0.04)), yy + rand(-0.06, 0.06), Math.sin(aa) * (r + rand(-0.04, 0.04)), t, rand(0.55, 1.0), "dim");
        }
        // 小分叉
        if (k > 0.3 && Math.random() < 0.07) {
          const twAng = aa + rand(-0.6, 0.6);
          const twLen = rand(0.2, 0.55) * (1 - k * 0.4);
          for (let q = 1; q <= 5; q++) {
            const qk = q / 5;
            const tr = r + twLen * qk;
            push(Math.cos(twAng) * tr, yy + rand(0.1, 0.35) * qk, Math.sin(twAng) * tr, t, rand(0.45, 0.85), "cool");
          }
        }
      }
      // 枝头亮点
      push(Math.cos(baseAng) * (len + 0.02), y0 + rise - droop + rand(-0.04, 0.04), Math.sin(baseAng) * (len + 0.02), t, rand(1.2, 2.0), "bright");
    }
  }

  // 贴锥面的细密碎光
  const NEEDLE = 17000;
  for (let i = 0; i < NEEDLE; i++) {
    const t = Math.pow(Math.random(), 0.72);
    const a = Math.random() * Math.PI * 2;
    const rr = coneRadius(t) * rand(0.5, 1.02);
    const roll = Math.random();
    const kind = roll < 0.08 ? "warm" : roll < 0.22 ? "green" : "dim";
    push(Math.cos(a) * rr, TREE_BOTTOM + t * TREE_H + rand(-0.3, 0.3), Math.sin(a) * rr, t, rand(0.45, 0.95), kind);
  }

  // 贴近轮廓的少量亮星
  const RIM = 1500;
  for (let i = 0; i < RIM; i++) {
    const t = Math.pow(Math.random(), 0.8);
    const a = Math.random() * Math.PI * 2;
    const rr = coneRadius(t) * rand(0.92, 1.02);
    push(Math.cos(a) * rr, TREE_BOTTOM + t * TREE_H + rand(-0.2, 0.2), Math.sin(a) * rr, t, rand(0.8, 1.4), Math.random() < 0.5 ? "bright" : "cool");
  }

  return pts;
}

/* ============================================================
   三、发光粒子系统（GPU 插值，丝滑）
   ============================================================ */
const VERT = `
  attribute vec3 aTree;
  attribute vec3 aScatter;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  attribute float aOrder;          // 入场顺序：0 = 树底先落位，1 = 树尖最后
  uniform float uSpread;
  uniform float uTime;
  uniform float uDpr;
  uniform float uFade;
  uniform float uAssemble;         // 入场进度 0→1
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    // 入场：从远处球壳旋入树形（每颗粒子按 aOrder 错峰）
    float prog = clamp((uAssemble - aOrder * 0.55) / 0.45, 0.0, 1.0);
    float e = prog * prog * (3.0 - 2.0 * prog);
    vec3 pos = mix(aScatter * 1.28, aTree, e);
    // 旋入：飞行途中绕 Y 轴转，落位时归零
    float ang = (1.0 - e) * (2.6 - aOrder * 1.6);
    float ca = cos(ang), sa = sin(ang);
    pos.xz = mat2(ca, -sa, sa, ca) * pos.xz;
    // 途中轻抛，落位时收回
    pos.y += (1.0 - e) * 1.9 * sin(clamp(aOrder, 0.0, 1.0) * 3.14159265);
    // 散开时的漂浮扰动
    float w = uSpread * 0.5;
    pos.x += sin(uTime * 0.7 + aPhase) * w;
    pos.y += cos(uTime * 0.55 + aPhase) * w;
    pos.z += sin(uTime * 0.65 + aPhase * 1.4) * w;
    vColor = aColor;
    // 闪烁 × 整体淡出（OK 文案时粒子隐去）× 入场显影（飞行中更亮，像拖尾流星）
    float arrive = smoothstep(0.04, 0.55, prog);
    float streak = 1.0 + 1.15 * sin(prog * 3.14159265);
    vAlpha = (0.62 + 0.38 * sin(uTime * 2.2 + aPhase * 2.0)) * uFade * arrive * streak;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uDpr * (74.0 / max(-mv.z, 0.1)) * (1.0 - 0.25 * uSpread)
                 * mix(1.5, 1.0, e) * (0.35 + 0.65 * arrive);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    // 双层辉光：紧致亮核 + 柔和外晕，让粒子像真正的发光星点而非硬白点
    float core = smoothstep(0.17, 0.0, d);              // 中心亮点
    float halo = pow(smoothstep(0.5, 0.0, d), 1.35);    // 外围柔光
    float glow = core * 0.85 + halo * 0.6;
    // 亮核处微微提亮并偏白，边缘保留本色，层次更通透
    vec3 lit = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(lit, glow * clamp(vAlpha, 0.0, 1.0));
  }
`;

function buildTreeParticles() {
  const pts = strandTreePoints();
  const count = pts.length;
  const geo = new THREE.BufferGeometry();
  const tree = new Float32Array(count * 3);
  const scatter = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const orders = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const tp = pts[i];
    const sc = scatterPoint();
    tree[i * 3] = tp.x; tree[i * 3 + 1] = tp.y; tree[i * 3 + 2] = tp.z;
    scatter[i * 3] = sc.x; scatter[i * 3 + 1] = sc.y; scatter[i * 3 + 2] = sc.z;
    const base = TREE_PALETTE[tp.kind] || TREE_PALETTE.cool;
    const c = base.clone().offsetHSL(rand(-0.01, 0.01), rand(-0.03, 0.03), rand(-0.06, 0.06));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    // 大小分层：多数细密星点 + 少量较大亮点
    sizes[i] = tp.size * (Math.random() < 0.06 ? rand(1.5, 2.2) : 1);
    phases[i] = rand(0, Math.PI * 2);
    // 自下而上：树底先亮，树尖最后，掺 25% 随机让边缘不那么齐
    orders[i] = clamp(tp.t * 0.75 + Math.random() * 0.25);
  }

  geo.setAttribute("position", new THREE.BufferAttribute(tree, 3)); // 占位，实际用 aTree
  geo.setAttribute("aTree", new THREE.BufferAttribute(tree, 3));
  geo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setAttribute("aOrder", new THREE.BufferAttribute(orders, 1));

  treeUniforms = {
    uSpread: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uFade: { value: 1 },
    uAssemble: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: treeUniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  treePoints = new THREE.Points(geo, mat);
  treePoints.frustumCulled = false;
  treeRoot.add(treePoints);
}

/** 地面光晕（替代原来的一圈圈光环，贴近视频里的雪地反光） */
function buildGroundRings() {
  ringGroup = new THREE.Group();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(190,225,255,0.5)", "rgba(140,190,255,0.16)", "rgba(90,140,255,0)"),
    color: 0xbfd8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.35,
  }));
  glow.scale.set(12, 4.2, 1);
  glow.position.set(0, TREE_BOTTOM - 0.35, 0);
  ringGroup.add(glow);
  treeRoot.add(ringGroup);
}

/** 树顶发光五角星贴图 */
function starTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.translate(128, 128);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 124);
  halo.addColorStop(0, "rgba(255,250,225,0.95)");
  halo.addColorStop(0.22, "rgba(255,232,175,0.55)");
  halo.addColorStop(0.6, "rgba(255,205,120,0.16)");
  halo.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(0, 0, 124, 0, Math.PI * 2); ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 84 : 36;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -90, 0, 90);
  g.addColorStop(0, "#fffdf4");
  g.addColorStop(0.55, "#ffe9b8");
  g.addColorStop(1, "#ffc978");
  ctx.fillStyle = g;
  ctx.shadowColor = "rgba(255,225,160,0.95)";
  ctx.shadowBlur = 26;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.stroke();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 树顶发光五角星（沿用原心灯的变量名） */
function buildTopHeart() {
  heartGroup = new THREE.Group();

  const star = new THREE.Sprite(new THREE.SpriteMaterial({
    map: starTexture(), color: 0xffffff, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 1,
  }));
  star.scale.set(1.9, 1.9, 1);
  heartGroup.add(star);

  heartLight = new THREE.PointLight(0xffd9a0, 3.4, 26, 1.8);
  heartGroup.add(heartLight);

  heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,245,215,0.9)", "rgba(255,225,170,0.4)", "rgba(255,200,120,0)"),
    color: 0xffe6b8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8,
  }));
  heartGlow.scale.set(4.0, 4.0, 1);
  heartGroup.add(heartGlow);

  heartGroup.position.set(0, TREE_BOTTOM + TREE_H + 0.9, 0);
  treeRoot.add(heartGroup);
}

/** 树皮贴图：竖向纹理 + 少量积雪 */
function barkTexture() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, "#241609");
  g.addColorStop(0.45, "#5a3a24");
  g.addColorStop(0.75, "#432a17");
  g.addColorStop(1, "#1f1208");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * 128;
    const alpha = 0.12 + Math.random() * 0.3;
    ctx.strokeStyle = `rgba(${20 + Math.random() * 70},${12 + Math.random() * 40},${6 + Math.random() * 22},${alpha})`;
    ctx.lineWidth = 1 + Math.random() * 2.6;
    ctx.beginPath();
    let y = 0;
    ctx.moveTo(x, y);
    while (y < 256) {
      y += 10 + Math.random() * 22;
      ctx.lineTo(x + (Math.random() - 0.5) * 7, y);
    }
    ctx.stroke();
  }
  const snow = ctx.createLinearGradient(0, 0, 0, 46);
  snow.addColorStop(0, "rgba(225,238,255,0.5)");
  snow.addColorStop(1, "rgba(225,238,255,0)");
  ctx.fillStyle = snow;
  ctx.fillRect(0, 0, 128, 46);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/** 树干：带根部外扩的锥形，树皮纹理，上端埋进树体、下端露在树底 */
function buildTrunk() {
  const profile = [
    [0.001, 0], [0.44, 0.02], [0.34, 0.14], [0.26, 0.42],
    [0.21, 0.95], [0.17, 1.6], [0.135, 2.2], [0.001, 2.2],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(profile, 20);
  const mat = new THREE.MeshStandardMaterial({
    map: barkTexture(), color: 0xd9b48a, roughness: 0.9, metalness: 0,
  });
  const trunk = new THREE.Mesh(geo, mat);
  trunk.position.set(0, TREE_BOTTOM - 0.55, 0);
  trunk.rotation.z = -0.02;
  treeRoot.add(trunk);

  // 底部一点暖光，别让树干死黑
  const trunkLight = new THREE.PointLight(0xffb877, 2.2, 9, 2);
  trunkLight.position.set(0, TREE_BOTTOM + 0.3, 1.6);
  treeRoot.add(trunkLight);
}

/** 树上的红金挂饰 */
function buildOrnaments() {
  const N = 180;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const red = new THREE.Color(0xff4a63);
  const gold = new THREE.Color(0xffc978);
  for (let i = 0; i < N; i++) {
    const t = rand(0.08, 0.9);
    const a = rand(0, Math.PI * 2);
    const r = coneRadius(t) * rand(0.9, 1.06);
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = TREE_BOTTOM + t * TREE_H + rand(-0.15, 0.15);
    pos[i * 3 + 2] = Math.sin(a) * r;
    const c = (i % 3 === 0 ? gold : red).clone().offsetHSL(rand(-0.015, 0.015), rand(-0.08, 0.08), rand(-0.05, 0.08));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  ornamentPoints = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.55, vertexColors: true, transparent: true, opacity: 0,
    sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: radialTexture("rgba(255,255,255,1)", "rgba(255,220,180,0.45)", "rgba(255,180,120,0)"),
  }));
  treeRoot.add(ornamentPoints);
}

/** 雪 + 光尘 */
function buildSnow() {
  const N = 900;
  const pos = new Float32Array(N * 3);
  const speed = new Float32Array(N);
  const phase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rand(-20, 20);
    pos[i * 3 + 1] = rand(-9, 18);
    pos[i * 3 + 2] = rand(-12, 10);
    speed[i] = rand(0.25, 0.85);
    phase[i] = rand(0, Math.PI * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  snowPoints = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.12, map: radialTexture("rgba(255,255,255,1)", "rgba(230,242,255,0.5)", "rgba(200,225,255,0)"),
    transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  scene.add(snowPoints);
  snowData = { speed, phase };

  // 暖色光尘，缓慢上升
  const D = 220;
  const dpos = new Float32Array(D * 3);
  for (let i = 0; i < D; i++) {
    dpos[i * 3] = rand(-14, 14);
    dpos[i * 3 + 1] = rand(-6, 12);
    dpos[i * 3 + 2] = rand(-8, 6);
  }
  const dgeo = new THREE.BufferGeometry();
  dgeo.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
  dustPoints = new THREE.Points(dgeo, new THREE.PointsMaterial({
    size: 0.3, map: radialTexture("rgba(255,245,220,0.9)", "rgba(255,225,175,0.35)", "rgba(255,200,140,0)"),
    transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  scene.add(dustPoints);
}

function updateSnow(dt, time) {
  if (snowPoints) {
    const p = snowPoints.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) - snowData.speed[i] * dt;
      let x = p.getX(i) + Math.sin(time * 0.6 + snowData.phase[i]) * dt * 0.25;
      if (y < -9) { y = 18; x = rand(-20, 20); }
      p.setY(i, y); p.setX(i, x);
    }
    p.needsUpdate = true;
  }
  if (dustPoints) {
    const p = dustPoints.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * 0.18;
      if (y > 14) y = -6;
      p.setY(i, y);
    }
    p.needsUpdate = true;
  }
}

function buildStars() {
  const N = 1600;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const warm = new THREE.Color(0xffd9b8), cool = new THREE.Color(0xbfe0ff), white = new THREE.Color(0xffffff);
  for (let i = 0; i < N; i++) {
    const r = rand(35, 100), th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    // 冷暖色层次：多数冷白，少量暖金与淡蓝
    const roll = Math.random();
    const base = roll < 0.12 ? warm : roll < 0.3 ? cool : white;
    const w = rand(0.35, 1);
    col[i * 3] = base.r * w; col[i * 3 + 1] = base.g * w; col[i * 3 + 2] = base.b * w;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  starPoints = new THREE.Points(g, new THREE.PointsMaterial({
    size: 0.62, vertexColors: true, transparent: true, opacity: 0.78,
    sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.25)", "rgba(255,255,255,0)"),
  }));
  starPoints.material.opacity = 0;
  scene.add(starPoints);
}

/* ============================================================
   三·五、入场流星雨（点「点亮这棵树」后出现）
   ============================================================ */
const METEOR_COUNT = 26;
const METEOR_END = 4.4;          // 流星雨持续到入场结束之后一点
let meteorGroup = null;
const meteors = [];

function buildMeteors() {
  meteorGroup = new THREE.Group();
  meteorGroup.renderOrder = 4;

  const streak = streakTexture();
  const headTex = radialTexture("rgba(255,255,255,1)", "rgba(200,225,255,0.55)", "rgba(140,180,255,0)");

  for (let i = 0; i < METEOR_COUNT; i++) {
    const color = i % 5 === 0 ? 0xffe2b8 : 0xd9ecff;
    const bright = i % 6 === 0 ? 1.35 : 1;   // 少量更亮更长的「大流星」
    const tail = new THREE.Sprite(new THREE.SpriteMaterial({
      map: streak, color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    }));
    const head = new THREE.Sprite(new THREE.SpriteMaterial({
      map: headTex, color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    }));
    tail.visible = false;
    head.visible = false;
    tail.renderOrder = 4;
    head.renderOrder = 4;
    meteorGroup.add(tail, head);

    meteors.push({
      tail, head, bright,
      start: new THREE.Vector3(rand(-18, 18), rand(8, 18), rand(-16, -3)),
      dir: new THREE.Vector3(rand(-1.3, -0.65), rand(-0.9, -0.4), rand(-0.2, 0.2)).normalize(),
      speed: rand(15, 27),
      delay: rand(0.4, 3.9),
      life: rand(0.6, 1.15),
    });
  }
  scene.add(meteorGroup);
}

function updateMeteors(time) {
  if (!meteorGroup) return;
  if (time > METEOR_END + 1.4) { meteorGroup.visible = false; return; }
  meteorGroup.visible = true;

  for (const m of meteors) {
    const t = (time - m.delay) / m.life;
    if (t < 0 || t > 1) { m.tail.visible = false; m.head.visible = false; continue; }

    const traveled = m.speed * (time - m.delay);
    const x = m.start.x + m.dir.x * traveled;
    const y = m.start.y + m.dir.y * traveled;
    const z = m.start.z + m.dir.z * traveled;

    // 快速淡入、缓慢淡出
    const fade = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.4);
    const b = m.bright || 1;
    const op = Math.min(1, 0.95 * fade * b);
    const len = Math.max(1.2, m.speed * 0.17 * b);

    m.tail.visible = true;
    m.head.visible = true;
    m.tail.position.set(x - m.dir.x * len * 0.5, y - m.dir.y * len * 0.5, z - m.dir.z * len * 0.5);
    m.tail.scale.set(len, 0.17, 1);
    m.tail.material.rotation = Math.atan2(m.dir.y, m.dir.x);
    m.tail.material.opacity = op * 0.85;

    m.head.position.set(x, y, z);
    m.head.scale.setScalar(0.55 * b);
    m.head.material.opacity = op;
  }
}

/* ============================================================
   四、照片（相框 + 光晕 + 各自出场动效）
   ============================================================ */
const ENTRANCES = [
  (p) => ({ s: 0.25 + 0.75 * smoothstep(0, 1, p) + Math.sin(p * Math.PI) * 0.28, ry: 0, rz: 0, y: 0, o: smoothstep(0, 0.25, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: (1 - p) * Math.PI, rz: 0, y: 0, o: smoothstep(0, 0.4, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: 0, rz: (1 - p) * Math.PI * 2, y: (1 - p) * 5, o: smoothstep(0, 0.5, p) }),
  (p) => ({ s: 1, ry: p < 0.5 ? (0.5 - p) * Math.PI * 2 : 0, rz: 0, y: 0, o: smoothstep(0, 0.2, p) }),
  (p) => {
    const c = 1.70158, c3 = c + 1;
    const e = 1 + c3 * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
    return { s: clamp(e, 0, 1.45), ry: 0, rz: 0, y: (1 - p) * -2, o: smoothstep(0, 0.3, p) };
  },
  (p) => ({ s: smoothstep(0, 1, p) * (1 + Math.sin(p * Math.PI * 3) * 0.06), ry: 0, rz: (1 - p) * 0.5, y: (1 - p) * -3.5, o: smoothstep(0, 0.45, p) }),
];

function createPhotoObject(rec) {
  const glowTex = radialTexture("rgba(255,240,220,0.9)", "rgba(255,200,150,0.35)", "rgba(255,170,110,0)");
  // 优先用缩略图（小、加载快），点开大图时才用原图
  const tex = frameTexture(rec.thumb || rec.src, rec.caption);
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.60, 0.60),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  halo.position.z = -0.05;
  group.add(halo, plane);
  treeRoot.add(group);

  // 随机挂在树上（不同高度、不同角度）
  const t = rand(0.18, 0.9);
  const tree = treePoint(t, rand(0, Math.PI * 2), rand(0.05, 0.3));
  const sc = scatterPoint();
  const obj = {
    id: rec.id, group, plane, halo, tex,
    tx: tree.x, ty: tree.y, tz: tree.z,
    sx: sc.x, sy: sc.y, sz: sc.z,
    baseRotY: rand(-0.3, 0.3), phase: rand(0, 6.28),
    style: rec.id % ENTRANCES.length,
    enterStart: clock ? nowT() : 0,
    enterDur: rand(0.85, 1.35),
    highlight: 0, highlightTarget: 0,
  };
  rec._obj = obj;
  photoObjects.push(obj);
  return obj;
}

export function addPhoto(src, caption, thumb) {
  const rec = { id: nextPhotoId(), src, thumb: thumb || "", caption: caption || "圣诞回忆" };
  photos.push(rec);
  if (booted) createPhotoObject(rec);
  bus.emit("photo:added", rec);
  return rec;
}
export function removePhoto(id) {
  const i = photos.findIndex(p => p.id === id);
  if (i >= 0) photos.splice(i, 1);
  const oi = photoObjects.findIndex(o => o.id === id);
  if (oi >= 0) {
    const o = photoObjects[oi];
    treeRoot.remove(o.group);
    o.plane.geometry.dispose(); o.plane.material.dispose();
    o.halo.geometry.dispose(); o.halo.material.map?.dispose(); o.halo.material.dispose();
    o.tex.dispose();
    photoObjects.splice(oi, 1);
  }
  bus.emit("photo:removed", id);
}
export function highlightPhoto(id, on) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = on ? 1 : 0;
}

/* ============================================================
   五、主循环
   ============================================================ */
let spreadCur = 0;
let scaleCur = 1;
let spinCur = 0;   // 手掌旋转驱动的角速度
let fadeCur = 1;   // 整体淡出：1=完整显示，≈0=隐去（OK文案时）

function updatePhotos(time, fade = 1) {
  for (const o of photoObjects) {
    let s = 1, ry = 0, rz = 0, oy = 0, opa = 1;
    if (o.enterStart >= 0) {
      const p = clamp((time - o.enterStart) / o.enterDur);
      const st = ENTRANCES[o.style](p);
      s = st.s; ry = st.ry; rz = st.rz; oy = st.y; opa = st.o;
      if (p >= 1) o.enterStart = -1;
    }
    o.highlight += (o.highlightTarget - o.highlight) * 0.12;
    const k = clamp(spreadCur, 0, 1);
    const bob = Math.sin(time * 0.9 + o.phase) * 0.12;
    o.group.position.set(
      lerp(o.tx, o.sx, k),
      lerp(o.ty, o.sy, k) + oy + bob,
      lerp(o.tz, o.sz, k)
    );
    o.group.scale.setScalar(s * (1 + 0.35 * o.highlight));
    o.group.lookAt(camera.position);
    o.group.rotateY(o.baseRotY + ry);
    o.group.rotateZ(rz);
    o.plane.material.opacity = opa * fade;
    o.halo.material.opacity = ((0.28 + 0.14 * Math.sin(time * 1.8 + o.phase)) * opa + o.highlight * 0.45) * fade;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = nowT();

  /* ---------------- 入场特效 ----------------
     0.15s 起粒子自远处旋入 → 约 3.8s 全部落位
     同时相机从 2.35 倍距离缓推到位
     3.5s 落位闪光 · 3.45s 心灯弹出 · 3.15s 底部光环绽放
     ------------------------------------------- */
  const FLY_START = 0.15, FLY_DUR = 3.6;
  const asm = clamp((time - FLY_START) / FLY_DUR);
  if (treeUniforms) treeUniforms.uAssemble.value = asm;

  if (starPoints) starPoints.material.opacity = 0.78 * clamp(time / 2.2);

  if (!entered) {
    const k = easeOutCubic(clamp((time - 0.05) / 4.15));
    camera.position.z = lerp(camStartZ, camEndZ, k);
    camera.position.y = lerp(3.6, 1.2, k);
    if (k >= 1) { entered = true; controls.enabled = true; }
  }

  if (!flashFired && asm > 0.9) {
    flashFired = true; flashT = time;
    bus.emit("entrance:flash");
    setTimeout(() => bus.emit("entrance:lit"), 520);   // 闪光过后再放界面出来
  }

  // 闪光脉冲：树体微胀 + 曝光一顶，像被点亮的一瞬
  let flashK = 0;
  if (flashT >= 0) {
    const fp = clamp((time - flashT) / 0.95);
    flashK = Math.sin(fp * Math.PI);
    renderer.toneMappingExposure = 1.15 + 0.42 * flashK;
  }

  // 树顶星星：粒子落位后从一点弹出（带轻微过冲）
  const hp = clamp((time - 3.45) / 0.95);
  if (hp > 0) {
    heartGroup.visible = true;
    heartGroup.scale.setScalar(Math.max(0.001, easeOutBack(hp)));
  }

  // 手势 → 形态
  let target = smoothstep(0.16, 0.82, gesture.openness);
  if (!gesture.handPresent) target = 0;
  if (gesture.pinch) target = Math.max(target, 0.9);   // 捏合：保持散开
  if (gesture.ok) target = 1;                          // OK：粒子彻底四散
  spreadCur += (target - spreadCur) * (1 - Math.exp(-dt * 4.2));

  // 整体淡出：OK 文案展示期间粒子几乎隐去，让文案成为绝对主角
  let fadeTarget = 1;
  if (gesture.wishActive) fadeTarget = 0.06;          // 文案：粒子隐去
  fadeCur += (fadeTarget - fadeCur) * (1 - Math.exp(-dt * (gesture.wishActive ? 4.5 : 3.2)));

  const sTarget = gesture.handPresent ? clamp(gesture.scale, 0.55, 1.75) : 1;
  scaleCur += (sTarget - scaleCur) * (1 - Math.exp(-dt * 4));
  treeRoot.scale.setScalar(scaleCur * (1 + 0.045 * flashK));

  // 旋转：基础缓慢旋转 + 手掌顺逆时针控制；OK 四散时轻微加速，营造绽放感
  spinCur += (gesture.spin - spinCur) * (1 - Math.exp(-dt * 6));
  const spinBoost = gesture.ok ? 0.5 : 0;
  treeRoot.rotation.y += dt * (0.06 + spreadCur * 0.12 + spinCur + spinBoost);
  treeRoot.position.y = Math.sin(time * 0.7) * 0.1;

  // 更新 shader uniform（位置插值全在 GPU）
  treeUniforms.uSpread.value = spreadCur;
  treeUniforms.uTime.value = time;
  treeUniforms.uFade.value = fadeCur;

  // 红金挂饰随树体成形淡入；雪与光尘一直飘
  if (ornamentPoints) ornamentPoints.material.opacity = 0.95 * Math.pow(asm, 1.6) * fadeCur;
  updateSnow(dt, time);

  // 星星呼吸（跟随整体淡出）
  const pulse = 0.85 + 0.15 * Math.sin(time * 2.1);
  const heartIn = clamp((time - 3.45) / 1.2);
  const burst = 1 + 2.2 * Math.sin(clamp(heartIn) * Math.PI);   // 一亮一收的爆闪
  heartLight.intensity = (2.8 + pulse * 1.2) * fadeCur * heartIn * burst;
  heartGlow.material.opacity = (0.6 + pulse * 0.3) * fadeCur;
  heartGlow.scale.setScalar(3.4 + pulse * 0.5);
  heartGroup.rotation.z = Math.sin(time * 0.5) * 0.04;

  updatePhotos(time, fadeCur);
  updateMeteors(time);
  // 入场推镜期间机位由脚本控制：OrbitControls.update() 会无条件把半径夹到
  // [minDistance, maxDistance]，起步距离（桌面 44.65 / 竖屏 70.5）会被钉在 40。
  // 这里先手动对准目标，等入场结束再交还控制器，避免起步一两秒镜头不动。
  if (entered) controls.update();
  else camera.lookAt(controls.target);
  renderer.render(scene, camera);
}

/** 重播入场特效（R 键） */
export function replayEntrance() {
  if (!booted) return;
  timeOffset = clock.getElapsedTime();     // 时间轴归零
  entered = false;
  flashFired = false;
  flashT = -1;
  controls.enabled = false;
  camera.position.set(0, 3.6, camStartZ);
  if (heartGroup) { heartGroup.visible = false; heartGroup.scale.setScalar(0.001); }
  if (ornamentPoints) ornamentPoints.material.opacity = 0;
  if (treeUniforms) treeUniforms.uAssemble.value = 0;
  renderer.toneMappingExposure = 1.15;
}

/* ============================================================
   六、启动
   ============================================================ */
export function bootScene() {
  if (booted) return;
  booted = true;

  const canvas = document.getElementById("scene-canvas");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  scene.background = null;          // 透明，露出后面的极光背景（CSS 层）
  scene.fog = new THREE.FogExp2(0x061018, 0.006);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);
  // 竖屏把相机拉远，保证整棵树进画面
  const _aspect = window.innerWidth / window.innerHeight;
  camEndZ = _aspect < 0.75 ? 25 : (_aspect < 1.05 ? 21 : 17);
  // 入场：相机从很远处、略高处缓推到位
  camStartZ = camEndZ * 2.35;
  camera.position.set(0, 3.6, camStartZ);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.target.set(0, 0.4, 0);
  controls.enabled = false;      // 入场推镜期间锁定鼠标，推完自动交还

  clock = new THREE.Clock();

  treeRoot = new THREE.Group();
  scene.add(treeRoot);

  // 柔和环境光，只影响树干这类实体材质
  scene.add(new THREE.HemisphereLight(0x9fc4e8, 0x2a1a10, 0.9));

  buildStars();
  buildMeteors();
  buildTrunk();
  buildTreeParticles();
  buildGroundRings();
  buildTopHeart();
  buildOrnaments();
  buildSnow();

  // 入场起点：星星收成一点
  heartGroup.scale.setScalar(0.001);
  heartGroup.visible = false;

  // 照片由 app.js 在启动时从 /api/photos 自动加载，这里不再塞默认示例图。
  // 若调用方已提前 addPhoto（如 localStorage 恢复），则正常创建其 3D 对象。
  photos.forEach(createPhotoObject);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (treeUniforms) treeUniforms.uDpr.value = Math.min(window.devicePixelRatio || 1, 2);
  });

  animate();
  bus.emit("scene:ready");
  console.log("✅ 螺旋发光粒子场景就绪");
}
