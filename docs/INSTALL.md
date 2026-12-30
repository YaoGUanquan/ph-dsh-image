# 安装 ph-dsh-image

## 给其他用户的安装提示词

把下面这段发给对方的 DeepSeek Harness 助手即可：

```text
请帮我安装 DeepSeek Harness 插件 ph-dsh-image（仓库：https://github.com/YaoGUanquan/ph-dsh-image）。

安装要求：
1. 先读取 https://github.com/YaoGUanquan/ph-dsh-image/releases/latest/download/latest.json，取得其中的 version 和完整的 40 位 commit。
2. 使用插件管理器安装固定提交：github:YaoGUanquan/ph-dsh-image#<commit>。不要用 main、分支、tag 或压缩包代替，否则设置页的“升级”按钮无法使用。
3. 安装后确认这个 bundle 已启用，插件行处于 active 状态。
4. 如果网络失败，请告诉我具体错误并让我重试；不要改成不可更新的安装方式，也不要假装已经安装成功。
5. 安装完成后告诉我刷新 DSH 页面，并一步步指导我打开 设置 → 图片：填写 new-api 服务地址（包含 /v1）、API Key 和模型，点“检测连接 / 获取模型”，确认后保存。

如果当前会话没有插件管理工具或权限，不要猜测结果，请让我使用 DSH 的 插件（Plugins）→ 添加插件（Add plugin）手动安装。
```

## 手动安装

1. 打开 DSH 的 **插件（Plugins）** 页面，点 **添加插件（Add plugin）**。
2. 打开 [最新 Release](https://github.com/YaoGUanquan/ph-dsh-image/releases/latest)，复制发布说明里的安装地址：

   ```text
   github:YaoGUanquan/ph-dsh-image#<完整 40 位提交>
   ```

   也可以打开该 Release 的 `latest.json`，用其中的 `commit` 拼出这个地址。必须固定到完整提交，不能填 `main`、分支或 tag。
3. 粘贴地址并安装。如果安装完成界面提供 **现在启用（Enable now）**，点它；否则在插件列表里确认 ph-dsh-image 已打开。
4. 刷新 DSH 页面。
5. 打开 **设置 → 图片与视频**，填写：
   - new-api 服务地址，保留版本前缀，例如 `https://your-new-api.example.com/v1`
   - 该服务的 API Key
   - 生成模型和修改模型，例如 `gpt-image-1`
   - 输出文件夹
   - 视频服务地址（可留空沿用图片地址；也可填 new-api 根地址或带 `/v1` 的地址）、视频 API Key、视频模型（默认 `muse-video-2.0`）、项目默认位置（视频输出文件夹）；下方的“项目位置管理”可把已有视频项目移动到默认位置或选择新的空文件夹
6. 点 **检测连接 / 获取模型**。连接地址、模型和 API Key 会自动保存；之后无需每次重新填写。

## 使用要求

- DSH `0.3.0-rc.1` 或更新版本。
- 一个兼容 OpenAI Images API 的 new-api 服务：需要支持 `/images/generations`，如果要改图还需要 `/images/edits`。
- 视频功能需要该站点支持 `muse-video-2.0` 的异步 `/v1/videos` 接口（或所用视频模型）；TTS 配音需要 `/v1/audio/speech`，不可用时可以上传已有音频。旁白与角色需要不同情绪/语气时，请使用支持 `instructions` 字段的 TTS 模型（如 `gpt-4o-mini-tts`）并为每个角色选择不同音色（`tts-1` 等旧模型可能不支持 `instructions`，只能区分音色与语速）。
- 随插件依赖会提供 FFmpeg/FFprobe 二进制，无需单独安装；如使用其他平台/路径，可在设置里指定。
- 生成和修改会向该服务发送提示词和图片；插件只把 API Key 发送给设置中配置的同一来源。

## 更新

- 固定提交安装后，在 **设置 → 图片 → 插件更新** 里点 **检查更新**，再点升级。
- 升级由 DSH 插件管理器执行；如果提示需要重启，按提示重启/刷新。
- 从本地目录、分支、tag 或压缩包安装的副本不支持设置页一键升级，需要重新按固定提交安装。
- 检查更新与实际安装状态都以 DSH 插件管理器里记录的**已安装版本**为准：如果页面显示的运行版本较旧（例如从外部安装或刚更新完还没刷新），设置页会同时标出已安装版本与当前运行版本，刷新页面或重启 DSH 后生效；此时不会再提示升级到已安装的版本，残留的失败记录也会自动更正为已完成。

## 常见问题

- **安装时连不上 GitHub**：这是网络问题，稍后重试，或换一个能访问 `github.com` 与 `api.github.com` 的网络环境。不要用分支安装来绕过它，否则后续更新按钮会不可用。
- **设置页找不到“图片与视频”**：先确认插件已经启用，并整页刷新 DSH（不是只关设置面板）。
- **模型不能改图**：先在设置里点“检测连接 / 获取模型”，确认服务返回的模型支持 `/images/edits`；插件不会在编辑失败时偷偷重新生成一张图。
- **生成视频超时/进度不动**：不要重复提交付费任务；用视频工坊的刷新或 `video_task wait` 继续查询原任务。查询超时、下载失败都不等于生成失败。
- **配音失败**：确认 new-api 已开通 `/v1/audio/speech` 并填写对应模型和音色，或改为上传 MP3/WAV 音频作为配音。如果带“情绪/语气说明”时报 HTTP 400 并提示不支持 `instructions`，请把 TTS 模型改为支持该字段的模型（如 `gpt-4o-mini-tts`），或清空情绪说明仅用不同音色和语速区分旁白与角色。
- **检查更新失败：fetch failed / 无法连接 GitHub**：新版会优先直连 GitHub 发布资产 `releases/latest/download/latest.json`，失败时才回退 API 并显示具体网络原因。仍失败时请检查网络/代理后重试；也可在 DSH 的插件页用 Release 中给出的固定提交地址手动安装。
- **更新到一半中断，重启后插件不见了**：DSH 插件管理器会先移除旧版再安装新版；更新过程中不要关闭或重启 DSH。若安装被取消，在插件页重新添加对应 Release 的固定提交安装地址即可恢复，已生成的图片/视频数据保存在 `$DSH_HOME/data/ph-dsh-image`，不会丢失。
- **图片改了但没出现在对话里**：检查插件的工具权限和会话是否在图片插件启用后新建；老页面需要刷新一次。
