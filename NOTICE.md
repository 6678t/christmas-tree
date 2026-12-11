# 第三方依赖声明 / Third-Party Notices

本项目在某些模块中使用了以下第三方开源软件。它们的版权与许可归各自所有者所有，本项目对其作者表示感谢。

## Three.js

- **版本**：r160（本地文件 `vendor/three/`）
- **许可**：MIT License
- **版权**：Copyright © 2010-2024 three.js authors
- **主页**：https://threejs.org/
- **许可证全文**：https://github.com/mrdoob/three.js/blob/master/LICENSE

本项目使用了 `three.module.js`、`OrbitControls.js`、`RoomEnvironment.js`。

---

## 已移除的第三方组件（仅历史说明）

原始项目 [Mzying022/christmas-tree](https://github.com/Mzying022/christmas-tree) 曾使用 **MediaPipe Tasks Vision**（Apache License 2.0，Copyright © Google LLC）与 Google MediaPipe 官方预训练的 `hand_landmarker.task` 模型，用于浏览器端手部关键点检测。

本修改版已删除 `vendor/mediapipe/`、`hand_landmarker.task` 及相关页面代码，仓库中不再分发这些文件，因此无需再随本项目附带它们的许可副本。如需恢复该功能，请自行遵循各自许可（Apache License 2.0）。

---

本项目自己的源代码采用 [MIT License](./LICENSE)。
