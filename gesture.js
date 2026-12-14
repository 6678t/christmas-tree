// ============================================================
// gesture.js — 摄像头手势：MediaPipe HandLandmarker + 规则识别
// 资源借用了参考项目 hyxqqqqq/christmas-tree-v17.6 的 Pages（约 17MB，
// 首次开启手势时下载；改成自己仓库的 vendor 路径即可离线）。
// 手势 → 写入 store.gesture，main.js 每帧读取：
//   张开 / 握拳 → 粒子散开 / 聚成树
//   双手靠近 / 远离 → 整体缩放
//   手掌顺逆时针 → 树旋转
//   只伸食指 → 指向状态下暂停旋转
// ============================================================
import { gesture } from "./store.js";

const ASSET_BASE = "https://hyxqqqqq.github.io/christmas-tree-v17.6";
const VISION_URL = ASSET_BASE + "/vendor/mediapipe/vision_bundle.mjs";
const WASM_BASE = ASSET_BASE + "/vendor/mediapipe/wasm";
const MODEL_URL = ASSET_BASE + "/hand_landmarker.task";

let landmarker = null;
let stream = null;
let videoEl = null;
let running = false;
let rafId = 0;
let lastVideoTime = -1;
let lastDetectAt = 0;
let lastPalmAngle = null;
let lastPalmTime = 0;
let smoothOpenness = 0;
let smoothScale = 1;
let smoothSpin = 0;
let statusHandler = () => {};

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function angleAt(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const m = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1e-6;
  return Math.acos(clamp((v1x * v2x + v1y * v2y) / m, -1, 1)) * 180 / Math.PI;
}

/** 单只手 → { openness, pinch, point, palmAngle, palm } */
export function classifyHand(lm) {
  const wrist = lm[0];
  const scale = Math.max(dist(wrist, lm[9]), 0.02);
  const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];

  const exts = fingers.map(([mcp, pip, tip]) => {
    const deg = angleAt(lm[mcp], lm[pip], lm[tip]);
    const angleExt = clamp((deg - 60) / 82);
    const mcpD = dist(lm[mcp], wrist);
    const tipD = dist(lm[tip], wrist);
    const distExt = clamp((tipD / (mcpD + 1e-6) - 1.08) / 0.55);
    return clamp(angleExt * 0.7 + distExt * 0.3);
  });

  const openness = exts.reduce((a, b) => a + b, 0) / 4;

  const pinchRatio = dist(lm[4], lm[8]) / scale;
  const indexBend = angleAt(lm[5], lm[6], lm[8]);
  const tipD = [8, 12, 16, 20].map((i) => dist(lm[i], wrist));
  const indexReach = tipD[0] / ((tipD[1] + tipD[2] + tipD[3]) / 3 + 1e-6);
  const othersMax = Math.max(exts[1], exts[2], exts[3]);

  const point = indexBend > 145 && indexReach > 1.22 && exts[0] > othersMax + 0.06;
  const pinch = pinchRatio < 0.42 && !point && openness > 0.2;

  // 掌面朝向角：食指根(5) → 小指根(17) 的方向，配合手腕→中指根(9) 微调
  const ax = lm[17].x - lm[5].x, ay = lm[17].y - lm[5].y;
  const bx = lm[9].x - lm[0].x, by = lm[9].y - lm[0].y;
  let diff = Math.atan2(by, bx) - Math.PI / 2 - Math.atan2(ay, ax);
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const palmAngle = Math.atan2(ay, ax) + diff * 0.5;

  const palm = {
    x: (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5,
    y: (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5,
  };
  return { openness, pinch, point, palmAngle, palm };
}

function setStatus(state, text) {
  try { statusHandler(state, text); } catch (e) { /* 忽略 UI 异常 */ }
}

export function onGestureStatus(fn) {
  statusHandler = fn || (() => {});
}

export function gesturesRunning() {
  return running;
}

function resetGesture() {
  gesture.handPresent = false;
  gesture.handCount = 0;
  gesture.openness = 0;
  gesture.pinch = false;
  gesture.point = false;
  gesture.spin = 0;
  gesture.spinActive = false;
  gesture.scale = 1;
  gesture.mode = "idle";
  smoothOpenness = 0;
  smoothScale = 1;
  smoothSpin = 0;
  lastPalmAngle = null;
}

async function ensureLandmarker() {
  if (landmarker) return landmarker;
  setStatus("loading", "正在加载手势模型（约 17MB，首次较慢）…");
  const vision = await import(VISION_URL);
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
  const base = {
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
  try {
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      ...base, baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
    });
  } catch (e) {
    console.warn("GPU 手势模型失败，改用 CPU", e);
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      ...base, baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
    });
  }
  return landmarker;
}

function loop() {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  if (!videoEl || videoEl.readyState < 2) return;

  const now = performance.now();
  if (now - lastDetectAt < 55) return;          // 约 18fps，省电
  if (videoEl.currentTime === lastVideoTime) return;
  lastVideoTime = videoEl.currentTime;
  lastDetectAt = now;

  let res;
  try {
    res = landmarker.detectForVideo(videoEl, now);
  } catch (e) {
    console.warn("手势检测失败", e);
    return;
  }
  updateFromHands(res.landmarks || [], now);
}

function updateFromHands(list, now) {
  gesture.handCount = list.length;
  gesture.handPresent = list.length > 0;

  if (!list.length) {
    smoothOpenness += (0 - smoothOpenness) * 0.25;
    smoothSpin *= 0.85;
    smoothScale += (1 - smoothScale) * 0.12;
    gesture.openness = smoothOpenness;
    gesture.pinch = false;
    gesture.point = false;
    gesture.spin = 0;
    gesture.spinActive = false;
    gesture.scale = smoothScale;
    gesture.mode = "idle";
    lastPalmAngle = null;
    return;
  }

  const hands = list.map(classifyHand);
  const rawOpen = hands.reduce((a, h) => a + h.openness, 0) / hands.length;
  smoothOpenness += (rawOpen - smoothOpenness) * 0.3;
  gesture.openness = smoothOpenness;
  gesture.pinch = hands.some((h) => h.pinch);
  gesture.point = hands.some((h) => h.point);

  // 旋掌：比较掌面角变化速度
  const lead = hands.find((h) => h.point) || hands[0];
  let spinActive = false;
  if (lastPalmAngle !== null && now - lastPalmTime < 140) {
    let d = lead.palmAngle - lastPalmAngle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const dt = Math.max((now - lastPalmTime) / 1000, 0.016);
    if (Math.abs(d) > 0.012) {
      let raw = clamp((d / dt) * 1.6, -3.4, 3.4);
      if (Math.abs(raw) < 0.25) raw = 0;
      smoothSpin += (-raw - smoothSpin) * 0.5;
      spinActive = Math.abs(raw) > 0;
    } else {
      smoothSpin *= 0.82;
    }
  }
  if (gesture.point || gesture.pinch) { smoothSpin = 0; spinActive = false; }
  gesture.spin = spinActive ? smoothSpin : 0;
  gesture.spinActive = spinActive && Math.abs(smoothSpin) > 0.1;
  lastPalmAngle = lead.palmAngle;
  lastPalmTime = now;

  // 缩放：双手间距 → 0.72~1.62；单手张开度 → 0.82~1.18
  let targetScale;
  if (hands.length >= 2) {
    const span = Math.hypot(hands[0].palm.x - hands[1].palm.x, hands[0].palm.y - hands[1].palm.y);
    targetScale = 0.72 + 0.9 * clamp((span - 0.12) / 0.56);
  } else {
    targetScale = 0.82 + 0.36 * gesture.openness;
  }
  smoothScale += (targetScale - smoothScale) * 0.18;
  gesture.scale = smoothScale;

  gesture.mode = gesture.point ? "point"
    : gesture.pinch ? "pinch"
    : gesture.spinActive ? "spin"
    : gesture.openness < 0.32 ? "fist" : "open";
}

/** 开启：先开摄像头（快），再加载模型（慢） */
export async function startGestures(video) {
  if (running) return true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus("error", "浏览器不支持摄像头");
    return false;
  }

  try {
    setStatus("camera", "正在打开摄像头…");
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    videoEl = video;
    videoEl.srcObject = stream;
    await videoEl.play();

    await ensureLandmarker();

    running = true;
    setStatus("on", "手势已开启 · 张开手掌试试");
    loop();
    return true;
  } catch (e) {
    console.error("手势启动失败", e);
    const msg = e && e.name === "NotAllowedError" ? "摄像头未授权，请允许后重试"
      : e && e.name === "NotFoundError" ? "没有找到摄像头"
        : "手势启动失败：" + (e && e.message ? e.message : e);
    setStatus("error", msg);
    stopGestures(true);
    return false;
  }
}

export function stopGestures(keepStatus) {
  running = false;
  cancelAnimationFrame(rafId);
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  if (videoEl) { try { videoEl.srcObject = null; } catch (e) { /* 忽略 */ } }
  resetGesture();
  if (!keepStatus) setStatus("off", "手势已关闭");
}
