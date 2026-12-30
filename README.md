# ph-dsh-image

A DeepSeek Harness plugin for image generation/editing and scripted multi-shot video production through a user-configured new-api service. It includes a native infinite image canvas and a video workbench in DSH's right sidebar, plus bundled FFmpeg-based trimming, stitching, audio mixing, dubbing and subtitles.

## Install

Install from a pinned commit so the in-settings updater can use DSH's plugin manager:

```
github:YaoGUanquan/ph-dsh-image#<full-commit-sha>
```

For local development, add this directory as a plugin from DSH. A local directory install works but cannot be updated in place through the settings button.

See [docs/INSTALL.md](docs/INSTALL.md) for a shareable install prompt, the Plugins page steps, and troubleshooting.

No build or install script is required: the runtime files are plain ESM and the client module is shipped as-is. FFmpeg/FFprobe binaries are supplied by the cross-platform npm dependencies `@ffmpeg-installer/ffmpeg` and `@ffprobe-installer/ffprobe`.

## Configure

Open **Settings → Image & Video**:

1. Set the new-api base URL including the version prefix, such as `https://your-service.example/v1`.
2. Enter the API key for that service. It is kept in DSH credentials, not plugin data.
3. Choose generation and edit model IDs. Use **Test connection** to populate model suggestions from `/models`.
4. Choose the output folder.

For video, also configure the video service URL (root or `/v1`; blank reuses the image service), video API key, model (`muse-video-2.0` by default), video output folder, default duration/aspect/resolution, optional TTS model/voice, and optional FFmpeg paths. See [docs/VIDEO.md](docs/VIDEO.md) for the full workflow, modes, costs and limits.

Settings save automatically (including the model selection and the API key when its field loses focus), and reopening the page restores those saved values.

See [docs/DETAIL.md](docs/DETAIL.md) for behavior, limitations, and recovery details.

## Chat tools

- `image_generate` creates new images and saves them to the configured folder.
- `image_edit` edits an existing image using the Images edits endpoint and an optional canvas mask. It never falls back to regeneration.
- `image_assets` lists session images and the current canvas selection.
- `video_generate` generates a standalone video (text-to-video, image-to-video, first/last-frame, reference-video-to-video, edit, extend) and always previews cost before a paid call.
- `video_task` lists, queries or waits for standalone async video tasks and downloads the same task without recreating it.
- `video_project` drives a staged project (new folder per project): editable novel-to-script draft, explicit approvals, storyboard images, cost-confirmed per-shot clip generation, timeline edits, TTS/uploaded voice-over, subtitles and FFmpeg rendering.
- The video workbench includes a lightweight visual timeline: filmstrip thumbnails, audio waveforms, click/drag playhead, frame stepping, split at playhead, drag trim handles, PNG frame extraction, and a single-clip preview player. A full multi-track compositing preview is not claimed; transitions, mixed audio and burned subtitles are applied by FFmpeg at render time.
- A built-in 30+ entry VFX and camera-language catalog (magic circle, sword aura, lightning, fire/ice/water, particles, explosions, camera moves) expands simple user wording into detailed senior-VFX prompts automatically; the workbench panel and `vfx_catalog` / `vfxPresets` parameters expose the cases explicitly.
- Projects support custom folders, live workbench sync from chat edits, automatic main-character/reference-image binding, reference-driven storyboard image editing, long-video shot splitting with parallel clip generation, project rename/delete, and per-clip native-audio volume/mute controls; TTS is an optional extra voice-over track, not a requirement.
- Video prompts always require continuous motion, and every downloaded clip is checked with FFmpeg for frame-to-frame motion; a nearly still result (a static image with an audio track) is rejected and auto-retried with a stronger motion prompt within `autoRetries` (standalone generation marks it failed instead of delivering it).
- Art-style and character consistency: write one unified global style and bind a reference image to every character; storyboard generation appends global style and per-shot character locks, attaches each shot's relevant character references plus explicit extra references (composing multiple references into one reference sheet), and raises explicit warnings for characters without a reference; video prompts carry the same locks.
- Scene consistency and segmentation: each scene's title/location/timeOfDay/summary is locked into every shot prompt in that scene (same layout, props, time, weather and lighting; no previous-scene leakage); scene-first planning generates one complete clip per scene by default (lengthened up to 30s, e.g. a 25s scene becomes one 25s video) and concatenates scenes; targetDuration distributes 4–30s per shot proportionally to content instead of forcing equal 5s chunks, and only scenes longer than 30s create explicit `continuationOf` shots that complete the remaining action and join by seamless hard cut. Real shot/scene changes support true cross-dissolve (`dissolve`, with audio crossfade), solid-color `fade`, and hard cut per shot `transition`, overridable by the workbench global transition or restored to script transitions. First/last-frame mode is not forced globally (unrelated scenes would morph between unrelated keyframes); use `first_last` manually on continuation shots when stronger chain control is needed.

## Data

Internal, versioned records and immutable images live under `$DSH_HOME/data/ph-dsh-image` (default `~/.dsh/data/ph-dsh-image`), including `video-projects/` records and `video-tasks.json`. Temporary cache lives under `$DSH_HOME/cache/ph-dsh-image`. Results are also exported to the configured image/video output folders; exports never overwrite an existing file. Each video project stores `project.json`, `script.json`, `images/`, `clips/`, `audio/`, `inputs/` and `final/` inside its own folder.

## Development

Requires Node 20 or newer.

```
npm test
npm run check
```

Tests use the built-in Node test runner, a local mock Images/Videos/TTS API and the bundled FFmpeg binaries; no real API key, paid generation or external network request is needed.

## Releases

The in-settings update button reads the `latest.json` asset of the repository's latest GitHub release. The release workflow builds that asset from `package.json`, the tagged commit, and the configured tested DSH versions:

1. Update `version` in `package.json` and push the commit.
2. Push a matching tag such as `v0.2.0`.
3. Set repository variables `DSH_TESTED_VERSIONS` (comma-separated) and optionally `DSH_MIN_VERSION` before tagging.

The workflow verifies the tag against the package version, runs tests, generates `latest.json` with the full commit hash, and publishes a GitHub release. The upgrade uses that commit through DSH's plugin manager.
