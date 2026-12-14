const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { exec } = require("child_process");

const PORT = 5173;
// 默认只绑本机；设 LAN=1 时绑所有网卡，方便手机在同一 Wi-Fi 下访问
const HOST = process.env.LAN === "1" ? "0.0.0.0" : "127.0.0.1";
const ROOT = __dirname;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".tgz": "application/gzip",
};
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif"]);
const PHOTO_DIR = path.join(ROOT, "photos");
const MAX_UPLOAD = 30 * 1024 * 1024;   // 单张上限 30MB
const EXT_BY_TYPE = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/avif": ".avif",
};

/** 扫描根目录 + photos/ 里的图片，作为「自动上树」的照片列表 */
function scanRootPhotos() {
  const out = [];
  const sources = [
    { dir: ROOT, prefix: "/" },
    { dir: PHOTO_DIR, prefix: "/photos/" },
  ];
  for (const { dir, prefix } of sources) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { continue; }
    for (const name of names) {
      if (/\.thumb\.jpg$/i.test(name)) continue;   // 缩略图不作为独立照片
      const ext = path.extname(name).toLowerCase();
      if (!IMAGE_EXT.has(ext)) continue;
      const abs = path.join(dir, name);
      try {
        const st = fs.statSync(abs);
        if (!st.isFile()) continue;
        const base = name.replace(/\.[^.]+$/, "");
        // 哈希风格的长文件名不适合做相框标题，换成简短 label
        const title = /^[0-9a-f]{16,}$/i.test(base) ? "" : base;
        // 有缩略图就一起返回，前端优先用小的
        let thumb = "";
        try {
          const thumbName = base + ".thumb.jpg";
          if (fs.statSync(path.join(dir, thumbName)).isFile()) thumb = prefix + encodeURIComponent(thumbName);
        } catch (e) { /* 没有缩略图 */ }
        out.push({
          name: title,
          url: prefix + encodeURIComponent(name),   // 中文文件名安全编码
          thumb,
          mtime: st.mtimeMs,
        });
      } catch (e) { /* 跳过无法读取的文件 */ }
    }
  }
  // 按修改时间排序，先放的图在前面，顺序稳定
  out.sort((a, b) => a.mtime - b.mtime);
  return out;
}

/** 去掉路径分隔符 / 控制字符，作为文件名与相框标题 */
function safeBaseName(raw) {
  const base = String(raw || "photo")
    .replace(/\.[^.]+$/, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .trim();
  return base.slice(0, 48) || "photo";
}

function readManifest() {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, "photos.json"), "utf8"));
    if (data && Array.isArray(data.photos)) return data;
  } catch (e) { /* 没有或损坏就重建 */ }
  return { photos: [] };
}

function writeManifest(data) {
  try {
    fs.writeFileSync(path.join(ROOT, "photos.json"), JSON.stringify(data, null, 2) + "\n");
  } catch (e) { console.error("写入 photos.json 失败", e); }
}

/** 上传：图片写进 photos/，并登记到 photos.json（push 之后线上也能看到） */
function handleUpload(req, res, query) {
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  const ext = EXT_BY_TYPE[type];
  if (!ext) {
    res.writeHead(415, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("415 只支持 PNG / JPG / WebP / GIF / BMP / AVIF");
    return;
  }

  // thumbOf=<主文件名>：这是给该照片补一张缩略图，不新建照片条目
  const thumbOf = String(query.get("thumbOf") || "");
  if (thumbOf && type !== "image/jpeg") {
    res.writeHead(415, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("415 缩略图必须是 JPEG");
    return;
  }

  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on("data", (chunk) => {
    if (tooBig) return;
    size += chunk.length;
    if (size > MAX_UPLOAD) {
      tooBig = true;
      res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("413 图片太大（单张上限 30MB）");
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    if (tooBig) return;
    const buf = Buffer.concat(chunks);
    if (!buf.length) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("400 空文件");
      return;
    }
    if (thumbOf) { saveThumb(res, buf, thumbOf); return; }
    try { fs.mkdirSync(PHOTO_DIR, { recursive: true }); } catch (e) { /* 已存在 */ }

    const base = safeBaseName(query.get("name"));
    let filename = base + ext;
    let i = 2;
    while (fs.existsSync(path.join(PHOTO_DIR, filename))) filename = base + "-" + (i++) + ext;

    try {
      fs.writeFileSync(path.join(PHOTO_DIR, filename), buf);
    } catch (e) {
      console.error("保存照片失败", e);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("500 保存失败");
      return;
    }

    const manifest = readManifest();
    manifest.photos.push({ url: "./photos/" + encodeURIComponent(filename), name: base });
    writeManifest(manifest);

    console.log(`📥 收到照片 ${filename}（${Math.round(size / 1024)} KB）`);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ url: "/photos/" + encodeURIComponent(filename), name: base, file: filename }));
  });
  req.on("error", () => { /* 客户端断开，忽略 */ });
}

/** 保存某张照片的缩略图（<主文件名>.thumb.jpg），并登记到清单 */
function saveThumb(res, buf, mainFile) {
  const ext = path.extname(mainFile).toLowerCase();
  if (!mainFile || mainFile !== path.basename(mainFile) || mainFile.startsWith(".") || !IMAGE_EXT.has(ext)) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("400 主文件名不合法");
    return;
  }
  if (!fs.existsSync(path.join(PHOTO_DIR, mainFile))) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 主文件不存在");
    return;
  }
  const thumbName = mainFile.replace(/\.[^.]+$/, "") + ".thumb.jpg";
  try {
    fs.writeFileSync(path.join(PHOTO_DIR, thumbName), buf);
  } catch (e) {
    console.error("保存缩略图失败", e);
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("500 保存失败");
    return;
  }
  const manifest = readManifest();
  const mainUrl = "./photos/" + encodeURIComponent(mainFile);
  const entry = manifest.photos.find((p) => p && (p.url === mainUrl || p.url === "/photos/" + encodeURIComponent(mainFile)));
  if (entry) {
    entry.thumb = "./photos/" + encodeURIComponent(thumbName);
    writeManifest(manifest);
  }
  console.log(`🖼️  缩略图 ${thumbName}（${Math.round(buf.length / 1024)} KB）`);
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ url: "/photos/" + encodeURIComponent(thumbName), file: thumbName }));
}

/** 删除 photos/ 里的照片，并同步 photos.json */
function handlePhotoDelete(res, query) {
  const file = String(query.get("file") || "");
  const ext = path.extname(file).toLowerCase();
  if (!file || file !== path.basename(file) || file.startsWith(".") || !IMAGE_EXT.has(ext)) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("400 文件名不合法");
    return;
  }
  try {
    fs.unlinkSync(path.join(PHOTO_DIR, file));
  } catch (e) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 文件不存在");
    return;
  }
  // 连缩略图一起删
  try { fs.unlinkSync(path.join(PHOTO_DIR, file.replace(/\.[^.]+$/, "") + ".thumb.jpg")); } catch (e) { /* 没有 */ }
  const manifest = readManifest();
  const encoded = encodeURIComponent(file);
  manifest.photos = manifest.photos.filter((p) => p && p.url !== "./photos/" + encoded && p.url !== "/photos/" + encoded);
  writeManifest(manifest);
  console.log(`🗑️  已删除照片 ${file}`);
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ ok: true }));
}

const server = http.createServer((req, res) => {
  // 统一解码 URL（支持中文文件名），去掉查询串
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || "/").split("?")[0]); }
  catch (e) { urlPath = req.url || "/"; }
  if (urlPath === "/") urlPath = "/index.html";

  // 含 NUL 的路径会让 fs 同步抛错；未捕获 = 整个进程退出，所以先挡掉
  if (urlPath.includes("\0")) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("400 Bad Request");
    return;
  }

  // 查询串（上传时的原始文件名、删除时的文件名）
  let query;
  try { query = new URL(req.url, "http://127.0.0.1").searchParams; }
  catch (e) { query = new URLSearchParams(); }

  // API：列出照片（根目录 + photos/）
  if (urlPath === "/api/photos") {
    const body = JSON.stringify({ photos: scanRootPhotos() });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(body);
    return;
  }

  // API：上传照片（写进 photos/，其他人打开也能看到）
  if (urlPath === "/api/upload" && req.method === "POST") {
    handleUpload(req, res, query);
    return;
  }

  // API：删除 photos/ 里的照片
  if (urlPath === "/api/photo" && req.method === "DELETE") {
    handlePhotoDelete(res, query);
    return;
  }

  // 静态文件：限制在根目录内，防止路径穿越
  const fp = path.resolve(ROOT, "." + urlPath);
  if (fp !== ROOT && !fp.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }
  const ext = path.extname(fp).toLowerCase();
  const ctype = MIME[ext] || "application/octet-stream";
  fs.readFile(fp, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }
    res.writeHead(200, { "Content-Type": ctype });
    res.end(data);
  });
});

/** 列出本机所有可用的局域网地址 */
function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === "IPv4" && !i.internal) out.push(`http://${i.address}:${PORT}`);
    }
  }
  return out;
}

/** 用系统默认浏览器打开页面（自动化场景可设 NO_OPEN=1 跳过） */
function openBrowser(url) {
  const cmd = process.platform === "win32" ? `start "" ${url}`
    : process.platform === "darwin" ? `open ${url}`
      : `xdg-open ${url}`;
  exec(cmd, () => { /* 打不开浏览器也不影响服务本身 */ });
}

// 只绑本机：避免把整个项目目录（含照片、配置文件）暴露给同一局域网
server.listen(PORT, HOST, () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`✅ Server running at ${url}`);
  const n = scanRootPhotos().length;
  console.log(`🖼️  检测到 ${n} 张照片（根目录 + photos/），将自动挂到树上`);
  if (HOST !== "127.0.0.1") {
    console.log("📱 同一 Wi-Fi 下，手机可以打开：");
    for (const u of lanUrls()) console.log("   " + u);
    console.log("⚠️  局域网模式会把整个项目目录暴露给同一网络，用完记得关掉。");
  }
  // 双击 start.bat 时顺手把页面打开
  if (!process.env.NO_OPEN) openBrowser(url);
});

// 端口已被占用：本机模式直接把页面打开；局域网模式提示先关掉旧窗口
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    if (HOST !== "127.0.0.1") {
      console.log(`⚠️  端口 ${PORT} 已被占用：请先关掉已经在跑的那个窗口，再重新双击 start-lan.bat。`);
      process.exitCode = 1;
      return;
    }
    console.log(`⚠️  端口 ${PORT} 已被占用（应该已经有一个服务在跑）——直接打开页面。`);
    if (!process.env.NO_OPEN) openBrowser(`http://127.0.0.1:${PORT}`);
    return;
  }
  console.error("服务启动失败：", err);
  process.exitCode = 1;
});
