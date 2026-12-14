// ============================================================
// app.js — 全部 UI 交互（无摄像头 / 无手势版本）
// 原始项目：https://github.com/Mzying022/christmas-tree (MIT)
// 本版本移除了 MediaPipe 手势与摄像头相关代码，只保留 3D 场景与界面交互
// ============================================================
import { bootScene, addPhoto, removePhoto, highlightPhoto, replayEntrance } from "./main.js?v=20261214i";
import { photos, bus } from "./store.js";
import { loadStoredPhotos, saveStoredPhoto, deleteStoredPhoto } from "./photo-db.js";
import { startMusic, stopMusic, isPlaying } from "./bgm.js?v=20261214f";
import { startGestures, stopGestures, gesturesRunning, onGestureStatus } from "./gesture.js?v=20261214j";

console.log("✅ app.js loaded");

/* --------------------- DOM --------------------- */
const $ = (id) => document.getElementById(id);
const root = $("experience");

/* ---- 净屏观赏开关（沿用原手势模块的预览模式类名） ---- */
const learnConfig = { previewMode: false };
function setPreviewMode(on) {
  learnConfig.previewMode = !!on;
  if (root) root.classList.toggle("is-cinema", learnConfig.previewMode);
  return learnConfig.previewMode;
}
function togglePreviewMode() { return setPreviewMode(!learnConfig.previewMode); }

const els = {
  intro: $("intro"),
  startDemo: $("start-demo"),
  fullscreen: $("fullscreen-btn"),
  musicBtn: $("music-btn"),
  codePanel: $("code-panel"),
  codeBody: $("code-body"),
  gestureBtn: $("gesture-btn"),
  gestureCam: $("gesture-cam"),
  gestureVideo: $("gesture-video"),
  gestureCamStatus: $("gesture-cam-status"),
  memoryBtn: $("memory-btn"),
  memoryPanel: $("memory-panel"),
  memoryScrim: $("panel-scrim"),
  memoryClose: $("memory-close"),
  memoryList: $("memory-list"),
  memoryCount: $("memory-count"),
  dropzone: $("dropzone"),
  fileInput: $("memory-file"),
  textInput: $("memory-text"),
  textAdd: $("memory-add-text"),
  viewer: $("photo-viewer"),
  viewerCard: $("viewer-card"),
  viewerImage: $("focus-image"),
  viewerTitle: $("viewer-title"),
  viewerDesc: $("viewer-desc"),
  viewerClose: $("viewer-close"),
  toast: $("toast"),
  toastText: $("toast-text"),
  dedicationName: $("dedication-name"),
  dedicationEdit: $("dedication-edit"),
  dedicationEditor: $("dedication-editor"),
  dedicationEditorScrim: $("dedication-editor-scrim"),
  dedicationEditorClose: $("dedication-editor-close"),
  dedicationEditorSave: $("dedication-editor-save"),
  dedicationInput: $("dedication-input"),
  dedicationCount: $("dedication-count"),
  dedicationPreviewName: $("dedication-preview-name"),
  cinemaBtn: $("cinema-btn"),
  cinemaExit: $("cinema-exit"),
  welcomeCard: $("welcome-card"),
  welcomeClose: $("welcome-close"),
};

/* --------------------- 状态 --------------------- */
let viewerState = { open: false, id: null, anim: null, capAnim: null, closeAnim: null };
let viewerAutoCloseTimer = null;

window.addEventListener("keydown", (e) => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === "r" || e.key === "R") {
    // 重播入场：黑场幕 + 星云聚拢 + 落位闪光
    const veil = document.getElementById("enter-veil");
    if (veil) {
      veil.style.transition = "none";
      veil.style.opacity = "1";
      void veil.offsetWidth;
      setTimeout(() => {
        veil.style.transition = "opacity 0.9s ease 0.45s";
        veil.style.opacity = "0";
      }, 60);
    }
    root.classList.add("is-entering");
    replayEntrance();
    typeCode();
    showToast("重播入场 ✦", 1600);
  }
  if (e.key === "p" || e.key === "P") {
    const on = togglePreviewMode();
    showToast(on ? "净屏观赏 · 点右上「退出观赏」或按 P 返回" : "已退出净屏观赏", 2000);
  }
});

/* ============================================================
   一、Toast
   ============================================================ */
let toastTimer = null;
function showToast(msg, dur = 2600) {
  els.toastText.textContent = msg;
  els.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), dur);
}
bus.on("ui:toast", ({ msg, dur }) => showToast(msg, dur));

/* ============================================================
   一·五、题字（To: xxx）—— 编辑 / 自适应字号 / 本地保存
   ============================================================ */
// 存储键升到 v2：所有访客（含存过旧默认值的）统一换成新默认题字
const DEDICATION_KEY = "xmas-dedication-v2";
const DEFAULT_DEDICATION = "余心洁圣诞快乐";   // 默认题字
let dedicationText = DEFAULT_DEDICATION;

// 依据字数与中文占比计算合适的字号，保证长文本不会撑破容器或遮挡圣诞树
function fitName(el, text) {
  const chars = [...(text || "")];
  const n = chars.length;
  // 中文/全角按 1 个宽字符计，英文数字按 0.58 计，得到「视觉宽度」
  const width = chars.reduce((s, c) => s + (/[\u2E80-\u9FFF\uFF00-\uFFEF]/.test(c) ? 1 : 0.58), 0) || 1;
  const isNarrow = window.innerWidth <= 720;
  const maxFont = isNarrow ? 28 : 44;
  const minFont = isNarrow ? 15 : 16;
  // 单行能容纳的视觉字符数（随屏宽变化）；超出后按行数与宽度综合缩小
  const maxLineWidth = isNarrow ? 7 : 9;
  let size = maxFont;
  if (width > maxLineWidth) {
    // 目标：控制在约 3 行内，同时字号不低于 minFont
    size = (maxFont * maxLineWidth * 3) / (width * 2.0);
  }
  size = Math.max(minFont, Math.min(maxFont, Math.round(size)));
  el.style.setProperty("--name-size", size + "px");
  // 短名字强制单行：万一还是折了（比如「余心洁圣诞快乐」），逐像素缩到进得去为止
  if (n <= 12) {
    let s = size;
    while (s > minFont && el.getBoundingClientRect().height > s * 1.34) {
      s -= 1;
      el.style.setProperty("--name-size", s + "px");
    }
  }
  // 长文本改为左对齐更整齐，短文本保持自然
  el.style.letterSpacing = n > 24 ? "0.01em" : "0.03em";
}

function applyDedication(text) {
  dedicationText = (text ?? "").trim();
  els.dedicationName.textContent = dedicationText;
  els.dedicationPreviewName.textContent = dedicationText;
  fitName(els.dedicationName, dedicationText);
  fitName(els.dedicationPreviewName, dedicationText);
}

function saveDedication() {
  const value = els.dedicationInput.value.trim();
  applyDedication(value);
  try { localStorage.setItem(DEDICATION_KEY, dedicationText); } catch (e) { /* 隐私模式下忽略 */ }
  closeDedicationEditor();
  showToast(value ? "这份心意，已刻上这棵树 ✦" : "已清空题字", 2600);
}

function openDedicationEditor() {
  els.dedicationInput.value = dedicationText;
  updateDedicationCount();
  fitName(els.dedicationPreviewName, dedicationText);
  els.dedicationEditor.classList.add("is-open");
  root.classList.add("panel-open");
  setTimeout(() => { els.dedicationInput.focus(); els.dedicationInput.setSelectionRange(999, 999); }, 260);
}
function closeDedicationEditor() {
  els.dedicationEditor.classList.remove("is-open");
  root.classList.remove("panel-open");
}
function updateDedicationCount() {
  const n = els.dedicationInput.value.length;
  els.dedicationCount.textContent = n + " 字";
}

els.dedicationEdit.addEventListener("click", (e) => { e.stopPropagation(); openDedicationEditor(); });
els.dedicationEditorClose.addEventListener("click", closeDedicationEditor);
els.dedicationEditorScrim.addEventListener("click", closeDedicationEditor);
els.dedicationEditorSave.addEventListener("click", saveDedication);
els.dedicationInput.addEventListener("input", () => {
  updateDedicationCount();
  fitName(els.dedicationPreviewName, els.dedicationInput.value);
  els.dedicationPreviewName.textContent = els.dedicationInput.value;
});
els.dedicationInput.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); saveDedication(); }
});
window.addEventListener("resize", () => {
  fitName(els.dedicationName, dedicationText);
  if (els.dedicationEditor.classList.contains("is-open")) fitName(els.dedicationPreviewName, els.dedicationInput.value);
});

// 初始化：读取本地保存的题字
(() => {
  let saved = DEFAULT_DEDICATION;
  try {
    const stored = localStorage.getItem(DEDICATION_KEY);
    // 没存过（含所有老访客，他们的值是旧键）→ 用新默认；存过就是自己改过的，保留
    // 注意：空串是用户主动「清空题字」，必须原样保留，不能回落到默认值
    // 旧默认名同样视作「没改过」，跟着默认值一起更新
    saved = (stored === null || stored === "亲爱的" || stored === "韩雅轩圣诞快乐")
      ? DEFAULT_DEDICATION
      : stored;
  } catch (e) { /* 忽略 */ }
  applyDedication(saved);
})();

/* ============================================================
   六、照片查看器常量
   ============================================================ */
const VIEWER_SHOW_MS = 3000;   // 大图展示多久后自动关闭

/* ============================================================
   七、大图查看器（每张照片不同的过渡动效）
   ============================================================ */
const VIEWER_ENTRANCES = [
  (el) => el.animate([
    { opacity: 0, transform: "translateY(60px) scale(0.6) rotate(-8deg)", filter: "blur(14px)" },
    { opacity: 1, transform: "translateY(0) scale(1) rotate(0)", filter: "blur(0)" },
  ], { duration: 900, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "forwards" }),
  (el) => el.animate([
    { opacity: 0, transform: "perspective(1200px) rotateY(90deg) scale(0.8)" },
    { opacity: 1, transform: "perspective(1200px) rotateY(0) scale(1)" },
  ], { duration: 950, easing: "cubic-bezier(0.22,1,0.36,1)", fill: "forwards" }),
  (el) => el.animate([
    { opacity: 0, transform: "scale(0.2) rotate(180deg)", filter: "blur(8px)" },
    { opacity: 1, transform: "scale(1) rotate(0)", filter: "blur(0)" },
  ], { duration: 1000, easing: "cubic-bezier(0.34,1.56,0.64,1)", fill: "forwards" }),
  (el) => el.animate([
    { opacity: 0, transform: "translateX(-120px) rotate(-12deg)" },
    { opacity: 1, transform: "translateX(0) rotate(0)" },
  ], { duration: 850, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "forwards" }),
  (el) => el.animate([
    { opacity: 0, transform: "translateY(-70px) scale(1.25)", filter: "blur(10px)" },
    { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" },
  ], { duration: 880, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "forwards" }),
  (el) => el.animate([
    { opacity: 0, transform: "perspective(1200px) rotateX(-85deg) scale(0.7)" },
    { opacity: 1, transform: "perspective(1200px) rotateX(0) scale(1)" },
  ], { duration: 980, easing: "cubic-bezier(0.22,1,0.36,1)", fill: "forwards" }),
];

function openViewer(rec) {
  if (!rec) return;
  if (viewerState.open && viewerState.id === rec.id) return;
  closeViewer(true);

  els.viewerImage.src = rec.src;
  els.viewerTitle.textContent = rec.caption || "圣诞回忆";
  els.viewerDesc.textContent = "有些光，只想与你一起收藏。";
  els.viewer.classList.add("is-open");
  root.classList.add("viewer-open");

  const style = rec.id % VIEWER_ENTRANCES.length;
  viewerState.closeAnim?.cancel?.();
  viewerState = { open: true, id: rec.id, anim: null, capAnim: null, closeAnim: null };
  viewerState.anim = VIEWER_ENTRANCES[style](els.viewerCard);
  viewerState.capAnim = els.viewerCard.parentElement.querySelector(".photo-viewer__caption").animate([
    { opacity: 0, transform: "translateY(16px)" },
    { opacity: 1, transform: "translateY(0)" },
  ], { duration: 800, delay: 260, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "forwards" });

  highlightPhoto(rec.id, true);

  // 展示后自动关闭，无需手动点
  clearTimeout(viewerAutoCloseTimer);
  viewerAutoCloseTimer = setTimeout(() => {
    if (viewerState.open && viewerState.id === rec.id) closeViewer();
  }, VIEWER_SHOW_MS);
}

function closeViewer(silent = false) {
  clearTimeout(viewerAutoCloseTimer);
  if (viewerState.open && !silent) {
    viewerState.closeAnim = els.viewerCard.animate([
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: "scale(0.86)", filter: "blur(6px)" },
    ], { duration: 420, easing: "cubic-bezier(0.4,0,1,1)", fill: "forwards" });
  }
  viewerState.anim?.cancel?.();
  viewerState.capAnim?.cancel?.();
  els.viewerCard.style.opacity = "";
  els.viewerCard.style.transform = "";
  if (viewerState.id !== null) highlightPhoto(viewerState.id, false);
  const keepCloseAnim = viewerState.closeAnim;
  viewerState = { open: false, id: null, anim: null, capAnim: null, closeAnim: keepCloseAnim };
  els.viewer.classList.remove("is-open");
  root.classList.remove("viewer-open");
}

// 手动关闭入口（键盘/无障碍），展示后也会自动关闭
els.viewerClose.addEventListener("click", () => closeViewer());
els.viewer.querySelector(".photo-viewer__backdrop").addEventListener("click", () => closeViewer());

/* ============================================================
   八、回忆面板（照片墙）
   ============================================================ */
function renderMemory() {
  els.memoryList.innerHTML = "";
  photos.forEach((rec, i) => {
    const card = document.createElement("div");
    card.className = "memory-card";
    card.tabIndex = 0;

    const img = document.createElement("img");
    img.src = rec.thumb || rec.src;
    img.alt = rec.caption;
    img.loading = "lazy";
    img.decoding = "async";
    card.appendChild(img);

    const idx = document.createElement("span");
    idx.className = "memory-card__index";
    idx.textContent = String(i + 1).padStart(2, "0");
    card.appendChild(idx);

    const title = document.createElement("span");
    title.className = "memory-card__title";
    title.textContent = rec.caption;
    card.appendChild(title);

    const del = document.createElement("button");
    del.className = "memory-card__remove";
    del.setAttribute("aria-label", "删除照片");
    del.textContent = "×";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      removePhoto(rec.id);
      if (rec.objectUrl) { URL.revokeObjectURL(rec.objectUrl); rec.objectUrl = null; }
      if (rec.dbKey) deleteStoredPhoto(rec.dbKey).catch(() => {});
      deleteServerPhoto(rec);
    });
    card.appendChild(del);

    const open = () => { closeMemory(); openViewer(rec); };
    card.addEventListener("click", open);
    card.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    els.memoryList.appendChild(card);
  });
  els.memoryCount.textContent = String(photos.length).padStart(2, "0");
}
bus.on("photo:added", renderMemory);
bus.on("photo:removed", renderMemory);
renderMemory();

/* ---- 照片持久化：上传的图片写进 IndexedDB，刷新 / 下次打开自动恢复 ---- */
const newPhotoKey = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function persistBlob(rec, blob) {
  rec.dbKey = newPhotoKey();
  try {
    await saveStoredPhoto({ key: rec.dbKey, type: "blob", blob, caption: rec.caption });
  } catch (e) {
    console.warn("照片保存失败", e);
    showToast("这张照片没能存下来（浏览器存储不可用或被占满）", 3000);
  }
}

async function persistUrl(rec) {
  rec.dbKey = newPhotoKey();
  try {
    await saveStoredPhoto({ key: rec.dbKey, type: "url", src: rec.src, caption: rec.caption });
  } catch (e) { /* 链接存不下来也不影响当前这次浏览 */ }
}

/* ---- 本地服务器模式：上传直接写进项目 photos/，所有打开这个服务的人都能看到 ---- */
let serverMode = null;   // null=还没探测 / true=有后端 / false=纯静态（Pages）

async function probeServer() {
  try {
    const res = await fetch("./api/photos", { cache: "no-store" });
    serverMode = res.ok;
  } catch (e) {
    serverMode = false;
  }
  return serverMode;
}

/** 把图片缩放到最长边 max 像素，输出 JPEG Blob */
function downscalePhoto(file, max, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const scale = Math.min(1, max / Math.max(iw, ih));
      const w = Math.max(1, Math.round(iw * scale));
      const h = Math.max(1, Math.round(ih * scale));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("编码失败"))), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("图片无法解码")); };
    img.src = url;
  });
}

/** 上传到本地服务器：主图缩到 1600px、缩略图 480px，都写进 photos/ */
async function uploadToServer(file, caption) {
  try {
    const main = await downscalePhoto(file, 1600, 0.85);
    const thumb = await downscalePhoto(file, 480, 0.78);

    const res = await fetch(`./api/upload?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: main,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    let thumbUrl = "";
    try {
      const tr = await fetch(`./api/upload?thumbOf=${encodeURIComponent(data.file)}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: thumb,
      });
      if (tr.ok) thumbUrl = (await tr.json()).url || "";
    } catch (e) { /* 缩略图失败不影响主图 */ }

    addPhoto(data.url, caption || data.name, thumbUrl);
    showToast("已存进项目：其他人打开也能看到 ✦", 2800);
  } catch (e) {
    console.warn("存到服务器失败，改为存本机", e);
    addLocalPhoto(file, caption);
    showToast("服务器保存失败，已先存到本机浏览器", 3200);
  }
}

/** 纯静态模式（GitHub Pages）：存浏览器 IndexedDB */
function addLocalPhoto(file, caption) {
  const src = URL.createObjectURL(file);
  const rec = addPhoto(src, caption);
  rec.objectUrl = src;
  persistBlob(rec, file);
}

/** 删除 photos/ 里的上传照片（根目录的图不动，避免误删项目文件） */
async function deleteServerPhoto(rec) {
  if (serverMode !== true) return;
  const src = rec.src || "";
  if (!src.includes("/photos/")) {
    showToast("这张图在项目根目录，删掉文件才会真正移除", 2600);
    return;
  }
  const file = decodeURIComponent(src.split("/").pop() || "");
  if (!file) return;
  try {
    const res = await fetch(`./api/photo?file=${encodeURIComponent(file)}`, { method: "DELETE" });
    if (!res.ok) console.warn("删除服务器照片失败", res.status);
  } catch (e) {
    console.warn("删除服务器照片失败", e);
  }
}

/** 打开页面时，把上次上传的照片重新挂回树上 */
async function restorePhotos() {
  let list = [];
  try {
    list = await loadStoredPhotos();
  } catch (e) {
    console.warn("恢复照片失败", e);
    return;
  }
  for (const item of list) {
    let src = item.src;
    if (item.type !== "url") {
      try { src = URL.createObjectURL(item.blob); } catch (e) { continue; }
    }
    const rec = addPhoto(src, item.caption);
    rec.dbKey = item.key;
    if (item.type !== "url") rec.objectUrl = src;
  }
}

restorePhotos();

function openMemory() {
  els.memoryPanel.classList.add("is-open");
  els.memoryScrim.classList.add("is-open");
  root.classList.add("panel-open");
}
function closeMemory() {
  els.memoryPanel.classList.remove("is-open");
  els.memoryScrim.classList.remove("is-open");
  root.classList.remove("panel-open");
}
els.memoryBtn.addEventListener("click", openMemory);
els.memoryClose.addEventListener("click", closeMemory);
els.memoryScrim.addEventListener("click", closeMemory);

/** 批量添加图片文件：本地服务器模式写进项目，纯静态模式存本机浏览器 */
async function addFiles(files) {
  const imgs = [...files].filter((f) => f.type.startsWith("image/"));
  if (!imgs.length) { showToast("请选择图片文件"); return; }

  if (serverMode === null) await probeServer();

  if (serverMode) {
    showToast(`正在保存 ${imgs.length} 张照片到项目里…`, 1800);
    for (const f of imgs) uploadToServer(f, f.name.replace(/\.[^.]+$/, ""));
    return;
  }

  for (const f of imgs) addLocalPhoto(f, f.name.replace(/\.[^.]+$/, ""));
  showToast("回忆已落在树上 ✦");
}

els.dropzone.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
["dragenter", "dragover"].forEach(ev => els.dropzone.addEventListener(ev, (e) => {
  e.preventDefault(); els.dropzone.classList.add("is-dragging");
}));
["dragleave", "drop"].forEach(ev => els.dropzone.addEventListener(ev, (e) => {
  e.preventDefault(); els.dropzone.classList.remove("is-dragging");
}));
els.dropzone.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));

/** 通过“文档”批量插入：每行一个图片链接 / data:image / 本地图片路径 */
els.textAdd.addEventListener("click", () => {
  const text = els.textInput.value.trim();
  if (!text) { showToast("先粘贴图片链接或路径"); return; }
  const tokens = text.split(/[\s,，、;；]+/).filter(Boolean);
  const valid = tokens.filter(t =>
    /^https?:\/\//i.test(t) || /^data:image\//i.test(t) || /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(t)
  );
  if (!valid.length) { showToast("没识别到图片链接，请检查格式"); return; }
  valid.forEach((url, i) => {
    const name = decodeURIComponent(url.split("/").pop() || "").replace(/\?.*/, "").replace(/\.[^.]+$/, "") || `回忆 ${i + 1}`;
    const rec = addPhoto(url, name.slice(0, 12));
    persistUrl(rec);
  });
  els.textInput.value = "";
  showToast(`已从文档插入 ${valid.length} 张照片 ✦`);
});

/* ============================================================
   八·五、背景音乐
   ============================================================ */
const MUSIC_KEY = "xmas-music";

function musicEnabled() {
  try { return localStorage.getItem(MUSIC_KEY) !== "off"; } catch (e) { return true; }
}
function setMusicEnabled(on) {
  try { localStorage.setItem(MUSIC_KEY, on ? "on" : "off"); } catch (e) { /* 忽略 */ }
}
function updateMusicBtn() {
  const on = musicEnabled();
  els.musicBtn.classList.toggle("is-muted", !on);
  els.musicBtn.title = on ? "背景音乐：开" : "背景音乐：关";
  els.musicBtn.setAttribute("aria-label", els.musicBtn.title);
  document.documentElement.dataset.music = isPlaying() ? "on" : "off";
}

els.musicBtn.addEventListener("click", () => {
  const on = !musicEnabled();
  setMusicEnabled(on);
  if (on) startMusic(); else stopMusic();
  updateMusicBtn();
});
updateMusicBtn();

/* ============================================================
   八·七、摄像头手势
   ============================================================ */
els.gestureBtn.addEventListener("click", async () => {
  if (gesturesRunning()) { stopGestures(); return; }
  els.gestureBtn.classList.add("is-loading");
  const ok = await startGestures(els.gestureVideo);
  els.gestureBtn.classList.remove("is-loading");
  if (ok) showToast("手势已开启：张开手掌散开 · 握拳聚成树 · 双手缩放 · 旋掌转动", 3600);
});

onGestureStatus((state, text) => {
  els.gestureCamStatus.textContent = text;
  const showCam = state === "on" || state === "camera" || state === "loading";
  els.gestureCam.classList.toggle("is-on", showCam);
  els.gestureBtn.classList.toggle("is-on", state === "on");
  els.gestureBtn.classList.toggle("is-loading", state === "loading" || state === "camera");
  document.documentElement.dataset.gesture = state;
  if (state === "error") showToast(text, 4200);
});

window.addEventListener("pagehide", () => {
  if (gesturesRunning()) stopGestures(true);
});

/* ============================================================
   八·六、入场：代码窗口逐字打字
   ============================================================ */
const CODE_LINES = [
  "// Christmas Tree",
  "const tree = new Tree();",
  "tree.build(branches);",
  "const wind = new Wind(0.2);",
  "wind.blow(tree.needles);",
  "silver.grow(tree);",
  "gold.wrap(tree);",
  "bloom.light(bulbs);",
  "merry.hang(ornaments);",
  "copper.wrap(tree);",
  "tree.top = star();",
  "sky.undo(winter);",
  'dust.write("greeting");',
];
let codeTimer = null;

function typeCode() {
  const body = els.codeBody;
  if (!body || !els.codePanel) return;
  clearInterval(codeTimer);
  body.innerHTML = "";
  els.codePanel.classList.add("is-visible");

  let li = 0, ci = 0, txt = null;
  const newLine = () => {
    const row = document.createElement("div");
    row.className = "code-line";
    const ln = document.createElement("span");
    ln.className = "code-ln";
    ln.textContent = String(li + 1);
    txt = document.createElement("span");
    txt.className = "code-txt";
    row.appendChild(ln);
    row.appendChild(txt);
    body.appendChild(row);
  };
  newLine();

  codeTimer = setInterval(() => {
    if (li >= CODE_LINES.length) {
      clearInterval(codeTimer);
      // 手机上代码窗口会挡住树，打完字后自动收起
      if (window.innerWidth <= 720) {
        setTimeout(() => els.codePanel.classList.remove("is-visible"), 1800);
      }
      return;
    }
    const line = CODE_LINES[li];
    if (ci < line.length) {
      ci++;
      txt.textContent = line.slice(0, ci);
    } else {
      li++;
      ci = 0;
      if (li < CODE_LINES.length) newLine();
    }
  }, 10);
}

/* ============================================================
   九、开场 / 全屏
   ============================================================ */
function hideIntro() { els.intro.classList.add("is-leaving"); }

// 取「树上要挂哪些照片」的清单：
//   1) 本地跑 server.js → /api/photos 扫描根目录（方便本地随便丢图）
//   2) 静态部署（GitHub Pages 等）→ 读仓库里的 photos.json 清单
async function fetchPhotoList() {
  try {
    const res = await fetch("./api/photos", { cache: "no-store" });
    if (res.ok) {
      serverMode = true;
      const data = await res.json();
      if (Array.isArray(data.photos)) return data.photos;
    }
  } catch (e) { /* Pages 上必然 404，属正常 */ }
  serverMode = false;
  try {
    const res = await fetch("./photos.json", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.photos)) return data.photos;
    }
  } catch (e) { /* 没有清单直接跳过 */ }
  return [];
}

// 自动把项目根目录里的图片挂到树上（服务器 /api/photos 扫描）。
// 只加载一次；用 url 去重，避免和用户通过面板上传的同名图重复。
let localPhotosLoaded = false;
async function loadLocalPhotos() {
  if (localPhotosLoaded) return;
  localPhotosLoaded = true;
  try {
    const list = await fetchPhotoList();
    if (!list.length) return;
    const existing = new Set(photos.map(p => p.src));
    let added = 0;
    for (const item of list) {
      if (!item.url || existing.has(item.url)) continue;
      const caption = item.name || `回忆 ${String(added + 1).padStart(2, "0")}`;
      addPhoto(item.url, caption, item.thumb);
      existing.add(item.url);
      added++;
    }
    if (added) setTimeout(() => showToast(`已把 ${added} 张照片挂上树 ✦`, 2600), 500);
  } catch (e) {
    console.warn("本地照片加载失败", e);
  }
}

/* ---- 首次进入引导卡：让新用户一眼学会核心操作 + 找到净屏观赏入口 ---- */
const WELCOME_SEEN_KEY = "xmas-welcome-seen-v1";
let welcomeTimer = null;
function showWelcomeOnce() {
  let seen = false;
  try { seen = localStorage.getItem(WELCOME_SEEN_KEY) === "1"; } catch (e) { /* 忽略 */ }
  if (seen || !els.welcomeCard) return;
  const reveal = () => {
    els.welcomeCard.classList.add("is-visible");
    // 14 秒后自动收起（用户仍可随时手动关）；看过一次就不再打扰
    welcomeTimer = setTimeout(dismissWelcome, 14000);
  };
  setTimeout(reveal, 9000);   // 等入场 + 流星走完再出现，不挡镜头
}
function dismissWelcome() {
  if (welcomeTimer) { clearTimeout(welcomeTimer); welcomeTimer = null; }
  if (!els.welcomeCard) return;
  els.welcomeCard.classList.remove("is-visible");
  try { localStorage.setItem(WELCOME_SEEN_KEY, "1"); } catch (e) { /* 忽略 */ }
}
if (els.welcomeClose) els.welcomeClose.addEventListener("click", dismissWelcome);

function enterExperience() {
  try {
    bootScene();
  } catch (e) {
    console.error("场景启动失败", e);
    showToast("这台设备的浏览器无法启动 3D（WebGL 不可用），请换用 Chrome / Safari 最新版", 6000);
    return;
  }

  hideIntro();
  typeCode();

  // 黑场幕：进场瞬间压黑，避免开场页与 3D 场景硬切
  root.classList.add("is-entering");      // 入场期间先让界面让位

  const veil = document.getElementById("enter-veil");
  if (veil) {
    veil.style.transition = "none";
    veil.style.opacity = "1";
    void veil.offsetWidth;      // 立刻提交这一帧，否则浏览器会把 1→0 合成一步、黑场幕根本不出现
  }

  if (veil) {
    requestAnimationFrame(() => {
      veil.style.transition = "opacity 1.15s ease 0.62s";   // 先全黑停一下，遮住开场页退场
      veil.style.opacity = "0";
    });
  }
  loadLocalPhotos();          // 根目录图片自动上树（无需手动删默认图/上传）
  root.classList.add("is-live");
  if (els.intro) setTimeout(() => { els.intro.style.display = "none"; }, 1000);
  showWelcomeOnce();
}

// 树亮了之后，界面再浮现
bus.on("entrance:lit", () => {
  root.classList.remove("is-entering");
});

// 粒子全部落位那一刻：全屏爆闪
bus.on("entrance:flash", () => {
  const f = document.getElementById("enter-flash");
  if (!f) return;
  f.classList.remove("is-on");
  void f.offsetWidth;          // 强制重排，保证动画每次都能重启
  f.classList.add("is-on");
  setTimeout(() => f.classList.remove("is-on"), 1200);
});

els.startDemo.addEventListener("click", () => {
  enterExperience();
  // 用户点了按钮 = 拿到手势，可以开始放背景音乐
  if (musicEnabled()) { startMusic(); updateMusicBtn(); }
  // 等入场特效走完再提示，别在聚拢时抢镜
  setTimeout(() => showToast("拖拽旋转 · 滚轮缩放 · 点「回忆」挂照片 · 按 R 重播入场 ✦", 4600), 5000);
});

// 净屏观赏：顶栏按钮 + 右上角退出按钮（看得见的入口，不必记快捷键）
function enterCinema() {
  dismissWelcome();           // 主动进净屏即视为已了解引导，收起并记住
  els.codePanel.classList.remove("is-visible");
  setPreviewMode(true);
  showToast("净屏观赏 · 点右上「退出观赏」返回", 2400);
}
function exitCinema() {
  setPreviewMode(false);
  showToast("已退出净屏观赏", 1400);
}
els.cinemaBtn.addEventListener("click", () => {
  if (learnConfig.previewMode) exitCinema(); else enterCinema();
});
els.cinemaExit.addEventListener("click", exitCinema);

els.fullscreen.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (e) { showToast("全屏切换失败"); }
});
document.addEventListener("fullscreenchange", () => {
  root.classList.toggle("is-fullscreen", !!document.fullscreenElement);
});

/* ============================================================
   十、键盘快捷
   ============================================================ */
// 键盘快捷：Esc 关闭大图 / 面板
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (els.dedicationEditor.classList.contains("is-open")) closeDedicationEditor();
  else if (viewerState.open) closeViewer();
  else if (els.memoryPanel.classList.contains("is-open")) closeMemory();
  else if (learnConfig.previewMode) exitCinema();
});

window.__xmasAppReady = true;   // 供 index.html 判断脚本是否真的跑起来了
console.log("✅ 全部交互已绑定");
