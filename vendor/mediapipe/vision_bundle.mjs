// 本地垫片：真正的 MediaPipe 运行时来自 jsDelivr（约 22MB），仓库里不放 wasm 和模型
export * from "https://cdn.jsdelivr.net/gh/guoshanshan520/guoshanshan520.github.io@main/vendor/mediapipe/vision_bundle.mjs";
import * as __M from "https://cdn.jsdelivr.net/gh/guoshanshan520/guoshanshan520.github.io@main/vendor/mediapipe/vision_bundle.mjs";
const __WASM = "https://cdn.jsdelivr.net/gh/guoshanshan520/guoshanshan520.github.io@main/vendor/mediapipe/wasm";
const __real = __M.FilesetResolver;
export const FilesetResolver = {
  forVisionTasks: (base) => __real.forVisionTasks.bind(__real)(__WASM),
};
