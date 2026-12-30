# ph-dsh-image

面向 DeepSeek Harness 的图片生成、指令式改图与脚本化多镜头视频制作插件：连接用户自己配置的 new-api 服务，在对话和右侧栏完成分镜、分段生成、剪辑拼接、配音与字幕。

## 安装

用固定完整提交安装，设置页的一键升级才能交给 DSH 插件管理器执行：

```
github:YaoGUanquan/ph-dsh-image#<完整提交哈希>
```

本地开发可以把当前目录作为本地插件添加；本地目录安装能正常使用，但设置页的升级按钮会说明无法就地更新。

可直接转发的安装提示词、插件页面手动安装步骤和常见问题见 [docs/INSTALL.md](docs/INSTALL.md)。

不需要安装时构建或安装脚本：宿主代码是普通 ESM，客户端模块直接发布。FFmpeg/FFprobe 二进制由跨平台 npm 依赖 `@ffmpeg-installer/ffmpeg`、`@ffprobe-installer/ffprobe` 提供。

## 设置

打开 **设置 → 图片与视频**：

1. 填写 new-api 服务地址，包含版本前缀，例如 `https://your-service.example/v1`。
2. 填写该服务的 API Key；它保存在 DSH 凭据服务中，不写入插件数据。
3. 填写生成模型和修改模型；可以用“检测连接”从 `/models` 读取候选。
4. 选择输出文件夹。

视频部分在同一个设置页配置：视频服务地址（可填根地址或 `/v1`；留空沿用图片服务）、视频 API Key、默认视频模型（`muse-video-2.0`）、视频输出文件夹、默认时长/画幅/清晰度、可选的 TTS 配音模型/音色、可选的 FFmpeg/FFprobe 路径。完整流程、生成模式、费用与限制见 [docs/VIDEO.md](docs/VIDEO.md)。

设置会自动保存：模型选择、服务地址和默认参数在修改后自动落盘，API Key 在输入框失去焦点或连接检测成功后保存；重新打开设置会恢复已保存的值。

完整行为和限制见 [docs/DETAIL.md](docs/DETAIL.md)。

## 对话工具

- `image_generate`：生成新图片并保存到输出文件夹。
- `image_edit`：用图片编辑接口修改已有图片，可带画布蒙版；不会退回重新生成。
- `image_assets`：查看当前会话的图片和画布选中项。
- `video_generate`：生成单条视频（文生视频、图生视频、首尾帧、参考视频、视频编辑、续拍）；未确认费用时只返回预估，不创建付费任务。
- `video_task`：列出、查询或等待独立视频任务，并下载原任务结果；不会因超时重新创建任务。
- `video_project`：项目化视频工坊——小说转可编辑脚本、显式确认脚本/图片/付费生成、分镜图、逐镜头视频、时间线剪辑、TTS/上传配音、字幕与 FFmpeg 拼接出片，每个项目一个独立文件夹。
- 视频工坊内置轻量可视化时间线：胶片缩略图、音频波形、点击/拖动播放头、逐帧步进、播放头处分割、拖动裁剪手柄、PNG 抽帧和单片段预览播放器；多轨实时合成预览尚未集成，转场、混音与字幕以 FFmpeg 渲染结果为准。
- 内置 30+ 条特效与镜头语言案例（魔法阵、剑气、雷电、火焰/冰霜/水流、粒子、爆炸、推轨/环绕/子弹时间等）：用户只说“加个魔法阵”“要剑气”或“环绕镜头”，脚本保存和独立生成会自动展开为详细的特效师级提示词；工坊预设库、`vfx_catalog` 与 `vfxPresets` 参数也可直接选用。
- 项目支持自定义文件夹、对话修改后工坊自动同步、主角/角色参考图自动绑定、参考图驱动分镜图生成、长视频自动拆镜并并行生成后合并、项目改名/删除，以及每个片段的原声音量与静音控制；TTS 只是可选附加配音，不是视频生成的必需步骤。

## 数据位置

插件内部的版本化记录和原图保存在 `$DSH_HOME/data/ph-dsh-image`（默认 `~/.dsh/data/ph-dsh-image`），其中还有 `video-projects/` 和 `video-tasks.json`；缓存在 `$DSH_HOME/cache/ph-dsh-image`。结果还会复制到设置中的图片/视频输出文件夹，导出永不覆盖已有文件。每个视频项目在自己的文件夹中保存 `project.json`、`script.json`、`images/`、`clips/`、`audio/`、`inputs/` 和 `final/`。

## 开发

需要 Node 20 或更新版本。

```
npm test
npm run check
```

测试使用 Node 自带测试运行器、本地模拟 Images/Videos/TTS API 和随包 FFmpeg，不需要真实密钥、付费生成或外网请求。

## 发布

设置页的升级按钮读取仓库最新 GitHub Release 中的 `latest.json` 资产。发布工作流会用 `package.json`、被打标签的提交和配置的已验证 DSH 版本生成它：

1. 修改 `package.json` 的 `version` 并推送提交。
2. 推送匹配的标签，例如 `v0.2.0`。
3. 打标签前在仓库 Variables 中设置 `DSH_TESTED_VERSIONS`（逗号分隔），可选设置 `DSH_MIN_VERSION`。

工作流会核对标签与包版本、运行测试、生成包含完整提交哈希的 `latest.json`，并发布 GitHub Release。升级时由 DSH 插件管理器按该提交安装。
