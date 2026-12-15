// orbit-shim.js — 用来拿到 app 自己的 OrbitControls / camera（只做捕获，不改行为）
// 通过 index.html 的 importmap 把 "three/addons/controls/OrbitControls.js" 指到本文件。
// 手势「手掌摆动 = 旋转星云」会直接旋转这个 camera。
import { OrbitControls as Base } from "https://cdn.jsdelivr.net/gh/6678t/christmas-tree@3cb63ab/vendor/three/examples/jsm/controls/OrbitControls.js";

export class OrbitControls extends Base {
  constructor(camera, domElement) {
    super(camera, domElement);
    try {
      window.__xmasCamera = camera;
      window.__xmasControls = this;
    } catch (e) { /* 忽略 */ }
  }
}
