import { clipText, ImageError, newId } from './util.js'
import { expandCameraText, expandVfxText, inferCamera, inferVfx } from './video-vfx.js'
import { getVideoType, videoTypeStyle } from './video-types.js'
import { direction } from './video-creative.js'

export const DEFAULT_STYLE = {
  visualStyle: '电影级写实数字摄影，材质细节清晰，真实光学与物理模拟',
  colorPalette: '低饱和冷青与暖金对比，肤色自然，暗部保留层次',
  lighting: '自然体积光，柔和主光，清晰轮廓光，光线方向统一',
  lens: '35mm 电影定焦镜头，浅景深，柔和焦外',
  film: '24fps 电影运动节奏，180° 快门运动模糊，细腻胶片颗粒',
  aspectRatio: '16:9',
  resolution: '1080p',
  negative: '字幕、水印、标题条、顶部横幅、角标、镜号/集数标签、栏目包装、logo、边框、分屏、多余肢体、面部漂移、画面闪烁、跳帧',
  continuity: '保持角色外观、服装、道具、场景布局、光线方向和运动方向一致',
}

export const SHOT_SIZES = ['大远景', '远景', '全景', '中景', '近景', '特写']
export const CAMERA_MOVES = ['缓慢推轨 dolly in', '缓慢拉远 dolly out', '横向移镜 tracking left', '缓慢摇镜 pan', '升降镜头 crane up', '环绕主体 orbit', '手持跟拍 tracking']
export const ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const RESOLUTIONS = ['720p', '1080p', 'auto']

export const MOTION_GUARD_TAG = '【运动硬性要求】'
export const MOTION_RETRY_TAG = '【动态重试·必须明显运动】'
const MOTION_GUARD_TEXT = `${MOTION_GUARD_TAG}整段视频必须持续可见地运动，不能是一张静止图片配声音：主体要有连续的动作、姿态或表情变化；镜头、背景、光影、粒子或氛围至少有一层持续运动；即使镜头固定，主体和背景也必须运动。禁止静态图片、幻灯片、定格照片、静止画面、仅对照片做缩放平移。`
const MOTION_RETRY_TEXT = `${MOTION_RETRY_TAG}上一次输出几乎是静止画面，本次必须让主体与镜头产生清晰、连续、幅度可辨的动作（例如转身、挥手、奔跑、表情变化、镜头推进或环绕）；不要停留在 @Image1 原图，不要生成静止图片加声音。`
export const STYLE_LOCK_TAG = '【全局画风锁定】'
export const CHARACTER_LOCK_TAG = '【角色一致性锁定】'
export const SCENE_LOCK_TAG = '【场景一致性锁定】'

function characterLine(character) {
  const parts = [character.name]
  if (character.description) parts.push(character.description)
  if (character.wardrobe) parts.push(`服装：${character.wardrobe}`)
  return parts.join('：')
}

/**
 * Pick the characters that a shot actually involves. Uses structured shot fields
 * (not the prompts, which may contain negations such as “本镜头不出现XX”) so a
 * character reference is only attached to shots where that character appears.
 * Falls back to all characters when no name is mentioned.
 */
export function charactersForShot(shot, characters = []) {
  const list = (Array.isArray(characters) ? characters : []).filter(character => character?.name)
  if (!list.length) return []
  const corpus = [
    shot?.title,
    shot?.summary,
    shot?.subjectAction,
    shot?.performance,
    shot?.dialogue,
  ].filter(Boolean).join(' ')
  const matched = list.filter(character => corpus.includes(character.name))
  return (matched.length ? matched : list).slice(0, 6)
}

export function sceneForShot(script = {}, shot) {
  const scenes = Array.isArray(script?.scenes) ? script.scenes : []
  if (shot?.sceneId) {
    const direct = scenes.find(scene => scene.id === shot.sceneId)
    if (direct) return direct
  }
  return scenes.find(scene => (scene?.shots || []).some(item => item.id === shot?.id)) || null
}

/** Append the scene/location lock so shots in one scene stay spatially and temporally consistent. */
export function applySceneLock(prompt, scene) {
  const base = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  if (base.includes(SCENE_LOCK_TAG) || !scene) return base
  const location = scene.location || scene.title || '未指定地点'
  const timeOfDay = scene.timeOfDay || '与同场景镜头保持一致'
  const summary = scene.summary ? `；场景概述：${String(scene.summary).replace(/[。；;\s]+$/u, '')}` : ''
  const text = `${SCENE_LOCK_TAG}本镜头场景「${scene.title || location}」：地点 ${location}，时间 ${timeOfDay}${summary}。同一场景内所有镜头必须保持同一地点、建筑结构、家具与道具位置、时间光线、天气、配色与空间朝向；不要在同一场景内改换房间、陈设或昼夜。切换场景时只使用当前场景元素，禁止混入上一场景的布置或道具；转场按脚本的转场设置完成。`
  return `${base}\n\n${text}`
}

/** Append the project-wide art-style lock so every shot/image shares one look. */
export function applyStyleLock(prompt, style) {
  const base = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  if (base.includes(STYLE_LOCK_TAG)) return base
  const normalized = normalizeStyle(style)
  const text = `${STYLE_LOCK_TAG}全片所有镜头必须使用同一种画风与渲染语言：${normalized.visualStyle}。线条、笔触、上色、阴影、材质表现、镜头质感与人物比例在所有镜头中保持一致；同一角色必须与角色设定/参考图保持完全相同的脸型五官、发型发色、服装配色、体型与年龄感；同一场景与道具（材质、颜色、数量、造型）保持一致。禁止镜头之间切换写实/二次元/3D/水彩/像素等画风；如镜头局部描述与全局风格冲突，以本画风锁定为准。`
  return `${base}\n\n${text}`
}

/** Append a compact character-consistency lock for the characters in this shot. */
export function applyCharacterLock(prompt, characters = []) {
  const base = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  if (base.includes(CHARACTER_LOCK_TAG)) return base
  const list = (Array.isArray(characters) ? characters : []).filter(character => character?.name)
  if (!list.length) return base
  const text = `${CHARACTER_LOCK_TAG}本镜头涉及角色：${list.slice(0, 6).map(characterLine).join('；')}。这些角色在所有镜头中的脸型五官、肤色、发型发色、服装配色、体型与年龄感必须完全一致，并与各自角色设定/参考图保持一致；禁止换脸、换装、改变体型或凭空增减角色。`
  return `${base}\n\n${text}`
}

export function applyConsistencyGuards(prompt, { style, characters = [], scene = null } = {}) {
  let result = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  if (style) result = applyStyleLock(result, style)
  if (characters?.length) result = applyCharacterLock(result, characters)
  if (scene) result = applySceneLock(result, scene)
  return result
}

/** Prompt actually sent for a shot image, including style/character locks. */
export function buildShotImagePrompt(shot, script = {}) {
  const style = normalizeStyle(script.style)
  const base = shot.imagePrompt || compileImagePrompt(shot, script)
  return applyConsistencyGuards(base, {
    style,
    characters: charactersForShot(shot, script.characters),
    scene: sceneForShot(script, shot),
  })
}

/** Prompt actually sent for a shot clip, including motion/style/character locks. */
export function buildShotVideoPrompt(shot, script = {}, options = {}) {
  const style = normalizeStyle(script.style)
  const mode = options.mode || 'image_to_video'
  const base = mode === 'image_to_video' && shot.videoPrompt
    ? shot.videoPrompt
    : compileVideoPrompt(shot, script, options)
  return applyMotionGuard(applyConsistencyGuards(base, {
    style,
    characters: charactersForShot(shot, script.characters),
    scene: sceneForShot(script, shot),
  }))
}

const SHOT_LIMIT = 120

function text(value, max = 2000) {
  return clipText(typeof value === 'string' ? value : value == null ? '' : String(value), max).trim()
}

function clampDuration(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 6
  return Math.min(30, Math.max(4, Math.round(n)))
}

function normalizeId(value, prefix) {
  const raw = text(value, 100).replace(/[^A-Za-z0-9_-]/g, '')
  return raw || newId(prefix)
}

function uniqueId(candidate, seen, prefix) {
  let id = normalizeId(candidate, prefix)
  if (seen.has(id)) {
    let i = 2
    while (seen.has(`${id}-${i}`)) i++
    id = `${id}-${i}`
  }
  seen.add(id)
  return id
}

export function normalizeStyle(raw, fallback = {}) {
  const base = { ...DEFAULT_STYLE, ...(fallback || {}) }
  const input = raw && typeof raw === 'object' ? raw : {}
  const style = {}
  for (const key of Object.keys(DEFAULT_STYLE)) {
    style[key] = text(input[key], key === 'negative' ? 1000 : key === 'continuity' ? 1000 : 1200) || base[key] || DEFAULT_STYLE[key]
  }
  if (!ASPECT_RATIOS.includes(style.aspectRatio)) style.aspectRatio = ASPECT_RATIOS.includes(input.aspectRatio) ? input.aspectRatio : (DEFAULT_STYLE.aspectRatio)
  if (!RESOLUTIONS.includes(style.resolution)) style.resolution = DEFAULT_STYLE.resolution
  return style
}

function normalizeCharacter(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = text(raw.name, 120)
  if (!name) return null
  return {
    id: normalizeId(raw.id, 'char-'),
    name,
    description: text(raw.description, 1500),
    wardrobe: text(raw.wardrobe, 800),
    referenceMediaId: text(raw.referenceMediaId, 120) || null,
    referenceAssetId: text(raw.referenceAssetId, 120) || null,
    referenceStudioAssetId: text(raw.referenceStudioAssetId, 120) || null,
  }
}

export function normalizeShot(raw, { style, index = 0, seen, scene = null, videoType = '' } = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const id = uniqueId(input.id, seen || new Set(), 'shot-')
  const title = text(input.title, 160) || `镜头 ${index + 1}`
  const summary = text(input.summary ?? input.description ?? input.prompt, 2000)
  const shotSize = text(input.shotSize, 80) || SHOT_SIZES[index % SHOT_SIZES.length]
  const rawCamera = text(input.cameraMovement, 200)
  const cameraMovement = (rawCamera ? expandCameraText(rawCamera) : '')
    || inferCamera(`${title} ${summary}`)
    || CAMERA_MOVES[index % CAMERA_MOVES.length]
  const lens = text(input.lens, 200) || style.lens
  const rawVfx = text(input.vfx, 1500)
  const shot = {
    id,
    title,
    summary,
    duration: clampDuration(input.duration),
    shotSize,
    cameraMovement,
    lens,
    subjectAction: text(input.subjectAction, 2000) || summary,
    performance: text(input.performance, 1000),
    lighting: text(input.lighting, 1000) || style.lighting,
    vfx: expandVfxText(rawVfx, `${title} ${summary}`),
    sound: text(input.sound, 1000),
    dialogue: text(input.dialogue, 1000),
    transition: text(input.transition, 80) || '硬切',
    continuationOf: text(input.continuationOf, 120) || null,
    imagePrompt: text(input.imagePrompt, 8000),
    videoPrompt: text(input.videoPrompt, 12000),
  }
  const type = getVideoType(videoType)
  const scriptContext = { style, ...(type ? { videoType: type.id } : {}) }
  if (!shot.imagePrompt) shot.imagePrompt = compileImagePrompt(shot, scriptContext, { scene })
  if (!shot.videoPrompt) shot.videoPrompt = compileVideoPrompt(shot, scriptContext, { mode: 'image_to_video', scene })
  return shot
}

/** Normalize a structured script supplied by a user, agent, or the built-in planner. */
export function normalizeScript(raw, { title = '', aspectRatio, resolution, fallbackStyle = null, videoType } = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const type = getVideoType(videoType ?? input.videoType ?? '')
  const style = normalizeStyle(input.style, {
    ...(fallbackStyle && typeof fallbackStyle === 'object' ? fallbackStyle : {}),
    ...(aspectRatio && ASPECT_RATIOS.includes(aspectRatio) ? { aspectRatio } : {}),
    ...(resolution && RESOLUTIONS.includes(resolution) ? { resolution } : {}),
  })
  const characters = []
  const characterIds = new Set()
  if (Array.isArray(input.characters)) {
    for (const item of input.characters.slice(0, 30)) {
      const character = normalizeCharacter(item)
      if (!character) continue
      character.id = uniqueId(character.id, characterIds, 'char-')
      characters.push(character)
    }
  }
  const scenes = []
  const sceneIds = new Set()
  const shotIds = new Set()
  let shotIndex = 0
  const rawScenes = Array.isArray(input.scenes) ? input.scenes : []
  for (const [sceneIndex, rawScene] of rawScenes.slice(0, 60).entries()) {
    if (!rawScene || typeof rawScene !== 'object') continue
    const sceneId = uniqueId(rawScene.id, sceneIds, 'scene-')
    const rawShots = Array.isArray(rawScene.shots) ? rawScene.shots : []
    const sceneMeta = {
      id: sceneId,
      title: text(rawScene.title, 200) || `场景 ${sceneIndex + 1}`,
      summary: text(rawScene.summary, 2000),
      location: text(rawScene.location, 200),
      timeOfDay: text(rawScene.timeOfDay, 120),
    }
    const shots = []
    for (const rawShot of rawShots) {
      if (shotIndex >= SHOT_LIMIT) break
      shots.push(normalizeShot(rawShot, { style, index: shotIndex, seen: shotIds, scene: sceneMeta, videoType: type?.id || '' }))
      shotIndex++
    }
    scenes.push({
      ...sceneMeta,
      shots,
    })
  }
  if (!scenes.some(scene => scene.shots.length)) {
    const sceneMeta = { id: newId('scene-'), title: '场景 1', summary: '', location: '', timeOfDay: '' }
    scenes.push({
      ...sceneMeta,
      shots: [normalizeShot({ title: '镜头 1', summary: text(input.logline, 1000) || text(title, 500) || '主角在主要场景中完成核心动作' }, { style, index: 0, seen: shotIds, scene: sceneMeta, videoType: type?.id || '' })],
    })
  }
  return {
    title: text(input.title, 300) || text(title, 300) || '未命名视频',
    logline: text(input.logline, 2000),
    style,
    characters,
    scenes,
    sourceText: text(input.sourceText, 180000),
    ...(type ? { videoType: type.id } : {}),
  }
}

export function listShots(script) {
  const rows = []
  for (const scene of script?.scenes || []) {
    for (const shot of scene.shots || []) {
      rows.push({ shot, scene })
    }
  }
  return rows
}

export function findShot(script, shotId) {
  return listShots(script).find(row => row.shot.id === shotId) || null
}

export function compilePromptsForScript(script) {
  const style = normalizeStyle(script?.style)
  script.style = style
  for (const { shot } of listShots(script)) {
    shot.imagePrompt = compileImagePrompt(shot, script)
    shot.videoPrompt = compileVideoPrompt(shot, script, { mode: 'image_to_video' })
  }
  return script
}

/**
 * Guarantee every video prompt carries an explicit motion requirement. Compiled
 * prompts already include it; this also covers hand-edited prompts and
 * standalone video_generate calls so the provider cannot silently fall back to
 * a static image with an audio track. `retry:true` appends a stronger motion
 * block used when a downloaded clip is detected as still.
 */
export function applyMotionGuard(prompt, { retry = false } = {}) {
  const base = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  if (retry) {
    if (base.includes(MOTION_RETRY_TAG)) return base
    return `${base}\n\n${MOTION_RETRY_TEXT}`
  }
  if (base.includes(MOTION_GUARD_TAG) || base.includes(MOTION_RETRY_TAG)) return base
  return `${base}\n\n${MOTION_GUARD_TEXT}`
}

/**
 * Compile a production still prompt from the structured shot. The vocabulary is
 * deliberately concrete (lens, lighting, materials, VFX simulation) so that an
 * image model receives the same brief a senior VFX artist would hand over.
 */
export function compileImagePrompt(shot, script = {}, options = {}) {
  const style = normalizeStyle(script.style)
  const type = getVideoType(script?.videoType)
  const scene = options.scene || sceneForShot(script, shot)
  const lines = []
  lines.push(`电影分镜关键帧，单幅画面，${style.aspectRatio} 画幅。`)
  if (type) lines.push(`【视频类型】${type.label}：${type.promptNote}`)
  if (scene) lines.push(`【场景设定】场景「${scene.title || '场景'}」：地点 ${scene.location || '未指定'}；时间 ${scene.timeOfDay || '同场景保持一致'}${scene.summary ? `；概述：${String(scene.summary).replace(/[。；;\s]+$/u, '')}` : ''}。`)
  if (shot.continuationOf) lines.push('【续接镜头】本镜头是上一镜头的续接画面：人物状态、动作方向、服装、场景与光线必须承接上一镜头结尾，呈现在进行中的连续动作，不要当成全新起幅或重新摆姿势。')
  lines.push(`【镜头】${shot.shotSize || '中景'}，${shot.cameraMovement || '固定机位'}的构图起幅；${shot.lens || style.lens}。`)
  if (shot.subjectAction || shot.summary) lines.push(`【主体与动作瞬间】${shot.subjectAction || shot.summary}${shot.performance ? `；表演/情绪：${shot.performance}` : ''}。`)
  const characters = charactersForShot(shot, script.characters)
  if (characters.length) {
    lines.push('【角色设定】' + characters.map(c => `${c.name}${c.description ? '：' + c.description : ''}${c.wardrobe ? '；服装：' + c.wardrobe : ''}`).join('；') + '。')
  }
  lines.push(`【光影与色彩】${shot.lighting || style.lighting}；${style.colorPalette}。`)
  lines.push(`【材质与特效定格】${shot.vfx || '空气微尘、轻微体积光与真实景深层次'}；材质反射、阴影接触点、粒子尺度和运动模糊方向符合真实物理。`)
  lines.push(`【整体风格】${style.visualStyle}；${style.film}；画面干净，主体清晰，层次明确。`)
  lines.push(`【避免】${style.negative}；不要出现多格拼图、画中画、乱码文字、标题条、顶部横幅、角标、镜号或集数标签、栏目包装、片头片尾文字卡或不存在的品牌标识；画面内不要生成任何标题文案或说明文字。`)
  return applyConsistencyGuards(lines.join('\n'), { style, characters, scene })
}

/**
 * Compile a shot-level video prompt. Mode-specific continuity instructions are
 * prepended so @Image1/@Image2/@Video1 references match the API material order.
 */
export function compileVideoPrompt(shot, script = {}, options = {}) {
  const style = normalizeStyle(script.style)
  const type = getVideoType(script?.videoType)
  const scene = options.scene || sceneForShot(script, shot)
  const mode = options.mode || 'image_to_video'
  const duration = clampDuration(shot.duration)
  const lines = []
  if (mode === 'first_last') {
    lines.push(`以 @Image1 作为首帧、@Image2 作为尾帧，生成 ${duration} 秒连续镜头。首尾帧之间的构图、主体位置和光线必须平滑演化，不能瞬移或直接跳切。`)
  } else if (mode === 'reference') {
    lines.push(options.hasReferenceVideo
      ? `参考 @Video1 的镜头运动、组接节奏、景别变化和氛围，生成 ${duration} 秒全新画面；不要把 @Video1 的原始主体或画面内容直接复制进成片。`
      : `参考提供的视觉素材，生成 ${duration} 秒全新连续镜头，保持指定的主体与场景设定。`)
    if (options.imageCount) lines.push('以 @Image1 作为主体/场景的新关键帧参考，保持主体身份、服装、材质和场景结构一致。')
  } else if (mode === 'edit') {
    lines.push(`对 @Video1 进行定向编辑，输出 ${duration} 秒视频。严格保留原视频的主体身份、动作结构、镜头运动、构图关系和场景布局，只按以下要求修改：${shot.subjectAction || shot.summary || '调整画面氛围与细节'}。`)
  } else if (mode === 'extend') {
    lines.push(`延续 @Video1 的最后一个镜头继续拍摄 ${duration} 秒。从尾帧状态自然接续，保持主体、服装、场景、光线、镜头方向和运动速度连续，不重新起幅。`)
  } else if (mode === 'text_to_video') {
    lines.push(`生成一段 ${duration} 秒的连续电影镜头，单镜头完整动作，有明确的起幅、过程与落幅。`)
  } else {
    lines.push(`以 @Image1 作为首帧主关键帧，生成 ${duration} 秒连续镜头。保持 @Image1 中主体、服装、场景结构、构图和光线方向一致，从首帧立刻开始表演动作与镜头运动，让画面真正运动起来，不重绘主体外观，不要把首帧原样静止展示。`)
  }
  if (type) lines.push(`【视频类型】${type.label}：${type.promptNote}`)
  if (scene) lines.push(`【场景设定】场景「${scene.title || '场景'}」：地点 ${scene.location || '未指定'}；时间 ${scene.timeOfDay || '同场景保持一致'}${scene.summary ? `；概述：${String(scene.summary).replace(/[。；;\s]+$/u, '')}` : ''}。`)
  const rows = listShots(script)
  const rowIndex = rows.findIndex(row => row.shot.id === shot.id)
  if (shot.continuationOf) lines.push(`【续接上一镜头】本镜头续接上一镜头（${shot.continuationOf}），必须承接上一镜头结尾的人物位置、动作方向、镜头运动、构图、光线与节奏继续完成剩余动作/剧情；不要重新起幅、不要重复上一镜头已经完成的动作，也不要切换场景或改换角色外观。`)
  const nextShot = rowIndex >= 0 ? rows[rowIndex + 1]?.shot : null
  if (nextShot?.continuationOf === shot.id) lines.push('【为下一镜头留续】本镜头结尾不要收死动作或定格，保持在动作进行中把表演、镜头运动自然交接到下一续接镜头。')
  lines.push(`【镜头语言】${shot.shotSize || '中景'}，${shot.cameraMovement || '固定机位'}；${shot.lens || style.lens}；运动起止带轻微缓入缓出。`)
  lines.push(`【主体表演与调度】${shot.subjectAction || shot.summary || '主体完成自然连贯的动作'}${shot.performance ? `；表演节奏：${shot.performance}` : ''}。`)
  if (shot.dialogue) {
    lines.push(`【对白与口型】${shot.dialogue}；若模型支持原生音频，使用自然的口型同步、环境声和拟音；对白不要以字幕形式出现在画面里。`)
  } else {
    lines.push('【对白】无对白；若模型支持原生音频，仅生成贴合场景的环境声、动作拟音与克制的氛围音乐，不生成人声台词。')
  }
  lines.push(`【光影与色彩】${shot.lighting || style.lighting}；${style.colorPalette}。`)
  lines.push(`【特效与粒子】${shot.vfx || '自然空气微尘、轻微体积光、真实景深与镜头呼吸；不要添加夸张魔法特效'}。粒子数量、生命周期、遮挡关系、受光与运动模糊必须符合真实物理；流体、烟火、破碎等模拟需有连续惯性和次级运动。`)
  if (shot.sound) lines.push(`【声音设计】${shot.sound}。`)
  lines.push(`【电影质感】${style.visualStyle}；${style.film}。`)
  lines.push(`【连续性】${style.continuity}。避免主体漂移、服装变化、背景闪烁、跳帧、肢体穿模、物体凭空出现或消失；镜头运动平稳，透视和视差自然。`)
  lines.push(`【输出约束】单镜头连续，不做秒切；画面必须保持真实、连续的运动，拒绝静态图片、幻灯片、定格照片、有声配图；无字幕、无水印、无 logo、无画框、无分屏、无界面元素；不要生成任何画面内文字：禁止标题条、顶部横幅、角标、集数/镜号标签、频道名、栏目包装、片头片尾文字卡或乱码文字。避免：${style.negative}。`)
  return applyMotionGuard(applyConsistencyGuards(lines.join('\n'), { style, characters: charactersForShot(shot, script.characters), scene }))
}

const TIME_WORDS = [
  ['清晨', '清晨'], ['黎明', '黎明'], ['日出', '日出'], ['黄昏', '黄昏'], ['日落', '日落'], ['傍晚', '傍晚'],
  ['夜晚', '夜晚'], ['深夜', '深夜'], ['午夜', '午夜'], ['正午', '正午'], ['中午', '正午'], ['午后', '午后'],
]
const PLACES = ['森林', '海边', '海滩', '城市', '街道', '小巷', '房间', '卧室', '客厅', '山谷', '山顶', '沙漠', '雪原', '校园', '教室', '办公室', '酒馆', '咖啡馆', '车站', '码头', '废墟', '飞船', '战场', '宫殿', '寺庙', '实验室']
export { inferVfx }

function inferPlace(value) {
  for (const place of PLACES) {
    if (value.includes(place)) return place
  }
  return '主要场景'
}

function inferTime(value) {
  for (const [word, result] of TIME_WORDS) {
    if (value.includes(word)) return result
  }
  return '日间'
}

function splitBeats(paragraph) {
  const sentences = paragraph
    .split(/(?<=[。！？!?…；;])|(?<=[”」』])/)
    .map(part => part.trim())
    .filter(Boolean)
  const beats = []
  let current = ''
  for (const sentence of sentences) {
    if (!current) current = sentence
    else if ((current + sentence).length <= 95) current += sentence
    else {
      beats.push(current)
      current = sentence
    }
    if (current.length >= 95) {
      beats.push(current)
      current = ''
    }
  }
  if (current) beats.push(current)
  // A single extremely long sentence becomes several camera beats.
  return beats.flatMap(beat => {
    if (beat.length <= 140) return [beat]
    const chunks = []
    for (let i = 0; i < beat.length; i += 70) chunks.push(beat.slice(i, i + 70))
    return chunks
  })
}

function extractDialogue(beat) {
  const quoted = []
  const patterns = [/[“"]([^”"]{1,160})[”"]/g, /[「『]([^」』]{1,160})[」』]/g]
  for (const pattern of patterns) {
    let match
    while ((match = pattern.exec(beat))) quoted.push(match[1].trim())
  }
  return quoted.join(' / ')
}

/**
 * Deterministic novel-to-script draft: paragraphs become scenes, sentences are
 * grouped into readable beats and turned into shots. It is intentionally editable
 * and gives the chat agent a solid structure to refine with its own language model.
 */
export function autoScript({ title = '', sourceText = '', shotPlan = 'auto', creativeSeed, aspectRatio, resolution, targetDuration, videoType, style: styleOverride } = {}) {
  const source = text(sourceText, 60000)
  const type = getVideoType(videoType)
  const fallbackStyle = {
    ...(type ? videoTypeStyle(type) : {}),
    ...(styleOverride && typeof styleOverride === 'object' ? styleOverride : {}),
    ...(aspectRatio && ASPECT_RATIOS.includes(aspectRatio) ? { aspectRatio } : {}),
    ...(resolution && RESOLUTIONS.includes(resolution) ? { resolution } : {}),
  }
  const style = normalizeStyle(fallbackStyle)
  const typeId = type ? type.id : ''
  if (!source) {
    const empty = normalizeScript({ title: title || '未命名视频', logline: title || '', style, scenes: [], ...(typeId ? { videoType: typeId } : {}) }, { title, fallbackStyle: style, videoType: typeId })
    return targetDuration ? adaptScriptToTarget(empty, targetDuration) : empty
  }
  const paragraphs = []
  const hardCuts = new Set()
  let boundary = true
  let place, time
  const cut = /^(?:切到|转场|硬切|cut to)\s*[:：]\s*/i
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (!line) { if (shotPlan !== 'continuous') boundary = true; continue }
    if (cut.test(line)) {
      hardCuts.add(paragraphs.length - 1)
      boundary = true
    }
    const body = line.replace(cut, '')
    if (!body) continue
    const nextPlace = PLACES.find(p => body.includes(p))
    const nextTime = TIME_WORDS.find(([word]) => body.includes(word))?.[1]
    const jump = (place && nextPlace && place !== nextPlace) || (time && nextTime && time !== nextTime) || /^(?:次日|翌日|多年后|与此同时|另一边|场景\s*\d+)/.test(body)
    if (boundary || shotPlan === 'lines' || (shotPlan !== 'continuous' && jump)) {
      if (paragraphs.length >= 40) break
      paragraphs.push(body)
      place = nextPlace
      time = nextTime
      boundary = false
    } else {
      paragraphs[paragraphs.length - 1] += ' ' + body
      place ||= nextPlace
      time ||= nextTime
    }
  }
  const scenes = []
  const seen = new Set()
  let shotIndex = 0
  paragraphs.forEach((paragraph, sceneIndex) => {
    if (shotIndex >= SHOT_LIMIT) return
    const sceneMeta = {
      id: `scene-${sceneIndex + 1}`,
      title: `场景 ${sceneIndex + 1} · ${inferPlace(paragraph)}`,
      summary: paragraph.slice(0, 260),
      location: inferPlace(paragraph),
      timeOfDay: inferTime(paragraph),
    }
    const beats = splitBeats(paragraph)
    const card = direction(typeId, `${title} ${paragraph}`, creativeSeed || source.slice(0, 256), sceneIndex)
    // Scene-first planning: normally one shot per scene. Only very long scenes
    // (estimated > 30s) are split into explicit continuation chunks so each shot
    // stays within the 4-30s API range and the next chunk completes the action.
    const chunks = []
    let currentBeats = []
    let currentChars = 0
    for (const beat of beats) {
      const chars = Array.from(beat).length
      if (currentBeats.length && currentChars + chars > 420) {
        chunks.push(currentBeats)
        currentBeats = []
        currentChars = 0
      }
      currentBeats.push(beat)
      currentChars += chars
    }
    if (currentBeats.length) chunks.push(currentBeats)
    const shots = []
    for (const [chunkIndex, chunk] of chunks.entries()) {
      if (shotIndex >= SHOT_LIMIT) break
      const beat = chunk.join(' ')
      const dialogue = extractDialogue(beat)
      const visual = beat.replace(/[“"][^”"]{1,160}[”"]/g, '').replace(/[「『][^」』]{1,160}[」』]/g, '').trim() || beat
      const duration = clampDuration(Math.max(8, Math.round(5 + Array.from(visual).length / 18), Math.ceil(Array.from(dialogue).length / 4) + 1))
      const shot = normalizeShot({
        id: `shot-${shotIndex + 1}`,
        title: `镜头 ${shotIndex + 1} · ${card.name}${chunkIndex ? '（续）' : ''}`,
        summary: beat,
        duration,
        shotSize: card.shotSize,
        cameraMovement: inferCamera(beat) || card.cameraMovement,
        subjectAction: visual,
        performance: (chunkIndex ? '承接上一段动作，不重复开场' : card.performance) + (dialogue ? '；口型与原对白同步' : ''),
        lighting: style.lighting,
        vfx: inferVfx(beat),
        sound: (dialogue ? '对白清晰；' : '') + card.sound,
        dialogue,
        transition: '硬切',
        continuationOf: chunkIndex > 0 ? shots[shots.length - 1]?.id || null : null,
      }, { style, index: shotIndex, seen, scene: sceneMeta, videoType: typeId })
      shots.push(shot)
      shotIndex++
    }
    scenes.push({
      ...sceneMeta,
      shots,
    })
    // Soften scene boundaries by default: the last shot of each scene dissolves
    // smoothly into the next scene instead of hard-cutting.
    if (shots.length && !hardCuts.has(sceneIndex) && sceneIndex < paragraphs.length - 1) shots[shots.length - 1].transition = '溶解 0.5s'
  })
  const logline = source.split(/\n+/)[0]?.slice(0, 180) || title
  const script = normalizeScript({
    title: title || '未命名视频',
    logline,
    style,
    characters: [],
    scenes,
    sourceText: source,
    ...(typeId ? { videoType: typeId } : {}),
  }, { title, fallbackStyle: style, videoType: typeId })
  return targetDuration ? adaptScriptToTarget(script, targetDuration) : script
}

function splitSummary(value) {
  const chars = Array.from(String(value || '').trim())
  if (chars.length < 2) return [String(value || '').trim(), '']
  const mid = Math.floor(chars.length / 2)
  const candidates = []
  for (let i = Math.max(1, mid - 12); i <= Math.min(chars.length - 1, mid + 12); i++) {
    if (/[，。；！？,.;!?\s]/.test(chars[i - 1])) candidates.push(i)
  }
  const cut = candidates.length ? candidates.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] : mid
  return [chars.slice(0, cut).join('').trim(), chars.slice(cut).join('').trim()]
}

/**
 * Re-plan a script to a requested total duration (seconds): split or merge
 * shots until each can be 4..30s, then distribute by content weight.
 */
export function adaptScriptToTarget(inputScript, targetDuration) {
  const script = normalizeScript(inputScript, { title: inputScript?.title })
  const targetRaw = Number(targetDuration)
  if (!Number.isFinite(targetRaw)) return script
  const target = Math.min(900, Math.max(4, Math.round(targetRaw)))
  const style = normalizeStyle(script.style)
  const firstScene = script.scenes[0] || { location: '', timeOfDay: '', summary: '' }
  const sceneMetaOf = sceneId => {
    const scene = script.scenes.find(item => item.id === sceneId) || firstScene
    return {
      id: scene.id,
      title: scene.title || '场景',
      summary: scene.summary || '',
      location: scene.location || '',
      timeOfDay: scene.timeOfDay || '',
    }
  }
  const shotScene = new Map()
  let shots = listShots(script).map(({ shot, scene }) => {
    shotScene.set(shot.id, scene.id)
    return shot
  })
  const seen = new Set(shots.map(shot => shot.id))
  let index = shots.length
  const rebuildShot = (raw, sceneId) => {
    const built = normalizeShot(raw, { style, index: index++, seen, scene: sceneMetaOf(sceneId), videoType: script.videoType || '' })
    shotScene.set(built.id, sceneId)
    return built
  }

  // Too many shots for the requested total duration: merge adjacent shots (prefer same scene).
  const maxShots = Math.max(1, Math.floor(target / 4))
  while (shots.length > maxShots) {
    let pair = -1
    let best = Infinity
    for (let i = 0; i < shots.length - 1; i++) {
      const sameScene = shotScene.get(shots[i].id) === shotScene.get(shots[i + 1].id)
      if (!sameScene && pair >= 0) continue
      if (!sameScene && pair === -1) pair = i
      const length = Array.from(shots[i].summary || '').length + Array.from(shots[i + 1].summary || '').length
      if ((sameScene || pair < 0) && length < best) {
        pair = i
        best = length
      }
    }
    if (pair < 0) pair = 0
    const first = shots[pair]
    const second = shots[pair + 1]
    first.summary = `${first.summary} ${second.summary}`.trim()
    first.subjectAction = `${first.subjectAction} ${second.subjectAction}`.trim()
    first.dialogue = [first.dialogue, second.dialogue].filter(Boolean).join(' / ').slice(0, 1000)
    if (second.transition) first.transition = second.transition
    first.imagePrompt = ''
    first.videoPrompt = ''
    shotScene.delete(second.id)
    shots.splice(pair + 1, 1)
  }

  // A scene that cannot fit in 30s becomes two (or more) explicit continuation
  // shots: the next clip completes the remaining action instead of starting over.
  const minShots = Math.max(1, Math.ceil(target / 30))
  while (shots.length < minShots) {
    let longest = 0
    for (let i = 1; i < shots.length; i++) {
      if (Array.from(shots[i].summary || '').length > Array.from(shots[longest].summary || '').length) longest = i
    }
    const source = shots[longest]
    const sourceScene = shotScene.get(source.id) || firstScene.id
    const [firstPart, secondPart] = splitSummary(source.summary || source.subjectAction || source.title)
    source.summary = firstPart || source.summary
    source.subjectAction = firstPart || source.subjectAction
    source.imagePrompt = ''
    source.videoPrompt = ''
    const originalTransition = source.transition
    source.transition = '硬切'
    const second = rebuildShot({
      id: newId('shot-'),
      title: `${source.title || '镜头'}（续）`,
      summary: secondPart || `${source.summary}（延续）`,
      duration: 4,
      shotSize: source.shotSize,
      cameraMovement: source.cameraMovement,
      lens: source.lens,
      subjectAction: secondPart || `${source.subjectAction}（延续）`,
      performance: '承接上段动作与情绪，不重复开场，推进至本段落点',
      lighting: source.lighting,
      vfx: source.vfx,
      sound: source.sound,
      dialogue: '',
      transition: originalTransition || '硬切',
      continuationOf: source.id,
    }, sourceScene)
    shots.splice(longest + 1, 0, second)
  }

  // Allocate target duration proportionally to content weight (not forced equal 5s),
  // clamped to the API's 4..30s per-shot range.
  const weights = shots.map(shot => Math.max(1, Array.from(`${shot.summary || ''}${shot.subjectAction || ''}`).length))
  const durations = weights.map(() => 0)
  const fixed = new Set()
  for (;;) {
    const active = shots.map((_, i) => i).filter(i => !fixed.has(i))
    if (!active.length) break
    const activeWeight = active.reduce((sum, i) => sum + weights[i], 0)
    const fixedTotal = [...fixed].reduce((sum, i) => sum + durations[i], 0)
    const remainingTarget = target - fixedTotal
    let clamped = false
    for (const i of active) {
      const value = remainingTarget * weights[i] / activeWeight
      if (value < 4) { durations[i] = 4; fixed.add(i); clamped = true; break }
      if (value > 30) { durations[i] = 30; fixed.add(i); clamped = true; break }
      durations[i] = value
    }
    if (!clamped) break
  }
  const floors = durations.map(value => Math.floor(value))
  let remainder = target - floors.reduce((sum, value) => sum + value, 0)
  const order = durations
    .map((value, i) => ({ i, frac: value - floors[i] }))
    .sort((a, b) => b.frac - a.frac)
  for (let k = 0; k < remainder && order.length; k++) floors[order[k % order.length].i] += 1
  shots = shots.map((shot, i) => {
    const sceneId = shotScene.get(shot.id) || firstScene.id
    const raw = { ...shot, duration: Math.min(30, Math.max(4, floors[i])), imagePrompt: '', videoPrompt: '' }
    const built = normalizeShot(raw, { style, index: i, seen: new Set(), scene: sceneMetaOf(sceneId), videoType: script.videoType || '' })
    shotScene.set(built.id, sceneId)
    return built
  })
  const groups = new Map()
  for (const shot of shots) {
    const sceneId = shotScene.get(shot.id) || firstScene.id
    if (!groups.has(sceneId)) groups.set(sceneId, [])
    groups.get(sceneId).push(shot)
  }
  const scenes = script.scenes
    .map(scene => ({ ...scene, shots: groups.get(scene.id) || [] }))
    .filter(scene => scene.shots.length)
  if (!scenes.length) {
    scenes.push({
      id: firstScene.id || 'scene-1',
      title: firstScene.title || '分镜',
      summary: firstScene.summary || script.logline,
      location: firstScene.location || '',
      timeOfDay: firstScene.timeOfDay || '',
      shots,
    })
  }
  return normalizeScript({
    title: script.title,
    logline: script.logline,
    style: script.style,
    characters: script.characters,
    sourceText: script.sourceText,
    scenes,
    ...(script.videoType ? { videoType: script.videoType } : {}),
  }, { title: script.title, videoType: script.videoType || '' })
}

export function assertScriptShape(script) {
  const list = listShots(script)
  if (!list.length) throw new ImageError('INVALID_SCRIPT', '脚本至少需要一个场景和一个镜头')
  for (const { shot } of list) {
    if (!Number.isFinite(shot.duration) || shot.duration < 4 || shot.duration > 30) {
      throw new ImageError('INVALID_SCRIPT', `镜头 ${shot.id} 的时长必须在 4–30 秒之间`)
    }
  }
  return script
}
