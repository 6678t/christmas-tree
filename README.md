# 🎄 A Christmas Wish · 3D 粒子圣诞树（无摄像头 / 无手势版）

> 原始项目：[**Mzying022/christmas-tree**](https://github.com/Mzying022/christmas-tree) · MIT License
> 本仓库是它的**修改版**：去掉了 MediaPipe 手部识别与摄像头功能，其余（3D 粒子树、照片挂树、可编辑题字、净屏观赏）全部保留。
> 原始 README 保留在 `README.original.md`。

⚠️ 改动说明：删除了 `gesture-learn.js`、`hand_landmarker.task`、`vendor/mediapipe/`，并移除了页面中的摄像头小窗、手势提示、手势训练师与 OK 手势文案。原始版权与许可见 `LICENSE` / `NOTICE.md`。

---

## ✨ 它是什么

- 🌲 **28000 粒子的发光圣诞树**：GPU 着色器实时插值，螺旋光带 + 环形光晕 + 树顶心形灯
- 🖼️ **把照片挂上树**：拖拽上传 / 粘贴链接；丢进项目根目录的图片会**自动上树**
- 💌 **可编辑题字**：左侧「To: ___」支持中文、字数不限，过长自动缩放折行
- 🎬 **净屏观赏**：一键隐藏所有控件，只留树、照片与题字
- 🖱️ **鼠标交互**：拖拽环绕、滚轮缩放
- 🔒 **完全离线**：Three.js 本地化在 `vendor/three/`，无需联网、无 CDN

## 🚀 怎么跑

需要一个本地静态服务器（ES Module 需要 `http://` 环境，双击 `index.html` 打不开）：

```bash
# 方式 A：Node（无需安装依赖）
node server.js          # 打开 http://127.0.0.1:5173

# 方式 B：Python
python -m http.server 5173
```

Windows 也可以双击 `start.bat`。

> `server.js` 会额外提供 `/api/photos` 接口，自动把根目录里的图片列出来挂到树上。
> 用纯静态服务器（如 python）时该接口 404，代码会自动跳过——照片仍可用「回忆」手动上传。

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

快捷键：`Esc` 关闭弹窗/面板，`P` 切换净屏观赏。

## 🗂 结构

```
index.html        页面结构
app.js            界面交互（已移除手势/摄像头逻辑）
main.js           Three.js 场景：粒子树、光环、心形灯、照片对象
store.js          单一数据源 + 事件总线
styles.css        全部样式
server.js         本地静态服务器 + /api/photos
vendor/three/     Three.js r160（本地）
```

## 📄 许可

原始代码 MIT © 2026 Mzying022（见 `LICENSE`），第三方依赖声明见 `NOTICE.md`。
