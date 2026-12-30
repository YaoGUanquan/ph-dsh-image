# Image studio

Connect a new-api deployment that exposes the OpenAI-compatible Images API, then generate and refine images inside DeepSeek Harness.

## Setup

Open **Settings → Image & Video** and fill in:

- the service base URL, including its version prefix (for example `https://example.test/v1`);
- the API key, stored in DSH credentials and never returned to the browser;
- the generation model and the edit model (type an ID, or choose one from the dropdown after models are read);
- the output folder where successful results are copied (use **Choose folder** or type a path).

The same page also configures video generation: video service URL (blank reuses the image service; root URLs and `/v1` URLs are both accepted), a separate video API key, the video model (`muse-video-2.0` by default), video output folder, default duration/aspect/resolution, estimated price per second, optional TTS model/voice, and optional FFmpeg/FFprobe paths. Keys stay in DSH credentials and are never returned to the browser. FFmpeg/FFprobe binaries ship through the plugin's cross-platform npm dependencies; environment variables `PH_FFMPEG_PATH`/`PH_FFPROBE_PATH` and the settings path fields override them.

Use **Test connection** to read the service's model list. The list is also loaded automatically when settings open and a saved connection exists. A listed model is not proof that it supports image edits; that is determined when an edit is requested.

Settings are saved automatically: address, model choices and defaults save shortly after editing or when the field loses focus; choosing a folder saves immediately; the API key saves when its field loses focus or after a successful connection test. The **Save settings** button remains available for an explicit save. Reopening settings restores the saved address, model choices, folder and default parameters, and refetches the model list in the background.

## Generate and edit from chat

Ask for a new image. The agent calls `image_generate`; the result appears in the conversation and is saved to the configured folder.

To change an existing image, describe the change. The agent calls `image_edit`, which sends the original image, an optional canvas mask, and the instruction to the edit endpoint. It never silently falls back to generation when editing is unavailable. Every edit creates a new image and keeps the original.

You can refer to a specific image ID, the latest generated image, the image selected on the canvas, or the newest image you uploaded. If a target is ambiguous, the agent is expected to ask rather than guess.

## Canvas

Open **Image canvas** from the composer toolbar. The canvas is a session-scoped page in DSH's right sidebar with:

- pan and zoom across an unbounded board;
- generated, edited, and uploaded images, with edit lineage;
- rectangle, ellipse, and brush annotations whose regions can become an edit mask;
- generation and editing controls, plus a material picker for images already in the session.

Annotations are saved by the browser together with a mask PNG. Only when the checkbox is enabled (or the user explicitly asks the agent to follow the annotations) is that mask submitted. Models may still alter pixels outside a mask; this plugin does not perform local pixel-perfect compositing.

## Saving and failures

The plugin keeps an internal copy of every result and exports a non-overwriting copy to your output folder. If exporting fails, the image remains available in the canvas and history, and the warning is shown.

Image requests are not retried automatically. A timeout, network interruption, or cancellation can happen after the provider has already accepted and billed the request, so check the provider's records before submitting the same request again.

## Video production and editing

Video generation is asynchronous and paid. Open **Video workbench** from the composer toolbar or right sidebar. Every new project creates its own folder under the configured video output folder. The project goes through explicit gates:

1. a novel/story becomes an editable structured script (or the chat agent writes/refines one with `video_project`); saving the script resets downstream approvals and marks existing assets stale;
2. the user explicitly confirms the script (`approve_script`, never automatic);
3. storyboard images are generated per shot and the user explicitly confirms them (`approve_images`);
4. a cost preview is shown; only after explicit user approval does `generate_clips` with `confirmPaid:true` create one paid task per shot;
5. clips finish asynchronously, are downloaded to the project `clips/` folder and assembled on the timeline;
6. rendering with bundled FFmpeg outputs a new MP4 to the project `final/` folder.

Supported generation modes are text-to-video, image-to-video, first/last-frame (`@Image1` first, `@Image2` last), reference-video-to-video, video edit (`video_mode:"edit"`) and extend (`video_mode:"extend"`). Prompts are compiled with concrete cinematography and VFX language (shot size, lens, camera movement, performance, lighting, physically correct particles/fluids/fire/smoke, continuity, exclusions).

A built-in catalog of 30+ VFX and camera-language cases (magic circle, sword aura, lightning, fire/ice/water, particles, explosions, dolly/orbit/bullet time, etc.) lets users keep describing effects in simple words: short `vfx`/`cameraMovement` values are expanded automatically on script save, novel drafts infer matching cases from keywords, and the workbench panel plus `video_project action="vfx_catalog"` / `video_generate vfxPresets` expose the detailed fragments explicitly. Custom descriptions longer than 30 characters are preserved unchanged.

Projects can use a custom folder at creation (otherwise one is created under the configured video output folder); all project subfolders (images, characters, clips, audio, frames, renders, inputs, final) stay inside it. Projects can be renamed or deleted with explicit confirmation. Main-character cards are auto-filled when the story mentions a protagonist, and character reference images supplied from the conversation are copied into the project and used as the source for reference-driven storyboard image editing before video generation. Long videos can be planned to a total duration (e.g. 15s -> 3 x 5s shots); clip generation submits shot tasks concurrently (worker pool of 3) and `wait_clips` downloads them for merging/editing. Each clip's native generated audio is preserved by default and supports `set_clip_audio` volume/mute; TTS `/audio/speech` is optional. The video workbench polls the backend continuously (~1.75s) while visible so main-chat tool edits appear without manual refresh.

The project timeline supports trimming, speed changes, deletion, reordering, inserting/replacing clips, hard-cut or fade-through-color transitions, audio tracks (voice-over/BGM/SFX with start time, volume, loop and fades), script-dialogue subtitle burn-in, and output resolution/aspect/fps. TTS voice-over uses the configured new-api OpenAI-compatible `/v1/audio/speech` endpoint and also requires `confirmPaid:true`; uploaded MP3/WAV/M4A audio is supported as a fallback. FFmpeg 4.x bundled here does not support cross-dissolve/xfade, so only hard cuts and fade-through-black/white are implemented.

The workbench also provides a lightweight visual timeline and frame tools: filmstrip thumbnails, audio waveforms, click/drag playhead, frame stepping, split at playhead, drag trim handles, PNG frame extraction (`video.project.extractFrame`) and a single-clip preview player. Browser preview shows the active clip's picture and original audio; transitions, mixed external/TTS audio and burned subtitles are produced by FFmpeg on render. A full FreeCut/OpenCut-style WebGPU compositor is not embedded.

Video task creation is never automatically retried: each request record is persisted before submission and the provider task ID immediately after success. Polling failures preserve the task ID and retry the same task; download failures retry the same task; only an explicit provider `failed` status stops polling. If the host stops before a task ID is returned, the record becomes `create_unknown` and is not resubmitted. See [VIDEO.md](VIDEO.md) for the full workflow, operations, material limits, cost formula and limitations.

## Updates and compatibility

The settings page checks for releases in `YaoGUanquan/ph-dsh-image`. It first reads the public `releases/latest/download/latest.json` asset (not subject to the unauthenticated GitHub API rate limit) and falls back to `api.github.com` only when that fails; network errors now include the underlying cause instead of a bare `fetch failed`. When the plugin is installed from a pinned GitHub commit or a registry package, the upgrade button asks DSH's plugin manager to update it; the plugin never replaces its own files or approves install scripts. Local-directory installs cannot be updated in place and are explained in the page.

The plugin uses public DSH extension surfaces and closes optional entry points that are unavailable. Its `engines.dsh` range has no upper bound by default; the settings page warns when the running DSH version is not listed as tested. If a future DSH release prevents the plugin from loading at all, recover through DSH's Plugins page.
