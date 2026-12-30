import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASPECT_RATIOS,
  CHARACTER_LOCK_TAG,
  DEFAULT_STYLE,
  MOTION_GUARD_TAG,
  MOTION_RETRY_TAG,
  RESOLUTIONS,
  SCENE_LOCK_TAG,
  STYLE_LOCK_TAG,
  adaptScriptToTarget,
  applySceneLock,
  applyMotionGuard,
  buildShotImagePrompt,
  buildShotVideoPrompt,
  charactersForShot,
  sceneForShot,
  assertScriptShape,
  autoScript,
  compileImagePrompt,
  compilePromptsForScript,
  compileVideoPrompt,
  listShots,
  normalizeScript,
  normalizeStyle,
} from '../src/host/video-script.js'
import { ImageError } from '../src/host/util.js'
import { VIDEO_TYPES, getVideoType, listVideoTypes, videoTypeStyle } from '../src/host/video-types.js'

const STORY = [
  '清晨的森林里薄雾流动，林夏背着行囊穿过石桥，她望向远方的山顶。“我们一定要在天黑前赶到。”她轻声说。',
  '黄昏时山顶忽然燃起大火，火焰映红天空，守卫大喊：“快撤！山体要崩塌了！”巨石滚落，尘土冲天。',
].join('\n')

function expectImageError(fn, code, pattern) {
  let caught = null
  try {
    fn()
  } catch (error) {
    caught = error
  }
  assert.ok(caught, `expected ImageError ${code}`)
  assert.ok(caught instanceof ImageError, `expected ImageError, got ${caught?.name}: ${caught?.message}`)
  assert.equal(caught.code, code)
  if (pattern) assert.match(caught.message, pattern)
  return caught
}

test('autoScript splits a multi-paragraph Chinese story with dialogue into scenes, shots and compiled prompts', () => {
  const script = autoScript({ title: '雾岭火线', sourceText: STORY })
  assert.equal(script.title, '雾岭火线')
  assert.equal(script.sourceText, STORY)
  assert.equal(script.style.aspectRatio, '16:9')
  assert.equal(script.style.resolution, '1080p')

  assert.ok(script.scenes.length >= 2, `expected >=2 scenes, got ${script.scenes.length}`)
  const rows = listShots(script)
  assert.ok(rows.length >= 2, `expected >=2 shots, got ${rows.length}`)
  assert.ok(script.scenes.every(scene => scene.shots.length >= 1))
  assert.equal(new Set(rows.map(row => row.shot.id)).size, rows.length, 'shot ids must be unique')

  for (const { shot } of rows) {
    assert.ok(Number.isInteger(shot.duration), `duration must be integer, got ${shot.duration}`)
    assert.ok(shot.duration >= 4 && shot.duration <= 30, `duration out of range: ${shot.duration}`)
    assert.ok(shot.imagePrompt.length > 0)
    assert.ok(shot.videoPrompt.length > 0)
    // Cinematography + VFX vocabulary on every compiled shot.
    assert.ok(shot.videoPrompt.includes('@Image1'), 'image_to_video prompt must reference @Image1')
    assert.ok(shot.videoPrompt.includes('【镜头语言】'))
    assert.ok(shot.videoPrompt.includes('【特效与粒子】'))
    assert.ok(shot.videoPrompt.includes(shot.vfx), 'videoPrompt must embed the shot VFX description')
    assert.ok(shot.videoPrompt.includes('无字幕'))
    assert.ok(shot.videoPrompt.includes(DEFAULT_STYLE.continuity))
    assert.ok(shot.imagePrompt.includes('电影分镜关键帧'))
    assert.ok(shot.imagePrompt.includes('【镜头】'))
    assert.ok(shot.imagePrompt.includes('【避免】'))
    assert.ok(shot.imagePrompt.includes(DEFAULT_STYLE.negative))
  }

  // Dialogue is extracted from the quoted text, and removed from the visual action.
  const [first, second] = rows.map(row => row.shot)
  assert.equal(first.dialogue, '我们一定要在天黑前赶到。')
  assert.equal(second.dialogue, '快撤！山体要崩塌了！')
  assert.ok(first.summary.includes('“我们一定要在天黑前赶到。”'))
  assert.ok(first.subjectAction.includes('林夏'))
  assert.equal(first.subjectAction.includes('我们一定要在天黑前赶到'), false)
  assert.ok(second.subjectAction.includes('巨石滚落'))
  assert.equal(second.subjectAction.includes('快撤'), false)

  // VFX vocabulary inferred from the story keywords.
  assert.ok(first.vfx.includes('体积雾'), `unexpected vfx: ${first.vfx}`)
  assert.ok(second.vfx.includes('火焰'), `unexpected vfx: ${second.vfx}`)
  assert.ok(second.videoPrompt.includes(second.vfx))

  // Scene metadata inferred from place / time words.
  assert.equal(script.scenes[0].location, '森林')
  assert.equal(script.scenes[0].timeOfDay, '清晨')
  assert.equal(script.scenes[1].location, '山顶')
  assert.equal(script.scenes[1].timeOfDay, '黄昏')

  // Aspect ratio / resolution options flow into style and compiled prompts.
  const vertical = autoScript({ title: '竖屏版', sourceText: STORY, aspectRatio: '9:16', resolution: '720p' })
  assert.equal(vertical.style.aspectRatio, '9:16')
  assert.equal(vertical.style.resolution, '720p')
  assert.ok(listShots(vertical)[0].shot.imagePrompt.includes('9:16 画幅'))
})

test('normalizeScript preserves custom prompts, sanitizes ids, clamps durations and fills style defaults', () => {
  const raw = {
    title: '自定义脚本',
    logline: '一段用于校验的故事',
    sourceText: '原文保持不变',
    style: { aspectRatio: '99:1', resolution: '4k', visualStyle: '手绘水彩', negative: '' },
    characters: [
      { id: 'hero', name: '林夏', description: '背着行囊的旅人', wardrobe: '青色斗篷' },
      { name: '守卫' },
      { id: 'hero', name: '重复 ID 角色' },
      { description: '没有名字的角色会被丢弃' },
    ],
    scenes: [
      {
        id: 'scene',
        title: '场景甲',
        location: '山顶',
        timeOfDay: '黄昏',
        summary: '摘要',
        shots: [
          { id: 'dup', title: '镜头A', summary: '第一镜', duration: 2, shotSize: '特写', cameraMovement: '手持跟拍', dialogue: '“台词”', imagePrompt: 'CUSTOM-IMAGE-PROMPT', videoPrompt: 'CUSTOM-VIDEO-PROMPT' },
          { id: 'dup', title: '镜头B', summary: '第二镜', duration: 99 },
          { id: 'keep-3', title: '镜头C', summary: '第三镜', duration: 12.6 },
          { title: '镜头D', summary: '第四镜', duration: 'not-a-number' },
        ],
      },
      {
        id: 'scene',
        title: '场景乙',
        shots: [
          { id: 'bad id!!', title: '带非法字符的 ID', summary: '第五镜', duration: 4.4 },
        ],
      },
    ],
  }
  const normalized = normalizeScript(raw)

  assert.equal(normalized.title, '自定义脚本')
  assert.equal(normalized.logline, '一段用于校验的故事')
  assert.equal(normalized.sourceText, '原文保持不变')

  // Style normalization: invalid values fall back to defaults, valid custom values survive.
  assert.equal(normalized.style.aspectRatio, '16:9')
  assert.equal(normalized.style.resolution, '1080p')
  assert.equal(normalized.style.visualStyle, '手绘水彩')
  assert.equal(normalized.style.negative, DEFAULT_STYLE.negative)
  for (const key of Object.keys(DEFAULT_STYLE)) {
    assert.ok(typeof normalized.style[key] === 'string' && normalized.style[key].length > 0, `style.${key} must be filled`)
  }
  assert.deepEqual(Object.keys(normalized.style).sort(), Object.keys(DEFAULT_STYLE).sort())

  // Characters: nameless entries dropped, ids sanitized and de-duplicated.
  assert.equal(normalized.characters.length, 3)
  assert.equal(normalized.characters[0].id, 'hero')
  assert.equal(normalized.characters[0].name, '林夏')
  assert.equal(normalized.characters[0].wardrobe, '青色斗篷')
  assert.ok(normalized.characters[1].id.startsWith('char-'))
  assert.equal(normalized.characters[1].name, '守卫')
  assert.equal(normalized.characters[2].id, 'hero-2')
  assert.equal(normalized.characters[2].name, '重复 ID 角色')

  // Scene ids de-duplicated, illegal shot id sanitized.
  assert.equal(normalized.scenes[0].id, 'scene')
  assert.equal(normalized.scenes[1].id, 'scene-2')
  assert.equal(normalized.scenes[1].shots[0].id, 'badid')

  // Duplicate shot ids are renamed uniquely, custom prompts are preserved.
  const shots = listShots(normalized).map(row => row.shot)
  assert.equal(shots.length, 5)
  assert.equal(shots[0].id, 'dup')
  assert.equal(shots[1].id, 'dup-2')
  assert.equal(shots[2].id, 'keep-3')
  assert.equal(shots[3].id.startsWith('shot-'), true)
  assert.equal(new Set(shots.map(shot => shot.id)).size, shots.length)
  assert.equal(shots[0].imagePrompt, 'CUSTOM-IMAGE-PROMPT')
  assert.equal(shots[0].videoPrompt, 'CUSTOM-VIDEO-PROMPT')
  assert.equal(shots[0].shotSize, '特写')
  assert.match(shots[0].cameraMovement, /^手持跟拍：/)
  assert.match(shots[0].cameraMovement, /呼吸式起伏/)

  // Durations are clamped to 4..30 and rounded.
  assert.equal(shots[0].duration, 4)
  assert.equal(shots[1].duration, 30)
  assert.equal(shots[2].duration, 13)
  assert.equal(shots[3].duration, 6)
  assert.equal(shots[4].duration, 4)

  // Missing prompts are compiled for the remaining shots.
  for (const shot of shots.slice(1)) {
    assert.ok(shot.imagePrompt.includes('电影分镜关键帧'))
    assert.ok(shot.videoPrompt.includes('@Image1'))
  }

  // Invocation options provide title fallback and style defaults when raw is empty.
  const fallback = normalizeScript({ scenes: [] }, { title: '参数标题', aspectRatio: '9:16', resolution: '720p' })
  assert.equal(fallback.title, '参数标题')
  assert.equal(fallback.style.aspectRatio, '9:16')
  assert.equal(fallback.style.resolution, '720p')
  assert.equal(fallback.scenes.length, 1)
  assert.equal(fallback.scenes[0].shots.length, 1)
  assert.equal(fallback.scenes[0].shots[0].duration, 6)
  assert.equal(fallback.scenes[0].shots[0].summary, '参数标题')
  assert.ok(fallback.scenes[0].shots[0].videoPrompt.includes('@Image1'))
  assert.equal(normalizeScript(null).scenes[0].shots[0].summary, '主角在主要场景中完成核心动作')

  assert.equal(normalizeScript({ title: '内嵌标题' }, { title: '外部标题' }).title, '内嵌标题')
  assert.equal(normalizeScript({}, { title: '外部标题' }).title, '外部标题')
  assert.equal(normalizeScript(null).title, '未命名视频')

  const styleFromFallback = normalizeStyle({}, { aspectRatio: '21:9', resolution: '720p' })
  assert.equal(styleFromFallback.aspectRatio, '21:9')
  assert.equal(styleFromFallback.resolution, '720p')
  assert.equal(normalizeStyle({ aspectRatio: '4:3', resolution: 'auto' }).aspectRatio, '4:3')
  assert.equal(normalizeStyle({ aspectRatio: '4:3', resolution: 'auto' }).resolution, 'auto')
  assert.ok(ASPECT_RATIOS.includes('9:16'))
  assert.ok(RESOLUTIONS.includes('720p'))
})

test('compilePromptsForScript recompiles prompts and compileVideoPrompt covers every generation mode', () => {
  const script = autoScript({ title: '模式测试', sourceText: STORY })
  const shot = listShots(script)[0].shot
  const originalImagePrompt = shot.imagePrompt
  const originalVideoPrompt = shot.videoPrompt
  assert.ok(originalImagePrompt.includes('电影分镜关键帧'))
  assert.ok(originalVideoPrompt.includes('@Image1'))

  shot.imagePrompt = 'STALE-IMAGE-PROMPT'
  shot.videoPrompt = 'STALE-VIDEO-PROMPT'
  const returned = compilePromptsForScript(script)
  assert.equal(returned, script)
  assert.equal(shot.imagePrompt, compileImagePrompt(shot, script))
  assert.equal(shot.videoPrompt, compileVideoPrompt(shot, script, { mode: 'image_to_video' }))
  assert.equal(shot.imagePrompt.includes('STALE'), false)
  assert.equal(shot.videoPrompt.includes('STALE'), false)
  assert.notEqual(shot.imagePrompt, 'STALE-IMAGE-PROMPT')
  assert.notEqual(shot.videoPrompt, 'STALE-VIDEO-PROMPT')

  const modes = [
    ['text_to_video', ['生成一段', '单镜头完整动作', '起幅、过程与落幅']],
    ['image_to_video', ['@Image1', '作为首帧主关键帧', '不重绘主体外观', '保持 @Image1 中主体、服装、场景结构、构图和光线方向一致']],
    ['first_last', ['@Image1 作为首帧、@Image2 作为尾帧', '平滑演化', '不能瞬移或直接跳切']],
    ['reference', ['参考提供的视觉素材']],
    ['edit', ['@Video1', '定向编辑', '严格保留原视频的主体身份、动作结构、镜头运动、构图关系和场景布局']],
    ['extend', ['@Video1', '最后一个镜头', '自然接续', '不重新起幅']],
  ]
  for (const [mode, fragments] of modes) {
    const prompt = compileVideoPrompt(shot, script, { mode })
    for (const fragment of fragments) {
      assert.ok(prompt.includes(fragment), `${mode} prompt missing "${fragment}"`)
    }
    assert.ok(prompt.includes(`${shot.duration} 秒`), `${mode} prompt must mention duration`)
    assert.ok(prompt.includes('【镜头语言】'))
    assert.ok(prompt.includes('【连续性】'))
    assert.ok(prompt.includes(DEFAULT_STYLE.continuity))
    assert.ok(prompt.includes('【输出约束】'))
    assert.ok(prompt.includes('无字幕'))
    assert.ok(prompt.includes('禁止标题条'))
    assert.ok(prompt.includes('角标'))
    assert.ok(prompt.includes('集数/镜号标签'))
    assert.ok(prompt.includes('【对白与口型】'), 'shot with dialogue must carry dialogue instruction')
    assert.equal(prompt.includes('undefined'), false)
  }
  assert.ok(shot.imagePrompt.includes('标题条'))
  assert.ok(shot.imagePrompt.includes('角标'))
  assert.ok(shot.imagePrompt.includes('画面内不要生成任何标题文案'))

  // Reference mode only cites the materials it actually receives.
  const reference = compileVideoPrompt(shot, script, { mode: 'reference', hasReferenceVideo: true, imageCount: 1 })
  assert.ok(reference.includes('@Video1'))
  assert.ok(reference.includes('不要把 @Video1 的原始主体或画面内容直接复制进成片'))
  assert.ok(reference.includes('@Image1'))
  assert.ok(reference.includes('保持主体身份、服装、材质和场景结构一致'))

  const referenceImageOnly = compileVideoPrompt(shot, script, { mode: 'reference', imageCount: 1 })
  assert.ok(referenceImageOnly.includes('@Image1'))
  assert.equal(referenceImageOnly.includes('@Video1'), false)

  const referencePlain = compileVideoPrompt(shot, script, { mode: 'reference' })
  assert.equal(referencePlain.includes('@Image1'), false)
  assert.equal(referencePlain.includes('@Video1'), false)
  assert.ok(referencePlain.includes('参考提供的视觉素材'))

  // text_to_video and image_to_video do not cite media they do not use.
  const textOnly = compileVideoPrompt(shot, script, { mode: 'text_to_video' })
  assert.equal(textOnly.includes('@Image1'), false)
  assert.equal(textOnly.includes('@Video1'), false)
  const imageOnly = compileVideoPrompt(shot, script, { mode: 'image_to_video' })
  assert.ok(imageOnly.includes('@Image1'))
  assert.equal(imageOnly.includes('@Image2'), false)
  assert.equal(imageOnly.includes('@Video1'), false)

  // Duration is clamped in prompt copy; silent shots get the no-dialogue instruction.
  const silentShot = { ...shot, duration: 99, dialogue: '' }
  const longPrompt = compileVideoPrompt(silentShot, script, { mode: 'extend' })
  assert.ok(longPrompt.includes('30 秒'))
  assert.ok(longPrompt.includes('【对白】无对白'))
  assert.equal(longPrompt.includes('【对白与口型】'), false)
  const shortPrompt = compileVideoPrompt({ ...shot, duration: 1, dialogue: '' }, script, { mode: 'text_to_video' })
  assert.ok(shortPrompt.includes('4 秒'))

  // Unknown mode falls back to the image_to_video wording.
  assert.ok(compileVideoPrompt(shot, script, { mode: 'mystery' }).includes('@Image1'))
})

test('assertScriptShape rejects empty scripts and out-of-range durations', () => {
  expectImageError(() => assertScriptShape({ scenes: [] }), 'INVALID_SCRIPT', /至少需要一个场景和一个镜头/)
  expectImageError(() => assertScriptShape({ scenes: [{ shots: [] }] }), 'INVALID_SCRIPT', /至少需要一个场景和一个镜头/)
  expectImageError(() => assertScriptShape({}), 'INVALID_SCRIPT', /至少需要一个场景和一个镜头/)
  expectImageError(() => assertScriptShape(null), 'INVALID_SCRIPT', /至少需要一个场景和一个镜头/)
  expectImageError(
    () => assertScriptShape({ scenes: [{ shots: [{ id: 'too-short', duration: 2 }] }] }),
    'INVALID_SCRIPT',
    /镜头 too-short 的时长必须在 4–30 秒之间/,
  )
  expectImageError(
    () => assertScriptShape({ scenes: [{ shots: [{ id: 'too-long', duration: 31 }] }] }),
    'INVALID_SCRIPT',
    /时长必须在 4–30 秒之间/,
  )
  expectImageError(
    () => assertScriptShape({ scenes: [{ shots: [{ id: 'nan', duration: Number.NaN }] }] }),
    'INVALID_SCRIPT',
    /时长必须在 4–30 秒之间/,
  )

  const script = autoScript({ sourceText: STORY })
  assert.equal(assertScriptShape(script), script)
  assert.equal(assertScriptShape(normalizeScript({ scenes: [] })).scenes[0].shots[0].duration, 6)
})

test('video prompts enforce continuous motion and applyMotionGuard covers custom/standalone/retry prompts', () => {
  const script = autoScript({ title: '运动强制', sourceText: STORY })
  const shot = listShots(script)[0].shot
  for (const mode of ['text_to_video', 'image_to_video', 'first_last', 'reference', 'edit', 'extend']) {
    const prompt = compileVideoPrompt(shot, script, { mode })
    assert.ok(prompt.includes(MOTION_GUARD_TAG), `${mode} prompt must carry the motion requirement`)
    assert.ok(prompt.includes('静止图片'), `${mode} prompt must forbid a still image`)
  }

  const custom = '一只猫懒洋洋地趴在窗台上。'
  const guarded = applyMotionGuard(custom)
  assert.ok(guarded.startsWith(custom))
  assert.ok(guarded.includes(MOTION_GUARD_TAG))
  assert.equal(guarded.includes(MOTION_RETRY_TAG), false)
  assert.equal(applyMotionGuard(guarded), guarded, 'motion guard must not be appended twice')

  const retry = applyMotionGuard(guarded, { retry: true })
  assert.ok(retry.includes(MOTION_GUARD_TAG))
  assert.ok(retry.includes(MOTION_RETRY_TAG), 'static retry must carry the stronger motion block')
  assert.equal(applyMotionGuard(retry, { retry: true }), retry, 'motion retry block must not be appended twice')
})

test('style and character locks keep custom shot prompts consistent across shots', () => {
  const script = autoScript({ title: '一致性', sourceText: STORY })
  const shot = listShots(script)[0].shot
  const imagePrompt = compileVideoPrompt(shot, script, { mode: 'image_to_video' })
  assert.ok(compileImagePrompt(shot, script).includes(STYLE_LOCK_TAG), 'compiled image prompt must carry the style lock')
  assert.ok(imagePrompt.includes(STYLE_LOCK_TAG), 'compiled video prompt must carry the style lock')
  assert.ok(imagePrompt.includes('禁止镜头之间切换写实/二次元/3D'), 'style lock must forbid switching art styles between shots')

  const characters = [
    { name: '鲸鱼女仆', description: '蓝发Q版女仆', wardrobe: '深蓝白色女仆装' },
    { name: '林夏', description: '黑发年轻女性', wardrobe: '米色针织开衫' },
  ]
  const shotOnlyLinxia = { id: 's1', title: '归家', summary: '林夏疲惫地坐在沙发上', subjectAction: '林夏叹气' }
  const shotBoth = { id: 's2', title: '魔法', summary: '鲸鱼女仆把抱枕递给林夏', subjectAction: '鲸鱼女仆挥手' }
  assert.deepEqual(charactersForShot(shotOnlyLinxia, characters).map(c => c.name), ['林夏'])
  assert.deepEqual(charactersForShot(shotBoth, characters).map(c => c.name), ['鲸鱼女仆', '林夏'])
  assert.deepEqual(charactersForShot({ title: '空镜', summary: '雨落在窗上' }, characters).map(c => c.name), ['鲸鱼女仆', '林夏'], 'fallback keeps all characters when no name is mentioned')

  const custom = { ...shotOnlyLinxia, imagePrompt: 'CUSTOM: 林夏坐在沙发上', videoPrompt: 'CUSTOM VIDEO: 林夏转头' }
  const guardedImage = buildShotImagePrompt(custom, { style: { visualStyle: '高质量2D动画电影' }, characters })
  assert.ok(guardedImage.startsWith('CUSTOM: 林夏坐在沙发上'))
  assert.ok(guardedImage.includes(STYLE_LOCK_TAG))
  assert.ok(guardedImage.includes(CHARACTER_LOCK_TAG))
  assert.ok(guardedImage.includes('林夏：黑发年轻女性'))
  assert.equal(guardedImage.includes('鲸鱼女仆：蓝发Q版女仆'), false, 'character lock only lists characters appearing in this shot')
  assert.equal(buildShotImagePrompt(custom, { style: { visualStyle: '高质量2D动画电影' }, characters }), guardedImage, 'guards are idempotent')

  const guardedVideo = buildShotVideoPrompt(custom, { style: { visualStyle: '高质量2D动画电影' }, characters })
  assert.ok(guardedVideo.startsWith('CUSTOM VIDEO: 林夏转头'))
  assert.ok(guardedVideo.includes(STYLE_LOCK_TAG))
  assert.ok(guardedVideo.includes(CHARACTER_LOCK_TAG))
  assert.ok(guardedVideo.includes(MOTION_GUARD_TAG))
  assert.equal(buildShotVideoPrompt(custom, { style: { visualStyle: '高质量2D动画电影' }, characters }), guardedVideo, 'video guards are idempotent')
})

test('scene context and scene lock are included in shot prompts and differ across scenes', () => {
  const script = {
    style: { visualStyle: '高质量2D动画电影' },
    characters: [],
    scenes: [
      { id: 'scene-a', title: '清晨森林', location: '森林石桥', timeOfDay: '清晨', summary: '薄雾笼罩的森林。', shots: [{ id: 'shot-a', title: '入林', summary: '林夏走过石桥。' }] },
      { id: 'scene-b', title: '夜晚营地', location: '营地', timeOfDay: '夜晚', summary: '篝火旁的营地。', shots: [{ id: 'shot-b', title: '篝火', summary: '林夏坐在篝火旁。' }] },
    ],
  }
  const shotA = script.scenes[0].shots[0]
  const shotB = script.scenes[1].shots[0]
  assert.equal(sceneForShot(script, shotA), script.scenes[0])
  assert.equal(sceneForShot(script, shotB), script.scenes[1])
  for (const prompt of [compileImagePrompt(shotA, script), compileVideoPrompt(shotA, script, { mode: 'image_to_video' })]) {
    assert.ok(prompt.includes('【场景设定】'))
    assert.ok(prompt.includes('清晨森林'))
    assert.ok(prompt.includes('森林石桥'))
    assert.ok(prompt.includes('清晨'))
    assert.ok(prompt.includes(SCENE_LOCK_TAG))
    assert.ok(prompt.includes('同一场景内所有镜头必须保持同一地点'))
    assert.equal(prompt.includes('夜晚营地'), false)
  }
  const builtB = buildShotImagePrompt(shotB, script)
  assert.ok(builtB.includes('夜晚营地'))
  assert.ok(builtB.includes('营地'))
  assert.ok(builtB.includes('夜晚'))
  assert.ok(builtB.includes(SCENE_LOCK_TAG))
  const custom = applySceneLock('CUSTOM-SCENE-PROMPT', script.scenes[1])
  assert.ok(custom.startsWith('CUSTOM-SCENE-PROMPT'))
  assert.ok(custom.includes('夜晚营地'))
  assert.equal(applySceneLock(custom, script.scenes[1]), custom, 'scene lock is idempotent')
})

test('autoScript returns a usable one-shot draft for empty text and caps long text at 120 shots', () => {
  const empty = autoScript({ title: '空白故事', sourceText: '   \n  ' })
  assert.equal(empty.title, '空白故事')
  assert.equal(empty.sourceText, '')
  assert.equal(empty.scenes.length, 1)
  const emptyShots = listShots(empty)
  assert.equal(emptyShots.length, 1)
  assert.equal(emptyShots[0].shot.title, '镜头 1')
  assert.equal(emptyShots[0].shot.duration, 6)
  assert.equal(emptyShots[0].shot.summary, '空白故事')
  assert.ok(emptyShots[0].shot.imagePrompt.includes('电影分镜关键帧'))
  assert.ok(emptyShots[0].shot.videoPrompt.includes('@Image1'))
  assert.equal(assertScriptShape(empty), empty)

  const bare = autoScript()
  assert.equal(bare.title, '未命名视频')
  assert.equal(listShots(bare).length, 1)
  assert.equal(listShots(bare)[0].shot.summary, '主角在主要场景中完成核心动作')

  const sentence = '清晨的山谷里林夏沿着石阶向前奔跑薄雾从她身边缓缓流过远处的钟声在峡谷间回荡林夏停下脚步望向云雾中的山顶。'
  const paragraph = Array.from({ length: 5 }, () => sentence).join('')
  const longSource = Array.from({ length: 40 }, () => paragraph).join('\n')
  const long = autoScript({ title: '长文', sourceText: longSource })
  const longShots = listShots(long)
  assert.ok(longShots.length <= 120)
  assert.ok(longShots.length >= 1)
  assert.equal(new Set(longShots.map(row => row.shot.id)).size, longShots.length, 'capped shots keep unique ids')
  for (const { shot } of longShots) {
    assert.ok(shot.duration >= 4 && shot.duration <= 30)
    assert.ok(shot.videoPrompt.includes('@Image1'))
  }
  assert.ok(long.scenes.length >= 1)
  assert.ok(long.sourceText.length > 0)
  assert.equal(assertScriptShape(long), long)
})

test('direction follows genre, varies by seed and survives prompt compilation', () => {
  const draft = (creativeSeed, videoType) => listShots(autoScript({ creativeSeed, videoType, sourceText: '开箱展示商品。', targetDuration: 15 }))[0].shot
  const a = draft('a')
  assert.match(a.title, /材质谜面|使用中的证据/)
  assert.ok(a.videoPrompt.includes(a.performance))
  assert.equal(a.performance, draft('a').performance)
  assert.notEqual(a.performance, draft('b').performance)
  assert.match(draft('a', 'funny_short').title, /慢半拍|过度郑重/)
})

test('continuous actions, selective cuts and explicit line planning', () => {
  const sourceText = '她拿起杯子。\n她走向窗边。\n她低头喝水。'
  const plan = (source, shotPlan, targetDuration = 15) => listShots(autoScript({ sourceText: source, shotPlan, targetDuration })).map(row => row.shot)
  assert.deepEqual(plan(sourceText).map(s => s.duration), [15])
  assert.equal(plan(sourceText, 'lines').length, 3)
  assert.equal(plan('客厅里。\n\n街道上。', 'continuous').length, 1)
  assert.equal(plan(sourceText + '\n\n她放下杯子。').length, 2)
  const mixed = plan(sourceText + '\n切到：街道上。', 'continuous')
  assert.equal(mixed.length, 2)
  assert.equal(mixed[0].transition, '硬切')
  const long = plan(sourceText, 'continuous', 39)
  assert.equal(long[1].continuationOf, long[0].id)
})

test('targetDuration allocates variable durations, preserves scenes and marks continuation shots', () => {
  const twoScenes = '清晨的森林里薄雾流动，林夏背着行囊穿过石桥，她望向远方的山顶。\n黄昏时山顶忽然燃起大火，火焰映红天空，守卫大喊着让所有人快撤，巨石滚落，尘土冲天。'
  const script = autoScript({ title: '比例时长', sourceText: twoScenes, targetDuration: 15 })
  assert.equal(script.scenes.length, 2, 'scene boundaries must survive targetDuration adaptation')
  const rows = listShots(script)
  assert.ok(rows.length >= 2)
  assert.equal(rows.reduce((sum, row) => sum + row.shot.duration, 0), 15, 'durations must sum exactly to targetDuration')
  assert.ok(rows.every(row => row.shot.duration >= 4 && row.shot.duration <= 30))
  const durations = rows.map(row => row.shot.duration)
  assert.ok(new Set(durations).size > 1, `durations should follow content weight, not forced equal chunks: ${durations.join(',')}`)
  const sceneEnd = script.scenes[0].shots.at(-1)
  assert.equal(sceneEnd.transition, '溶解 0.5s', 'scene boundary defaults to a smooth dissolve')

  const longShot = normalizeScript({
    title: '长镜头续接',
    style: { visualStyle: '高质量2D动画电影' },
    scenes: [{
      id: 'scene-a', title: '森林', location: '森林', timeOfDay: '清晨', summary: '森林里的长动作。',
      shots: [{
        id: 'shot-long', title: '长动作', duration: 6, transition: '溶解 0.6s',
        summary: '林夏背着行囊穿过石桥，她沿着蜿蜒的山路快步前行，途中停下观察四周，又继续向山顶进发，途中遇到溪流并小心跨过，最后终于看到远处的城门。',
      }],
    }],
  })
  const adapted = adaptScriptToTarget(longShot, 45)
  const adaptedRows = listShots(adapted)
  assert.ok(adaptedRows.length >= 2, '45s must split into at least two shots under the 30s per-shot cap')
  assert.equal(adaptedRows.reduce((sum, row) => sum + row.shot.duration, 0), 45)
  assert.ok(adaptedRows.some(row => row.shot.continuationOf), 'split shots must be marked as explicit continuations')
  const continuation = adaptedRows.find(row => row.shot.continuationOf)
  const previous = adaptedRows.find(row => row.shot.id === continuation.shot.continuationOf)
  assert.ok(previous, 'continuationOf must point at the previous shot id')
  assert.ok(continuation.shot.title.endsWith('（续）'))
  assert.equal(previous.shot.transition, '硬切', 'continuation boundary must be a seamless hard cut, not a dissolve')
  assert.ok(compileVideoPrompt(continuation.shot, adapted, { mode: 'image_to_video' }).includes('【续接上一镜头】'))
  assert.ok(compileVideoPrompt(previous.shot, adapted, { mode: 'image_to_video' }).includes('【为下一镜头留续】'))
})

test('built-in video types define distinct style presets and drive script prompts', () => {
  const labels = VIDEO_TYPES.map(type => type.label)
  for (const expected of ['带货视频', '真人带货视频', '短剧', '搞怪短视频']) {
    assert.ok(labels.includes(expected), `missing built-in video type ${expected}`)
  }
  assert.equal(new Set(VIDEO_TYPES.map(type => type.id)).size, VIDEO_TYPES.length, 'type ids must be unique')
  assert.equal(new Set(labels).size, labels.length, 'type labels must be unique')
  assert.equal(new Set(VIDEO_TYPES.map(type => type.style.visualStyle)).size, VIDEO_TYPES.length, 'every type needs its own visual style')
  for (const type of VIDEO_TYPES) {
    assert.ok(ASPECT_RATIOS.includes(type.aspectRatio), `${type.id} aspect ratio`)
    assert.ok(RESOLUTIONS.includes(type.resolution), `${type.id} resolution`)
    assert.ok(type.suggestedDuration >= 4 && type.suggestedDuration <= 900, `${type.id} duration`)
    assert.ok(type.description && type.promptNote && type.voiceGuide, `${type.id} text fields`)
    const style = videoTypeStyle(type)
    for (const key of Object.keys(DEFAULT_STYLE)) {
      assert.ok(typeof style[key] === 'string' && style[key].length > 0, `${type.id} style.${key}`)
    }
  }
  assert.equal(getVideoType('带货视频')?.id, 'ecommerce')
  assert.equal(getVideoType('真人带货')?.id, 'live_ecommerce')
  assert.equal(getVideoType('短剧')?.id, 'short_drama')
  assert.equal(getVideoType('搞怪')?.id, 'funny_short')
  assert.equal(getVideoType('不存在的类型'), null)
  assert.equal(getVideoType(''), null)
  assert.ok(listVideoTypes().every(item => item.id && item.label && item.voiceGuide))

  const generic = autoScript({ title: '通用示例', sourceText: STORY })
  assert.equal(generic.videoType, undefined)
  assert.equal(generic.style.visualStyle, DEFAULT_STYLE.visualStyle)
  assert.equal(generic.style.aspectRatio, '16:9')

  const live = autoScript({ title: '好物实测', sourceText: STORY, videoType: '真人带货视频' })
  assert.equal(live.videoType, 'live_ecommerce')
  assert.equal(live.style.aspectRatio, '9:16')
  assert.match(live.style.visualStyle, /真人实拍/)
  const liveType = getVideoType('live_ecommerce')
  for (const { shot } of listShots(live)) {
    assert.ok(shot.imagePrompt.includes(`【视频类型】${liveType.label}`), 'image prompt must carry the type guidance')
    assert.ok(shot.videoPrompt.includes(`【视频类型】${liveType.label}`), 'video prompt must carry the type guidance')
    assert.ok(shot.imagePrompt.includes(liveType.style.visualStyle), 'image prompt uses the type visual style')
    assert.ok(shot.videoPrompt.includes('真人出镜'), 'video prompt uses the type prompt note')
  }
  const short = autoScript({ title: '反转短剧', sourceText: STORY, videoType: 'short_drama' })
  assert.equal(short.videoType, 'short_drama')
  assert.notEqual(short.style.visualStyle, live.style.visualStyle)
  assert.ok(short.style.visualStyle.includes('影视剧'))
  assert.ok(compileVideoPrompt(listShots(short)[0].shot, short, { mode: 'text_to_video' }).includes('【视频类型】短剧'))

  const preserved = normalizeScript({ videoType: 'ecommerce', style: short.style, scenes: [] })
  assert.equal(preserved.videoType, 'ecommerce')
  assert.ok(preserved.style.visualStyle.includes('影视剧'), 'explicit style on the script is kept')
  const dropped = normalizeScript({ videoType: 'not-a-type', scenes: [] })
  assert.equal('videoType' in dropped, false)
})
