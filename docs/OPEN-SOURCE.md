# 开源剪辑方案调研（2026-12）

在继续完善“抽帧、可视化时间线、播放头、分割片段”之前，评估了 GitHub 上较活跃的开源视频剪辑项目。结论：**暂不把完整剪辑应用嵌入插件；继续使用原生 FFmpeg 负责最终渲染，自己实现轻量时间线/预览；未来若需要剪映级实时多轨合成，再评估集成 WebAV 作为浏览器预览合成 SDK。**

## 候选项目

| 项目 | 许可证 | 形态与优势 | 不适合当前直接集成的点 |
|---|---|---|---|
| [FreeCut](https://github.com/walterlow/freecut) | MIT | 功能最完整：多轨时间线、缩略图/波形、关键帧、蒙版、WebGPU 特效、转场、字幕、本地 AI、浏览器导出；本地优先存储 | 是独立的 React 19 + TypeScript + Vite 完整应用，依赖 WebGPU/WebCodecs/File System Access API/OPFS；不是可嵌入组件库。要集成需作为独立应用/iframe 运行，并重做工程、素材、登录、计费和 DSH 侧栏集成，维护成本高 |
| [OpenCut](https://github.com/OpenCut-app/editor) / [opencut-classic](https://github.com/opencut-app/opencut-classic) | MIT | 知名开源 CapCut 替代品，MIT 许可友好 | 当前主仓库在从零重写（规划 Rust 核心、Editor API、插件机制），经典版是完整独立应用，技术栈和部署形态均不适合塞进当前单文件 DSH 客户端 |
| [WebAV](https://github.com/WebAV-Tech/WebAV) | MIT | 基于 WebCodecs 的浏览器音视频编辑 SDK，官方标注约 50KB（minified + gzipped），`av-cliper` 的 `Combinator`/`Sprite` 可用于多素材合成、叠加文字/水印、动画与浏览器实时预览 | 只提供媒体处理 SDK，不提供时间线 UI；依赖 Chrome/Edge 102+ WebCodecs，高级能力在 WebAV-Pro。要接入需为 DSH 客户端引入打包步骤或发布独立的 vendor bundle |
| [Etro](https://github.com/etro-js/etro) | GPL-3.0 | 框架无关的 TypeScript 视频合成库，带图层、滤镜、文字/图片/音视频层 | GPL-3.0 与当前 MIT 插件的分发不兼容；生态和更新活跃度也不如 WebAV |
| [UNICUT](https://github.com/mtsee/unicut) | 修改版 Apache 2.0（项目专属协议） | 功能非常全，包含时间轴缩略图、波形、分割、裁剪、抽帧、AI Agent、TTS、字幕、特效等，界面接近剪映 | 许可证包含额外限制（多租户运营限制、不得移除 Logo/版权、部分场景需商业授权等），且是完整 React 应用并依赖在线服务；不适合直接作为 MIT 插件依赖 |

## 本次取舍

1. **最终渲染继续使用 Node 侧随包 FFmpeg**：已有剪辑、混音、字幕、拼接测试稳定，不依赖浏览器 GPU/WebCodecs 能力，也不把工程绑定到独立 Web 应用的存储格式。
2. **新增功能由插件自身实现**：
   - `extractFrame`：用 FFmpeg 精确导出 PNG 帧到项目 `frames/`；
   - `ensureTimelineAssets`：生成胶片缩略图和音频波形图并缓存；
   - `split_clip`：在播放头处按成片时间切分片段（正确处理变速前的源时间）；
   - `project.timeline`：后端计算片段偏移、时长和素材 URL；
   - 侧栏增加轻量可视化时间线、播放头、逐帧步进、拖拽裁剪、抽帧与单片段预览播放器。
3. **暂不承诺剪映级完整功能**：多轨视频叠加、关键帧、蒙版、GPU 滤镜、实时合成预览、自动字幕等仍未实现。若后续优先级提升，优先评估把 **WebAV** 作为“浏览器实时合成预览”模块，配合 esbuild 打包成独立 vendor 方案，同时保留 FFmpeg 作为最终渲染兜底；而不是直接嵌入 FreeCut/OpenCut 整站。

## 参考链接

- FreeCut: https://github.com/walterlow/freecut （MIT）
- OpenCut editor: https://github.com/OpenCut-app/editor （MIT，重写中）
- OpenCut classic: https://github.com/opencut-app/opencut-classic （MIT）
- WebAV: https://github.com/WebAV-Tech/WebAV （MIT）
- Etro: https://github.com/etro-js/etro （GPL-3.0）
- UNICUT: https://github.com/mtsee/unicut （项目专属协议）
