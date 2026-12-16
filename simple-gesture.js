// ============================================================
// simple-gesture.js — 只保留三种手势
//   ✋ 张开手掌  → 展开星云（切到「星光云」形态）
//   ✊ 握拳      → 收回圣诞树
//   🤏 捏住手指  → 按顺序展示下一张照片
// 接管页面里的「开启手势 / 关闭摄像头」，不使用作者自带的手势状态机。
// ============================================================
(() => {
  const CDN = window.__XMAS_CDN || "https://cdn.jsdelivr.net/gh/6678t/christmas-tree@3cb63ab";
  const VISION_URL = CDN + "/vendor/mediapipe/vision_bundle.mjs";
  const WASM_BASE = CDN + "/vendor/mediapipe/wasm";
  const MODEL_URL = CDN + "/public/models/hand_landmarker.task";
  const $ = (id) => document.getElementById(id);

  let stream = null, video = null, landmarker = null, running = false;
  let raf = 0, lastDetect = 0, lastVideoTime = -1;
  let smoothOpen = 0, smoothPinch = 1, smoothIndex = 0, smoothMiddle = 0;
  let spinUntil = 0, spinRaf = 0, spinLast = 0;
  const SPIN_SPEED = 1.1;    // rad/s
  const SPIN_SIGN = 1;       // 1 = 星云看起来顺时针旋转（若反了改 -1）
  let candidate = "", candFrames = 0, pinched = false, lastHandAt = 0;
  let photoCursor = 0;
  let worker = null, workerReady = false, workerFailed = false, useWorker = false;
  let workerSeq = 0, frameBusy = false, grabLast = 0, frameFails = 0;
  let workerResults = 0, workerErrors = 0;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function angleAt(a, b, c) {
    const v1x = a.x - b.x, v1y = a.y - b.y;
    const v2x = c.x - b.x, v2y = c.y - b.y;
    const m = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1e-6;
    return Math.acos(clamp((v1x * v2x + v1y * v2y) / m, -1, 1)) * 180 / Math.PI;
  }

  /** 单手 → { openness 0~1, pinch 拇指-食指距离/掌宽 } */
  function classify(lm) {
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
    const pinch = dist(lm[4], lm[8]) / scale;
    return { openness, pinch, indexExt: exts[0], middleExt: exts[1] };
  }

  /** 用 app 自己的相机绕 Y 轴旋转（食指伸直时自动顺时针旋转星云） */
  function rotateView(angle) {
    const cam = window.__xmasCamera;
    const ctrl = window.__xmasControls;
    if (!cam || !ctrl || !isFinite(angle)) return false;
    try {
      const V3 = cam.position.constructor;
      const target = ctrl.target || new V3(0, 0.4, 0);
      const offset = cam.position.clone().sub(target);
      offset.applyAxisAngle(new V3(0, 1, 0), angle);
      cam.position.copy(target).add(offset);
      cam.lookAt(target);
      if (typeof ctrl.update === "function") ctrl.update();
      return true;
    } catch (e) {
      return false;
    }
  }

  function setConn(text) { const el = $("connection"); if (el) el.textContent = text; }
  function setStatus(text) { const el = $("status"); if (el) el.textContent = text; }
  function setButtons(on) {
    const s = $("start"), st = $("stop");
    if (s) s.disabled = on;
    if (st) st.disabled = !on;
  }
  function currentShape() {
    const b = document.querySelector(".shape-dock button.selected");
    return b ? b.dataset.shape : "";
  }
  function setShape(name) {
    if (currentShape() === name) return;
    const b = document.querySelector(`.shape-dock button[data-shape="${name}"]`);
    if (b) b.click();
  }
  function nextPhoto() {
    const dialog = $("photo-dialog");
    if (dialog && dialog.open) {
      const n = $("next-photo");
      if (n) n.click();
      return;
    }
    const wrap = $("photo-shortcuts");
    if (!wrap) return;
    const btns = [...wrap.querySelectorAll("button")];
    if (!btns.length) return;
    photoCursor = photoCursor % btns.length;
    btns[photoCursor].click();
    photoCursor = (photoCursor + 1) % btns.length;
  }
  function closePhoto() {
    const dialog = $("photo-dialog");
    if (!dialog || !dialog.open) return;
    // 直接用 dialog.close() 立刻收回；作者自带的关闭按钮有约 1 秒的飞出动画，
    // 手势切换时等不起，而且快速连续手势会把关闭和下一张的开合动画混在一起。
    try {
      dialog.close();
    } catch (e) {
      const btn = $("close-photo");
      if (btn) btn.click();
    }
  }

  /** 状态机：用平滑后的 open / pinch / indexExt / middleExt 触发动作 */
  function evaluate(open, pinch, indexExt, middleExt, now) {
    // 食指伸直（其余手指收拢、拇指没在捏）：拇指-食指分得开，且食指伸展
    const pointing = indexExt > 0.55 && middleExt < 0.45 && pinch > 0.50 && open < 0.60;
    let want = "";
    if (pinched) {
      // 已捏住：拇指-食指仍贴着则保持；握拳/食指弯曲/食指伸直接收捏合
      if (pointing) want = "point";
      else if (open < 0.36) want = "fist";
      else if (pinch < 0.46 && indexExt > 0.30) want = "pinch";
      else want = "";
    } else if (pinch < 0.34 && open > 0.35 && indexExt > 0.45) {
      // 必须是「食指还比较直」的点按：握拳时食指会很快卷起，避免握拳经过瞬间被认成捏合并弹出照片
      want = "pinch";
    } else if (pointing) {
      want = "point";
    } else if (open > 0.60) {
      want = "open";
    } else if (open < 0.36) {
      want = "fist";
    } else {
      want = "";
    }

    if (want === candidate) candFrames++;
    else { candidate = want; candFrames = 1; }

    // 捏合需要连续 3 帧确认（约 100~150ms）；张开/握拳/食指 2 帧
    const need = (want === "pinch" && !pinched) ? 3 : 2;
    if (candFrames < need) return;

    if (want === "pinch") {
      if (!pinched) {
        pinched = true;
        nextPhoto();
        setConn("已识别：捏住 → 下一张照片");
      }
    } else {
      // 松开捏合 / 切换成别的动作时，自动收起照片
      if (pinched) { pinched = false; closePhoto(); }
      if (want === "open") {
        setShape("cloud");
        setConn("已识别：张开手掌 → 展开星云");
      } else if (want === "fist") {
        setShape("tree");
        setConn("已识别：握拳 → 收回圣诞树");
      } else if (want === "point" && candFrames === need) {
        setConn("已识别：食指伸直 → 星云自动顺时针旋转");
      }
    }
  }

  function onHands(hands, now) {
    if (!hands || !hands.length) {
      if (now - lastHandAt > 400) {
        if (pinched) { pinched = false; closePhoto(); }
        candidate = ""; candFrames = 0;
        spinUntil = 0; spinLast = 0;
      }
      setConn("手势已开启 · 把手放进画面");
      return;
    }
    lastHandAt = now;
    // 取画面中最大的那只手，避免背景里的小手干扰
    let lm = hands[0], best = 0;
    for (const h of hands) {
      const xs = h.map((p) => p.x), ys = h.map((p) => p.y);
      const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      if (area > best) { best = area; lm = h; }
    }
    const { openness, pinch, indexExt, middleExt } = classify(lm);
    smoothOpen += (openness - smoothOpen) * 0.35;
    smoothPinch += (pinch - smoothPinch) * 0.5;
    smoothIndex += (indexExt - smoothIndex) * 0.35;
    smoothMiddle += (middleExt - smoothMiddle) * 0.35;

    // 食指伸直 → 自动顺时针旋转星云（保持食指姿势即可，不需要追着手势方向）
    const pointing = smoothIndex > 0.55 && smoothMiddle < 0.45 && smoothPinch > 0.50 && smoothOpen < 0.60 && !pinched;
    if (pointing) {
      // 检测结果约 20fps 才来一次；这里只续期，真正的旋转在 spinLoop 里逐帧平滑执行
      spinUntil = now + 500;
    }

    evaluate(smoothOpen, smoothPinch, smoothIndex, smoothMiddle, now);
  }

  /** 每帧平滑旋转星云（不再跟着 20fps 的检测结果一跳一跳） */
  function spinLoop(ts) {
    spinRaf = requestAnimationFrame(spinLoop);
    const now = ts || performance.now();
    if (!running) { spinLast = now; return; }
    if (now < spinUntil) {
      if (!spinLast) spinLast = now;
      const dt = Math.min(0.15, Math.max(0, (now - spinLast) / 1000));
      if (dt > 0) rotateView(SPIN_SIGN * SPIN_SPEED * dt);
    }
    spinLast = now;
  }

  function loop() {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (!video || video.readyState < 2) return;
    const now = performance.now();
    if (now - lastDetect < 66) return;         // 约 15fps，省一点主线程/GPU 给渲染
    if (video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    lastDetect = now;
    let res;
    try { res = landmarker.detectForVideo(video, now); }
    catch (e) { console.warn("手势检测失败", e); return; }
    onHands(res.landmarks || [], now);
  }

  async function ensureLandmarker() {
    if (landmarker) return landmarker;
    const vision = await import(VISION_URL);
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
    const base = {
      runningMode: "VIDEO",
      numHands: 1,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    };
    try {
      landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        ...base, baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      });
    } catch (e) {
      landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        ...base, baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
      });
    }
    return landmarker;
  }

  /** worker 推理：主线程不卡，渲染更流畅 */
  function ensureWorker() {
    if (worker && workerReady) return Promise.resolve(worker);
    if (workerFailed) return Promise.reject(new Error("worker 不可用"));
    return new Promise((resolve, reject) => {
      let w;
      try {
        w = new Worker("./gesture-worker.js?v=flow1&cdn=" + encodeURIComponent(CDN));
      } catch (e) {
        workerFailed = true;
        reject(e);
        return;
      }
      worker = w;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        workerFailed = true;
        try { w.terminate(); } catch (e) { /* 忽略 */ }
        worker = null; workerReady = false;
        reject(new Error("worker 加载超时"));
      }, 300000);
      w.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.type === "ready") {
          workerReady = true;
          clearTimeout(timer);
          if (!settled) { settled = true; resolve(w); }
        } else if (m.type === "error") {
          if (!settled) {
            clearTimeout(timer);
            settled = true;
            workerFailed = true;
            try { w.terminate(); } catch (e) { /* 忽略 */ }
            worker = null; workerReady = false;
            reject(new Error(m.message || "worker 错误"));
          } else {
            workerErrors++;
            console.warn("手势 worker：", m.message);
          }
        } else if (m.type === "result") {
          workerResults++;
          frameBusy = false;
          if (running) onHands(m.landmarks || [], performance.now());
        }
      };
      w.onerror = (e) => {
        console.warn("手势 worker 出错", e);
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          workerFailed = true;
          try { w.terminate(); } catch (err) { /* 忽略 */ }
          worker = null; workerReady = false;
          reject(new Error("worker 启动失败"));
        } else if (running) {
          fallbackToMain();
        }
      };
    });
  }

  /** worker 或视频帧在当前浏览器不可用时，退回主线程检测 */
  async function fallbackToMain() {
    if (!running || !useWorker) return;
    useWorker = false;
    frameBusy = false;
    if (worker) {
      try { worker.terminate(); } catch (e) { /* 忽略 */ }
      worker = null;
      workerReady = false;
    }
    setConn("正在准备主线程手势识别…");
    try {
      await ensureLandmarker();
    } catch (e) {
      setConn("手势启动失败：" + (e && e.message ? e.message : e));
      stop(true);
      return;
    }
    if (!running) return;
    grabLast = 0; lastDetect = 0; lastVideoTime = -1;
    loop();
  }

  /** 主线程只负责把视频帧（VideoFrame / ImageBitmap）传给 worker */
  function grabLoop() {
    if (!running) return;
    raf = requestAnimationFrame(grabLoop);
    if (!workerReady || !video || video.readyState < 2 || frameBusy) return;
    const now = performance.now();
    if (now - grabLast < 50) return;            // 约 20fps
    grabLast = now;
    frameBusy = true;
    (async () => {
      try {
        let frame = null;
        try {
          if (typeof VideoFrame !== "undefined") frame = new VideoFrame(video, { timestamp: Math.round(now * 1000) });
        } catch (e) { /* 回退 ImageBitmap */ }
        if (!frame) frame = await createImageBitmap(video);
        worker.postMessage({ type: "detect", id: ++workerSeq, frame, ts: Math.round(now) }, [frame]);
        frameFails = 0;
      } catch (e) {
        frameBusy = false;
        frameFails++;
        if (frameFails >= 10) fallbackToMain();
      }
    })();
  }

  async function start() {
    if (running) return;
    video = $("video");
    if (!video) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setConn("这个浏览器不支持摄像头");
      return;
    }
    setButtons(true);
    setConn("正在打开摄像头…");
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      video.srcObject = stream;
      await video.play();
      const inset = $("camera-inset");
      if (inset) inset.hidden = false;
      setConn("正在加载手势模型…（首次约 22MB）");
      let usedWorker = false;
      if (typeof Worker !== "undefined" && !workerFailed) {
        try {
          await ensureWorker();
          usedWorker = true;
        } catch (e) {
          console.warn("手势：worker 不可用，改用主线程", e);
        }
      }
      if (!usedWorker) await ensureLandmarker();
      useWorker = usedWorker;
      running = true;
      lastVideoTime = -1;
      lastDetect = 0;
      grabLast = 0;
      frameBusy = false;
      smoothOpen = 0; smoothPinch = 1; smoothIndex = 0; smoothMiddle = 0; spinUntil = 0; spinLast = 0; candidate = ""; candFrames = 0; pinched = false;
      setConn("手势已开启 · 张开手掌 / 握拳 / 食指 / 捏住");
      setStatus("张开手掌展开星云 · 握拳收回圣诞树 · 食指伸直（可摆动）自动顺时针旋转 · 捏住手指看下一张照片");
      if (!spinRaf) spinRaf = requestAnimationFrame(spinLoop);
      if (useWorker) grabLoop(); else loop();
    } catch (e) {
      const msg = e && e.name === "NotAllowedError" ? "摄像头未授权，请允许后重试"
        : e && e.name === "NotFoundError" ? "没有找到摄像头"
          : "手势启动失败：" + (e && e.message ? e.message : e);
      setConn(msg);
      stop(true);
    }
  }

  function stop(keepMsg) {
    running = false;
    frameBusy = false;
    cancelAnimationFrame(raf);
    cancelAnimationFrame(spinRaf);
    spinRaf = 0;
    spinUntil = 0;
    spinLast = 0;
    if (pinched) { pinched = false; closePhoto(); }
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (video) { try { video.srcObject = null; } catch (e) { /* 忽略 */ } }
    const inset = $("camera-inset");
    if (inset) inset.hidden = true;
    setButtons(false);
    if (!keepMsg) setConn("手势已关闭");
  }

  // 捕获阶段接管按钮，阻止作者自带的手势状态机启动
  window.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest("#start")) {
      e.preventDefault(); e.stopImmediatePropagation(); start();
    } else if (t.closest("#stop")) {
      e.preventDefault(); e.stopImmediatePropagation(); stop();
    }
  }, true);

  // 隐藏作者原来的「手势识别设置」折叠面板（我们的引擎不使用它）
  const th = $("threshold");
  if (th) {
    const details = th.closest("details");
    if (details) details.hidden = true;
  }

  // 手机默认用「流畅画质」；用户手动选过就记住（localStorage: xmas-quality-pref）
  (function initQuality() {
    const sel = $("quality");
    if (!sel) return;
    const KEY = "xmas-quality-pref";
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* 忽略 */ }
    const isMobile = (window.matchMedia && matchMedia("(pointer: coarse)").matches)
      || (navigator.maxTouchPoints || 0) > 0
      || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "")
      || Math.min(screen.width, screen.height) < 600;
    const want = saved === "low" || saved === "high" ? saved : (isMobile ? "low" : null);
    if (!want) return;
    let applying = false;
    let stopped = false;
    let timer = null;
    const apply = () => {
      applying = true;
      try {
        sel.value = want;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (e) { /* 忽略 */ }
      applying = false;
    };
    sel.addEventListener("change", () => {
      if (applying) return;
      stopped = true;
      try { localStorage.setItem(KEY, sel.value); } catch (e) { /* 忽略 */ }
      if (timer) { clearInterval(timer); timer = null; }
    });
    // 先直接把 select 设为 low（如果 app 初始化时会读它，就直接生效）
    try { sel.value = want; } catch (e) { /* 忽略 */ }
    // app 的 change 监听可能还没绑上：前几次先试着 dispatch；页面就绪（#loading 隐藏）后再 dispatch 两次
    let tries = 0, readyCount = 0;
    timer = setInterval(() => {
      if (stopped) { clearInterval(timer); timer = null; return; }
      tries++;
      const l = $("loading");
      const ready = !l || l.hidden || getComputedStyle(l).display === "none" || getComputedStyle(l).visibility === "hidden";
      if (tries <= 3 || ready) apply();
      if (ready) readyCount++;
      if (readyCount >= 2 || tries > 300) { clearInterval(timer); timer = null; }
    }, 400);
  })();

  // 调试 / 自动化测试用（不影响正常使用）
  window.__simpleGesture = {
    trigger(kind) {
      if (kind === "cloud") setShape("cloud");
      else if (kind === "tree") setShape("tree");
      else if (kind === "photo") nextPhoto();
      return { shape: currentShape(), dialog: !!($("photo-dialog") && $("photo-dialog").open) };
    },
    feed(open, pinch, times = 4, indexExt = 1, middleExt = 1) {
      // 测试用：假装手一直在画面里（否则 no-hand 分支会立刻重置状态）
      lastHandAt = performance.now() + 1e9;
      smoothOpen = open; smoothPinch = pinch; smoothIndex = indexExt; smoothMiddle = middleExt;
      for (let i = 0; i < times; i++) evaluate(open, pinch, indexExt, middleExt, performance.now());
      return { shape: currentShape(), conn: $("connection")?.textContent };
    },
    hand(lm) { onHands([lm], performance.now()); return this.state(); },
    rotate(angle) { return rotateView(angle); },
    view() {
      const cam = window.__xmasCamera;
      return {
        hasCamera: !!cam, hasControls: !!window.__xmasControls,
        pos: cam ? [+cam.position.x.toFixed(3), +cam.position.y.toFixed(3), +cam.position.z.toFixed(3)] : null,
      };
    },
    state() {
      return {
        pinched, candidate, candFrames, smoothOpen, smoothPinch, smoothIndex, smoothMiddle,
        shape: currentShape(), dialog: !!($("photo-dialog") && $("photo-dialog").open),
        useWorker, workerReady, workerResults, workerErrors,
        conn: $("connection")?.textContent || "",
      };
    },
    start, stop,
  };
})();
