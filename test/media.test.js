import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analyzeVideoMotion,
  burnSubtitles,
  formatSrt,
  mixAudio,
  probeMedia,
  renderSequence,
  resolveMediaTools,
  runFfmpeg,
} from '../src/host/media.js'

const root = mkdtempSync(join(tmpdir(), 'ph-media-test-'))
const workTmp = join(root, 'engine-temp')

const fixtures = {
  clipA: join(root, 'clip-a.mp4'), // 320x180 testsrc2, 1s, with 440Hz sine audio
  clipB: join(root, 'clip-b.mp4'), // 240x426 blue, 1s, no audio
  redClip: join(root, 'red.mp4'), // 160x90 red, 0.8s, no audio
  greenClip: join(root, 'green.mp4'), // 160x90 green, 0.8s, no audio
  blackClip: join(root, 'black.mp4'), // 320x180 black, 1.5s, with sine audio
  tone: join(root, 'tone-880.m4a'), // 2s 880Hz sine
  audioOnly: join(root, 'audio-only.m4a'), // 1s 660Hz sine, no video
  corrupt: join(root, 'corrupt.mp4'),
}

before(async () => {
  const tools = resolveMediaTools()
  assert.equal(tools.available, true, `bundled FFmpeg is required for media tests: ${tools.error}`)
  mkdirSync(workTmp, { recursive: true })

  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1', '-i', 'testsrc2=size=320x180:rate=30',
    '-f', 'lavfi', '-t', '1', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', '1',
    fixtures.clipA,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1', '-i', 'color=c=blue:size=240x426:rate=30',
    '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an',
    fixtures.clipB,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '0.8', '-i', 'color=c=red:size=160x90:rate=30',
    '-t', '0.8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an',
    fixtures.redClip,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '0.8', '-i', 'color=c=green:size=160x90:rate=30',
    '-t', '0.8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an',
    fixtures.greenClip,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1.5', '-i', 'color=c=black:size=320x180:rate=30',
    '-f', 'lavfi', '-t', '1.5', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', '1.5',
    fixtures.blackClip,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '2', '-i', 'sine=frequency=880:sample_rate=44100',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    fixtures.tone,
  ])
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1', '-i', 'sine=frequency=660:sample_rate=44100',
    '-c:a', 'aac', '-b:a', '96k', '-ac', '2',
    fixtures.audioOnly,
  ])
  writeFileSync(fixtures.corrupt, 'this is definitely not a media file', 'utf8')
})

after(() => {
  rmSync(root, { recursive: true, force: true })
})

/* ----------------------------- helpers ---------------------------------- */

async function extractFrame(videoPath, time, width, height, outFile) {
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-ss', String(time), '-i', videoPath,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
    outFile,
  ])
  const buffer = readFileSync(outFile)
  assert.equal(buffer.length, width * height * 3, `frame at ${time}s should be ${width}x${height}`)
  return buffer
}

function pixelAt(frame, width, x, y) {
  const offset = (y * width + x) * 3
  return [frame[offset], frame[offset + 1], frame[offset + 2]]
}

function meanBrightness(frame) {
  let total = 0
  for (let i = 0; i < frame.length; i += 3) total += frame[i] + frame[i + 1] + frame[i + 2]
  return total / ((frame.length / 3) * 3)
}

function countBrightPixels(frame, threshold = 128) {
  let count = 0
  for (let i = 0; i < frame.length; i += 3) {
    if (Math.max(frame[i], frame[i + 1], frame[i + 2]) > threshold) count++
  }
  return count
}

async function decodeMonoPcm(videoPath, outFile, rate = 8000) {
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', videoPath, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le',
    outFile,
  ])
  return readFileSync(outFile)
}

function rmsRange(pcm, fromSec, toSec, rate = 8000) {
  const start = Math.max(0, Math.floor(fromSec * rate)) * 2
  const end = Math.min(pcm.length, Math.floor(toSec * rate) * 2)
  let sum = 0
  let count = 0
  for (let i = start; i + 1 < end; i += 2) {
    const v = pcm.readInt16LE(i)
    sum += v * v
    count++
  }
  return count > 0 ? Math.sqrt(sum / count) : 0
}

/* ----------------------------- tool discovery --------------------------- */

test('resolveMediaTools locates bundled ffmpeg and ffprobe', () => {
  const tools = resolveMediaTools()
  assert.equal(tools.available, true, tools.error)
  assert.equal(tools.error, '')
  assert.ok(tools.ffmpeg.toLowerCase().includes('ffmpeg'))
  assert.ok(tools.ffprobe.toLowerCase().includes('ffprobe'))
  assert.match(tools.version, /ffmpeg version/i)
  // cached result is equivalent
  assert.deepEqual(resolveMediaTools(), tools)
})

test('resolveMediaTools reports unavailable tools via env override without throwing', () => {
  const previous = process.env.PH_FFMPEG_PATH
  process.env.PH_FFMPEG_PATH = join(root, 'does-not-exist-ffmpeg.exe')
  try {
    const tools = resolveMediaTools()
    assert.equal(tools.available, false)
    assert.match(tools.error, /ffmpeg/)
    assert.match(tools.error, /不存在/)
  } finally {
    if (previous === undefined) delete process.env.PH_FFMPEG_PATH
    else process.env.PH_FFMPEG_PATH = previous
  }
  assert.equal(resolveMediaTools().available, true)
})

/* ----------------------------- SRT -------------------------------------- */

test('formatSrt clamps timings, collapses blank lines and rounds to milliseconds', () => {
  const srt = formatSrt([
    { start: 0, end: 1.5, text: 'Hello\n\n\nWorld' },
    { start: -2, end: -1, text: '   ' },
    { start: 65.25, end: 65.25, text: 'Same time' },
    { start: 3661.001, end: 3662.0004, text: '  Late\r\nline  ' },
  ])
  assert.equal(
    srt,
    [
      '1',
      '00:00:00,000 --> 00:00:01,500',
      'Hello',
      'World',
      '',
      '2',
      '00:01:05,250 --> 00:01:05,251',
      'Same time',
      '',
      '3',
      '01:01:01,001 --> 01:01:02,000',
      'Late',
      'line',
      '',
    ].join('\n'),
  )
  assert.equal(formatSrt([]), '')
  assert.equal(formatSrt([{ start: 2, end: 1, text: 'reversed' }]), '1\n00:00:02,000 --> 00:00:02,001\nreversed\n')
})

test('formatSrt rejects non-array input', () => {
  assert.throws(() => formatSrt('nope'), err => err.code === 'MEDIA_RENDER_FAILED')
})

/* ----------------------------- probe ------------------------------------ */

test('probeMedia reads video, silent video and audio-only files', async () => {
  const a = await probeMedia(fixtures.clipA)
  assert.equal(a.hasVideo, true)
  assert.equal(a.hasAudio, true)
  assert.equal(a.width, 320)
  assert.equal(a.height, 180)
  assert.ok(Math.abs(a.fps - 30) < 0.05, `fps=${a.fps}`)
  assert.equal(a.videoCodec, 'h264')
  assert.equal(a.audioCodec, 'aac')
  assert.ok(Math.abs(a.duration - 1) < 0.08, `duration=${a.duration}`)
  assert.match(a.format, /mp4/)

  const b = await probeMedia(fixtures.clipB)
  assert.equal(b.hasVideo, true)
  assert.equal(b.hasAudio, false)
  assert.equal(b.width, 240)
  assert.equal(b.height, 426)
  assert.equal(b.audioCodec, '')
  assert.ok(Math.abs(b.duration - 1) < 0.08, `duration=${b.duration}`)

  const audio = await probeMedia(fixtures.audioOnly)
  assert.equal(audio.hasVideo, false)
  assert.equal(audio.hasAudio, true)
  assert.equal(audio.width, 0)
  assert.equal(audio.height, 0)
  assert.equal(audio.fps, 0)
  assert.equal(audio.videoCodec, '')
  assert.equal(audio.audioCodec, 'aac')
  assert.ok(Math.abs(audio.duration - 1) < 0.08, `duration=${audio.duration}`)

  await assert.rejects(probeMedia(fixtures.corrupt), err => err.code === 'MEDIA_PROBE_FAILED')
  await assert.rejects(probeMedia(join(root, 'missing.mp4')), err => err.code === 'MEDIA_PROBE_FAILED')
})

/* ----------------------------- renderSequence --------------------------- */

test('renderSequence hard-cuts clips with letterbox padding, silent audio and temp cleanup', async () => {
  const output = join(root, 'sequence-hard.mp4')
  const result = await renderSequence({
    clips: [{ path: fixtures.clipA }, { path: fixtures.clipB }],
    output,
    width: 320,
    height: 180,
    fps: 30,
    tempDir: workTmp,
  })
  assert.equal(result.output, output)
  assert.equal(result.width, 320)
  assert.equal(result.height, 180)
  assert.equal(result.clipDurations.length, 2)
  assert.ok(Math.abs(result.clipDurations[0] - 1) < 0.08, `clip0=${result.clipDurations[0]}`)
  assert.ok(Math.abs(result.clipDurations[1] - 1) < 0.08, `clip1=${result.clipDurations[1]}`)
  assert.ok(Math.abs(result.duration - 2) < 0.15, `duration=${result.duration}`)
  // engine temp subdirs are removed, caller tempDir is kept
  assert.deepEqual(readdirSync(workTmp), [])

  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.videoCodec, 'h264')
  assert.equal(info.audioCodec, 'aac')
  assert.equal(info.width, 320)
  assert.equal(info.height, 180)
  assert.ok(Math.abs(info.fps - 30) < 0.1, `fps=${info.fps}`)

  // second clip (blue portrait) is letterboxed into 320x180: black pillars, blue center
  const frameB = await extractFrame(output, 1.5, 320, 180, join(root, 'frame-b.rgb'))
  const left = pixelAt(frameB, 320, 10, 90)
  assert.ok(left[0] < 24 && left[1] < 24 && left[2] < 24, `left pillar should be black, got ${left}`)
  const right = pixelAt(frameB, 320, 310, 90)
  assert.ok(right[0] < 24 && right[1] < 24 && right[2] < 24, `right pillar should be black, got ${right}`)
  const center = pixelAt(frameB, 320, 160, 90)
  assert.ok(center[2] > 150 && center[0] < 90, `center should be blue, got ${center}`)
})

test('renderSequence fade-through-color, trim and speed', async () => {
  const fadeOut = join(root, 'sequence-fade.mp4')
  const fade = await renderSequence({
    clips: [{ path: fixtures.redClip }, { path: fixtures.greenClip }],
    output: fadeOut,
    width: 160,
    height: 90,
    fps: 30,
    transition: { type: 'fade', duration: 0.3, color: 'white' },
    tempDir: workTmp,
  })
  assert.equal(fade.clipDurations.length, 2)
  for (const d of fade.clipDurations) assert.ok(Math.abs(d - 0.8) < 0.08, `clip=${d}`)
  assert.ok(Math.abs(fade.duration - 1.6) < 0.15, `duration=${fade.duration}`)

  // solid red at t=0.2
  const redFrame = await extractFrame(fadeOut, 0.2, 160, 90, join(root, 'frame-red.rgb'))
  const redPixel = pixelAt(redFrame, 160, 80, 45)
  assert.ok(redPixel[0] > 150 && redPixel[1] < 80 && redPixel[2] < 80, `expected red, got ${redPixel}`)
  // near end of first clip the frame has faded through white
  const fadeFrame = await extractFrame(fadeOut, 0.77, 160, 90, join(root, 'frame-fade.rgb'))
  const brightness = meanBrightness(fadeFrame)
  assert.ok(brightness > 180, `fade-out through white should be bright, got ${brightness}`)
  // second clip solid green at t=1.2
  const greenFrame = await extractFrame(fadeOut, 1.2, 160, 90, join(root, 'frame-green.rgb'))
  const greenPixel = pixelAt(greenFrame, 160, 80, 45)
  assert.ok(greenPixel[1] > 120 && greenPixel[0] < 90, `expected green, got ${greenPixel}`)

  // single clip: trim (source seconds) + speed (2x) => 0.3s output, audio kept
  const speedOut = join(root, 'sequence-speed.mp4')
  const speed = await renderSequence({
    clips: [{ path: fixtures.clipA, start: 0.2, duration: 0.6, speed: 2 }],
    output: speedOut,
    width: 320,
    height: 180,
    fps: 30,
    transition: { type: 'fade', duration: 0.2, color: 'white' },
    tempDir: workTmp,
  })
  assert.equal(speed.clipDurations.length, 1)
  assert.ok(Math.abs(speed.clipDurations[0] - 0.3) < 0.08, `clip=${speed.clipDurations[0]}`)
  assert.ok(Math.abs(speed.duration - 0.3) < 0.08, `duration=${speed.duration}`)
  const speedInfo = await probeMedia(speedOut)
  assert.equal(speedInfo.hasVideo, true)
  assert.equal(speedInfo.hasAudio, true)
  assert.deepEqual(readdirSync(workTmp), [])
})

test('renderSequence validates transitions, clips and aborts', async () => {
  const output = join(root, 'sequence-invalid.mp4')
  await assert.rejects(
    renderSequence({
      clips: [{ path: fixtures.clipA }],
      output,
      tempDir: workTmp,
      transition: { type: 'wipe' },
    }),
    err => err.code === 'MEDIA_RENDER_FAILED' && err.message.includes('不支持的转场类型'),
  )
  await assert.rejects(
    renderSequence({ clips: [], output, tempDir: workTmp }),
    err => err.code === 'MEDIA_RENDER_FAILED',
  )
  await assert.rejects(
    renderSequence({
      clips: [{ path: fixtures.clipA }],
      output,
      tempDir: workTmp,
      transition: { type: 'fade', color: 'green' },
    }),
    err => err.code === 'MEDIA_RENDER_FAILED' && err.message.includes('颜色'),
  )
  await assert.rejects(
    renderSequence({ clips: [{ path: join(root, 'missing.mp4') }], output, tempDir: workTmp }),
    err => err.code === 'MEDIA_RENDER_FAILED',
  )

  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    renderSequence({ clips: [{ path: fixtures.clipA }], output, tempDir: workTmp, signal: controller.signal }),
    err => err.code === 'CANCELLED' && err.status === 499,
  )
})

/* ----------------------------- mixAudio --------------------------------- */

test('mixAudio keeps base audio and mixes a delayed looping track additively', async () => {
  const output = join(root, 'mixed-base.mp4')
  const result = await mixAudio({
    video: fixtures.clipA,
    output,
    tempDir: workTmp,
    tracks: [{ path: fixtures.tone, start: 0.25, volume: 1, loop: true, fadeIn: 0.05, fadeOut: 0.1 }],
  })
  assert.equal(result.output, output)

  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.videoCodec, 'h264')
  assert.equal(info.audioCodec, 'aac')
  assert.equal(info.width, 320)
  assert.equal(info.height, 180)
  assert.ok(Math.abs(info.duration - 1) < 0.1, `duration=${info.duration}`)

  // Additive (unity gain) mixing: during overlap RMS should be ~sqrt(2)x the base-only RMS.
  // A halving 1/N mix would drop the overlap RMS to ~0.707x instead.
  const pcm = await decodeMonoPcm(output, join(root, 'mixed-base.pcm'))
  const baseOnly = rmsRange(pcm, 0.05, 0.2)
  const overlap = rmsRange(pcm, 0.4, 0.8)
  assert.ok(baseOnly > 100, `base audio should be audible, rms=${baseOnly}`)
  const ratio = overlap / baseOnly
  assert.ok(ratio > 1.2 && ratio < 1.7, `overlap/base rms ratio should be ~1.41 (additive), got ${ratio.toFixed(3)}`)
})

test('mixAudio generates audio for silent video and respects start/duration/volume', async () => {
  const output = join(root, 'mixed-silent.mp4')
  const result = await mixAudio({
    video: fixtures.clipB,
    output,
    tempDir: workTmp,
    tracks: [
      { path: fixtures.tone, start: 0.1, volume: 0.5, loop: true, duration: 0.5, fadeIn: 0.05, fadeOut: 0.05 },
      { path: fixtures.tone, start: 5, volume: 1 }, // starts after the video ends -> ignored
    ],
  })
  assert.equal(result.output, output)
  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.videoCodec, 'h264')
  assert.equal(info.audioCodec, 'aac')
  assert.equal(info.width, 240)
  assert.equal(info.height, 426)
  assert.ok(Math.abs(info.duration - 1) < 0.1, `duration=${info.duration}`)

  const pcm = await decodeMonoPcm(output, join(root, 'mixed-silent.pcm'))
  const active = rmsRange(pcm, 0.2, 0.5)
  const after = rmsRange(pcm, 0.75, 0.95)
  assert.ok(active > 300, `track should be audible between 0.1s and 0.6s, rms=${active}`)
  assert.ok(after < 80, `audio should be silent after the 0.5s track ends, rms=${after}`)
})

test('mixAudio copies the video when there are no tracks (same path safe)', async () => {
  const copyOut = join(root, 'mix-copy.mp4')
  const copied = await mixAudio({ video: fixtures.clipA, output: copyOut, tracks: [], tempDir: workTmp })
  assert.equal(copied.output, copyOut)
  const copyInfo = await probeMedia(copyOut)
  const sourceInfo = await probeMedia(fixtures.clipA)
  assert.equal(copyInfo.duration, sourceInfo.duration)
  assert.equal(copyInfo.hasAudio, true)

  // same input and output path: nothing is corrupted
  const same = await mixAudio({ video: copyOut, output: copyOut, tracks: [] })
  assert.equal(same.output, copyOut)
  const sameInfo = await probeMedia(copyOut)
  assert.equal(sameInfo.duration, sourceInfo.duration)
  assert.equal(sameInfo.hasAudio, true)
})

/* ----------------------------- subtitles -------------------------------- */

test('burnSubtitles renders SRT cues onto the video at the right time', async () => {
  const srt = formatSrt([
    { start: 0.2, end: 1.0, text: 'Hello subtitle\nSecond line' },
  ])
  assert.match(srt, /00:00:00,200 --> 00:00:01,000/)

  const output = join(root, 'subtitled.mp4')
  const result = await burnSubtitles({
    video: fixtures.blackClip,
    srtContent: srt,
    output,
    tempDir: workTmp,
    style: { FontSize: 24, PrimaryColour: '#FFFFFF', OutlineColour: '#000000' },
  })
  assert.equal(result.output, output)
  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.videoCodec, 'h264')
  assert.equal(info.audioCodec, 'aac')
  assert.equal(info.width, 320)
  assert.equal(info.height, 180)
  assert.ok(Math.abs(info.duration - 1.5) < 0.12, `duration=${info.duration}`)

  const active = await extractFrame(output, 0.6, 320, 180, join(root, 'sub-active.rgb'))
  const brightPixels = countBrightPixels(active)
  assert.ok(brightPixels > 30, `subtitle text should be drawn while the cue is active, bright pixels=${brightPixels}`)

  const idle = await extractFrame(output, 1.3, 320, 180, join(root, 'sub-idle.rgb'))
  const idleBright = countBrightPixels(idle)
  assert.ok(idleBright < 5, `no subtitle should be drawn outside the cue, bright pixels=${idleBright}`)

  assert.deepEqual(readdirSync(workTmp), [])
})

test('burnSubtitles rejects empty subtitle content', async () => {
  await assert.rejects(
    burnSubtitles({ video: fixtures.blackClip, srtContent: '   ', output: join(root, 'subs-empty.mp4'), tempDir: workTmp }),
    err => err.code === 'MEDIA_RENDER_FAILED',
  )
})

test('analyzeVideoMotion distinguishes a still image with audio from real motion', async () => {
  const still = await analyzeVideoMotion(fixtures.blackClip)
  assert.equal(still.static, true, `blackClip is a still image plus audio, got ${JSON.stringify(still)}`)
  assert.equal(still.reason, 'static-image-with-audio')
  assert.ok(still.meanDiff < 0.0015)
  assert.ok(still.stillRatio >= 0.8)

  const moving = await analyzeVideoMotion(fixtures.clipA)
  assert.equal(moving.static, false, `testsrc2 clip has real motion, got ${JSON.stringify(moving)}`)
  assert.ok(moving.meanDiff > 0.0015)
  assert.ok(moving.sampledFrames >= 2)

  await assert.rejects(
    analyzeVideoMotion(join(root, 'missing.mp4')),
    err => err.code === 'MEDIA_PROBE_FAILED',
  )
})

/* ----------------------------- runner ----------------------------------- */

test('runFfmpeg reports stderr tail, kills on abort and timeout', async () => {
  await assert.rejects(
    runFfmpeg(['-hide_banner', '-loglevel', 'error', '-i', join(root, 'missing-input.mp4'), '-f', 'null', '-']),
    err => {
      assert.equal(err.code, 'MEDIA_RENDER_FAILED')
      assert.equal(typeof err.stderr, 'string')
      assert.ok(err.stderr.length > 0, 'stderr should be captured')
      assert.match(err.message, /ffmpeg 执行失败/)
      return true
    },
  )

  const controller = new AbortController()
  const started = Date.now()
  const running = runFfmpeg(
    ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-f', 'null', '-'],
    { signal: controller.signal },
  )
  setTimeout(() => controller.abort(), 120)
  await assert.rejects(running, err => err.code === 'CANCELLED' && err.status === 499)
  assert.ok(Date.now() - started < 8000, 'abort should kill the child quickly')

  await assert.rejects(
    runFfmpeg(
      ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-f', 'null', '-'],
      { timeoutMs: 60 },
    ),
    err => err.code === 'MEDIA_RENDER_FAILED' && /超时/.test(err.message),
  )
})

test('renderSequence supports per-boundary transitions array and validates its length', async () => {
  const output = join(root, 'per-boundary.mp4')
  await renderSequence({
    clips: [
      { path: fixtures.clipA },
      { path: fixtures.redClip },
      { path: fixtures.greenClip },
    ],
    output,
    width: 320,
    height: 180,
    fps: 30,
    transition: { type: 'none', duration: 0.5, color: 'black' },
    transitions: [
      { type: 'fade', duration: 0.2, color: 'black' },
      { type: 'none' },
    ],
    tempDir: workTmp,
  })
  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.ok(Math.abs(info.duration - 2.6) < 0.3, `duration=${info.duration}`)
  await assert.rejects(
    renderSequence({
      clips: [{ path: fixtures.clipA }, { path: fixtures.redClip }],
      output: join(root, 'bad-transitions.mp4'),
      transitions: [{ type: 'fade', duration: 0.2 }, { type: 'none' }],
      tempDir: workTmp,
    }),
    err => err.code === 'MEDIA_RENDER_FAILED' && /transitions 长度/.test(err.message),
  )
})

test('renderSequence dissolves adjacent clips with overlap and crossfaded audio', async () => {
  const output = join(root, 'dissolve.mp4')
  const result = await renderSequence({
    clips: [
      { path: fixtures.clipA },
      { path: fixtures.redClip },
      { path: fixtures.greenClip },
    ],
    output,
    width: 320,
    height: 180,
    fps: 30,
    transition: { type: 'none' },
    transitions: [
      { type: 'dissolve', duration: 0.3 },
      { type: 'dissolve', duration: 0.2 },
    ],
    tempDir: workTmp,
  })
  const info = await probeMedia(output)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  // 1s + 0.8s + 0.8s minus 0.3s and 0.2s overlaps = 2.1s.
  assert.ok(Math.abs(info.duration - 2.1) < 0.35, `duration=${info.duration}, result=${JSON.stringify(result)}`)
})
