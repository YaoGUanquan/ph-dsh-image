import { clipText, ImageError, newId } from './util.js'
import { expandCameraText, expandVfxText, inferCamera, inferVfx } from './video-vfx.js'

export const DEFAULT_STYLE = {
  visualStyle: '电影级写实数字摄影，材质细节清晰，真实光学与物理模拟',
  colorPalette: '低饱和冷青与暖金对比，肤色自然，暗部保留层次',
  lighting: '自然体积光，柔和主光，清晰轮廓光，光线方向统一',
  lens: '35mm 电影定焦镜头，浅景深，柔和焦外',
  film: '24fps 电影运动节奏，180° 快门运动模糊，细腻胶片颗粒',
  aspectRatio: '16:9',
  resolution: '1080p',
  negative: '字幕、水印、logo、边框、分屏、多余肢体、面部漂移、画面闪烁、跳帧',
  continuity: '保持角色外观、服装、道具、场景布局、光线方向和运动方向一致',
}

export const SHOT_SIZES = ['大远景', '远景', '全景', '中景', '近景', '特写']
export const CAMERA_MOVES = ['缓慢推轨 dolly in', '缓慢拉远 dolly out', '横向移镜 tracking left', '缓慢摇镜 pan', '升降镜头 crane up', '环绕主体 orbit', '手持跟拍 tracking']
export const ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const RESOLUTIONS = ['720p', '1080p', 'auto']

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

export function normalizeShot(raw, { style, index = 0, seen } = {}) {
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
    imagePrompt: text(input.imagePrompt, 8000),
    videoPrompt: text(input.videoPrompt, 12000),
  }
  if (!shot.imagePrompt) shot.imagePrompt = compileImagePrompt(shot, { style })
  if (!shot.videoPrompt) shot.videoPrompt = compileVideoPrompt(shot, { style }, { mode: 'image_to_video' })
  return shot
}

/** Normalize a structured script supplied by a user, agent, or the built-in planner. */
export function normalizeScript(raw, { title = '', aspectRatio, resolution } = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const style = normalizeStyle(input.style, {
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
    const shots = []
    for (const rawShot of rawShots) {
      if (shotIndex >= SHOT_LIMIT) break
      shots.push(normalizeShot(rawShot, { style, index: shotIndex, seen: shotIds }))
      shotIndex++
    }
    scenes.push({
      id: sceneId,
      title: text(rawScene.title, 200) || `场景 ${sceneIndex + 1}`,
      summary: text(rawScene.summary, 2000),
      location: text(rawScene.location, 200),
      timeOfDay: text(rawScene.timeOfDay, 120),
      shots,
    })
  }
  if (!scenes.some(scene => scene.shots.length)) {
    scenes.push({
      id: newId('scene-'),
      title: '场景 1',
      summary: '',
      location: '',
      timeOfDay: '',
      shots: [normalizeShot({ title: '镜头 1', summary: text(input.logline, 1000) || text(title, 500) || '主角在主要场景中完成核心动作' }, { style, index: 0, seen: shotIds })],
    })
  }
  return {
    title: text(input.title, 300) || text(title, 300) || '未命名视频',
    logline: text(input.logline, 2000),
    style,
    characters,
    scenes,
    sourceText: text(input.sourceText, 180000),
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
 * Compile a production still prompt from the structured shot. The vocabulary is
 * deliberately concrete (lens, lighting, materials, VFX simulation) so that an
 * image model receives the same brief a senior VFX artist would hand over.
 */
export function compileImagePrompt(shot, script = {}) {
  const style = normalizeStyle(script.style)
  const lines = []
  lines.push(`电影分镜关键帧，单幅画面，${style.aspectRatio} 画幅。`)
  lines.push(`【镜头】${shot.shotSize || '中景'}，${shot.cameraMovement || '固定机位'}的构图起幅；${shot.lens || style.lens}。`)
  if (shot.subjectAction || shot.summary) lines.push(`【主体与动作瞬间】${shot.subjectAction || shot.summary}${shot.performance ? `；表演/情绪：${shot.performance}` : ''}。`)
  const characters = (script.characters || []).slice(0, 6)
  if (characters.length) {
    lines.push('【角色设定】' + characters.map(c => `${c.name}${c.description ? '：' + c.description : ''}${c.wardrobe ? '；服装：' + c.wardrobe : ''}`).join('；') + '。')
  }
  lines.push(`【光影与色彩】${shot.lighting || style.lighting}；${style.colorPalette}。`)
  lines.push(`【材质与特效定格】${shot.vfx || '空气微尘、轻微体积光与真实景深层次'}；材质反射、阴影接触点、粒子尺度和运动模糊方向符合真实物理。`)
  lines.push(`【整体风格】${style.visualStyle}；${style.film}；画面干净，主体清晰，层次明确。`)
  lines.push(`【避免】${style.negative}；不要出现多格拼图、画中画、乱码文字或不存在的品牌标识。`)
  return lines.join('\n')
}

/**
 * Compile a shot-level video prompt. Mode-specific continuity instructions are
 * prepended so @Image1/@Image2/@Video1 references match the API material order.
 */
export function compileVideoPrompt(shot, script = {}, options = {}) {
  const style = normalizeStyle(script.style)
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
    lines.push(`以 @Image1 作为首帧主关键帧，生成 ${duration} 秒连续镜头。保持 @Image1 中主体、服装、场景结构、构图和光线方向一致，让画面自然运动起来，不重绘主体外观。`)
  }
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
  lines.push(`【输出约束】单镜头连续，不做秒切；无字幕、无水印、无 logo、无画框、无分屏、无界面元素；不要生成画面外文字。避免：${style.negative}。`)
  return lines.join('\n')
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
export function autoScript({ title = '', sourceText = '', aspectRatio, resolution, targetDuration } = {}) {
  const source = text(sourceText, 60000)
  const fallbackStyle = {
    ...(aspectRatio && ASPECT_RATIOS.includes(aspectRatio) ? { aspectRatio } : {}),
    ...(resolution && RESOLUTIONS.includes(resolution) ? { resolution } : {}),
  }
  const style = normalizeStyle(fallbackStyle)
  if (!source) {
    const empty = normalizeScript({ title: title || '未命名视频', logline: title || '', style, scenes: [] }, { title })
    return targetDuration ? adaptScriptToTarget(empty, targetDuration) : empty
  }
  const paragraphs = source
    .split(/\n+/)
    .map(part => part.trim())
    .filter(Boolean)
    .slice(0, 40)
  const scenes = []
  const seen = new Set()
  let shotIndex = 0
  paragraphs.forEach((paragraph, sceneIndex) => {
    if (shotIndex >= SHOT_LIMIT) return
    const beats = splitBeats(paragraph)
    const shots = []
    for (const beat of beats) {
      if (shotIndex >= SHOT_LIMIT) break
      const dialogue = extractDialogue(beat)
      const visual = beat.replace(/[“"][^”"]{1,160}[”"]/g, '').replace(/[「『][^」』]{1,160}[」』]/g, '').trim() || beat
      const duration = clampDuration(Math.round(4 + Math.min(6, visual.length / 28)))
      const shot = normalizeShot({
        id: `shot-${shotIndex + 1}`,
        title: `镜头 ${shotIndex + 1}`,
        summary: beat,
        duration,
        shotSize: SHOT_SIZES[shotIndex % SHOT_SIZES.length],
        cameraMovement: inferCamera(beat) || CAMERA_MOVES[shotIndex % CAMERA_MOVES.length],
        subjectAction: visual,
        performance: dialogue ? '对白自然，口型与呼吸节奏贴合' : '动作连贯，情绪从起幅延续到落幅',
        lighting: style.lighting,
        vfx: inferVfx(beat),
        sound: dialogue ? '对白清晰，环境底噪贴合场景，动作拟音同步' : '环境氛围声与动作拟音，音乐克制不抢叙事',
        dialogue,
      }, { style, index: shotIndex, seen })
      shots.push(shot)
      shotIndex++
    }
    scenes.push({
      id: `scene-${sceneIndex + 1}`,
      title: `场景 ${sceneIndex + 1} · ${inferPlace(paragraph)}`,
      summary: paragraph.slice(0, 260),
      location: inferPlace(paragraph),
      timeOfDay: inferTime(paragraph),
      shots,
    })
  })
  const logline = source.split(/\n+/)[0]?.slice(0, 180) || title
  const script = normalizeScript({
    title: title || '未命名视频',
    logline,
    style,
    characters: [],
    scenes,
    sourceText: source,
  }, { title })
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
 * shots until each can be 4..30s, then distribute the target duration evenly.
 * Used for requests like “make a 15-second video” -> 3 x 5-second shots.
 */
export function adaptScriptToTarget(inputScript, targetDuration) {
  const script = normalizeScript(inputScript, { title: inputScript?.title })
  const targetRaw = Number(targetDuration)
  if (!Number.isFinite(targetRaw)) return script
  const target = Math.min(900, Math.max(4, Math.round(targetRaw)))
  const desiredCount = Math.max(1, Math.min(30, Math.ceil(target / 6), Math.floor(target / 4)))
  const style = normalizeStyle(script.style)
  const firstScene = script.scenes[0] || { location: '', timeOfDay: '', summary: '' }
  let shots = listShots(script).map(row => row.shot)
  const seen = new Set(shots.map(shot => shot.id))
  let index = shots.length
  const rebuildShot = (raw) => normalizeShot(raw, { style, index: index++, seen })

  while (shots.length < desiredCount) {
    let longest = 0
    for (let i = 1; i < shots.length; i++) {
      if (Array.from(shots[i].summary || '').length > Array.from(shots[longest].summary || '').length) longest = i
    }
    const source = shots[longest]
    const [firstPart, secondPart] = splitSummary(source.summary || source.subjectAction || source.title)
    source.summary = firstPart || source.summary
    source.subjectAction = firstPart || source.subjectAction
    source.imagePrompt = ''
    source.videoPrompt = ''
    const second = rebuildShot({
      id: newId('shot-'),
      title: `${source.title || '镜头'}（续）`,
      summary: secondPart || `${source.summary}（延续）`,
      duration: 4,
      shotSize: source.shotSize,
      cameraMovement: source.cameraMovement,
      lens: source.lens,
      subjectAction: secondPart || source.subjectAction,
      performance: source.performance,
      lighting: source.lighting,
      vfx: source.vfx,
      sound: source.sound,
      dialogue: '',
      transition: source.transition,
    })
    shots.splice(longest + 1, 0, second)
  }
  while (shots.length > desiredCount) {
    let pair = 0
    let best = Infinity
    for (let i = 0; i < shots.length - 1; i++) {
      const length = Array.from(shots[i].summary || '').length + Array.from(shots[i + 1].summary || '').length
      if (length < best) { best = length; pair = i }
    }
    const first = shots[pair]
    const second = shots[pair + 1]
    first.summary = `${first.summary} ${second.summary}`.trim()
    first.subjectAction = `${first.subjectAction} ${second.subjectAction}`.trim()
    first.dialogue = [first.dialogue, second.dialogue].filter(Boolean).join(' / ').slice(0, 1000)
    first.imagePrompt = ''
    first.videoPrompt = ''
    shots.splice(pair + 1, 1)
  }
  const base = Math.floor(target / shots.length)
  const remainder = target - base * shots.length
  shots = shots.map((shot, i) => {
    const raw = { ...shot, duration: base + (i < remainder ? 1 : 0), imagePrompt: '', videoPrompt: '' }
    return normalizeShot(raw, { style, index: i, seen: new Set() })
  })
  return normalizeScript({
    title: script.title,
    logline: script.logline,
    style: script.style,
    characters: script.characters,
    sourceText: script.sourceText,
    scenes: [{
      id: firstScene.id || 'scene-1',
      title: firstScene.title || '分镜',
      summary: firstScene.summary || script.logline,
      location: firstScene.location || '',
      timeOfDay: firstScene.timeOfDay || '',
      shots,
    }],
  }, { title: script.title })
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
