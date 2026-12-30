import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeMockContext } from './helpers.js'
import { ImageStudio } from '../src/host/service.js'
import { VideoStudio } from '../src/host/video-service.js'
import {
  applyPresetsToPrompt,
  expandCameraText,
  expandVfxText,
  getVfxCatalog,
  inferCamera,
  inferVfx,
} from '../src/host/video-vfx.js'
import { compileVideoPrompt, listShots, normalizeScript } from '../src/host/video-script.js'

test('built-in VFX and camera catalog covers simple user wording with detailed cases', () => {
  const all = getVfxCatalog({})
  assert.ok(all.total >= 25, `expected a substantial catalog, got ${all.total}`)
  for (const id of ['magic-circle', 'sword-aura', 'lightning', 'fire-magic', 'ice-magic', 'golden-particles', 'push-in', 'orbit', 'rack-focus', 'dolly-zoom']) {
    assert.ok(all.presets.some(preset => preset.id === id), `missing preset ${id}`)
  }
  for (const preset of all.presets) {
    assert.ok(preset.name && preset.summary)
    assert.ok(preset.keywords.length >= 2)
    if (preset.category === 'camera') assert.ok(preset.camera.length > 20)
    else assert.ok(preset.vfx.length > 50 && preset.camera.length > 20)
  }
  const magic = getVfxCatalog({ query: '魔法阵' })
  assert.equal(magic.presets[0].id, 'magic-circle')
  assert.match(magic.presets[0].vfx, /符文/)
  assert.match(magic.presets[0].vfx, /体积光/)
  assert.match(magic.presets[0].vfx, /粒子/)
  const camera = getVfxCatalog({ category: 'camera' })
  assert.ok(camera.total >= 10)
  assert.ok(camera.presets.every(preset => preset.category === 'camera' && preset.vfx === ''))
})

test('simple Chinese descriptions auto-expand into senior-VFX prompt fragments', () => {
  const magic = expandVfxText('魔法阵')
  assert.match(magic, /^魔法阵：/)
  assert.match(magic, /外环缓慢反向旋转/)
  assert.match(magic, /粒子/)
  assert.match(magic, /体积光/)

  const sword = expandVfxText('剑气')
  assert.match(sword, /冷白至青蓝色剑气/)
  assert.match(sword, /空气产生折射热浪/)
  assert.match(sword, /动态模糊/)

  const longCustom = '一层由蓝色冰晶组成的螺旋护盾从水面升起，内部有游动的金色符文鱼群'
  assert.equal(expandVfxText(longCustom), longCustom)
  assert.match(inferVfx('他抬手召唤出一道巨大的魔法阵'), /符文法阵/)
  assert.match(inferVfx('白衣剑客一剑斩出剑气'), /剑气/)
  assert.match(inferVfx('主角随手一挥，雷电从云层劈落'), /雷电|闪电|电弧/)

  assert.match(expandCameraText('推镜头'), /推轨 dolly in/)
  assert.match(expandCameraText('环绕'), /环绕主体 orbit/)
  assert.match(inferCamera('镜头围绕主角缓慢环绕，展示英雄感'), /环绕主体 orbit/)
})

test('normalizeScript auto-enriches simple vfx and camera fields without rewriting custom prompts', () => {
  const script = normalizeScript({
    title: '测试',
    scenes: [{
      title: '场景',
      shots: [
        { id: 'a', title: '魔法阵', summary: '少年在广场中央激活古老的魔法阵', vfx: '魔法阵', cameraMovement: '环绕' },
        { id: 'b', title: '斩击', summary: '剑客一剑斩出', vfx: '剑气', cameraMovement: '推镜头', imagePrompt: 'CUSTOM' },
      ],
    }],
  })
  const shots = listShots(script).map(row => row.shot)
  assert.match(shots[0].vfx, /^魔法阵：/)
  assert.match(shots[0].vfx, /符文法阵/)
  assert.match(shots[0].cameraMovement, /环绕主体 orbit/)
  assert.match(shots[1].vfx, /剑气/)
  assert.match(shots[1].cameraMovement, /推轨 dolly in/)
  assert.equal(shots[1].imagePrompt, 'CUSTOM')
  const prompt = compileVideoPrompt(shots[0], script, { mode: 'text_to_video' })
  assert.match(prompt, /【特效与粒子】魔法阵：/)
  assert.match(prompt, /体积光/)
  const again = normalizeScript(script)
  const second = listShots(again).map(row => row.shot)
  assert.equal(second[0].vfx, shots[0].vfx, 'repeated normalization must be stable')
  assert.equal(second[0].cameraMovement, shots[0].cameraMovement, 'repeated camera normalization must be stable')
})

test('applyPresetsToPrompt validates ids and appends detailed fragments', () => {
  const result = applyPresetsToPrompt('测试镜头', { vfxPresets: ['sword-aura', 'ice-magic'], cameraPresets: ['push-in'] })
  assert.deepEqual(result.appliedPresets, ['sword-aura', 'ice-magic', 'push-in'])
  assert.match(result.prompt, /【预设特效·剑气】/)
  assert.match(result.prompt, /【预设特效·冰霜 \/ 冰晶】/)
  assert.match(result.prompt, /【预设镜头·缓推 \/ 推轨】/)
  assert.throws(() => applyPresetsToPrompt('x', { vfxPresets: ['nope'] }), error => error.code === 'INVALID_VFX_PRESET')
  assert.throws(() => applyPresetsToPrompt('x', { vfxPresets: ['push-in'] }), error => error.code === 'INVALID_VFX_PRESET')
  assert.throws(() => applyPresetsToPrompt('x', { cameraPresets: ['magic-circle'] }), error => error.code === 'INVALID_VFX_PRESET')
})

test('standalone preview auto-applies presets for short prompts and accepts explicit preset ids without network', async t => {
  const home = mkdtempSync(join(tmpdir(), 'phvfx-test-'))
  process.env.DSH_HOME = home
  t.after(() => fs.rm(home, { recursive: true, force: true }))
  const ctx = makeMockContext()
  const studio = new ImageStudio(ctx, { pluginVersion: '0.2.0', dshVersion: '0.4.0' })
  await studio.init()
  t.after(() => studio.dispose())
  await studio.saveSettingsWithSecret({
    baseUrl: 'http://127.0.0.1:9/v1',
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: join(home, 'images'),
    apiKey: 'sk-image-secret',
    videoBaseUrl: 'http://127.0.0.1:9/v1',
    videoModel: 'muse-video-2.0',
    videoOutputDir: join(home, 'videos'),
    videoDefaultDuration: 4,
    videoDefaultAspect: '16:9',
    videoDefaultResolution: '720p',
    videoPricePerSecond: 0.15,
    videoApiKey: 'sk-video-secret',
  })
  const video = new VideoStudio(ctx, studio, { pluginVersion: '0.2.0', dshVersion: '0.4.0' })
  await video.init()
  t.after(() => video.dispose())
  const preview = await video.previewStandalone({ sessionId: 's', prompt: '魔法阵', duration: 4 })
  assert.equal(preview.estimatedCostUsd, 0.6)
  assert.ok(preview.appliedPresets.includes('magic-circle'))
  assert.match(preview.prompt, /符文法阵/)
  assert.match(preview.prompt, /体积光柱/)
  const explicit = await video.previewStandalone({
    sessionId: 's',
    prompt: '冷色夜景中，剑客站在屋顶',
    duration: 6,
    vfxPresets: ['sword-aura'],
    cameraPresets: ['bullet-time', 'low-angle'],
  })
  assert.deepEqual(explicit.appliedPresets, ['sword-aura', 'bullet-time', 'low-angle'])
  assert.match(explicit.prompt, /冷白至青蓝色剑气/)
  assert.match(explicit.prompt, /子弹时间/)
  assert.match(explicit.prompt, /低角度仰拍/)
  await assert.rejects(
    () => video.previewStandalone({ sessionId: 's', prompt: 'test', duration: 4, vfxPresets: ['missing-preset'] }),
    error => error.code === 'INVALID_VFX_PRESET',
  )
})
