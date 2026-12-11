# 🎄 A Christmas Wish · 3D 粒子圣诞树（无摄像头 / 无手势版）

**在线看：<https://6678t.github.io/christmas-tree/>**

> 原始项目：[**Mzying022/christmas-tree**](https://github.com/Mzying022/christmas-tree) · MIT License
> 本仓库是它的**修改版**：去掉了 MediaPipe 手部识别与摄像头功能，其余（3D 粒子树、照片挂树、可编辑题字、净屏观赏）全部保留。
> 原始 README 保留在 `README.original.md`。

⚠️ 改动说明：删除了 `gesture-learn.js`、`hand_landmarker.task`、`vendor/mediapipe/`，并移除了页面中的摄像头小窗、手势提示、手势训练师与 OK 手势文案。原始版权与许可见 `LICENSE` / `NOTICE.md`。

---

## ✨ 它是什么

- 🌲 **28000 粒子的发光圣诞树**：GPU 着色器实时插值，螺旋光带 + 环形光晕 + 树顶心形灯
- 🖼️ **把照片挂上树**：拖拽上传 / 粘贴链接，上传的照片会保存在本机浏览器里，刷新不丢；丢进项目根目录的图片会**自动上树**
- 💌 **可编辑题字**：左侧「To: ___」支持中文、字数不限，过长自动缩放折行
- 🎬 **净屏观赏**：一键隐藏所有控件，只留树、照片与题字
- 🖱️ **鼠标交互**：拖拽环绕、滚轮缩放
- 🔒 **完全离线**：Three.js 本地化在 `vendor/three/`，无需联网、无 CDN

## 🎬 入场特效

点「点亮这棵树」后是一段约 4.6 秒的进场戏，全程无人操作：

| 时间 | 发生什么 |
|---|---|
| 0–0.6s | 黑场幕压满，遮住开场页退场 |
| 0.6–3.8s | 粒子从远处 28% 溢出的球壳**旋入**，自下而上长成树（每颗有自己的入场序，底部先亮、树尖最后）；相机同时从 2.35 倍距离缓推到位 |
| ~3.4s | 落位瞬间：全屏爆闪 + 曝光一顶 + 树体微胀 + 树顶心形灯从一点弹出（带过冲），树底光环从中心绽放 |
| ~3.9s | 界面才浮现：顶栏先到，题字牌随后 |
| ~5.0s | 操作提示浮出 |

想再看一遍：按 **R**。

## 🚀 怎么跑

需要一个本地静态服务器（ES Module 需要 `http://` 环境，双击 `index.html` 打不开）：

```bash
# 方式 A：Node（无需安装依赖）
node server.js          # 打开 http://127.0.0.1:5173

# 方式 B：Python
python -m http.server 5173
```

Windows 直接双击 `start.bat`：会启动服务并自动打开浏览器；如果端口已被占用（说明已经有一个在跑），它也会直接把页面打开。不想自动开浏览器时，先 `set NO_OPEN=1` 再运行 `node server.js`。

> `server.js` 会额外提供 `/api/photos`（列出照片）和 `/api/upload`（上传，直接写进 `photos/`）接口。
> 纯静态托管（GitHub Pages）没有这些接口：页面会自动退回读 `photos.json` 清单，上传则存到浏览器本地。

### 在手机上打开

1. 手机和电脑连**同一个 Wi-Fi**
2. 电脑上双击 `start-lan.bat`（等同于 `set LAN=1` 后再 `node server.js`）
3. 窗口里会打印几行 `http://192.168.x.x:5173`，在手机浏览器里打开其中一个
4. 第一次运行时 Windows 防火墙会弹窗，勾选「专用网络」并允许；如果没弹过，去「Windows Defender 防火墙 → 允许应用通过防火墙」里给 node.js 勾上专用网络

> ⚠️ 局域网模式会把**整个项目目录**（含照片、配置）暴露给同一网络里的设备——这是静态服务器的特性。只在自家 Wi-Fi 下用，看完关掉窗口。
> 想在任何地方用手机打开，建议按上面流程发布到 GitHub Pages，然后直接开线上地址，不用开电脑。

### 照片存在哪、谁能看到

| 你怎么打开 | 上传后存哪 | 别人能看到吗 |
|---|---|---|
| 本地 `node server.js` / `start-lan.bat` | 写进项目 `photos/`，并自动登记到 `photos.json` | **能**：同一台服务器（同 Wi-Fi）打开的人刷新就能看到 |
| GitHub Pages 线上地址 | 只存在上传者浏览器（IndexedDB） | 不能：静态站点没有后端 |
| 直接双击 `index.html` | 打不开（ES Module 被浏览器拦掉） | — |

> 本地模式下在「回忆」里点 × 删除，会**同时删掉 `photos/` 里的文件和 `photos.json` 里的条目**；放在项目根目录的图片不会被删（避免误删项目文件）。

#### 让线上所有人看到你传的照片

1. 本地起服务，在页面上把照片传好（会自动写进 `photos/` 和 `photos.json`）
2. 提交并推送：

```bash
git add photos photos.json
git commit -m "add photos"
git push
```

3. 等 Pages 重建（约 30 秒），线上所有人打开都能看到

> 懒人版：照片传好后直接**双击 `publish.bat`**，它等价于 `git add photos photos.json && git commit && git push`。

也可以不经过页面：手动把图片放进 `photos/`，在 `photos.json` 里加一条 `{ "url": "./photos/2026-spring.jpg", "name": "那年春天" }`，再 push。

> 纯静态（Pages）上访客自己上传的照片仍然只存在**他自己的浏览器**里，换设备就没了——没有后端时的硬限制。
> 另外 `127.0.0.1:5173` 和 `localhost:5173` 在浏览器看来是两个不同站点，IndexedDB 互不相通，固定用一个地址打开。

## 🔄 发布新版本（避免手机看到旧页面）

GitHub Pages 会给 HTML/JS 发 10 分钟以上的强缓存，手机端尤其顽固。本仓库自带破缓存，但版本号一共出现在 **4 个地方**，必须同步改成同一个号（例如 `20261212a`）：

1. `build.txt`
2. `index.html` 顶部脚本里的 `var BUILD = "…"`
3. `index.html` 里 `<link href="./styles.css?v=…">`
4. `index.html` 里 `<script src="./app.js?v=…">`

任漏一处都会出问题：漏了 1 或 2，破缓存直接失效（访客可能一直看旧页面）；漏了 3 或 4，检查器会一直判「版本不一致」，每次访问都要多跳转一次。

> ⚠️ `app.js` 里 `import "./main.js"`、`import "./store.js"` 的地址不带 `?v=`，浏览器仍可能拿旧模块。
> 如果改动了 `main.js` / `store.js` 的导出（增删函数名），请让访客硬刷新一次，或给导入地址也加上版本参数。

老访客打开旧页面时，页面会 `no-store` 取一次 `build.txt`，发现版本不一致就自动带 `?v=新版本` 重载一次——手机上不用手动清缓存。

## 🎮 操作

| 操作 | 效果 |
|---|---|
| 点「点亮这棵树」 | 进入场景，粒子聚成树 |
| 鼠标拖拽 | 环绕圣诞树（左右上下转视角） |
| 滚轮 / 双指捏合 | 拉近 / 拉远 |
| 右上「回忆」 | 打开相册：拖拽或选择图片上传，粘贴图片链接也可以 |
| 左侧 ✎ | 修改题字「To: ___」 |
| 右上「净屏观赏」 | 隐藏所有提示与控件，只看星光与照片 |
| 右上「全屏」 | 浏览器全屏 |

快捷键：`Esc` 关闭弹窗/面板，`P` 切换净屏观赏，`R` 重播入场特效。

## 🗂 结构

```
index.html        页面结构
app.js            界面交互（已移除手势/摄像头逻辑）
main.js           Three.js 场景：粒子树、光环、心形灯、照片对象
store.js          单一数据源 + 事件总线
photo-db.js       照片的本地持久化（IndexedDB）
styles.css        全部样式
server.js         本地服务器 + 照片 API（/api/photos、/api/upload）
photos/           上传 / 线上的照片目录
photos.json       线上（Pages）照片清单
build.txt         版本号，用于破缓存
vendor/three/     Three.js r160（本地）
```

## 📄 许可

原始代码 MIT © 2026 Mzying022（见 `LICENSE`），第三方依赖声明见 `NOTICE.md`。
