// gesture-worker.js — MediaPipe 手部推理放在 worker 线程，主线程只负责渲染 + 收 landmarks
// 经典 worker（支持 importScripts，会使用 vision_wasm_internal.*），模型/运行时走 jsDelivr。
const DEFAULT_CDN = "https://cdn.jsdelivr.net/gh/6678t/christmas-tree@3cb63ab";
const params = new URL(self.location.href).searchParams;
const CDN = params.get("cdn") || DEFAULT_CDN;

let detector = null;
let ready = false;
let pending = null;

async function init() {
  const vision = await import(CDN + "/vendor/mediapipe/vision_bundle.mjs");
  const fileset = await vision.FilesetResolver.forVisionTasks(CDN + "/vendor/mediapipe/wasm");
  const base = {
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  };
  try {
    detector = await vision.HandLandmarker.createFromOptions(fileset, {
      ...base, baseOptions: { modelAssetPath: CDN + "/public/models/hand_landmarker.task", delegate: "GPU" },
    });
  } catch (e) {
    detector = await vision.HandLandmarker.createFromOptions(fileset, {
      ...base, baseOptions: { modelAssetPath: CDN + "/public/models/hand_landmarker.task", delegate: "CPU" },
    });
  }
  ready = true;
  self.postMessage({ type: "ready" });
  if (pending) { const p = pending; pending = null; handleDetect(p); }
}

function handleDetect(msg) {
  let landmarks = [];
  try {
    const res = detector.detectForVideo(msg.frame, msg.ts);
    landmarks = res.landmarks || [];
  } catch (e) {
    self.postMessage({ type: "error", message: String((e && e.message) || e) });
  }
  try {
    self.postMessage({ type: "result", id: msg.id, landmarks });
  } catch (e) { /* 忽略 */ }
  try { if (msg.frame && msg.frame.close) msg.frame.close(); } catch (e) { /* 忽略 */ }
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || msg.type !== "detect") return;
  if (!ready) { pending = msg; return; }
  handleDetect(msg);
};

init().catch((e) => {
  self.postMessage({ type: "error", message: String((e && e.message) || e) });
});
