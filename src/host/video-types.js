/**
 * Built-in video content types ("视频类型"). Choosing one drives the visual
 * style fields written into image/video prompts, the default aspect ratio /
 * resolution / suggested total duration, the genre guidance appended to the
 * prompts, and the recommended voice-over direction.
 *
 * This module is data-only (no imports) so script/service/UI can share it.
 */

const BASE_NEGATIVE = '字幕、水印、标题条、顶部横幅、角标、镜号/集数标签、栏目包装、logo、边框、分屏、多余肢体、面部漂移、画面闪烁、跳帧'

export const VIDEO_TYPES = [
  {
    id: 'ecommerce',
    label: '带货视频',
    aliases: ['带货', '电商带货', '商品种草', '好物推荐', '产品广告', '广告短片', 'product ad', 'ad'],
    description: '突出商品卖点与使用效果的带货短片：强钩子开场 + 卖点/使用场景/规格价格 + 行动号召，竖屏快节奏。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 25,
    style: {
      visualStyle: '高质感商业广告实拍质感，商品主体清晰居中或近景特写，色彩明快通透，材质纹理细腻，干净高级的布光，无廉价塑料感',
      colorPalette: '商品主色搭配奶油暖白与柔和金色点缀，画面明亮干净，饱和度适中偏鲜活',
      lighting: '柔和棚拍主光与商品轮廓光，表面细腻高光，阴影干净柔和，商品颜色准确',
      lens: '50mm 商业产品定焦镜头，浅景深突出商品，特写细节锐利，背景干净',
      film: '24fps 商业广告节奏，运镜平稳流畅，轻微运动模糊，画面干净稳定',
      negative: `${BASE_NEGATIVE}，廉价感、杂乱背景、商品变形、包装文字乱码`,
      continuity: '同一商品的外观、包装、颜色、图案、容量、道具摆放与使用方式在所有镜头中保持一致',
    },
    promptNote: '带货视频：开场 1 秒内给出最强卖点或使用效果钩子；多用商品特写、使用场景、细节对比与前后效果，动作明确、节奏明快，结尾落在商品完整展示与品牌信息。',
    voiceGuide: '旁白用热情亲切、有感染力的带货讲解语气（明亮女声或专业男声），钩子句上扬抓人、卖点句清晰笃定、收尾句温暖有力；若出现角色演示，用更俏皮的音色与旁白区分。',
  },
  {
    id: 'live_ecommerce',
    label: '真人带货视频',
    aliases: ['真人带货', '真人口播', '真人种草', '实拍带货', 'live commerce', 'ugc'],
    description: '真人出镜口播 + 实拍产品展示：自然光生活场景、UGC 实拍感、口语化推荐，像真实主播/买手分享。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 25,
    style: {
      visualStyle: '真人实拍 UGC 带货质感，真实主播出镜面对镜头口播，自然家居/门店灯光，真实皮肤质感与微表情，手机或微单实拍观感，不过度磨皮',
      colorPalette: '自然生活色调，暖白与柔和木色为底，商品颜色真实准确，画面通透不灰',
      lighting: '窗边自然光或柔和室内暖光，面部明亮有眼神光，避免棚拍广告式布光',
      lens: '35mm 人像镜头，中近景口播为主，产品特写自然切入，适度浅景深',
      film: '24fps 真实生活节奏，轻微手持呼吸感，主播口型与手势自然，产品展示时镜头稳定',
      negative: `${BASE_NEGATIVE}，卡通、动画、3D 渲染、塑料皮肤、网红滤镜、过度磨皮、商品变形`,
      continuity: '主播的发型、服装、妆容与佩戴物一致；同一商品的包装、颜色、规格与使用场景保持一致',
    },
    promptNote: '真人带货视频：必须由真实真人出镜面对镜头说话，像真实买手/主播在生活场景里推荐；包含真人开口口播、手部展示商品、使用前后对比与真实反应，口语化、有表情和手势，避免动画化或广告棚拍感。',
    voiceGuide: '优先使用自然口语化的真人感女声或男声口播，像朋友分享好物；钩子句略带情绪和惊讶，讲解句亲切平稳，行动号召句上扬有推动力；不要用同一种平直播音腔贯穿全片。',
  },
  {
    id: 'short_drama',
    label: '短剧',
    aliases: ['短剧', '剧情', '剧情短片', '故事剧', 'drama', 'short drama'],
    description: '强冲突、强反转的竖屏剧情短剧：角色对白驱动、情绪张力足、影视剧质感与正反打特写。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 45,
    style: {
      visualStyle: '写实影视剧摄影质感，电影级数字摄影，表演自然有张力，场景美术真实可信，高级剧集布光与调色',
      colorPalette: '电影感低饱和色彩，冷暖对比突出人物处境，暗部有层次，肤色真实',
      lighting: '剧情化电影布光，主光塑造人物情绪，逆光与轮廓光分离主体，环境光真实连续',
      lens: '35mm 与 50mm 电影定焦镜头交替，正反打与特写突出人物表情和关系',
      film: '24fps 影视剧节奏，镜头运动克制流畅，轻微运动模糊与细腻胶片颗粒',
      negative: `${BASE_NEGATIVE}，综艺字卡、卡通表情、夸张综艺音效、舞台化表演、广告感`,
      continuity: '角色五官、发型、服装、年龄感、道具与场景陈设保持一致；每个镜头人物位置与视线方向承接上一镜头',
    },
    promptNote: '短剧：角色对白驱动、有清晰冲突与反转，按剧情给足情绪起承转合；多用正反打、近景表情特写与关系镜头，表演真实有张力，避免平铺直叙或广告解说感。',
    voiceGuide: '不同角色必须使用不同音色和情绪：按角色性格与当句情绪调整语速/音高/语气（隐忍、质问、爆发、反转后的冷笑/轻松等）；旁白仅用于必要交代，用更克制沉稳的独立音色，不能与角色同声同调。',
  },
  {
    id: 'funny_short',
    label: '搞怪短视频',
    aliases: ['搞怪短视频', '搞怪', '搞笑短片', '喜剧短视频', '沙雕短视频', 'funny', 'comedy'],
    description: '夸张表演与荒诞反转的搞怪短视频：高饱和喜剧感、快切节奏、夸张表情动作与音效。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 15,
    style: {
      visualStyle: '夸张搞怪喜剧质感，卡通化角色或荒诞写实同框，表情与肢体动作放大，画面活泼高对比，节奏明快',
      colorPalette: '高饱和明快配色，撞色与糖果色点缀，画面鲜亮有冲击力',
      lighting: '明亮均匀的喜剧布光，高光活泼，人物面部表情清晰可见',
      lens: '24mm 广角夸张透视与 35mm 中景切换，表情特写突出反应',
      film: '24fps 快节奏喜剧剪辑感，动作夸张有弹性，轻微运动模糊与定格式反应节奏',
      negative: `${BASE_NEGATIVE}，恐怖血腥、低俗恶搞、真实人物丑化、低清晰度、杂乱噪点`,
      continuity: '同一角色的造型、配色与性格设定保持统一；搞笑反差来自表演和节奏，不改变角色外观',
    },
    promptNote: '搞怪短视频：表情和肢体表演要明显夸张、节奏快，安排荒诞反转或出人意料的反应；配合滑稽音效与夸张停顿，画面鲜亮活泼，喜剧感一眼可见。',
    voiceGuide: '配音夸张搞怪、语速偏快、情绪起伏大：可以尖细/怪声/方言 comedian 式演绎，角色和旁白用明显不同的音色与语速；每句都带夸张表情和笑意，不要平铺念稿。',
  },
  {
    id: 'knowledge',
    label: '知识口播',
    aliases: ['知识口播', '知识科普', '科普讲解', '口播', '知识分享', 'explainer', 'knowledge'],
    description: '清晰可信的知识/科普口播：真人或干净演播画面 + 重点特写/示意，逻辑清楚、节奏稳。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 30,
    style: {
      visualStyle: '干净专业的知识讲解质感，真人/讲师出镜中景配合清晰的特写与示意图，画面简洁可信，细节清楚',
      colorPalette: '清爽白灰色为底搭配一个品牌强调色，信息层次清晰，不杂乱',
      lighting: '均匀柔和的演播室/自然光，面部清晰明亮，背景简洁',
      lens: '35mm 中景口播镜头与 50mm 细节特写交替，焦点清晰',
      film: '24fps 平稳讲解节奏，镜头稳定，重点信息处轻微推近强调',
      negative: `${BASE_NEGATIVE}，信息过载、花哨特效、低清文字、误导性图表、夸张表演`,
      continuity: '讲师形象、服装、背景与道具保持一致；同一概念使用的示意图与颜色编码统一',
    },
    promptNote: '知识口播：讲师/主持人面对镜头清晰讲解，按“提出问题—解释原理—举例说明—总结重点”推进；每个镜头只讲清一个要点，配合简洁特写与可视化示意，语气可信不浮夸。',
    voiceGuide: '讲师/旁白用沉稳清晰、可信亲切的讲解语气，语速适中、重点词适当放慢或加重；不同讲解段落可调整情绪（设问略带悬念、解答笃定、总结有力），若出现角色提问，用不同音色与语调区分。',
  },
  {
    id: 'lifestyle_vlog',
    label: '生活 Vlog',
    aliases: ['生活 Vlog', 'lifestyle_vlog', 'vlog', '生活记录', '日常记录', '旅行 Vlog', '生活方式'],
    description: '真实生活感 Vlog：自然光、手持跟拍、轻松口语旁白，记录日常/旅行/生活方式。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 20,
    style: {
      visualStyle: '真实生活 Vlog 质感，自然光实拍，轻微手持呼吸感，生活化构图与真实环境细节，温暖自然不过度修饰',
      colorPalette: '自然清新色调，晨光暖白与低饱和绿/木色，画面通透有生活气息',
      lighting: '自然窗光/户外日光为主，柔和真实阴影，人物面部自然明亮',
      lens: '28mm 与 35mm 日常视角，跟拍/自拍视角与特写自然切换',
      film: '24fps 生活记录节奏，轻微手持晃动与自然跟焦，画面真实松弛',
      negative: `${BASE_NEGATIVE}，棚拍广告感、过度磨皮、刻意摆拍、塑料质感`,
      continuity: '人物发型、服装、环境与随身物品保持一致，时间光线自然推移',
    },
    promptNote: '生活 Vlog：像真实记录日常一样自然，镜头轻微手持、跟随人物动作与环境变化；保留生活随机细节和真实反应，节奏松弛但画面持续运动，避免广告式摆拍。',
    voiceGuide: '旁白用轻松自然、像跟朋友聊天的口语化声音，语速自然、带微笑和生活感；开心片段上扬、安静片段放轻放缓；若出现同行者对话，用不同音色和口语语气区分。',
  },
  {
    id: 'food_explore',
    label: '美食探店',
    aliases: ['美食探店', '美食', '探店', '吃播', 'food', 'food vlog'],
    description: '美食探店：高食欲暖光、食物热气与口感特写、餐厅环境氛围，节奏诱人。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 25,
    style: {
      visualStyle: '高食欲美食摄影质感，食物油润光泽与热气清晰可见，暖色餐厅氛围，食物特写诱人，画面干净不油腻',
      colorPalette: '暖橙、焦糖与暖金为主，点缀新鲜食材的红绿，饱和度偏暖偏高，刺激食欲',
      lighting: '暖色侧逆光勾勒食物热气与油光，餐厅暖灯氛围，食物高光鲜亮',
      lens: '50mm/85mm 美食特写，微距捕捉拉丝、爆汁与热气，浅景深突出食物',
      film: '24fps 美食节奏，夹取/入口/咀嚼特写动作流畅，轻微慢推强调食欲',
      negative: `${BASE_NEGATIVE}，冷灰暗淡色、食物变形没食欲、塑料感、脏乱画面`,
      continuity: '同一门店环境、餐具、菜品种类与摆盘保持一致；食用前后状态自然连贯',
    },
    promptNote: '美食探店：先交代门店/用餐环境，再重点拍食物热气、色泽、拉丝/爆汁、夹取与品尝反应；用暖光和特写把食物拍得有食欲，节奏轻快，避免画面冷灰。',
    voiceGuide: '解说/旁白用有食欲、带兴奋感的语气，发现美食时语调上扬、评价口味时放慢强调关键词；角色试吃反应可用更活泼夸张的音色，与旁白区分。',
  },
  {
    id: 'emotional_healing',
    label: '情感治愈短片',
    aliases: ['情感治愈短片', '情感治愈', '治愈短片', '情感短片', '治愈', 'emotional', 'healing'],
    description: '温柔治愈的情感短片：柔光慢节奏、细腻生活情绪、留白与陪伴感，适合睡前/治愈向内容。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 30,
    style: {
      visualStyle: '温柔治愈电影感，柔和自然光与浅景深，细腻真实的生活细节，画面干净留白舒适，情绪克制而动人',
      colorPalette: '低饱和奶油暖白、柔和蜜桃与暮色蓝，整体柔和温暖，对比度克制',
      lighting: '柔和逆光与窗边散射光，温暖光斑，暗部柔和干净，光线缓慢流动',
      lens: '50mm/85mm 人像定焦镜头，浅景深，柔和焦外与细腻特写',
      film: '24fps 缓慢抒情节奏，镜头轻缓推进或静止，细腻胶片颗粒与柔焦过渡',
      negative: `${BASE_NEGATIVE}，强对比血腥、暴力、刺眼霓虹、喧闹广告感、夸张表情`,
      continuity: '角色外观、服装、场景光线与情绪基调保持一致，动作轻缓连贯',
    },
    promptNote: '情感治愈短片：节奏缓慢、情绪细腻，多用柔光和人物微表情/手部细节特写；给情绪留白，动作轻缓自然，画面持续有微小运动（呼吸、光影变化、发丝/窗帘飘动），避免硬切冲突。',
    voiceGuide: '旁白用轻柔、温暖、像在耳边陪伴的慢速声音，句尾轻轻落下带呼吸感；角色内心独白更轻更慢，情绪伤感处放轻、治愈处带微笑；不同角色用柔和但不同的音色区分。',
  },
  {
    id: 'animation_short',
    label: '动画小剧场',
    aliases: ['动画小剧场', '动画短片', '动画短片', '3D 动画', 'Q版动画', '动画', 'animation', 'cartoon'],
    description: '动画/CG 角色的可爱小剧场：统一动画画风、夸张表演、色彩明快、角色互动与魔法特效。',
    aspectRatio: '9:16',
    resolution: '1080p',
    suggestedDuration: 20,
    style: {
      visualStyle: '高精度 3D 动画电影质感，Q 版卡通角色同框，材质细腻，表情夸张生动，色彩明快饱满，动作富有弹性',
      colorPalette: '明快糖果色与温暖主色，点缀色突出重点，饱和度偏高但和谐不刺眼',
      lighting: '柔和动画电影布光，温暖主光与彩色轮廓光，角色高光眼神光清晰，氛围魔法光效通透',
      lens: '动画电影镜头语言，中景表演与特写反应交替，35mm 质感浅景深',
      film: '24fps 流畅动画质感，动作夸张有弹性，轻微运动模糊，节奏明快',
      negative: `${BASE_NEGATIVE}，写实照片质感、真人皮肤、画风突变、角色走形、低模锯齿`,
      continuity: '所有角色保持统一动画画风、脸型五官、发型发色、服装配色与体型；同一场景结构、道具与配色一致',
    },
    promptNote: '动画小剧场：全片统一动画画风与角色设定，动作与表情夸张可爱、富有弹性；善用魔法光效、彩带/星光等动画特效与互动反应，节奏明快有趣。',
    voiceGuide: '角色使用卡通感强、元气明亮的独立音色（可爱少女/少年音、搞怪配角音等），按角色性格和每句情绪调整音速、音高与尾音上扬；旁白用更温和或幽默的独立音色，绝不能与角色同声同调。',
  },
]

const LOOKUP = new Map()

function lookupKey(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s_\-·/|]+/g, '')
}

for (const type of VIDEO_TYPES) {
  for (const key of [type.id, type.label, ...(type.aliases || [])]) {
    const normalized = lookupKey(key)
    if (normalized) LOOKUP.set(normalized, type)
  }
}

/** Resolve a video type by id, Chinese label or common alias. Returns null for empty/unknown. */
export function getVideoType(value) {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value)
  if (!raw.trim()) return null
  return LOOKUP.get(lookupKey(raw)) || null
}

/** Style preset of a video type including its default aspect ratio / resolution. */
export function videoTypeStyle(type) {
  if (!type) return {}
  return {
    ...type.style,
    aspectRatio: type.aspectRatio,
    resolution: type.resolution,
  }
}

/** Public summary list for tool descriptions and the Settings/Workbench UI. */
export function listVideoTypes() {
  return VIDEO_TYPES.map(type => ({
    id: type.id,
    label: type.label,
    description: type.description,
    aspectRatio: type.aspectRatio,
    resolution: type.resolution,
    suggestedDuration: type.suggestedDuration,
    voiceGuide: type.voiceGuide,
  }))
}
