# 视频生成与剪辑（视频工坊）

视频功能使用 new-api 的异步视频接口，默认模型 `muse-video-2.0`。视频生成是付费操作，插件会把“脚本确认 → 图片确认 → 费用确认 → 分段生成 → 拼接出片”拆成显式阶段，任何阶段都不会替用户默认批准。

## 1. 设置

打开 **设置 → 图片与视频**。图片部分保持原有配置；新增：

| 配置 | 说明 |
|---|---|
| 视频服务地址 | 可填站点根地址 `https://api.example.com` 或带版本前缀的 `https://api.example.com/v1`，插件会规范化到 `/v1`。留空则沿用图片服务地址。 |
| 视频 API Key | 单独保存到 DSH 凭据服务；同一主机下也可沿用图片 API Key。密钥不会回传到浏览器、日志或任务文件。 |
| 视频模型 | 默认 `muse-video-2.0`。 |
| 视频输出文件夹 | 每个新视频项目会在该文件夹下创建独立项目文件夹；普通单条生成也输出到这里。 |
| 默认时长 / 画幅 / 清晰度 | 默认 6 秒、16:9、1080p；接口允许 4–30 秒整数。 |
| 每秒单价 | 仅用于费用预估，默认 0.15 美元/秒；实际以 new-api 账单为准。 |
| TTS 配音模型 / 音色 | 用于可选的 `/audio/speech` 配音，默认 `tts-1` / `alloy`。 |
| FFmpeg / FFprobe 路径 | 留空使用随插件依赖分发的二进制；也可用环境变量 `PH_FFMPEG_PATH`、`PH_FFPROBE_PATH` 覆盖。若所用平台（例如部分 Apple Silicon 环境）没有对应的随包二进制，请填写本机已安装的 FFmpeg/FFprobe 可执行文件路径。 |

注意：

- 视频调用固定使用 `POST /v1/videos`、`GET /v1/videos/{id}` 和 `GET /v1/videos/{id}/content`，不使用 `/v1/chat/completions`。
- 只发送接口文档列出的字段：`model`、`prompt`、`duration`、`aspect_ratio`、`resolution`、`images`、`videos`、`audios`、`video_mode`。不会发送 `seed`、`fps`、`negative_prompt`、`first_frame_url`、`last_frame_url` 等未确认参数。
- 本地图片、参考视频和音频通过 `multipart/form-data` 上传（单文件 ≤ 40 MiB，合计 ≤ 100 MiB；接口上限：图片 20、视频 5、音频 5、合计 30）。远程素材使用可直接访问的 HTTP(S) 链接。
- 素材引用顺序：远程素材先按 `images`/`videos`/`audios` 各自顺序排列，随后是随请求上传的本地文件；首尾帧本地文件依次为 `@Image1` 首帧、`@Image2` 尾帧。

## 2. 两种工作方式

### 对话方式（推荐从小说开始）

在对话里直接说“把这段小说做成 6 个镜头的视频，先给我脚本”，或把小说发给助手。助手会：

1. 调用 `video_project action="create"`（可传 `folder` 自定义项目文件夹；不传则在视频输出文件夹中创建**新的项目文件夹**）并生成可编辑草稿。可传 `targetDuration`（4–900 秒）让长视频自动拆成多段 4–30 秒的镜头，例如 15 秒 → 3 个 5 秒镜头。内置规则会把段落拆成场景、句子拆成镜头，提取引号对白，并补全镜头语言、光影、特效和声音字段。
2. 助手可以基于故事内容润色脚本，调用 `save_script` 保存。结构化脚本字段包括：
   - 风格：`visualStyle`、`colorPalette`、`lighting`、`lens`、`film`、`aspectRatio`、`resolution`、`negative`、`continuity`；
   - 角色：`characters[].name/description/wardrobe`；
   - 场景：`scenes[].title/location/timeOfDay/summary/shots[]`；
   - 镜头：`title`、`summary`、`duration`（4–30 秒）、`shotSize`、`cameraMovement`、`lens`、`subjectAction`、`performance`、`lighting`、`vfx`、`sound`、`dialogue`、`transition`、`imagePrompt`、`videoPrompt`。
3. 把脚本给用户确认；只有用户明确同意后才调用 `approve_script`。
4. 调用 `generate_images` 为每个镜头生成分镜图；完成后请用户查看并明确确认，再调用 `approve_images`。
5. 调用 `preview_clips` 展示每个镜头的时长、模式和预估费用。只有用户明确批准这笔付费后，才调用 `generate_clips` 并传 `confirmPaid=true`。
6. 调用 `wait_clips` 等待并下载全部片段；片段保存到项目 `clips/` 并自动按脚本顺序进入时间线。
7. 调用 `render` 用内置 FFmpeg 拼接、混音、烧录字幕，输出到项目 `final/`。

当供应商明确返回 `failed` 时，插件会自动重新提交该失败镜头，默认最多自动重试 2 次（`autoRetries` 可配置 0–5），任务记录会标记“自动重试 2/3”等进度；等待中的操作人无需手动点击，成功镜头和正在生成/结果未知的镜头不会被重提。内容审核/权限/额度等不适合重试的错误不会自动重提。自动重试次数用尽后才会在界面保留失败状态，此时才需要人工确认后点击“重试失败镜头”（或在主对话用 `generate_clips` 传 `shotIds:[失败镜头ID]`）。

### 动态保证（拒绝“一张静态图 + 声音”）

- 所有视频提示词（镜头脚本编译的 `videoPrompt`、对话中手改的提示词、独立 `video_generate`）都会自动追加【运动硬性要求】：主体必须有连续动作/姿态/表情变化，镜头、背景、光影或粒子至少一层持续运动；即使固定机位，主体和背景也必须运动。明确禁止静态图片、幻灯片、定格照片、有声配图。
- 每个片段下载后会由内置 FFmpeg 做运动检测（4fps 下采样帧差）。如果整段几乎不动（判定为静态图片加音轨），该片段不会进入项目素材或时间线：任务以 `video_static_output` 标记失败，并在自动重试次数内自动用带【动态重试·必须明显运动】的强化提示词重新提交；重试耗尽后镜头保持失败，可在工坊点击“重试失败镜头”或用 `generate_clips` 手动重试。
- 独立 `video_generate` 的成片同样会做运动检测；检测到静态画面会直接标记失败并说明原因，不会把它当作可交付成片。`autoRetries` 同时适用于供应商失败与静止画面两种情况，不支持自动重试的错误码（内容审核/权限等）仍不会重试。

### 画风与人物一致性（跨分镜 / 跨视频）

- 脚本请使用一套统一的全局 `style.visualStyle`；不要在不同镜头的提示词里分别写“写实摄影”“二次元”“3D”等互相冲突的画风。若全局画风本身是刻意混搭（如写实场景 + 二次元角色），项目会给出“一致性提醒”，提示必须让所有镜头共用同一组角色参考图和同一画风锁定。
- 每个角色（主角、配角）都应有自己的参考图：先 `image_generate` / `image_edit` 生成角色设定图，再用 `video_project action="add_character"` 传 `referenceAssetId`（或上传到项目后传 `referenceMediaId`）绑定。缺少参考图的角色会在项目 `warnings` 和工具输出里明确提示“尚未绑定参考图”；新增角色不会自动借用其他角色的参考图。
- `generate_images` 在提交给图片模型前，会自动给每个镜头的提示词（包括手改的 `imagePrompt`）追加【全局画风锁定】和该镜头实际出现角色的【角色一致性锁定】：统一线条、上色、材质与人物比例，禁止镜头间切换写实/二次元/3D/水彩等画风，禁止换脸、换装、变形或增减角色。
- 参考图按镜头自动组合：每个镜头自动带上本镜头相关角色的参考图；调用 `generate_images` 时传入的 `referenceMediaId` 现在是**额外参考**（例如商品图），不再覆盖角色参考。多张参考图会由内置 FFmpeg 横向拼成一张参考设定板并缓存，组图指令会说明每张图从左到右对应的角色/商品，避免只能送一张参考图时丢失角色设定。`useReference:false` 会退回纯文生图、失去角色/画风参考，默认不建议使用。
- 视频片段生成同样会追加【全局画风锁定】【角色一致性锁定】和【运动硬性要求】，并以该镜头分镜图作为 `@Image1` 首帧，避免每个视频片段重新抽到不同画风或不同长相的角色。修改角色参考或画风后请重新编译提示词并重新生成/确认受影响的图片，再生成视频。

### 场景一致性与场景切换

- 每个场景的 `title` / `location` / `timeOfDay` / `summary` 会写入该场景内每个镜头的图片与视频提示词，并追加【场景一致性锁定】：同一场景内所有镜头保持同一地点、建筑结构、家具与道具位置、时间光线、天气、配色与空间朝向；不会在同一场景内改换房间、陈设或昼夜。切换场景时只使用当前场景元素，禁止把上一场景的布置或道具混入新场景。
- 生成视频时以该镜头自己的分镜图（`@Image1`）为唯一首帧依据，场景内的空间/光线连续性与分镜阶段一致；同一场景的多个镜头共享同一画风、角色与场景锁定，切到新场景时通过新的场景描述与对应分镜图切换。
- **按场景成片，不为凑 5 秒硬切**：默认一个场景规划为一个完整镜头（可按时长公式适当加长到 4–30 秒，例如 25 秒的场景直接生成一条 25 秒视频），场景之间再拼接；`targetDuration` 会按场景/镜头内容长度把总时长按比例分配（每镜 4–30 秒，总和精确等于目标时长），不再把每个场景一刀切成相同 5 秒。只有在场景内容超过 30 秒、无法放进单条视频时，才拆出显式续接镜头：`continuationOf` 指向上一个镜头，标题标记“（续）”，视频提示词要求承接上一镜头的动作方向、人物位置、镜头运动、构图与光线继续完成剩余动作，上一镜头提示词则要求在动作进行中交接；从镜头到其续接镜头的边界强制使用无缝硬切，不叠加溶解，避免打断连续动作。首尾帧模式默认不开启：不同场景/不同镜头共用首尾帧容易让模型在两个无关关键帧间变形；需要更强续接控制时，可手动对续接镜头使用 `first_last` 并指定上一段末帧/当前分镜作为首尾帧。
- 真正的镜头/场景切换才使用 `shot.transition` 转场：`硬切`/`cut` 为硬切；`溶解`、`叠化`、`交叉`、`淡入淡出`、`dissolve`、`cross` 使用**真正的交叉溶解**（相邻片段按转场时长重叠，前片段继续播放、后片段以 alpha 渐显覆盖，音频也做 acrossfade 交叉淡化；可用 `溶解 0.6s` 指定时长，默认 0.5 秒，并限制在相邻片段各自时长的一半以内）；`黑场`、`白场`、`经纯色`、`fade`、`flash`、`dip` 仍映射为经纯色淡入淡出（包含“白”/`white` 用白场，否则黑场）。渲染时逐边界应用这些转场。
- 若在时间线里手动点击“应用转场”设置全局转场，会用全局设置覆盖全部镜头边界（`edit.transitionCustomized=true`）；点击“按脚本转场”或执行 `edit` 操作 `{op:"set_transition", useScript:true}` 可恢复按脚本各镜头 `transition` 渲染。工作台“转场类型”支持 `dissolve`（交叉溶解，推荐）、`fade`（纯色淡入淡出）与 `none`（硬切）。自动拆出的脚本会把每个场景的最后一个镜头默认设为 `溶解 0.5s`，让真实场景切换更柔和。

### 主角、参考图与分镜生成

- 当原文/标题提到“主角 / 角色 / 人物 / 男主 / 女主 / 主角团”，或通过 `characterAssetIds`（对话中由 `image_assets` 获取的图片 ID）传入角色参考图时，创建项目会自动填充“主角”角色卡片，并把参考图复制到项目 `images/characters/`。
- 对话中要把某张角色图绑定为主角：`video_project action="add_character"`，传 `characterName`、`characterDescription`、`referenceAssetId`（对话图片素材 ID）或 `referenceMediaId`（项目内图片素材 ID）。也可以随时更新已有角色。
- 已绑定角色参考图时，`generate_images` **默认走图片编辑/生成参考流程**：把角色参考图作为参考来源，调用图片编辑模型按每个镜头的 `imagePrompt` 重新构图并生成一张完整分镜关键帧；避免直接保留参考图中的拼图/白底设定页版式。传 `useReference:false` 可改为纯文生图。生成的分镜图确认后，会作为视频生成的 `@Image1` 首帧。
- `save_script` 可继续携带 `characters[]`；角色描述/服装会写入分镜提示词，参考图绑定会在保存脚本时保留。

### 项目文件夹、重命名与删除

- 每个项目默认在“视频输出文件夹”下创建独立文件夹；`create` 传入 `folder`（支持 `~`）可使用自定义路径。项目内的分镜图、角色参考图、生成片段、音频、抽帧和成片分别保存在 `images/`、`clips/`、`audio/`、`frames/`、`final/` 等子目录，全部位于该项目文件夹内。
- `video_project action="rename"` 可修改项目名称；自动创建的项目文件夹会同步改名（自定义文件夹只改项目名称）。
- `video_project action="delete"` 需要显式 `confirmDelete:true`；默认 `deleteFiles:true` 会清理项目文件（自动创建的文件夹整体删除，自定义文件夹只清理本插件管理的子目录，保留用户其他文件）；`deleteFiles:false` 只删除工程记录。仍有进行中的视频任务时拒绝删除。

脚本提示词采用“资深特效师/摄影指导”能直接执行的写法：精确景别、镜头焦段、运动方式、表演节奏、主光/轮廓光/体积光、物理正确的粒子/流体/烟火/破碎、次级运动、运动模糊、连续性约束，以及“无字幕/水印/logo/分屏”等排除项。视频提示词编译器支持以下模式：

| 模式 | 接口素材 | 说明 |
|---|---|---|
| `text_to_video` | 无 | 纯文本生成。 |
| `image_to_video` | `images` | 分镜图作为 `@Image1` 首帧/主关键帧。 |
| `first_last` | 两张 `images` | `@Image1` 首帧、`@Image2` 尾帧；项目模式下需要为镜头选择尾帧图片素材。 |
| `reference` | `videos`（可加 `images`/`audios`） | 借鉴参考视频的运镜、节奏和氛围生成新画面，不直接复制原视频主体。 |
| `edit` | `videos` + `video_mode:"edit"` | 对参考视频做定向修改，保持主体/动作/镜头。 |
| `extend` | `videos` + `video_mode:"extend"` | 从参考视频最后一个镜头继续拍摄；需要更长成片时用 FFmpeg 拼接原片与续拍片段。 |

`imagePrompt` / `videoPrompt` 都可以在脚本中手工覆盖；调用 `compile_prompts` 会按结构化字段重写它们并重置确认状态。修改脚本后，旧的图片/片段会标记为“已过期”，图片与视频确认都会被重置，需要重新生成并确认。

### 内置特效与镜头语言案例库

用户通常只会说“加个魔法阵”“要一道剑气”“镜头高级一点”。插件内置了 30+ 条资深特效师级别的案例（`src/host/video-vfx.js`），覆盖：

- **魔法与能量**：魔法阵、剑气、雷电/雷劫、能量护盾、能量光束、治愈光粒、黑雾腐蚀、空间裂隙、灵体召唤、赤色能量；
- **自然与元素**：火球/烈焰、冰霜/冰晶、水花/海浪、暴雨、风雪；
- **冲击与破坏**：爆炸/冲击波、碎裂/尘雾；
- **氛围与粒子**：金色粒子/星尘、花瓣/蝴蝶、体积雾/丁达尔光、水墨/烟雾、全息投影；
- **镜头语言**：缓推、拉远、环绕、升降、移镜跟拍、手持、希区柯克变焦、子弹时间、低角度仰拍、高角度俯拍、过肩、主观视角、焦点转移、微距、固定机位、荷兰角、摇镜/俯仰、大全景。

每条案例包含：简单说法关键词、给用户看的简短说明、完整 `vfx` 描述（含粒子/体积光/流体/破碎/光照/遮挡/运动模糊/物理连续性等）、建议运镜和示例提示词。使用方式：

1. **自动展开**：脚本镜头里只写 `vfx: "魔法阵"`、`vfx: "剑气"`、`cameraMovement: "环绕"`、`cameraMovement: "推镜头"` 这类短词，保存脚本时自动展开成完整描述；小说自动拆脚本时也会根据原文关键词（魔法阵/剑气/雷电/火/冰/雨/雪/爆炸等）自动命中案例。超过 30 字的自定义描述保持原样，不会被覆盖。
2. **工坊预设库**：在“视频工坊”的特效与镜头预设库面板中选择分类、案例和目标镜头，一键写入该镜头的 `vfx` 或 `cameraMovement`，再保存脚本。
3. **对话调用**：助手可调用 `video_project action="vfx_catalog"`（支持 `query` / `category`）查询案例，把详细描述写入脚本；独立生成 `video_generate` 可传 `vfxPresets` / `cameraPresets`（如 `["magic-circle"]`、`["push-in","bullet-time"]`），短提示词也会自动匹配预设并追加完整描述。无效或分类不匹配的预设 ID 会直接报 `INVALID_VFX_PRESET`，不会静默忽略。

### 侧栏“视频工坊”

在对话输入框右侧点 **视频工坊**，可以：

- 新建项目（可自定义项目文件夹与目标总时长），切换已有项目；已有项目可改名、删除、按新总时长重新拆分镜头；
- 可视化编辑脚本（风格、角色、场景、镜头字段与提示词），保存、重编译、确认脚本；
- 生成/重生成分镜图（默认使用角色/参考图驱动图片编辑生成），确认分镜图，上传图片替换分镜；
- 自动显示并编辑“主角/角色”设定与参考图；
- 选择生成模式（图生视频/文生视频/首尾帧/视频参考/视频编辑/视频续拍），选择尾帧图片或参考视频，查看费用预估后确认生成；
- 查看段任务进度、下载错误与重试；
- **可视化时间线**：视频片段按实际时长排布，带缩略图胶片条、音频波形、时间刻度与播放头；支持点击/拖动定位、逐帧步进、在播放头处分割、拖动裁剪手柄、抽取当前帧为 PNG；
- 编辑时间线（裁剪、变速、删除、上下移动、插入上传视频、转场）、调整片段原声音量/静音、调整音轨、可选 TTS 配音、烧录脚本对白字幕、渲染成片；
- 播放和打开最终 MP4，查看项目文件夹与最近成片路径。
- 工作台内的分镜图、角色参考图、项目素材、视频片段、抽帧和成片统一使用**内置预览弹层**查看（支持关闭/返回、Esc 或点击遮罩关闭、下载文件），不再跳转 DSH 的通用内容查看器；查看或播放时不会丢失当前项目与编辑状态。

工作台会持续与后端同步（约每 2 秒），在对话中调用 `video_project` 修改脚本、角色、图片、片段或时间线后，无需手动刷新即可看到变化；切换项目或离开页面不会丢失任务记录。

项目列表支持在多个项目之间切换：点击项目或右侧“继续执行”即可把该项目设为当前项目并继续它的脚本/分镜/视频任务；切换时只停止当前浏览器里的预览播放，不会取消其他项目已经在后台提交的视频任务，切回原项目会自动重新同步进度并下载结果。当前项目显示“继续执行中”，也可以随时重命名或删除项目。

## 3. 独立对话工具

### `video_generate`

支持文生视频、图生视频、多图参考、视频参考（借鉴视频生成视频）、首尾帧、视频编辑、视频续拍。参数包括：

- `prompt`、`mode`、`duration`、`aspectRatio`、`resolution`；
- `imageUrls` / `videoUrls` / `audioUrls`（远程素材）与 `imageAssetIds`（当前会话由插件生成的图片素材）；
- `imagePaths` / `videoPaths` / `audioPaths`（用户明确提供的本地素材路径）；
- `firstFrame` + `lastFrame`（URL）或 `firstFrameAssetId` + `lastFrameAssetId`（本地图片素材）；
- `confirmPaid`、`preview`、`wait`、`timeoutSeconds`、`parentTaskId`。

不传 `confirmPaid:true` 或传 `preview:true` 时，只编译提示词、列出素材数量并返回费用预估，不调用创建接口。创建任务成功后立即保存供应商任务 ID 与参数；`video_task` 用 `status` / `wait` 恢复查询和下载。查询超时、限流或网络错误只重试**查询/下载原任务**，不会重复创建付费任务；`failed` 时停止轮询并报告上游错误。

### `video_project`

负责项目化流程与剪辑。常用动作：

- `create` / `list` / `get` / `rename` / `delete`；
- `save_script` / `set_duration` / `compile_prompts` / `approve_script`；
- `generate_images` / `approve_images` / `set_shot_image` / `add_character`；
- `preview_clips` / `generate_clips` / `wait_clips`；
- `extract_frame` / `timeline_assets`：抽帧并保存为项目 `frames/` 下的 PNG；按需生成时间线缩略图和音频波形图；
- `upload_media` / `voiceover`；
- `edit` / `render`。

`edit` 接受操作列表，可一次应用多个修改（默认立即渲染，传 `render:false` 只改时间线）：

| 操作 | 参数 |
|---|---|
| 裁剪 | `{op:"trim", clipId, start, duration}`；`duration:null` 表示到素材结尾；`start`/`duration` 按素材原始时间计算。 |
| 分割 | `{op:"split_clip", clipId, at}`；`at` 是片段内部按成片时间计算的偏移（秒，已考虑变速），在时间线上插入第二个片段。 |
| 变速 | `{op:"speed", clipId, rate}`，`0.25–4`。 |
| 片段原声 | `{op:"set_clip_audio", clipId, volume, muted}`；`volume` 0–4，`muted:true` 静音。视频片段自带原声默认保留。 |
| 删除片段 | `{op:"remove_clip", clipId}`。 |
| 重排 | `{op:"reorder_clips", clipIds:[...]}`，必须给出当前时间线全部片段 ID。 |
| 插入/替换 | `{op:"add_clip", mediaId, insertAt?}`、`{op:"replace_clip", clipId, mediaId}`。 |
| 重建时间线 | `{op:"reset_timeline"}`，按脚本顺序使用已就绪的镜头片段。 |
| 转场 | `{op:"set_transition", type:"none"|"fade", duration, color:"black"|"white"}`。 |
| 音轨 | `add_audio {mediaId, kind:"voiceover"|"bgm"|"sfx", start, volume, loop}`、`update_audio {trackId, ...}`、`remove_audio {trackId}`。 |
| 字幕 | `set_subtitles {cues:[{start,end,text}]}`、`{fromScript:true}`（按镜头对白与时间线生成字幕）、`{enabled:false}`。 |
| 输出 | `set_output {resolution, aspectRatio, fps, width, height}`。 |

转场目前支持硬切和“经由纯色淡入淡出”（`fade` + `black`/`white`）；随包 FFmpeg 4.x 不包含 `xfade`，因此不支持叠化/擦除等交叉转场。所有片段会按目标画幅等比缩放并补黑边（letterbox），不会裁掉画面；输出 H.264 + AAC MP4。

## 3.1 抽帧、缩略图与时间线预览

- `extract_frame`：传 `clipId` 和 `at`（片段内成片时间秒数），或传 `mediaId` 和 `time`（源文件绝对时间秒数），使用随包 FFmpeg 精确导出一帧 PNG，保存到项目 `frames/`，并在 `project.media` 中生成 `role:"frame"` 的记录（带 `sourceTime`、`width`、`height`、`url`）。
- `timeline_assets`：为所有视频片段生成胶片条缩略图，为有声片段和音轨生成音频波形图，保存在 `frames/thumbs/`、`frames/wave/`，并写入 `project.thumbnails`、`project.waveforms`。重复调用会复用已生成资源，`force:true` 强制重建。
- `publicProject.timeline` 提供已计算的成片时间线视图：`clips[]`（`offset`、`duration`、`speed`、`sourceStart`、`sourceDuration`、`url`、`thumbnailUrls`、`waveformUrl` 等）、`audioTracks[]`、总 `duration`、`fps`、画面尺寸。
- 侧栏预览播放器按播放头切换当前片段的 `<video>` 并显示其原声，支持播放/暂停、±1 帧、±1 秒和逐帧步进后抽帧。**浏览器实时预览只保证当前片段画面与原声**；转场淡入淡出、外挂音轨混音、TTS 配音和烧录字幕在点击渲染后由 FFmpeg 合成，最终成片以渲染结果为准。

### 配音

- `voiceover` 调用 new-api 的 OpenAI 兼容 `POST /v1/audio/speech`（`model`、`voice`、`input`、`response_format:"mp3"`），保存到项目 `audio/` 并自动添加为 `voiceover` 音轨。该请求可能产生费用，必须显式传 `confirmPaid=true`；如果服务未开通 TTS 或模型/音色不存在，会返回上游错误并提示改用上传音频。
- 也可以在工作台或 `upload_media` 上传已有 MP3/WAV/M4A 等音频，再用 `edit/add_audio` 作为配音、背景音乐或音效，支持起始时间、音量、循环与淡入淡出。
- **TTS 是可选的附加音轨，不是视频生成的必需步骤**：视频片段可能自带对白/环境声，渲染管线默认保留并支持调音量/静音；只有需要额外旁白/配音时才调用 `/audio/speech`（产生额外的 new-api 费用）或上传音频。
- 混音使用加性混合（保留视频原声），不会把原声和配音自动减半；请在必要时调整各音轨音量避免削波。

### 关于“视频付费”

界面里的费用确认指的是：调用你配置的 **new-api 视频/TTS 接口**会按用量计费，**不是插件收费**。视频片段按镜头时长估算（默认 $0.15/秒，实际以 new-api 账单为准）；TTS 费用由 new-api 的 `/audio/speech` 模型定价决定。点击确认按钮只会提交已展示的生成请求，不会自动续费或重复创建任务。长视频的多个镜头会并行提交生成任务，全部下载完成后再按时间线合并、剪辑和渲染。

## 4. 任务、恢复与费用

- 每个项目的内部记录在 `$DSH_HOME/data/ph-dsh-image/video-projects/<项目ID>.json`；同时把 `project.json`、`script.json` 写到项目文件夹，便于查看。成片、分镜图、片段、音频分别在项目文件夹的 `final/`、`images/`、`clips/`、`audio/`、`inputs/`。
- 每次重新生成或重新渲染都写新文件，不覆盖旧成片。
- 创建视频任务前会先把请求记录（状态 `creating`）落盘，创建成功立即写入供应商任务 ID。若宿主在返回任务 ID 前退出，记录标记为 `create_unknown`，不会自动重提，避免重复扣费。
- 视频查询失败不会把任务标记为失败；界面/工具会保留任务 ID 继续查询原任务。上游明确返回 `failed` 时才停止并报告错误。
- 下载失败不会重新生成；会对原任务重试下载并校验文件类型、大小和可播放性（FFprobe）。供应商成片通常只保留 48 小时，生成完成后应尽快下载。
- 费用预估按 `时长 × 设置中的每秒单价` 计算，默认 `$0.15/秒`：4 秒约 `$0.60`、6 秒约 `$0.90`、10 秒约 `$1.50`。实际价格以 new-api 为准。TTS 配音费用未在本插件内估算。

## 5. 测试边界

仓库测试使用本地模拟 new-api 服务与随包 FFmpeg 验证接口请求、确认环节、异步轮询、下载、剪辑、混音、字幕和恢复逻辑；**没有在测试中调用真实付费接口**。真实 `muse-video-2.0` 的生成质量、具体计费以及中转站 `/audio/speech` 是否可用，需要在用户授权后用真实密钥验证。
